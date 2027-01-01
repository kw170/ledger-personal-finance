import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges } from "../src/lib/actions";
import { csv, exportReport } from "../src/lib/export";
import { categorize, categoryLines, fundBalance, fundHistory, inReviewQueue, matchTransfers, monthlyBudget, monthlySummary, netPoint, pace, resolveTransfer } from "../src/lib/finance";
import { emptyState, stateSchema, type Transaction } from "../src/lib/model";
import { sofiFundSuggestions, syncSoFiVaults } from "../src/lib/sofi-vaults";
import { importCsv } from "../src/server/import";
import { mergeBankRows } from "../src/server/plaid";

function fixture() {
  const state = emptyState();
  state.accounts = [{ id: "cash", name: "Checking", type: "cash", plaidItem: "item", sourceId: "checking" },
    { id: "card", name: "Card", type: "debt" }];
  state.categories = [{ id: "food", name: "Groceries", icon: "cart", color: "mint", fixed: false },
    { id: "fun", name: "Fun", icon: "shapes", color: "rose", fixed: false }];
  return state;
}
const row = (id: string, fields: Partial<Transaction>): Transaction => ({
  id, kind: "expense", amount: 5000, date: "2027-01-05", accountId: "cash", merchant: id, ...fields
});

test("SoFi vault changes require approval and removing a fund preserves its history", () => {
  const state = fixture();
  const item = { id: "sofi", institution: "SoFi" };
  const savings = { account_id: "savings", name: "SoFi Savings", type: "depository", subtype: "savings",
    balances: { iso_currency_code: "USD" } };
  const vault = { ...savings, account_id: "travel", name: "Travel", subtype: "cash management" };
  state.accounts.push(...[savings, vault].map(account => ({ id: account.account_id, sourceId: account.account_id, name: account.name,
    type: "cash" as const, plaidItem: item.id, connection: "connected" as const, institution: item.institution })));
  const decide = (current: typeof state, action: "add" | "remove", approve: boolean, startDate?: string) =>
    applyChanges(current, [{ op: "sofiFund", accountId: "travel", action, approve, startDate }]);

  syncSoFiVaults(state, item, [savings, vault]);
  assert.deepEqual(state.funds, []);
  assert.deepEqual(sofiFundSuggestions(state).map(({ action, account }) => [action, account.id]), [["add", "travel"]]);
  const skipped = decide(state, "add", false);
  syncSoFiVaults(skipped, item, [savings, vault]);
  assert.deepEqual(sofiFundSuggestions(skipped), []);

  assert.throws(() => decide(state, "add", true), /Choose a start date/);
  assert.throws(() => decide(state, "add", true, "2027-02-30"));
  let active = decide(state, "add", true, "2027-01-01");
  syncSoFiVaults(active, item, [savings, vault]);
  assert.deepEqual(sofiFundSuggestions(active), []);
  active = decide(active, "add", true);
  const [fund] = active.funds;
  assert.equal(active.funds.length, 1);
  assert.equal(fund.accountId, "travel");
  assert.equal(fund.openDate, "2027-01-01");
  active.fundEntries.push({ id: "entry", fundId: fund.id, date: "2027-01-05", amount: 2000, direction: "contribution" });
  syncSoFiVaults(active, item, [savings]);
  assert.deepEqual(sofiFundSuggestions(active), []);
  syncSoFiVaults(active, item, []);
  assert.deepEqual(sofiFundSuggestions(active), []);
  syncSoFiVaults(active, item, [savings]);
  assert.equal(sofiFundSuggestions(active)[0]?.action, "remove");
  const missingAccount = active.accounts.find(account => account.id === "travel")!;
  const missingSince = missingAccount.sofiVaultMissingSince;
  assert.ok(missingSince);
  syncSoFiVaults(active, item, [savings]);
  assert.equal(missingAccount.sofiVaultMissingSince, missingSince);
  assert.equal(active.funds[0].archivedOn, undefined);
  const kept = decide(active, "remove", false);
  syncSoFiVaults(kept, item, [savings]);
  assert.deepEqual(sofiFundSuggestions(kept), []);

  const archived = stateSchema.parse(decide(active, "remove", true));
  assert.ok(archived.funds[0].archivedOn);
  assert.equal(fundHistory(archived, fund.id)[0].amount, 2000);
  assert.ok(archived.accounts.some(account => account.id === "travel"));
  syncSoFiVaults(archived, item, [savings, vault]);
  assert.equal(archived.accounts.find(account => account.id === "travel")?.sofiVaultMissingSince, undefined);
  assert.deepEqual(sofiFundSuggestions(archived).map(suggestion => suggestion.action), ["add"]);
  assert.equal(decide(archived, "remove", true).funds[0].archivedOn, archived.funds[0].archivedOn);
  const restored = decide(archived, "add", true);
  assert.equal(restored.funds[0].id, fund.id);
  assert.equal(restored.funds[0].openDate, "2027-01-01");
  assert.equal(restored.funds[0].archivedOn, undefined);
});

