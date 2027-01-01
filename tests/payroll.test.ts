import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges } from "../src/lib/actions";
import { exportReport } from "../src/lib/export";
import { contributions, incomeSummary, monthlySummary, paycheckDepositOptions, paycheckEstimate, paycheckHoursBasis, paycheckReview } from "../src/lib/finance";
import { emptyState, LEGACY_PAYCHECK_ESTIMATE_ID, paycheckEstimateRules, stateSchema, type Paystub } from "../src/lib/model";
import { paycheckWithholdingTotal } from "../src/lib/payroll";
import { importCsv } from "../src/server/import";

test("a paycheck awaiting its SoFi deposit counts once before and after linking", () => {
  const state = emptyState();
  state.accounts.push({ id: "sofi", name: "SoFi Checking", type: "cash" });
  const stub: Paystub = {
    id: "adp-1", date: "2027-01-15", provider: "adp", incomeMode: "deposit", gross: 450000,
    net: 312500, postTax: 312500, netIncludesRoth: true, netIncludesEspp: true,
    traditional: 22500, roth: 12500, espp: 7500, estimated: false, annualSalary: 10800000,
    details: { regularPay: 450000, federalTax: 55000, employerMatch: 9000 }
  };
  state.paystubs.push(stub);
  assert.equal(monthlySummary(state, "2027-01").income, 0);
  assert.equal(monthlySummary(state, "2027-01").grossPay, 450000);
  assert.equal(monthlySummary(state, "2027-01").paychecks.gross, undefined);
  assert.equal(importCsv(state, "sofi",
    "Date,Description,Type,Amount,Current balance,Status\n01/15/2027,ADP PAYROLL,Direct Deposit,3125.00,5125.00,Posted", true), 1);
  const depositId = state.transactions[0].id;
  assert.equal(state.transactions[0].kind, "income");
  assert.equal(paycheckDepositOptions(state, stub)[0].suggested, true);
  assert.equal(monthlySummary(state, "2027-01").income, 312500);
  const reconciled = applyChanges(state, [{ op: "save", collection: "paystubs", value: {
    ...stub, transactionId: depositId, postTax: 332500, netIncludesRoth: false, netIncludesEspp: false
  } }]);
  const summary = monthlySummary(reconciled, "2027-01");
  assert.equal(summary.netIncome, 312500);
  assert.equal(summary.income, 355000);
  assert.equal(summary.invested, 42500);
  assert.equal(summary.takeHome, 312500);
  assert.equal(summary.overflow, 312500);
  assert.equal(contributions(reconciled, 2027, "2027-01-31").employee401k, 35000);
  assert.equal(reconciled.paystubs[0].details?.employerMatch, 9000);
  const report = exportReport(reconciled, { report: "Monthly summary", from: "2027-01-01", to: "2027-01-31", account: "", category: "" });
  assert.match(report, /"Income",3550,3550/);
  assert.throws(() => applyChanges(reconciled, [{ op: "save", collection: "paystubs", value: { ...stub, id: "adp-2", transactionId: depositId } }]), /already linked/);
});

test("linked paychecks follow the ADP pay date and manual records remain useful", () => {
  const state = emptyState();
  state.transactions.push({ id: "bank", accountId: "checking", date: "2027-02-01", amount: -199900, kind: "income", merchant: "Deposit" });
  state.paystubs.push({
    id: "linked", date: "2027-01-31", incomeMode: "deposit", gross: 250000, net: 199900, postTax: 199900,
    traditional: 0, roth: 2000, espp: 0, estimated: false, transactionId: "bank", netIncludesRoth: true, netIncludesEspp: true
  }, {
    id: "manual", date: "2027-02-15", incomeMode: "manual", gross: 200000, net: 150000, postTax: 150000,
    traditional: 0, roth: 0, espp: 0, estimated: false, netIncludesRoth: true, netIncludesEspp: true
  });
  assert.equal(monthlySummary(state, "2027-01").income, 201900);
  assert.equal(monthlySummary(state, "2027-02").income, 150000);
  assert.match(exportReport(state, { report: "Monthly summary", from: "2027-01-01", to: "2027-01-31", account: "checking", category: "" }), /"Income",2019,2019/);
});

