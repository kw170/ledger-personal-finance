import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges } from "../src/lib/actions";
import { monthlySummary } from "../src/lib/finance";
import { emptyState, type State } from "../src/lib/model";
import { mergePayrollStatements, normalizePayroll, type PayrollStatement } from "../src/lib/payroll";
import { importCsv } from "../src/server/import";

const source: PayrollStatement = {
  id: "497f6eca-6276-4993-bfeb-53cbbbba6f08", account_id: "03bbc20e-bc39-464a-b4dc-4b63ffb7213d",
  currency: "USD", pay_date: "2027-01-15", pay_period_start: "2027-01-01", pay_period_end: "2027-01-14",
  gross_pay_amount: 500000, net_pay_amount: 320000,
  deductions: [{ name: "401(k) deferral", type: "pre_tax", amount: 40000 }, { name: "Roth 401(k)", type: "post_tax", amount: 15000 },
    { name: "Employer 401(k) match", amount: 18000 }, { name: "ESPP", amount: 25000 }],
  taxes: [{ category: "federal_income", name: "Federal Income Tax", amount: 60000 }],
  earnings: [{ category: "salary", name: "Regular Earnings", amount: 500000 }]
};

const payroll = (row: PayrollStatement = source) => normalizePayroll(row, "ADP", "Example employer",
  { compensation_amount: 1000000, compensation_unit: "monthly", currency: "USD" })!;
function bank(state: State) {
  state.accounts.push({ id: "sofi", name: "SoFi Checking", type: "cash" });
  return importCsv(state, "sofi", "Date,Description,Type,Amount\n01/16/2027,ADP PAYROLL,Direct Deposit,3200.00", true);
}

test("automatic payroll retains the actual breakdown and pairs a later SoFi deposit once", () => {
  const state = emptyState();
  mergePayrollStatements(state, [payroll()]);
  const stub = state.paystubs[0];
  assert.equal(stub.traditional, 40000);
  assert.equal(stub.roth, 15000);
  assert.equal(stub.espp, 25000);
  assert.equal(stub.details?.employerMatch, 18000);
  assert.equal(stub.details?.federalTax, 60000);
  assert.equal(stub.payrollLines?.length, 6);
  assert.equal(stub.annualSalary, 12000000);
  assert.equal(monthlySummary(state, "2027-01").income, 400000);
  assert.equal(bank(state), 1);
  assert.equal(stub.transactionId, state.transactions[0].id);
  mergePayrollStatements(state, [payroll()]);
  assert.equal(state.paystubs.length, 1);
  assert.equal(monthlySummary(state, "2027-01").income, 400000);
  const summary = monthlySummary(state, "2027-01");
  assert.deepEqual(summary.investments, { employee401k: 55000, espp: 25000, brokerage: 0, rothIRA: 0 });
  assert.equal(summary.netIncome, 320000);
  assert.equal(summary.takeHome, 320000);
});

test("ambiguous deposit matches do not inflate payroll income or link the wrong account", () => {
  const state = emptyState();
  bank(state);
  state.accounts.push({ id: "other", name: "Other checking", type: "cash" });
  state.transactions.push({ ...state.transactions[0], accountId: "other", id: "other-deposit" });
  mergePayrollStatements(state, [payroll()]);
  assert.equal(state.paystubs[0].transactionId, undefined);
  assert.equal(monthlySummary(state, "2027-01").income, 640000);
  const stub = state.paystubs[0];
  const next = applyChanges(state, [{ op: "save", collection: "paystubs", value: {
    ...stub, transactionId: state.transactions[0].id, net: 10
  } }]);
  assert.equal(next.paystubs[0].transactionId, next.transactions[0].id);
  assert.equal(next.paystubs[0].net, 320000);
  assert.equal(monthlySummary(next, "2027-01").income, 720000);
  assert.equal(monthlySummary(next, "2027-01").takeHome, 640000);
});

test("a unique previous manual paycheck or provider revision is not counted again", () => {
  const state = emptyState();
  const prior = payroll();
  const { payrollSource: _, payrollLines: _lines, ...manual } = prior;
  state.paystubs.push({ ...manual, id: "before-link" });
  mergePayrollStatements(state, [payroll()]);
  assert.equal(state.paystubs[0].id, "before-link");
  const revision = { ...source, id: "f4b747f1-9784-4634-82d4-29531559b15b", net_pay_amount: 310000 };
  mergePayrollStatements(state, [payroll(revision)]);
  assert.equal(state.paystubs.length, 1);
  assert.equal(state.paystubs[0].net, 310000);
  assert.ok(payroll({ ...source, pay_date: "2026-12-15" }));
});