test("renaming a linked SoFi vault updates the same fund and retains its history", () => {
  const state = fixture();
  const item = { id: "sofi", institution: "SoFi" };
  const main = { account_id: "savings", name: "SoFi Savings", type: "depository", subtype: "savings",
    balances: { iso_currency_code: "USD" } };
  const vault = { ...main, account_id: "bucket", name: "Subscriptions", subtype: "cash management" };
  state.accounts.push(
    { id: "savings", name: main.name, type: "cash", plaidItem: item.id, sourceId: main.account_id, connection: "connected" },
    { id: "vault", name: "Investing", type: "cash", plaidItem: item.id, sourceId: vault.account_id, connection: "connected" }
  );
  const fund = { id: "fund", name: "Investing", color: "blue", opening: 0, openDate: "2027-01-01",
    accountId: "vault", monthlyGoal: 12000 };
  state.funds.push(fund);
  state.fundEntries.push({ id: "history", fundId: fund.id, date: "2027-01-05", amount: 2500, direction: "contribution" });
  syncSoFiVaults(state, item, [main, vault]);
  assert.deepEqual(state.funds, [{ ...fund, name: "Subscriptions" }]);
  assert.equal(state.accounts.find(account => account.id === "vault")?.name, "Subscriptions");
  assert.deepEqual(sofiFundSuggestions(state), []);

  let persisted = stateSchema.parse(state);
  persisted.funds[0].name = "My subscriptions";
  syncSoFiVaults(persisted, item, [main, vault]);
  assert.equal(persisted.funds[0].name, "My subscriptions");
  syncSoFiVaults(persisted, item, [main, { ...vault, name: "Monthly subscriptions" }]);
  assert.equal(persisted.funds[0].name, "Monthly subscriptions");
  assert.equal(persisted.funds[0].id, "fund");
  assert.equal(persisted.funds[0].accountId, "vault");
  assert.equal(persisted.funds[0].monthlyGoal, 12000);
  assert.equal(fundHistory(persisted, "fund")[0].amount, 2500);
  assert.deepEqual(sofiFundSuggestions(persisted), []);
});

test("the review queue skips acknowledged transactions and recognizes legacy manual reviews", () => {
  const state = fixture();
  state.transactions = [
    row("categorized", { categoryId: "food" }),
    row("income", { kind: "income", amount: -25000 }),
    row("card-payment", { kind: "transfer", cardPayment: true }),
    row("uncategorized", {}),
    row("already-edited", { manual: true, categoryId: "food" }),
    row("confirmed-transfer", { transferStatus: "confirmed", kind: "transfer" })
  ];
  const unreviewed = state.transactions.filter(inReviewQueue).map(item => item.id);
  assert.deepEqual(unreviewed, ["categorized", "income", "card-payment", "uncategorized"]);
  const reviewed = applyChanges(state, [{ op: "reviewTransactions", ids: unreviewed }]);
  assert.deepEqual(reviewed.transactions.filter(inReviewQueue), []);
  const entered = applyChanges(reviewed, [{ op: "save", collection: "transactions",
    value: row("new-entry", { categoryId: "food", manual: true }) }]);
  assert.deepEqual(entered.transactions.filter(inReviewQueue).map(item => item.id), ["new-entry"]);
});

test("fixed expenses do not generate pace warnings, even above budget", () => {
  assert.equal(pace(12500, 10000, "2027-01", true, "2027-01-10"), undefined);
  assert.equal(pace(12500, 10000, "2027-01", false, "2027-01-10"), "At limit");
});

