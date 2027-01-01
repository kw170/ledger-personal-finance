import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChanges } from "../src/lib/actions";
import { monthlyBudget, planSummary } from "../src/lib/finance";
import { demoState } from "../src/lib/demo";
import { monthlyPlanSchema, planScenarios, stateSchema, type MonthlyPlan } from "../src/lib/model";

test("category plans are saved by month without changing the tracked budget", () => {
  const ledger = demoState();
  const plan: MonthlyPlan = {
    entries: [
      { id: "job", kind: "income", label: "Job", amount: 320000 },
      { id: "side", kind: "income", label: "Side job", amount: 40000 },
      { id: "rent", kind: "expenses", label: "Rent", amount: 210000 },
      { id: "invest", kind: "investments", amount: 20000 },
      { id: "trip", kind: "savings", label: "Travel", amount: 30000 }
    ]
  };
  assert.equal(stateSchema.parse(ledger).monthlyPlans, undefined);
  const saved = stateSchema.parse(applyChanges(ledger, [{ op: "monthlyPlan", month: "2027-01", value: plan }]));
  const { monthlyPlans, ...savedLedger } = saved;
  assert.deepEqual(savedLedger, stateSchema.parse(ledger));
  assert.deepEqual(monthlyPlans, { "2027-01": plan });
  assert.deepEqual(planSummary(plan.entries), {
    income: 360000, expenses: 210000, investments: 20000, savings: 30000, assigned: 260000, available: 100000
  });
  const deductions = plan.entries.filter(entry => entry.kind !== "income");
  assert.equal(planSummary(deductions).available, -260000);
  assert.throws(() => monthlyPlanSchema.parse({ ...plan, entries: [{ ...plan.entries[0], amount: -1 }] }));
});

test("saving another month preserves the plan from before month selection", () => {
  const legacy = { entries: [{ id: "rent", kind: "expenses", label: "Rent", amount: 120000 }], purchase: { amount: 5000, frequency: "once" } };
  const ledger = stateSchema.parse({ ...demoState(), monthlyPlan: legacy });
  const nextMonth: MonthlyPlan = { entries: [{ id: "rent", kind: "expenses", label: "Rent", amount: 125000 }] };
  const saved = applyChanges(ledger, [{ op: "monthlyPlan", month: "2027-02", legacyMonth: "2027-01", value: nextMonth }]);
  assert.deepEqual(saved.monthlyPlans, { "2027-01": { entries: legacy.entries }, "2027-02": nextMonth });
  assert.equal(saved.monthlyPlan, undefined);
  const updated = applyChanges(saved, [{ op: "monthlyPlan", month: "2027-02", value: { entries: [] } }]);
  assert.deepEqual(updated.monthlyPlans, { "2027-01": { entries: legacy.entries }, "2027-02": { entries: [] } });
});

test("saving a named scenario keeps earlier plans available without sharing amounts", () => {
  const rent = { id: "rent", kind: "expenses" as const, label: "Rent", amount: 120000 };
  const initial = { ...demoState(), monthlyPlans: { "2027-01": { entries: [rent] } } };
  const saved = applyChanges(initial, [{ op: "savePlanScenario", value: { id: "second", name: "Apartment", entries: [{ ...rent, amount: 140000 }] } }]);
  assert.deepEqual(planScenarios(stateSchema.parse(saved)).map(plan => [plan.name, plan.entries[0].amount]),
    [["January 2027", 120000], ["Apartment", 140000]]);
  assert.deepEqual(saved.transactions, initial.transactions);
});

test("a saved plan sets only expense targets for one month and can be reapplied", () => {
  const initial = demoState();
  const plan = { id: "apartment", name: "Apartment", entries: [
    { id: "a", kind: "expenses" as const, label: "Rent", amount: 160000 },
    { id: "b", kind: "expenses" as const, label: "rent", amount: 10000 },
    { id: "c", kind: "expenses" as const, label: "Internet", amount: 6000 },
    { id: "d", kind: "expenses" as const, label: "Groceries", amount: 0, amountEntered: true },
    { id: "e", kind: "expenses" as const, label: "Restaurants", amount: 0 },
    { id: "f", kind: "savings" as const, label: "Travel", amount: 10000 }
  ] };
  const withPlan = applyChanges(initial, [{ op: "savePlanScenario", value: plan }]);
  const change = { op: "applyPlan", id: plan.id, month: "2027-01" };
  const applied = applyChanges(withPlan, [change]);
  const byCategory = (month: string, name: string) => monthlyBudget(applied, month).find(row => row.name === name)?.budget;
  assert.equal(byCategory("2027-01", "Rent"), 170000);
  assert.equal(byCategory("2027-02", "Rent"), 145000);
  assert.equal(byCategory("2027-01", "Groceries"), 0);
  assert.equal(byCategory("2027-02", "Groceries"), 40000);
  assert.equal(byCategory("2027-01", "Restaurants"), 25000);
  assert.equal(byCategory("2027-01", "Internet"), 6000);
  assert.equal(byCategory("2027-02", "Internet"), 0);
  assert.deepEqual(applied.transactions, initial.transactions);
  assert.deepEqual(applied.fundEntries, initial.fundEntries);
  assert.deepEqual(applyChanges(applied, [change]), applied);
});

