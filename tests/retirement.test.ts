import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges } from "../src/lib/actions";
import { contributions, matchTransfers, monthlySummary, reviewNeeded } from "../src/lib/finance";
import { emptyState, stateSchema } from "../src/lib/model";
import { iraContributionDeadline, openIraYears } from "../src/lib/retirement-calendar";
import { mergeInvestments } from "../src/server/plaid";

test("investment sync counts retirement contributions once and excludes other activity", () => {
  const state = emptyState();
  const accounts = [
    { account_id: "p-ira", name: "IRA Investments", subtype: "roth" },
    { account_id: "p-401", name: "Workplace retirement", subtype: "401k" }
  ];
  state.accounts.push(
    { id: "bank", name: "Bank", type: "cash" },
    ...accounts.map(account => ({ id: account.account_id, type: "retirement" as const, name: account.name, plaidItem: "item", sourceId: account.account_id }))
  );
  state.transactions.push({
    id: "fund", accountId: "bank", date: "2028-01-05", amount: 50000, kind: "transfer", merchant: "Transfer to IRA"
  });
  state.paystubs.push({
    id: "adp", date: "2027-12-31", gross: 250000, net: 199900, postTax: 199900, traditional: 22500, roth: 12500, espp: 0,
    estimated: false, netIncludesRoth: true, netIncludesEspp: true
  });
  const investment = (id: string, acct: string, name: string, amount: number, subtype = "contribution", type = "cash") =>
    ({ investment_transaction_id: id, account_id: acct, date: "2028-01-03", name, amount, subtype, type, iso_currency_code: "USD" });

  const rows = [
    investment("ira", "p-ira", "Roth IRA contribution for 2027", -500),
    investment("buy", "p-ira", "BUY Fund", 500, "buy", "buy"),
    investment("rollover", "p-ira", "Rollover contribution", -2000),
    investment("withdrawal", "p-ira", "Withdrawal", 50, "withdrawal"),
    investment("deposit", "p-ira", "Cash deposit", -131, "deposit"),
    investment("match", "p-401", "Employer matching contribution", -140),
    investment("review", "p-401", "401K contribution", -77),
    investment("employee", "p-401", "Employee elective deferral", -225),
    investment("roth", "p-401", "Employee Roth deferral", -125),
    investment("other", "p-401", "Employee Roth deferral", -65)
  ];
  mergeInvestments(state, "item", rows, accounts);
  matchTransfers(state);
  assert.equal(state.transactions.find(row => row.id === "fund")?.transferStatus, "suggested");
  assert.equal(state.transactions.filter(row => row.investmentContribution?.type === "review" && reviewNeeded(row)).length, 2);
  const withdrawal = state.transactions.find(row => row.sourceId === "withdrawal")!;
  Object.assign(withdrawal, { kind: "allocation", allocation: "rothIRA", manual: true });
  assert.equal(contributions(state, 2027, "2028-01-15").ira, 50000);
  assert.equal(contributions(state, 2027, "2028-01-15").employee401k, 35000);
  assert.equal(contributions(state, 2028, "2028-01-15").employee401k, 6500);
  assert.equal(contributions(state, 2028, "2028-01-15").ira, 0);
  assert.equal(contributions(state, 2027, "2027-12-31").ira, 0);

  state.allocations.push(
    { id: "brokerage", type: "brokerage", amount: 6000, date: "2028-01-02" },
    { id: "tithing", type: "tithing", amount: 8000, date: "2028-01-02" }
  );
  const january = monthlySummary(state, "2028-01");
  assert.deepEqual(january.investments, { employee401k: 0, rothIRA: 50000, brokerage: 6000, espp: 0 });
  assert.equal(january.invested, 56000);
  assert.equal(january.allocations, 64000);
  assert.equal(january.overflow, -64000);
  assert.equal(january.spending, 0);
  const december = monthlySummary(state, "2027-12");
  assert.deepEqual(december.investments, { employee401k: 35000, rothIRA: 0, brokerage: 0, espp: 0 });
  assert.equal(december.overflow, 199900);

  mergeInvestments(state, "item", rows, accounts);
  assert.equal(state.transactions.length, rows.length + 1);
  mergeInvestments(state, "item", [{ ...investment("cancel", "p-ira", "Cancellation", 500), cancel_transaction_id: "ira" }], accounts);
  assert.equal(contributions(state, 2027, "2028-01-15").ira, 0);
});