test("a category ends after its last month while preserving spending and transaction history", () => {
  const state = fixture();
  state.budgets = [{ id: "budget", categoryId: "food", month: "2027-01", amount: 30000, rollover: true }];
  state.rules = [{ id: "rule", merchant: "Market", categoryId: "food" }];
  state.transactions = [
    row("purchase", { categoryId: "food" }),
    row("later-purchase", { categoryId: "food", date: "2027-02-01" }),
    row("refund", { kind: "refund", date: "2027-02-04", amount: -1000, refundFor: "purchase" })
  ];
  const ended = applyChanges(state, [{ op: "save", collection: "categories", value: { ...state.categories[0], lastMonth: "2027-01" } }]);

  assert.deepEqual(ended.transactions, state.transactions);
  assert.equal(monthlyBudget(ended, "2027-01").find(category => category.id === "food")?.budget, 30000);
  const nextBudget = monthlyBudget(ended, "2027-02");
  assert.equal(nextBudget.some(category => category.id === "food"), false);
  assert.equal(nextBudget.find(category => category.id === "")?.spent, 4000);
  assert.equal(monthlySummary(ended, "2027-02").spending, 4000);
  assert.equal(categorize(ended, row("early", { merchant: "Market" })).categoryId, "food");
  assert.equal(categorize(ended, row("late", { date: "2027-02-01", merchant: "Market" }), "Groceries", "HIGH").categoryId, undefined);
  assert.throws(() => applyChanges(ended, [{ op: "save", collection: "transactions",
    value: row("new", { categoryId: "food", date: "2027-02-01" }) }]), /ends before the transaction month/);
  const report = { from: "2027-02-01", to: "2027-02-28", account: "", category: "" };
  assert.match(exportReport(ended, { ...report, report: "Budget vs actual" }), /"Uncategorized",0,40,-40/);
  assert.match(exportReport(ended, { ...report, report: "Transactions" }), /"later-purchase","Checking","expense","Groceries"/);

  const reopened = applyChanges(ended, [{ op: "save", collection: "categories", value: { ...ended.categories[0], lastMonth: undefined } }]);
  assert.equal(monthlyBudget(reopened, "2027-02").find(category => category.id === "food")?.spent, 4000);
});

test("None keeps transactions in history and excludes their budget activity", () => {
  const state = fixture();
  const month = "2027-01";
  state.funds = [{ id: "travel", name: "Travel", color: "blue", opening: 30000, openDate: "2027-01-01" }];
  const purchase = row("excluded purchase", { categoryId: "food" });
  const deposit = row("excluded deposit", { kind: "income", amount: -85000 });
  const contribution = row("excluded savings", { kind: "transfer",
    splits: [{ fundId: "travel", fundDirection: "contribution", amount: 5000 }] });
  state.transactions = [purchase, deposit, contribution, row("included purchase", { categoryId: "food" }),
    row("linked refund", { kind: "refund", amount: -1000, refundFor: purchase.id })];
  state.paystubs = [{ id: "paystub", date: deposit.date, gross: 100000, net: 85000, postTax: 85000,
    traditional: 10000, roth: 0, espp: 0, netIncludesRoth: true, netIncludesEspp: true, estimated: false,
    incomeMode: "deposit", transactionId: deposit.id, payrollSource: { account: "payroll", statement: "statement" } }];
  const saved = applyChanges(state, [purchase, deposit, contribution].map(transaction => ({
    op: "save", collection: "transactions",
    value: { ...transaction, kind: "none", categoryId: undefined, splits: undefined }
  })));
  const updated = applyChanges(saved, [{ op: "categorize", ids: [purchase.id], categoryId: "food" }]);

  assert.deepEqual(updated.transactions.slice(0, 3).map(transaction => [transaction.kind, transaction.amount]),
    [["none", 5000], ["none", -85000], ["none", 5000]]);
  assert.deepEqual(monthlyBudget(updated, month).flatMap(category => category.rows.map(line => line.row.id)), ["included purchase"]);
  assert.deepEqual(fundHistory(updated, "travel"), []);
  const summary = monthlySummary(updated, month);
  assert.equal(summary.income, 0);
  assert.equal(summary.invested, 0);
  assert.equal(summary.funds, 0);
  assert.equal(summary.spending, 5000);
  assert.equal(summary.overflow, -5000);
  const exported = exportReport(updated, { report: "Transactions", from: "2027-01-01", to: "2027-01-31", account: "", category: "" });
  assert.ok(exported.includes('"excluded deposit","Checking","none"'));
});

