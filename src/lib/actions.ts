import { z } from "zod";
import {
  budgetSchema, dateSchema, emptyState, id, LEGACY_PAYCHECK_ESTIMATE_ID, MAX_PAYCHECK_ESTIMATES, paycheckEstimateRules, paycheckEstimateRuleSchema,
  monthlyPlanSchema, monthOf, paycheckEstimateSchema, planMonthSchema, planScenarioSchema, planScenarios, randomColor, recordSchemas, templateSchema, today,
  type Collection, type State, type Transaction
} from "./model";
import { canConfirmCardPayment, canConfirmClassification, categorize, categoryActiveInMonth, isPaycheckDeposit, markTransferConfirmed, matchedTransfer,
  matchTransfers, normalize, outgoingSavingsTransfer, planCategoryKey, planExpenseTargets, resolveTransfer } from "./finance";
import { reconcilePayroll } from "./payroll";
import { decideSoFiFund } from "./sofi-vaults";

const collection = z.enum(Object.keys(recordSchemas) as [Collection, ...Collection[]]);
const classificationConfirmation = z.object({
  id: z.string().min(1), categoryId: z.string().min(1).optional(), transferId: z.string().min(1).optional(), cardPayment: z.literal(true).optional()
}).refine(target => [target.categoryId, target.transferId, target.cardPayment].filter(Boolean).length <= 1, "Choose a single confirmation type.");
export type ClassificationConfirmation = z.input<typeof classificationConfirmation>;
const changeSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("save"), collection, value: z.unknown() }),
  z.object({ op: z.literal("delete"), collection, id: z.string() }),
  z.object({ op: z.literal("categorize"), ids: z.array(z.string()).min(1).max(500), categoryId: z.string().optional(), rule: z.boolean().optional() }),
  z.object({ op: z.literal("transfer"), id: z.string(), confirm: z.boolean() }),
  z.object({ op: z.literal("fundTransfer"), id: z.string(), fundId: z.string().min(1).optional() }),
  z.object({ op: z.literal("sofiFund"), accountId: z.string().min(1), action: z.enum(["add", "remove"]), approve: z.boolean(),
    startDate: dateSchema.optional() }),
  z.object({ op: z.literal("template"), value: templateSchema.optional() }),
  z.object({ op: z.literal("monthlyPlan"), month: planMonthSchema.optional(), legacyMonth: planMonthSchema.optional(), value: monthlyPlanSchema }),
  z.object({ op: z.literal("savePlanScenario"), value: planScenarioSchema }),
  z.object({ op: z.literal("deletePlanScenario"), id: z.string().min(1).max(150) }),
  z.object({ op: z.literal("applyPlan"), id: z.string().min(1).max(150), month: planMonthSchema, recurring: z.boolean().optional() }),
  z.object({ op: z.literal("reviewTransactions"), ids: z.array(z.string()).min(1).max(500) }),
  z.object({ op: z.literal("confirmCategory"), id: z.string().min(1), categoryId: z.string().min(1) }),
  z.object({ op: z.literal("confirmClassifications"), transactions: z.array(classificationConfirmation).min(1) }),
  z.object({ op: z.literal("paycheckEstimate"), value: paycheckEstimateSchema.optional() }),
  z.object({ op: z.literal("savePaycheckEstimate"), value: paycheckEstimateRuleSchema }),
  z.object({ op: z.literal("deletePaycheckEstimate"), id: z.string().min(1) }),
  z.object({ op: z.literal("review"), month: z.string().regex(/^20[2-9]\d-(0[1-9]|1[0-2])$/), item: z.enum(["balances", "budget"]), checked: z.boolean() })
]);
export type Change = z.input<typeof changeSchema>;