test("Roth IRA rows follow the open federal tax-year windows", () => {
  assert.deepEqual(openIraYears("2026-12-31"), [2026]);
  assert.deepEqual(openIraYears("2027-01-01"), [2026, 2027]);
  assert.deepEqual(openIraYears("2027-04-15"), [2026, 2027]);
  assert.deepEqual(openIraYears("2027-04-16"), [2027]);
  assert.equal(iraContributionDeadline(2027), "2028-04-18");
  assert.deepEqual(openIraYears("2028-04-18"), [2027, 2028]);
  assert.equal(iraContributionDeadline(2028), "2029-04-17");
  assert.deepEqual(openIraYears("2029-04-18"), [2029]);
});

test("2026 contributions and 2027 year assignments reach different totals", () => {
  const state = emptyState();
  // Existing databases may predate the 2026 base-limit entry.
  state.limits = state.limits.filter(row => row.year !== 2026);
  state.accounts.push({ id: "roth", name: "IRA", type: "retirement", plaidItem: "item", sourceId: "roth" });
  const accounts = [{ account_id: "roth", name: "IRA", subtype: "roth" }];
  const receipt = (id: string, name: string, date: string) =>
    ({ investment_transaction_id: id, name, date, account_id: "roth", amount: -100, type: "cash", subtype: "contribution", iso_currency_code: "USD" });
  const receipts = [
    receipt("historic", "Roth IRA contribution", "2026-10-15"),
    receipt("prior", "Prior Year Roth Contribution", "2027-02-10"),
    receipt("undesignated", "Roth IRA contribution", "2027-02-11"),
    receipt("current", "2027 Roth IRA contribution", "2027-02-12")
  ];
  mergeInvestments(state, "item", receipts, accounts);
  const unspecified = state.transactions.find(row => row.sourceId === "undesignated")!;
  assert.equal(reviewNeeded(unspecified), true);
  assert.equal(contributions(state, 2026, "2027-02-12").ira, 20000);
  assert.equal(contributions(state, 2027, "2027-02-12").ira, 10000);
  assert.equal(contributions(state, 2026, "2026-12-15").limit?.ira, 750000);
  const saved = applyChanges(stateSchema.parse(state), [
    { op: "save", collection: "transactions", value: { ...unspecified, taxYear: 2026 } },
    { op: "save", collection: "allocations", value: { id: "manual2026", type: "rothIRA", date: "2026-12-15", taxYear: 2026, amount: 5000 } }
  ]);
  assert.equal(contributions(saved, 2026, "2027-02-12").ira, 35000);
  assert.equal(contributions(saved, 2027, "2027-02-12").ira, 10000);
  mergeInvestments(saved, "item", receipts, accounts);
  assert.equal(contributions(saved, 2026, "2027-02-12").ira, 35000);
  assert.equal(reviewNeeded(saved.transactions.find(row => row.id === unspecified.id)!), false);
});

test("the annual 401(k) limit tracks unreconciled paycheck estimates only through the requested date", () => {
  const state = emptyState();
  state.paycheckEstimate = { merchant: "Employer Payroll", from: "2027-01-01", hourlyRate: 4000,
    hoursPerCheck: 80, investmentPercent: 8, espp: 30000 };
  state.limits = [{ id: "2027", year: 2027, employee401k: 100000, ira: 750000, manual: true }];
  const paycheck = { accountId: "cash", kind: "income" as const, merchant: "Employer Payroll", amount: -200000 };
  const posted = { accountId: "plan", kind: "transfer" as const, source: "investment" as const, date: "2027-01-04" };
  state.transactions = [
    { ...paycheck, id: "one", date: "2027-01-03" },
    { ...paycheck, id: "two", date: "2027-01-17" },
    { ...paycheck, id: "three", date: "2027-01-31" },
    { ...paycheck, id: "future", date: "2027-02-14" },
    { ...paycheck, id: "pending", date: "2027-01-30", pending: true },
    { ...posted, id: "traditional", merchant: "Employee deferral", amount: -15000, investmentContribution: { type: "trad401k" } },
    { ...posted, id: "roth", merchant: "Employee Roth deferral", amount: -10600, investmentContribution: { type: "roth401k" } },
    { ...posted, id: "match", merchant: "Employer match", amount: -8000 }
  ];
  state.allocations.push(
    { id: "manual", type: "trad401k", amount: 25600, date: "2027-01-18" },
    { id: "unrelated", type: "trad401k", amount: 3000, date: "2027-01-31" }
  );
  const beforePosting = contributions(state, 2027, "2027-01-03");
  assert.equal(beforePosting.employee401k, 25600);
  assert.equal(beforePosting.estimated401k, 25600);
  const january = contributions(state, 2027, "2027-01-31");
  assert.equal(january.employee401k, 79800);
  assert.equal(january.estimated401k, 25600);
  assert.equal(january.limit?.employee401k, 100000);
  assert.equal(january.ira, 0);
  assert.equal(contributions(state, 2026, "2027-01-31").estimated401k, 0);
});