test("None survives pending-to-posted bank updates and transfer matching", () => {
  const state = fixture();
  const pending = { transaction_id: "pending", account_id: "checking", amount: 50,
    date: "2027-01-05", name: "Payments", pending: true, iso_currency_code: "USD" };
  mergeBankRows(state, "item", [pending], []);
  const original = state.transactions[0];
  const updated = applyChanges(state, [{ op: "save", collection: "transactions", value: { ...original, kind: "none" } }]);
  updated.transactions.push(row("other side", { accountId: "card", kind: "transfer", amount: -5000 }));
  const posted = { ...pending, transaction_id: "posted", pending_transaction_id: "pending",
    pending: false, name: "Credit card payment" };
  mergeBankRows(updated, "item", [posted], [{ transaction_id: "pending" }]);
  matchTransfers(updated);
  assert.equal(updated.transactions.length, 2);
  assert.equal(updated.transactions[0].id, original.id);
  assert.equal(updated.transactions[0].kind, "none");
  assert.equal(updated.transactions[0].cardPayment, true);
  assert.equal(updated.transactions[0].transferId, undefined);
  assert.equal(updated.transactions[0].pending, false);
});

test("confirming a suggested category acknowledges the transaction without replacing its category or notes", () => {
  const state = fixture();
  state.transactions = [
    row("suggestion", { categoryId: "food", note: "Weekly shop", review: true }),
    row("uncategorized", {}),
    row("split", { categoryId: "food", splits: [{ categoryId: "food", amount: 5000 }] })
  ];
  const action = { op: "confirmCategory", id: "suggestion", categoryId: "food" };
  const updated = applyChanges(state, [action]);
  assert.deepEqual(updated.transactions[0], { ...state.transactions[0], manual: true, reviewed: true, review: false });
  assert.deepEqual(updated.transactions.filter(inReviewQueue).map(item => item.id), ["uncategorized", "split"]);
  assert.deepEqual(applyChanges(updated, [action]), updated);
  assert.throws(() => applyChanges(state, [{ ...action, categoryId: "fun" }]), /current category/);
  assert.throws(() => applyChanges(state, [{ ...action, id: "split" }]), /current category/);
});

test("bulk confirmation accepts suggested expense categories and income across pages", () => {
  const state = fixture();
  const categorized = Array.from({ length: 27 }, (_, index) => row("expense-" + index, { categoryId: "food" }));
  const income = row("deposit", { kind: "income", amount: -89000 });
  const transfer = row("transfer", { kind: "transfer", amount: -5000 });
  const uncategorized = row("uncategorized", {});
  state.transactions = [...categorized, income, transfer, uncategorized];
  const transactions = [...categorized.map(item => ({ id: item.id, categoryId: "food" })), { id: income.id }];
  const updated = applyChanges(state, [{ op: "confirmClassifications", transactions }]);
  assert.deepEqual(updated.transactions.filter(inReviewQueue), [transfer, uncategorized]);
  assert.deepEqual(updated.transactions.find(item => item.id === income.id), { ...income, manual: true, reviewed: true, review: false });
  assert.deepEqual(updated.rules, []);
  assert.throws(() => applyChanges(state, [{ op: "confirmClassifications", transactions: [...transactions, { id: transfer.id }] }]), /current category or type/);
  assert.equal(state.transactions.filter(inReviewQueue).length, 30);
});

test("bulk confirmation approves both sides of matched transfers and keeps card payments out of spending", () => {
  const state = fixture();
  state.transactions = [
    row("out", { kind: "transfer", transferId: "in", transferStatus: "suggested" }),
    row("in", { kind: "transfer", amount: -5000, accountId: "card", transferId: "out", transferStatus: "suggested" }),
    row("card-payment", { kind: "transfer", cardPayment: true }),
    row("other-transfer", { kind: "transfer" })
  ];
  const action = { op: "confirmClassifications", transactions: [{ id: "out", transferId: "in" }, { id: "card-payment", cardPayment: true }] };
  const updated = applyChanges(state, [action]);
  assert.deepEqual(updated.transactions.filter(inReviewQueue).map(item => item.id), ["other-transfer"]);
  assert.deepEqual(updated.transactions.slice(0, 2).map(item => [item.transferId, item.transferStatus]), [["in", "confirmed"], ["out", "confirmed"]]);
  assert.deepEqual(updated.transactions[2], { ...state.transactions[2], reviewed: true, review: false });
  assert.equal(monthlySummary(updated, "2027-01").spending, 0);
  assert.deepEqual(applyChanges(updated, [action]), updated);
  assert.throws(() => applyChanges(state, [{ op: "confirmClassifications", transactions: [{ id: "out", transferId: "other-transfer" }] }]), /current match/);
});