export function applyChanges(current: State, raw: unknown): State {
  const changes = z.array(changeSchema).min(1).max(500).parse(raw);
  const state = structuredClone(current);
  for (const action of changes) {
    if (action.op === "savePlanScenario" || action.op === "deletePlanScenario") {
      const plans = planScenarios(state);
      const planId = action.op === "savePlanScenario" ? action.value.id : action.id;
      const index = plans.findIndex(plan => plan.id === planId);
      if (action.op === "deletePlanScenario") {
        if (index < 0) continue;
        plans.splice(index, 1);
      } else if (index < 0) plans.push(action.value);
      else plans[index] = action.value;
      state.planScenarios = plans;
      state.monthlyPlan = undefined;
      state.monthlyPlans = undefined;
      continue;
    }
    if (action.op === "applyPlan") {
      const plan = planScenarios(state).find(plan => plan.id === action.id);
      if (!plan) throw new Error("Choose a saved plan.");
      const targets = planExpenseTargets(plan);
      if (!targets.size) throw new Error("Enter a planned amount for at least one expense category.");
      for (const [key, target] of targets) {
        let category = state.categories.find(row => planCategoryKey(row.name) === key);
        if (category && !categoryActiveInMonth(category, action.month)) {
          throw new Error(category.name + " ends before the selected month. Remove it from the plan or change its last month in Settings.");
        }
        if (!category) {
          category = { id: id(), name: target.name, color: randomColor(state.categories), icon: "shapes", fixed: false };
          state.categories.push(category);
        }
        const monthOnly = !action.recurring;
        const existing = state.budgets.find(row => row.categoryId === category.id && !!row.monthOnly === monthOnly && row.month === action.month);
        const budget = budgetSchema.parse({ id: existing?.id ?? id(), categoryId: category.id, month: action.month,
          amount: target.amount, rollover: false, monthOnly });
        if (action.recurring) {
          state.budgets = state.budgets.filter(row => row.categoryId !== category.id || row.month < action.month || row === existing);
        }
        if (existing) Object.assign(existing, budget);
        else state.budgets.push(budget);
      }
      continue;
    }
    if (action.op === "sofiFund") {
      decideSoFiFund(state, action.accountId, action.action, action.approve, today(), action.startDate);
      continue;
    }
    if (action.op === "reviewTransactions") {
      const ids = new Set(action.ids);
      for (const row of state.transactions) if (ids.has(row.id) && !row.removed) {
        row.reviewed = true;
        row.review = false;
      }
      continue;
    }
    if (action.op === "confirmCategory" || action.op === "confirmClassifications") {
      const requested: ClassificationConfirmation[] = action.op === "confirmCategory" ? [action] : action.transactions;
      const rows = new Map(state.transactions.map(row => [row.id, row]));
      const categories = new Set(state.categories.map(category => category.id));
      for (const target of requested) {
        const row = rows.get(target.id);
        if (!row) throw new Error("Choose the transactions again to check their current category or type.");
        if (target.transferId) {
          const partner = matchedTransfer(row, rows.get(target.transferId));
          if (!partner) throw new Error("Choose the transfer again to check its current match.");
          markTransferConfirmed(row);
          markTransferConfirmed(partner);
          continue;
        }
        if (target.cardPayment) {
          if (!canConfirmCardPayment(row)) throw new Error("Choose the card payment again to check its current match.");
          Object.assign(row, { reviewed: true, review: false });
          continue;
        }
        const matches = target.categoryId === undefined ? row.kind === "income" :
          row.kind === "expense" && row.categoryId === target.categoryId && categories.has(target.categoryId);
        if (!matches || !canConfirmClassification(row)) {
          throw new Error("Choose the transactions again to check their current category or type.");
        }
        Object.assign(row, { manual: true, reviewed: true, review: false });
      }
      continue;
    }
    if (action.op === "monthlyPlan") {
      const month = action.month ?? monthOf(today());
      const plans = state.monthlyPlans ?? {};
      if (state.monthlyPlan) {
        plans[action.legacyMonth ?? month] ??= state.monthlyPlan;
        state.monthlyPlan = undefined;
      }
      plans[month] = action.value;
      state.monthlyPlans = plans;
      continue;
    }
    if (action.op === "template") {
      state.template = action.value;
      continue;
    }
    if (action.op === "paycheckEstimate") {
      if (state.paycheckEstimates) {
        state.paycheckEstimates = state.paycheckEstimates.filter(rule => rule.id !== LEGACY_PAYCHECK_ESTIMATE_ID);
        if (action.value) state.paycheckEstimates.push({ ...action.value, id: LEGACY_PAYCHECK_ESTIMATE_ID });
      } else state.paycheckEstimate = action.value;
      continue;
    }
    if (action.op === "savePaycheckEstimate" || action.op === "deletePaycheckEstimate") {
      const id = action.op === "savePaycheckEstimate" ? action.value.id : action.id;
      state.paycheckEstimates = paycheckEstimateRules(state).filter(rule => rule.id !== id);
      if (action.op === "savePaycheckEstimate") state.paycheckEstimates.push(action.value);
      state.paycheckEstimate = undefined;
      continue;
    }
    if (action.op === "review") {
      dateSchema.parse(action.month + "-01");
      const review = state.reviews.find(record => record.id === action.month);
      if (review) review[action.item] = action.checked;
      else state.reviews.push({ id: action.month, balances: false, budget: false, [action.item]: action.checked });
      continue;
    }
    if (action.op === "transfer") {
      resolveTransfer(state, action.id, action.confirm);
      continue;
    }
    if (action.op === "fundTransfer") {
      const outgoing = outgoingSavingsTransfer(state, state.transactions.find(row => row.id === action.id));
      if (!outgoing) throw new Error("Select an outgoing savings transfer or its matched deposit.");
      outgoing.splits = action.fundId ? [{ fundId: action.fundId, fundDirection: "contribution", amount: outgoing.amount }] : undefined;
      continue;
    }
    if (action.op === "categorize") {
      const category = state.categories.find(row => row.id === action.categoryId);
      for (const row of state.transactions.filter(row => action.ids.includes(row.id))) {
        if (row.kind === "none" || row.cardPayment || row.transferId || row.amount < 0 || (row.kind === "transfer" && row.splits?.length)) continue;
        if (category && !categoryActiveInMonth(category, monthOf(row.date))) continue;
        Object.assign(row, { kind: "expense", splits: undefined, allocation: undefined, review: !action.categoryId, reviewed: !!action.categoryId,
          categoryId: action.categoryId, manual: true });
        if (action.rule && action.categoryId) {
          const key = normalize(row.merchant);
          state.rules = state.rules.filter(rule => normalize(rule.merchant) !== key);
          state.rules.push({ id: globalThis.crypto.randomUUID(), merchant: row.merchant, categoryId: action.categoryId });
        }
      }
      continue;
    }
    const list = state[action.collection] as Array<{ id: string }>;
    if (action.op === "delete") {
      const index = list.findIndex(record => record.id === action.id);
      if (action.collection === "paystubs" && state.paystubs[index]?.payrollSource) throw new Error("Use the payroll connection to manage imported paychecks.");
      if (index < 0) continue;
      if (action.collection === "categories") {
        const categoryId = action.id;
        const transactions = state.transactions.filter(row => row.categoryId === categoryId || row.splits?.some(part => part.categoryId === categoryId));
        if (transactions.length) {
          const examples = transactions.slice(0, 2).map(row => row.merchant + (row.removed ? " (removed)" : "")).join(", ");
          const label = transactions.length === 1 ? "transaction" : "transactions";
          throw new Error(`This category is used in ${transactions.length} ${label}, including ${examples}. Reassign it there or set a last month for the category.`);
        }
        state.budgets = state.budgets.filter(row => row.categoryId !== categoryId);
        state.rules = state.rules.filter(row => row.categoryId !== categoryId);
        for (const note of state.notes) {
          if (note.target === "category" && note.targetId === categoryId) {
            delete note.target;
            delete note.targetId;
          }
        }
      }
      list.splice(index, 1);
      continue;
    }
    let item = recordSchemas[action.collection].parse(action.value);
    const index = list.findIndex(record => record.id === item.id);
    if (action.collection === "transactions") {
      const patch = item as Transaction;
      const previous = state.transactions[index];
      const month = monthOf(patch.date);
      const priorCategories = previous && monthOf(previous.date) === month
        ? [previous.categoryId, ...(previous.splits ?? []).map(part => part.categoryId)] : [];
      const nextCategories = [patch.categoryId, ...(patch.splits ?? []).map(part => part.categoryId)];
      const expired = state.categories.find(category => nextCategories.includes(category.id) &&
        !priorCategories.includes(category.id) && !categoryActiveInMonth(category, month));
      if (expired) throw new Error(expired.name + " ends before the transaction month.");
      if (!previous) patch.reviewed ??= false;
      if (previous?.source) {
        for (const field of ["accountId", "date", "amount", "source", "sourceId", "pending", "removed", "cardPayment"] as const) {
          if (patch[field] !== previous[field]) throw new Error("Imported transaction details are read-only.");
        }
        if (patch.investmentContribution?.type !== previous.investmentContribution?.type ||
          patch.investmentContribution?.taxYear !== previous.investmentContribution?.taxYear) {
          throw new Error("Imported transaction details are read-only.");
        }
      } else if (patch.source || patch.sourceId || patch.investmentContribution) throw new Error("Use the import feature to add sourced transactions.");
      if (patch.cardPayment && patch.kind !== "transfer" && patch.kind !== "none") {
        throw new Error("Choose Transfer or None for a card payment.");
      }
      if (patch.kind === "transfer") {
        const contribution = previous?.kind === "transfer" ? previous.splits?.[0] : undefined;
        patch.splits = contribution && patch.amount > 0 && !patch.cardPayment
          ? [{ ...contribution, amount: patch.amount }] : undefined;
      }
      if (previous?.transferId && (patch.kind !== previous.kind || patch.transferId !== previous.transferId)) {
        throw new Error("Undo the transfer match before changing its type.");
      }
    }
    if (action.collection === "budgets") {
      const budget = item as State["budgets"][number];
      const category = state.categories.find(row => row.id === budget.categoryId);
      if (category && !categoryActiveInMonth(category, budget.month)) {
        throw new Error(category.name + " ends before the selected month.");
      }
    }
    if (action.collection === "paystubs") {
      const patch = item as State["paystubs"][number];
      const previous = state.paystubs[index];
      if (patch.transactionId && patch.transactionId !== previous?.transactionId &&
        state.transactions.some(row => row.id === patch.transactionId && row.kind === "none")) {
        throw new Error("Select an income deposit for the paystub.");
      }
      if (previous?.payrollSource) item = { ...previous, transactionId: patch.transactionId, skipDepositMatch: patch.skipDepositMatch };
      else if (patch.payrollSource || patch.payrollLines) throw new Error("Use the payroll connection to import sourced paychecks.");
    }
    if (action.collection === "accounts") {
      const patch = item as State["accounts"][number];
      const previous = state.accounts[index];
      item = { ...previous, id: patch.id, name: patch.name, type: patch.type, institution: patch.institution, mask: patch.mask };
    }
    if (index < 0) list.push(item);
    else list[index] = item;
  }
  if (changes.every(action => action.op === "monthlyPlan" || action.op === "savePlanScenario" || action.op === "deletePlanScenario" || action.op === "applyPlan" ||
    action.op === "reviewTransactions" || action.op === "confirmCategory" || action.op === "confirmClassifications" || action.op === "sofiFund")) return state;
  state.transactions = state.transactions.map(row => !row.categoryId && !row.manual ? categorize(state, row, row.suggestion) : row);
  validateRelations(state);
  reconcilePayroll(state);
  matchTransfers(state);
  return state;
}