test("saving and applying a draft sets recurring targets starting in the selected month", () => {
  const initial = demoState();
  initial.budgets.push(
    { id: "rent-override", categoryId: "housing", month: "2027-02", amount: 85000, rollover: false, monthOnly: true },
    { id: "future-rent", categoryId: "housing", month: "2027-04", amount: 155000, rollover: true }
  );
  const draft = { id: "new-plan", name: "New plan", entries: [
    { id: "rent", kind: "expenses" as const, label: "Rent", amount: 160000 },
    { id: "groceries", kind: "expenses" as const, label: "Groceries", amount: 0, amountEntered: true }
  ] };
  const changes = [
    { op: "savePlanScenario", value: draft },
    { op: "applyPlan", id: draft.id, month: "2027-02", recurring: true }
  ];
  const applied = applyChanges(initial, changes);
  assert.deepEqual(planScenarios(applied), [draft]);
  const byCategory = (month: string, name: string) => monthlyBudget(applied, month).find(row => row.name === name)?.budget;
  assert.equal(byCategory("2027-01", "Rent"), 145000);
  assert.equal(byCategory("2027-02", "Rent"), 160000);
  assert.equal(byCategory("2027-04", "Rent"), 160000);
  assert.equal(byCategory("2028-01", "Rent"), 160000);
  assert.equal(byCategory("2027-02", "Groceries"), 0);
  assert.equal(byCategory("2027-04", "Restaurants"), 25000);
  assert.deepEqual(applyChanges(applied, changes), applied);
});

test("deleting a saved or legacy plan keeps its applied budgets and other plans", () => {
  const plan = { id: "saved", name: "Saved", entries: [{ id: "rent", kind: "expenses" as const, label: "Rent", amount: 160000 }] };
  const initial = { ...demoState(), planScenarios: [plan], monthlyPlans: { "2027-01": { entries: plan.entries } } };
  const applied = applyChanges(initial, [{ op: "applyPlan", id: plan.id, month: "2027-02", recurring: true }]);
  const deleted = applyChanges(applied, [{ op: "deletePlanScenario", id: plan.id }]);
  assert.deepEqual(planScenarios(deleted).map(row => row.id), ["plan-2027-01"]);
  assert.deepEqual(deleted.budgets, applied.budgets);
  assert.deepEqual(applyChanges(deleted, [{ op: "deletePlanScenario", id: plan.id }]), deleted);
  const removedLegacy = applyChanges(initial, [{ op: "deletePlanScenario", id: "plan-2027-01" }]);
  assert.deepEqual(planScenarios(removedLegacy), [plan]);
  assert.equal(removedLegacy.monthlyPlans, undefined);
});

test("a category with a future first budget only appears in earlier months with activity", () => {
  const initial = demoState();
  const plan = { id: "insurance-plan", name: "Insurance", entries: [
    { id: "insurance", kind: "expenses" as const, label: "Insurance", amount: 10000 }
  ] };
  const applied = applyChanges(initial, [
    { op: "savePlanScenario", value: plan },
    { op: "applyPlan", id: plan.id, month: "2027-01", recurring: true }
  ]);
  const insurance = applied.categories.find(row => row.name === "Insurance")!;
  const rowFor = (month: string) => monthlyBudget(applied, month).find(row => row.id === insurance.id);
  assert.equal(rowFor("2026-12"), undefined);
  assert.equal(rowFor("2027-01")?.budget, 10000);
  assert.equal(rowFor("2027-02")?.budget, 10000);
  applied.transactions.push({ id: "insurance-payment", accountId: "checking", date: "2026-12-20",
    merchant: "Insurance provider", kind: "expense", categoryId: insurance.id, amount: 5000 });
  assert.equal(rowFor("2026-12")?.spent, 5000);
  assert.equal(rowFor("2026-12")?.budget, 0);
});

test("deleting an unused category clears its budgets even when they came from a saved plan", () => {
  const plan = { id: "saved", name: "Saved", entries: [{ id: "internet", kind: "expenses" as const, label: "Internet", amount: 6000 }] };
  const initial = { ...demoState(), planScenarios: [plan] };
  const applied = applyChanges(initial, [
    { op: "applyPlan", id: plan.id, month: "2027-01", recurring: true },
    { op: "applyPlan", id: plan.id, month: "2027-02" }
  ]);
  const categoryId = applied.categories.find(row => row.name === "Internet")!.id;
  const rule = { id: "internet-rule", merchant: "Internet provider", categoryId };
  const note = { id: "internet-note", title: "Internet", body: "Check offers", date: "2027-01-01" };
  applied.rules.push(rule);
  applied.notes.push({ ...note, target: "category", targetId: categoryId });
  assert.equal(applied.budgets.filter(row => row.categoryId === categoryId).length, 2);

  const change = { op: "delete", collection: "categories", id: categoryId };
  const deleted = applyChanges(applied, [change]);
  assert.deepEqual(deleted.categories, initial.categories);
  assert.deepEqual(deleted.budgets, initial.budgets);
  assert.deepEqual(deleted.transactions, applied.transactions);
  assert.deepEqual(deleted.rules, initial.rules);
  assert.deepEqual(deleted.notes, [...initial.notes, note]);
  assert.deepEqual(planScenarios(deleted), [plan]);
  assert.deepEqual(applyChanges(deleted, [change]), deleted);
});

test("a category referenced by a transaction or split cannot be deleted", () => {
  const initial = demoState();
  const transaction = initial.transactions.find(row => row.kind === "expense" && row.categoryId)!;
  const categoryId = transaction.categoryId!;
  const change = { op: "delete", collection: "categories", id: categoryId };
  const split = { ...transaction, categoryId: undefined, splits: [{ categoryId, amount: transaction.amount }] };

  for (const row of [transaction, split, { ...split, removed: true }]) {
    assert.throws(() => applyChanges({ ...initial, transactions: [row] }, [change]),
      { message: `This category is used in 1 transaction, including ${row.merchant}${"removed" in row && row.removed ? " (removed)" : ""}. Reassign it there or set a last month for the category.` });
  }
});