test("projected fund contributions fill only the unspent portion of active monthly goals", () => {
  const state = fixture();
  state.funds = [
    { id: "travel", name: "Travel", color: "blue", opening: 0, openDate: "2027-01-01", monthlyGoal: 20000 },
    { id: "car", name: "Car", color: "mint", opening: 0, openDate: "2027-01-01", monthlyGoal: 10000 },
    { id: "flex", name: "Flex", color: "rose", opening: 0, openDate: "2027-01-01" },
    { id: "future", name: "Future", color: "mint", opening: 0, openDate: "2027-02-01", monthlyGoal: 5000 }
  ];
  state.fundEntries = [
    { id: "trip", fundId: "travel", date: "2027-01-07", amount: 7500, direction: "contribution" },
    { id: "car", fundId: "car", date: "2027-01-07", amount: 12000, direction: "contribution" },
    { id: "flex", fundId: "flex", date: "2027-01-07", amount: 4000, direction: "contribution" }
  ];
  const january = monthlySummary(state, "2027-01");
  assert.equal(january.funds, 23500);
  assert.deepEqual(january.fundSavings.map(({ saved, projected }) => [saved, projected]),
    [[7500, 20000], [12000, 12000], [4000, 4000], [0, 0]]);
});

test("renaming a linked account preserves provider fields from the latest sync", () => {
  const state = fixture();
  const stale = { ...state.accounts[0], lastSync: "2026-12-16T12:00:00.000Z", connection: "connected" as const };
  Object.assign(state.accounts[0], { lastSync: "2026-12-16T13:00:00.000Z", connection: "reconnect" });
  const snapshot = { id: "snapshot", accountId: "cash", date: "2026-12-16", observed: "2026-12-16", amount: 10000 };
  state.snapshots.push(snapshot);

  const fromStaleForm = applyChanges(state, [{ op: "save", collection: "accounts", value: { ...stale, name: "Renamed checking" } }]);
  assert.deepEqual(fromStaleForm.accounts[0], { ...state.accounts[0], name: "Renamed checking", institution: undefined, mask: undefined });
  assert.deepEqual(fromStaleForm.snapshots, [snapshot]);

  const next = applyChanges(fromStaleForm, [
    { op: "save", collection: "accounts", value: { id: "cash", name: "Daily checking", type: "cash" } },
    { op: "save", collection: "accounts", value: { ...stale, id: "new", name: "Manual account" } }
  ]);
  assert.equal(next.accounts[0].name, "Daily checking");
  assert.equal(next.accounts[0].plaidItem, "item");
  assert.equal(next.accounts[0].sourceId, "checking");
  assert.equal(next.accounts[0].lastSync, "2026-12-16T13:00:00.000Z");
  assert.equal(next.accounts[0].connection, "reconnect");
  assert.equal(next.accounts.at(-1)?.plaidItem, undefined);
});

test("card payments are excluded and their purchase remains in the category", () => {
  const state = fixture();
  state.transactions = [
    row("Purchase", { accountId: "card", categoryId: "food" }),
    row("Payment from checking", { cardPayment: true, kind: "transfer" }),
    row("Payment thank you", { accountId: "card", amount: -5000, cardPayment: true, kind: "transfer" })
  ];
  matchTransfers(state);
  assert.equal(state.transactions[1].transferId, state.transactions[2].id);
  assert.equal(monthlySummary(state, "2027-01").spending, 5000);
  resolveTransfer(state, state.transactions[1].id, false);
  assert.equal(monthlySummary(state, "2027-01").spending, 5000);
});