export function validateRelations(state: State) {
  function requireId(records: { id: string }[], id: string | undefined, label: string) {
    if (id && !records.some(record => record.id === id)) throw new Error(label + " is still referenced or does not exist.");
  }
  const unique = (keys: string[], message: string) => {
    if (new Set(keys).size !== keys.length) throw new Error(message);
  };
  unique(state.budgets.map(row => row.categoryId + ":" + row.month + ":" + !!row.monthOnly), "A budget already exists for this category, month and schedule.");
  unique(state.snapshots.map(row => row.accountId + ":" + row.date), "An account already has a balance for this date.");
  unique(state.limits.map(row => String(row.year)), "A limit already exists for this year.");
  unique(state.rules.map(row => normalize(row.merchant)), "A rule already exists for this merchant.");
  const estimates = paycheckEstimateRules(state);
  if (estimates.length > MAX_PAYCHECK_ESTIMATES) throw new Error("You can save up to " + MAX_PAYCHECK_ESTIMATES + " paycheck estimates.");
  unique(estimates.map(rule => rule.id), "A paycheck estimate with this ID already exists.");
  unique(estimates.map(rule => JSON.stringify([normalize(rule.merchant), rule.accountId])), "A paycheck estimate already uses that description and account.");
  for (const rule of estimates) requireId(state.accounts, rule.accountId, "Paycheck estimate account");
  unique(state.paystubs.flatMap(row => row.transactionId ? [row.transactionId] : []), "A paystub is already linked to this deposit.");
  unique(state.paystubs.flatMap(row => row.documentFingerprint ? [row.documentFingerprint] : []), "A paystub from this PDF already exists. Open it from Income to make changes.");
  for (const row of state.transactions) {
    requireId(state.accounts, row.accountId, "Account");
    requireId(state.categories, row.categoryId, "Category");
    requireId(state.transactions, row.transferId, "Transfer");
    if (row.refundFor) {
      const purchase = state.transactions.find(item => item.id === row.refundFor && !item.removed);
      if (row.kind !== "refund" || row.id === row.refundFor || !purchase || (purchase.kind !== "expense" && purchase.kind !== "none") || purchase.amount <= 0) {
        throw new Error("Select an existing purchase for the refund.");
      }
    }
    for (const part of row.splits || []) {
      requireId(state.categories, part.categoryId, "Split category");
      requireId(state.funds, part.fundId, "Split fund");
    }
  }
  for (const row of state.snapshots) requireId(state.accounts, row.accountId, "Balance account");
  for (const row of [...state.budgets, ...state.rules]) requireId(state.categories, row.categoryId, "Category");
  const linkedFundAccounts = state.funds.flatMap(fund => fund.accountId ? [fund.accountId] : []);
  unique(linkedFundAccounts, "Fund balance source is already linked to another savings fund.");
  for (const accountId of linkedFundAccounts) {
    if (!state.accounts.some(account => account.id === accountId && account.type === "cash")) {
      throw new Error("Fund balance source must be a cash account. Unlink the fund before deleting the account or changing its type.");
    }
  }
  for (const row of state.fundEntries) requireId(state.funds, row.fundId, "Fund");
  for (const row of state.paystubs) {
    const deposit = state.transactions.find(item => item.id === row.transactionId);
    if (row.transactionId && (!deposit || (!isPaycheckDeposit(deposit) && !(deposit.kind === "none" && deposit.amount < 0 && !deposit.removed)))) throw new Error("Select an income deposit for the paystub.");
  }
  for (const row of state.notes) {
    if (row.target === "month") dateSchema.parse(row.targetId + "-01");
    else if (row.target) requireId(state[({ transaction: "transactions", account: "accounts", category: "categories", fund: "funds" } as const)[row.target]], row.targetId, "Note attachment");
  }
}

export const resetState = emptyState;