test("hourly paycheck estimates use gross overrides and yield to an actual paystub", () => {
  const state = emptyState();
  state.accounts.push({ id: "bank", name: "Checking", type: "cash" });
  const deposit = { accountId: "bank", kind: "income" as const, merchant: "Employer payroll", amount: -200000 };
  state.transactions = [
    { ...deposit, id: "early", date: "2027-01-01" },
    { ...deposit, id: "regular", date: "2027-01-12" },
    { ...deposit, id: "overtime", date: "2027-01-26", eligibleGrossOverride: 336000 },
    { ...deposit, id: "unrelated", date: "2027-01-27", merchant: "Other deposit" },
    { ...deposit, id: "pending", date: "2027-01-30", pending: true }
  ];
  const withRule = stateSchema.parse(applyChanges(state, [{ op: "paycheckEstimate", value: {
    merchant: "Employer Payroll", from: "2027-01-05", hourlyRate: 3600, hoursPerCheck: 80, investmentPercent: 8, espp: 30000
  } }]));
  const before = monthlySummary(state, "2027-01");
  const estimated = monthlySummary(withRule, "2027-01");
  assert.deepEqual(estimated.estimatedInvestments, { employee401k: 49920, espp: 60000 });
  assert.equal(estimated.income - before.income, 109920);
  assert.equal(estimated.invested, 109920);
  assert.deepEqual(estimated.taxes, { recorded: undefined, estimated: 114080, missing: 0 });
  assert.equal(estimated.overflow, before.overflow);
  const inconsistent = structuredClone(withRule);
  inconsistent.transactions.find(row => row.id === "regular")!.eligibleGrossOverride = 100000;
  const incomplete = monthlySummary(inconsistent, "2027-01");
  assert.deepEqual(incomplete.taxes, { recorded: undefined, estimated: 79120, missing: 1 });
  assert.equal(incomplete.paychecks.adjustment, 138000);
  assert.equal(incomplete.paychecks.gross! - paycheckWithholdingTotal(incomplete.paychecks.taxes)! - incomplete.payrollInvested +
    incomplete.otherIncome + incomplete.paychecks.adjustment, incomplete.overflow);

  const actual = applyChanges(withRule, [{ op: "save", collection: "paystubs", value: {
    id: "stub", date: "2027-01-26", incomeMode: "deposit", transactionId: "overtime", gross: 340000,
    net: 200000, postTax: 200000, traditional: 27200, roth: 0, espp: 30000, estimated: false,
    details: { federalTax: 34000, stateTax: 7000, socialSecurityTax: 16000, medicareTax: 4000 },
    netIncludesRoth: true, netIncludesEspp: true
  } }]);
  const mixed = monthlySummary(actual, "2027-01");
  assert.deepEqual(mixed.estimatedInvestments, { employee401k: 23040, espp: 30000 });
  assert.equal(mixed.invested, 110240);
  assert.deepEqual(mixed.taxes, { recorded: 61000, estimated: 34960, missing: 0 });
  assert.equal(mixed.overflow, before.overflow);
  assert.equal(mixed.paychecks.gross, 628000);
  assert.equal(mixed.otherIncome, 600000);
  assert.equal(paycheckWithholdingTotal(mixed.paychecks.taxes), 117760);
  assert.equal(mixed.paychecks.gross - paycheckWithholdingTotal(mixed.paychecks.taxes)! - mixed.payrollInvested + mixed.otherIncome, mixed.overflow);
});

test("unusual paycheck deposits flag hours review until hours or gross pay is recorded", () => {
  const state = emptyState();
  state.accounts.push({ id: "bank", name: "Checking", type: "cash" });
  state.paycheckEstimate = { merchant: "Employer Payroll", from: "2027-01-01", hourlyRate: 3600,
    hoursPerCheck: 40, investmentPercent: 8, espp: 30000 };
  const deposit = { accountId: "bank", kind: "income" as const, merchant: "Employer payroll", amount: -100000 };
  const higher = { ...deposit, id: "higher", date: "2027-01-22", amount: -112000 };
  const lower = { ...deposit, id: "lower", date: "2027-01-23", amount: -88000 };
  state.transactions.push(
    { ...deposit, id: "first", date: "2027-01-05" },
    { ...deposit, id: "second", date: "2027-01-12" },
    higher, lower
  );
  assert.match(paycheckReview(state, higher) ?? "", /higher/);
  assert.match(paycheckReview(state, lower) ?? "", /lower/);
  assert.equal(paycheckReview(state, { ...higher, amount: -103000 }), undefined);
  assert.equal(paycheckReview(state, { ...higher, pending: true }), undefined);
  const edited = applyChanges(state, [{ op: "save", collection: "transactions", value: { ...higher, paycheckHours: 44.5 } }]);
  const updated = edited.transactions.find(row => row.id === higher.id)!;
  assert.equal(paycheckReview(edited, updated), undefined);
  assert.equal(paycheckEstimate(edited, updated)?.employee401k, 12816);
  assert.equal(paycheckReview(state, { ...higher, eligibleGrossOverride: 170000 }), undefined);
  state.paycheckEstimate.usualNet = 100000;
  assert.match(paycheckReview(state, { ...lower, date: "2027-01-02" }) ?? "", /lower/);
});