test("either side of a matched savings transfer records one fund contribution", () => {
  const state = fixture();
  state.accounts.push({ id: "savings", name: "Savings", type: "cash", plaidItem: "item", sourceId: "savings" });
  state.funds = [{ id: "travel", name: "Travel", color: "blue", opening: 30000, openDate: "2027-01-01" }];
  const outgoing = { transaction_id: "sent", account_id: "checking", date: "2027-01-05", name: "Transfer to savings",
    amount: 50, iso_currency_code: "USD", pending: false };
  const incoming = { ...outgoing, transaction_id: "received", account_id: "savings", name: "Transfer from checking", amount: -50 };
  mergeBankRows(state, "item", [outgoing, incoming], []);
  matchTransfers(state);
  const [sent, received] = state.transactions;
  assert.equal(sent.transferId, received.id);

  let saved = applyChanges(state, [
    { op: "fundTransfer", id: received.id, fundId: "travel" },
    { op: "fundTransfer", id: sent.id, fundId: "travel" }
  ]);
  assert.equal(saved.transactions[0].transferId, received.id);
  assert.equal(saved.transactions[1].transferId, sent.id);
  assert.equal(saved.transactions[1].splits, undefined);
  assert.deepEqual(fundHistory(saved, "travel").map(entry => [entry.transactionId, entry.direction, entry.amount]), [[sent.id, "contribution", 5000]]);
  assert.equal(monthlySummary(saved, "2027-01").funds, 5000);
  assert.equal(monthlySummary(saved, "2027-01").spending, 0);
  assert.equal(fundBalance(saved, "travel", "2027-01-31"), 35000);

  saved = applyChanges(saved, [{ op: "save", collection: "transactions", value: { ...sent, note: "Stale editor save" } }]);
  mergeBankRows(saved, "item", [{ ...outgoing, amount: 55 }], []);
  assert.equal(fundHistory(saved, "travel")[0].amount, 5500);
  const cleared = applyChanges(saved, [{ op: "fundTransfer", id: received.id }]);
  assert.equal(fundHistory(cleared, "travel").length, 0);
  assert.equal(cleared.transactions[0].transferId, received.id);

  resolveTransfer(saved, received.id, false);
  assert.equal(fundHistory(saved, "travel")[0].amount, 5500);
  assert.equal(monthlySummary(saved, "2027-01").spending, 0);
});

test("pending-to-posted reconciliation preserves edits across retries", () => {
  const state = fixture();
  const pending = { transaction_id: "pending", account_id: "checking", amount: 50,
    date: "2027-01-05", name: "Grocer", pending: true, iso_currency_code: "USD" };
  mergeBankRows(state, "item", [pending], []);
  const original = state.transactions[0];
  Object.assign(original, { manual: true, categoryId: "food", note: "Groceries for dinner", review: false,
    splits: [{ categoryId: "food", amount: 2000 }, { categoryId: "fun", amount: 3000 }] });
  state.notes.push({ id: "note", title: "Detail", body: "Receipt checked", date: "2027-01-05", target: "transaction", targetId: original.id });
  const posted = { ...pending, transaction_id: "posted", pending_transaction_id: "pending", pending: false, amount: 55 };
  mergeBankRows(state, "item", [posted], [{ transaction_id: "pending" }]);
  mergeBankRows(state, "item", [posted], [{ transaction_id: "pending" }]);
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].id, original.id);
  assert.equal(state.transactions[0].note, "Groceries for dinner");
  assert.equal(state.transactions[0].categoryId, "food");
  assert.equal(state.transactions[0].pending, false);
  assert.equal(state.notes[0].targetId, original.id);
  assert.deepEqual(categoryLines(state, "2027-01").map(line => line.amount), [2000, 3500]);
});

test("split expenses and linked refunds agree with category and export totals", () => {
  const state = fixture();
  state.funds = [{ id: "travel", name: "Travel", color: "blue", opening: 30000, openDate: "2027-01-01" }];
  state.budgets = [{ id: "budget", categoryId: "food", month: "2027-01", amount: 10000, rollover: true },
    { id: "later", categoryId: "food", month: "2027-03", amount: 20000, rollover: false }];
  state.transactions = [
    row("split", { amount: 10000, splits: [{ categoryId: "food", amount: 6000 },
      { fundId: "travel", fundDirection: "withdrawal", amount: 4000 }] }),
    row("refund", { kind: "refund", amount: -5000, refundFor: "split" })
  ];
  assert.equal(monthlySummary(state, "2027-01").spending, 3000);
  assert.equal(fundBalance(state, "travel", "2027-01-31"), 28000);
  assert.equal(monthlySummary(state, "2027-01").funds, 0);
  const budgets = [1, 2, 3].map(number => monthlyBudget(state, "2027-0" + number).find(item => item.id === "food"));
  assert.deepEqual(budgets.map(budget => budget?.budget), [10000, 17000, 20000]);
  assert.equal(budgets[0]?.rows.reduce((sum, line) => sum + line.amount, 0), budgets[0]?.spent);
  const report = exportReport(state, { report: "Monthly summary", from: "2027-01-01", to: "2027-01-31", account: "", category: "" });
  assert.match(report, /"Spending",30,30/);
  assert.throws(() => applyChanges(state, [{ op: "save", collection: "transactions", value: row("bad", {
    splits: [{ categoryId: "food", amount: 4950 }]
  }) }]), /Expense splits/);
});