test("a legacy 40-hour setting can estimate withholding from biweekly deposits without paystubs", () => {
  const state = emptyState();
  state.accounts.push({ id: "bank", name: "Checking", type: "cash" });
  state.paycheckEstimate = { merchant: "Employer Payroll", from: "2027-01-01", hourlyRate: 3600,
    hoursPerCheck: 40, investmentPercent: 8, espp: 30000 };
  const deposit = { accountId: "bank", kind: "income" as const, merchant: "Employer payroll", amount: -200000 };
  state.transactions = [
    { ...deposit, id: "december", date: "2026-12-25" },
    { ...deposit, id: "first", date: "2027-01-08" },
    { ...deposit, id: "second", date: "2027-01-22" }
  ];
  assert.deepEqual(paycheckHoursBasis(state), { weeks: 2, inferred: true });
  assert.equal(paycheckEstimate(state, state.transactions[1])?.gross, 288000);
  const estimated = monthlySummary(state, "2027-01");
  assert.deepEqual(estimated.taxes, { recorded: undefined, estimated: 69920, missing: 0 });
  assert.equal(estimated.overflow, 400000);
  assert.equal(paycheckEstimate(state, { ...state.transactions[1], paycheckHours: 82 })?.gross, 298800);

  state.paycheckEstimate.payPeriodWeeks = 1;
  assert.deepEqual(paycheckHoursBasis(state), { weeks: 1, inferred: false });
  assert.equal(monthlySummary(state, "2027-01").taxes.estimated, undefined);
  state.paycheckEstimate.payPeriodWeeks = 2;
  assert.deepEqual(paycheckHoursBasis(state), { weeks: 2, inferred: false });
  assert.equal(monthlySummary(state, "2027-01").taxes.estimated, 69920);
});

test("paycheck overtime uses the multiplier above 80 hours or a manual hours breakdown", () => {
  const state = emptyState();
  state.accounts.push({ id: "bank", name: "Checking", type: "cash" });
  state.paycheckEstimate = { merchant: "Employer Payroll", from: "2027-01-01", hourlyRate: 3000,
    hoursPerCheck: 84, investmentPercent: 8, espp: 30000 };
  const deposit = { id: "payroll", date: "2027-01-21", accountId: "bank", kind: "income" as const,
    merchant: "Employer payroll", amount: -150000 };
  state.transactions.push(deposit);
  const defaultRate = paycheckEstimate(state, deposit);
  assert.deepEqual(defaultRate?.typicalHours, { regular: 80, overtime: 4 });
  assert.equal(defaultRate?.gross, 258000);

  state.paycheckEstimate.overtimeMultiplier = 2;
  const edited = stateSchema.parse(applyChanges(state, [{ op: "save", collection: "transactions", value: {
    ...deposit, paycheckHoursBreakdown: { regular: 78, overtime: 6 }
  } }]));
  const recorded = edited.transactions[0];
  const estimate = paycheckEstimate(edited, recorded);
  assert.deepEqual(estimate?.enteredHours, { regular: 78, overtime: 6 });
  assert.equal(estimate?.gross, 270000);
  assert.equal(estimate?.employee401k, 21600);
  assert.equal(monthlySummary(edited, "2027-01").taxes.estimated, 68400);
  assert.equal(paycheckReview(edited, recorded), undefined);
  assert.equal(paycheckEstimate(edited, { ...recorded, eligibleGrossOverride: 285000 })?.gross, 285000);
});