test("CSV re-imports stay idempotent and preserve numeric cells", () => {
  const state = fixture();
  const source = "Date,Merchant,Amount,ID\n2027-01-04,Store,20,A\n2027-01-04,Store,20,B";
  assert.equal(importCsv(state, "card", source, false), 2);
  assert.equal(importCsv(state, "card", source, false), 0);
  assert.equal(csv([["=SOMETHING()", "+1", "-a", "@a", "  =a", -12]]), "\"'=SOMETHING()\",\"'+1\",\"'-a\",\"'@a\",\"'  =a\",-12");
});


test("the ledger accepts 2026 activity and budgets for future years", () => {
  const state = fixture();
  const statement = "Date,Merchant,Amount,ID\n12/15/2026,Store,25.00,statement-2026";
  assert.equal(importCsv(state, "cash", statement, false), 1);
  const bank = {
    transaction_id: "history-2026", account_id: "checking", amount: 10, pending: false,
    date: "2026-12-16", name: "Store", iso_currency_code: "USD"
  };
  mergeBankRows(state, "item", [bank], []);
  mergeBankRows(state, "item", [bank], []);
  const saved = applyChanges(state, [
    { op: "save", collection: "budgets", value: { id: "budget-2026", categoryId: "food", month: "2026-12", amount: 20000, rollover: false } },
    { op: "save", collection: "budgets", value: { id: "budget-2030", categoryId: "food", month: "2030-04", amount: 30000, rollover: false } }
  ]);
  assert.equal(monthlySummary(saved, "2026-12").spending, 3500);
  assert.equal(monthlyBudget(saved, "2026-12").find(row => row.id === "food")?.budget, 20000);
  assert.equal(monthlyBudget(saved, "2030-04").find(row => row.id === "food")?.budget, 30000);
});


test("account-backed savings funds use dated balances and preserve recorded contributions", () => {
  const state = fixture();
  const fund = { id: "bucket", name: "Travel", color: "mint", opening: 4000, openDate: "2026-11-01", accountId: "cash" };
  state.snapshots = [
    { id: "cash:1", accountId: "cash", date: "2026-12-03", observed: "2026-12-03", amount: 12000 },
    { id: "cash:2", accountId: "cash", date: "2026-12-10", observed: "2026-12-10", amount: 14000 }
  ];
  state.fundEntries.push({ id: "travel-entry", fundId: fund.id, date: "2026-12-05", amount: 2000, direction: "contribution" });
  const linked = applyChanges(state, [{ op: "save", collection: "funds", value: fund }]);
  assert.equal(fundBalance(linked, fund.id, "2026-12-02"), undefined);
  assert.equal(fundBalance(linked, fund.id, "2026-12-06"), 12000);
  assert.equal(fundBalance(linked, fund.id, "2026-12-10"), 14000);
  assert.equal(monthlySummary(linked, "2026-12").funds, 2000);
  assert.equal(netPoint(linked, "2026-12-10").net, 14000);
  assert.throws(() => applyChanges(linked, [{ op: "save", collection: "funds", value: { ...fund, id: "second" } }]),
    /already linked/);
  assert.throws(() => applyChanges(linked, [{ op: "save", collection: "funds", value: { ...fund, accountId: "card" } }]),
    /cash account/);
  const unlinked = applyChanges(linked, [{ op: "save", collection: "funds", value: { ...fund, accountId: undefined } }]);
  assert.equal(fundBalance(unlinked, fund.id, "2026-12-10"), 6000);
});