test("paycheck estimate settings preserve the legacy job and match other jobs without double counting", () => {
  const state = emptyState();
  state.accounts.push({ id: "checking", name: "Checking", type: "cash" }, { id: "savings", name: "Savings", type: "cash" });
  state.paycheckEstimate = { merchant: "Payroll Deposit", from: "2027-01-01", hourlyRate: 3000,
    hoursPerCheck: 80, investmentPercent: 8, espp: 30000, usualNet: 160000 };
  const deposit = { date: "2027-01-20", kind: "income" as const, accountId: "checking" };
  state.transactions.push(
    { ...deposit, id: "first", merchant: "Payroll Deposit", amount: -160000 },
    { ...deposit, id: "second", merchant: "Other employer", amount: -65000 },
    { ...deposit, id: "third", merchant: "Payroll Deposit", accountId: "savings", amount: -120000 }
  );
  const withJobs = stateSchema.parse(applyChanges(state, [
    { op: "savePaycheckEstimate", value: { id: "second-job", merchant: "Other employer", from: "2027-01-01",
      hourlyRate: 2000, hoursPerCheck: 40, investmentPercent: 5, espp: 0 } },
    { op: "savePaycheckEstimate", value: { id: "third-job", merchant: "payroll deposit", accountId: "savings", from: "2027-01-01",
      hourlyRate: 4000, hoursPerCheck: 40, investmentPercent: 7.5, espp: 5000, usualNet: 120000 } }
  ]));
  assert.deepEqual(paycheckEstimateRules(withJobs).map(rule => rule.id), [LEGACY_PAYCHECK_ESTIMATE_ID, "second-job", "third-job"]);
  assert.equal(withJobs.paycheckEstimate, undefined);
  assert.deepEqual(withJobs.transactions.map(row => paycheckEstimate(withJobs, row)?.gross), [240000, 80000, 160000]);
  assert.equal(paycheckReview(withJobs, withJobs.transactions[2]), undefined);
  const monthly = monthlySummary(withJobs, "2027-01");
  assert.deepEqual(monthly.estimatedInvestments, { employee401k: 35200, espp: 35000 });
  assert.equal(monthly.overflow, 345000);

  const specific = paycheckEstimateRules(withJobs).find(rule => rule.id === "third-job")!;
  assert.throws(() => applyChanges(withJobs, [{ op: "savePaycheckEstimate", value: { ...specific, id: "duplicate" } }]), /description and account/);
  const afterDelete = applyChanges(withJobs, [{ op: "deletePaycheckEstimate", id: "third-job" }]);
  assert.equal(paycheckEstimate(afterDelete, afterDelete.transactions[2])?.gross, 240000);
  assert.equal(paycheckEstimate(afterDelete, afterDelete.transactions[1])?.gross, 80000);
});

test("income reconciles gross and net pay with company investing and paycheck withholding", () => {
  const state = emptyState();
  state.paycheckEstimate = { merchant: "Payroll", from: "2027-01-01", hourlyRate: 3000,
    hoursPerCheck: 80, investmentPercent: 8, espp: 30000 };
  state.transactions = [
    { id: "recorded", accountId: "checking", date: "2027-01-05", kind: "income", merchant: "Payroll", amount: -150000 },
    { id: "estimated", accountId: "checking", date: "2027-01-19", kind: "income", merchant: "Payroll", amount: -160000 },
    { id: "interest", accountId: "checking", date: "2027-01-21", kind: "income", merchant: "Savings interest", amount: -1250 },
    { id: "pending", accountId: "checking", date: "2027-01-22", kind: "income", merchant: "Payroll", amount: -170000, pending: true },
    { id: "espp-sale", accountId: "checking", date: "2027-01-23", kind: "income", merchant: "ESPP sale", amount: -30000, esppSale: true }
  ];
  state.paystubs = [{ id: "stub", date: "2027-01-04", transactionId: "recorded", gross: 210000, net: 150000, postTax: 150000,
    traditional: 10000, roth: 5000, espp: 10000, estimated: false, netIncludesRoth: true, netIncludesEspp: true,
    details: { federalTax: 24000, socialSecurityTax: 4000 } }];
  const summary = incomeSummary(state, "2027-01");
  assert.deepEqual(summary.otherIncome.map(row => row.id), ["espp-sale", "pending", "interest"]);
  assert.equal(summary.gross, 450000);
  assert.equal(summary.investing, 74200);
  assert.deepEqual(summary.taxes, { recorded: 28000, estimated: 30800, adjustment: 7000, missing: 0 });
  const withheld = summary.taxes.recorded! + summary.taxes.estimated! + summary.taxes.adjustment!;
  assert.equal(summary.gross - withheld - summary.investing, summary.net);
});
