import { estimatePaycheckWithholding, hasPayrollLabel, payrollDeposit, payrollMayOverlap, recordedPaycheckTaxes } from "./payroll";
import { needsIraTaxYear, recordedRetirementTransaction, retirementContributionTotals } from "./retirement";
import { addMonths, baseContributionLimit, daysInMonth, DEFAULT_OVERTIME_MULTIPLIER, monthOf, paycheckEstimateRules, REGULAR_HOURS_LIMIT, today,
  type Account, type Category, type MonthlyPlan, type PaycheckEstimateRule, type Paystub, type State, type Transaction } from "./model";

export const normalize = (text: string) => text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const total = <T,>(rows: T[], amount: (row: T) => number) => rows.reduce((sum, row) => sum + amount(row), 0);
export const active = (state: State) => state.transactions.filter(row => !row.removed);
export const categoryActiveInMonth = (category: Category, month: string) => !category.lastMonth || month <= category.lastMonth;

export function planSummary(entries: MonthlyPlan["entries"]) {
  const totals = { income: 0, expenses: 0, investments: 0, savings: 0 };
  for (const entry of entries) totals[entry.kind] += entry.amount;
  const assigned = totals.expenses + totals.investments + totals.savings;
  return { ...totals, assigned, available: totals.income - assigned };
}

export const planCategoryKey = (name: string) => name.trim().normalize("NFKC").toLowerCase();
export function planExpenseTargets(plan: MonthlyPlan) {
  const targets = new Map<string, { name: string; amount: number }>();
  for (const entry of plan.entries) {
    const name = entry.label?.trim();
    if (entry.kind !== "expenses" || !name || (!entry.amount && !entry.amountEntered)) continue;
    const key = planCategoryKey(name);
    const target = targets.get(key);
    if (target) target.amount += entry.amount;
    else targets.set(key, { name, amount: entry.amount });
  }
  return targets;
}

export function reviewNeeded(row: Transaction) {
  if (row.removed || row.kind === "none" || row.cardPayment && !row.transferId) return false;
  return row.transferStatus === "suggested" || Boolean(row.review) ||
    needsIraTaxYear(row) || (!row.manual && row.investmentContribution?.type === "review") ||
    (row.kind === "expense" && !row.categoryId && !row.splits?.length);
}
export function inReviewQueue(row: Transaction) {
  if (row.removed || row.kind === "none") return false;
  if (row.reviewed !== undefined) return !row.reviewed;
  return row.transferStatus !== "confirmed" && !(row.manual && !reviewNeeded(row));
}
export function canConfirmClassification(row: Transaction) {
  if (row.removed || row.splits?.length || row.cardPayment || row.transferId) return false;
  return row.kind === "income" ? row.amount < 0 : row.kind === "expense" && row.amount > 0 && !!row.categoryId;
}
export function matchedTransfer(row: Transaction, partner?: Transaction) {
  return !row.removed && partner && !partner.removed && row.id !== partner.id && row.transferId === partner.id &&
    partner.transferId === row.id && (row.kind === "transfer" || row.kind === "allocation") &&
    (partner.kind === "transfer" || partner.kind === "allocation") ? partner : undefined;
}
export function canConfirmCardPayment(row: Transaction) {
  return !row.removed && row.kind === "transfer" && !!row.cardPayment && !row.transferId;
}

const aggregatorMap: Record<string, string[]> = {
  FOOD_AND_DRINK_GROCERIES: ["groceries"], FOOD_AND_DRINK: ["restaurants", "dining"],
  TRANSPORTATION_GAS: ["gas", "fuel"], RENT_AND_UTILITIES_RENT: ["rent"], RENT_AND_UTILITIES: ["utilities"],
  MEDICAL: ["health hygiene", "health"], ENTERTAINMENT: ["fun", "entertainment"],
  GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES: ["clothes shoes", "shopping"]
};
export function categorize(state: State, row: Transaction, suggestion?: string, confidence?: string) {
  if (row.manual || row.kind !== "expense" || row.splits?.length) return row;
  const categories = state.categories.filter(category => categoryActiveInMonth(category, monthOf(row.date)));
  const rule = state.rules.find(rule => normalize(rule.merchant) === normalize(row.merchant));
  if (rule && categories.some(category => category.id === rule.categoryId)) return { ...row, categoryId: rule.categoryId, review: false };
  const candidates = [
    normalize(suggestion || ""),
    ...(Object.entries(aggregatorMap).find(([prefix]) => suggestion?.startsWith(prefix))?.[1] || [])
  ];
  const category = categories.find(category => candidates.includes(normalize(category.name)));
  return { ...row, categoryId: category?.id, review: !category || !["HIGH", "VERY_HIGH"].includes(confidence || "") };
}
export function matchTransfers(state: State) {
  const payrollIds = new Set(state.paystubs.map(stub => stub.transactionId));
  const rows = active(state).filter(row => row.kind !== "none" && !row.pending && !row.splits?.length && !row.transferStatus && !row.refundFor &&
    !payrollIds.has(row.id) && !(payrollDeposit(row) && hasPayrollLabel(row)) && !paycheckEstimate(state, row) &&
    (!row.investmentContribution || ["rothIRA", "review"].includes(row.investmentContribution.type)) &&
    (row.cardPayment || (!row.manual && (row.kind === "expense" || row.kind === "transfer" || row.kind === "income"))));
  function candidates(row: Transaction) {
    return rows.filter(other => row.accountId !== other.accountId && row.amount === -other.amount &&
      Math.abs(Date.parse(row.date) - Date.parse(other.date)) <= 3 * 86400000);
  }
  const claimed = new Set<string>();
  for (const row of rows) {
    if (claimed.has(row.id)) continue;
    const matches = candidates(row);
    if (matches.length !== 1 || candidates(matches[0]).length !== 1 || claimed.has(matches[0].id)) continue;
    const partner = matches[0];
    const destination = [row, partner].find(item => item.amount < 0)!;
    const account = state.accounts.find(item => item.id === destination.accountId);
    const allocation = account?.type === "investment" || account?.type === "retirement"
      ? (/roth\b.*\bira/i.test(account.name) ? "rothIRA" : "brokerage") : undefined;
    for (const [item, other] of [[row, partner], [partner, row]]) {
      const isAllocation = !!allocation && item.amount > 0 && !row.cardPayment && !partner.cardPayment;
      Object.assign(item, {
        kind: isAllocation ? "allocation" : "transfer", transferId: other.id,
        transferStatus: "suggested", allocation: isAllocation ? allocation : undefined, review: false
      });
      claimed.add(item.id);
    }
  }
}
export function outgoingSavingsTransfer(state: State, row: Transaction | undefined) {
  if (!row || row.removed || row.kind !== "transfer" || row.cardPayment) return undefined;
  const outgoing = row.amount > 0 ? row : state.transactions.find(item => item.id === row.transferId);
  return outgoing?.kind === "transfer" && outgoing.amount > 0 && !outgoing.removed &&
    !outgoing.cardPayment && outgoing.source !== "investment" ? outgoing : undefined;
}
export function markTransferConfirmed(row: Transaction) {
  row.transferStatus = "confirmed";
  row.reviewed = true;
  row.review = false;
}
export function resolveTransfer(state: State, rowId: string, confirm: boolean) {
  const row = state.transactions.find(item => item.id === rowId);
  if (!row?.transferId) throw new Error("This transfer has no matched transaction.");
  for (const item of state.transactions.filter(item => item.id === row.id || item.id === row.transferId)) {
    if (confirm) { markTransferConfirmed(item); continue; }
    item.transferStatus = "dismissed";
    item.reviewed = false;
    item.transferId = undefined;
    item.allocation = undefined;
    item.kind = item.cardPayment || (item.source === "investment" && !item.esppSale) ? "transfer" : item.amount > 0 ? "expense" : "income";
    item.review = item.kind === "expense" && !item.categoryId && !item.splits?.length;
  }
}

export type CategoryLine = { row: Transaction; categoryId?: string; amount: number };
function expenseParts(row: Transaction) {
  if (row.splits?.length) return row.splits.map(part => ({ categoryId: part.categoryId, amount: part.amount }));
  return [{ categoryId: row.categoryId, amount: row.amount }];
}
export function categoryLines(state: State, month: string): CategoryLine[] {
  const rows = active(state);
  const purchases = new Map(rows.filter(row => row.kind === "expense" && row.amount > 0).map(row => [row.id, row]));
  const lines: CategoryLine[] = [];
  for (const row of rows.filter(row => monthOf(row.date) === month)) {
    if (row.kind === "expense" && !row.cardPayment) {
      lines.push(...expenseParts(row).filter(part => part.categoryId || !row.splits?.length).map(part => ({ row, ...part })));
    }
    if (row.kind === "refund" && row.refundFor) {
      const original = purchases.get(row.refundFor);
      if (!original) continue;
      let running = 0;
      for (const part of expenseParts(original)) {
        const share = Math.round(row.amount * (running + part.amount) / original.amount) -
          Math.round(row.amount * running / original.amount);
        running += part.amount;
        if (share && (part.categoryId || !original.splits?.length)) lines.push({ row, categoryId: part.categoryId, amount: share });
      }
    }
  }
  return lines;
}
export function budgetCategoryLines(state: State, month: string) {
  const retired = new Set(state.categories.filter(category => !categoryActiveInMonth(category, month)).map(category => category.id));
  return categoryLines(state, month).map(line => line.categoryId && retired.has(line.categoryId) ? { ...line, categoryId: undefined } : line);
}
export function monthlyBudget(state: State, month: string) {
  const lines = budgetCategoryLines(state, month);
  const categories = state.categories.filter(category => categoryActiveInMonth(category, month));
  return [...categories, { id: "", name: "Uncategorized", color: "slate", icon: "circle", fixed: false }]
    .flatMap(category => {
      const categoryBudgets = state.budgets.filter(row => row.categoryId === category.id);
      const categoryRows = lines.filter(line => (line.categoryId || "") === category.id);
      if (!categoryRows.length && (!category.id ||
        categoryBudgets.length > 0 && categoryBudgets.every(record => record.month > month))) return [];
      const override = categoryBudgets.find(row => row.monthOnly && row.month === month);
      const records = categoryBudgets.filter(row => !row.monthOnly).sort((a, b) => a.month.localeCompare(b.month));
      const applicable = records.filter(record => record.month <= month);
      const current = applicable.at(-1);
      const spent = total(categoryRows, line => line.amount);
      let carry = 0;
      if (!override && current?.rollover) {
        for (let cursor = applicable[0].month; cursor < month; cursor = addMonths(cursor, 1)) {
          const budget = applicable.filter(record => record.month <= cursor).at(-1);
          const past = total(categoryLines(state, cursor).filter(line => line.categoryId === category.id), line => line.amount);
          carry = budget?.rollover ? Math.max(0, budget.amount + carry - past) : 0;
        }
      }
      const base = (override ?? current)?.amount ?? 0;
      const budget = base + carry;
      return [{ ...category, budget, base, monthOnly: !!override, rollover: !override && !!current?.rollover, carry,
        spent, remaining: budget - spent, rows: categoryRows }];
    });
}
export function pace(spent: number, budget: number, month: string, fixed: boolean, asOf = today()) {
  if (fixed || !budget) return undefined;
  const portion = spent / budget;
  if (portion >= 1) return "At limit";
  if (portion >= .8) return "Near limit";
  if (monthOf(asOf) === month && portion > .35 &&
      portion > Number(asOf.slice(-2)) / daysInMonth(month) + .2) return "Ahead of pace";
  return undefined;
}
export function fundHistory(state: State, fundId: string) {
  const fromTransactions = active(state).flatMap(row => (row.splits || [])
    .filter(part => part.fundId === fundId && part.fundDirection)
    .map((part, index) => ({ id: row.id + ":" + index, transactionId: row.id, fundId, date: row.date,
      amount: Math.abs(part.amount), direction: part.fundDirection!, note: row.note, merchant: row.merchant, pending: row.pending,
      refundOf: undefined as "contribution" | "withdrawal" | undefined })));
  const fromRefunds = active(state).flatMap(row => {
    const original = row.kind === "refund" && row.refundFor ? active(state).find(item => item.id === row.refundFor) : undefined;
    if (!original?.splits?.length || original.amount <= 0) return [];
    let running = 0;
    return original.splits.flatMap((part, index) => {
      const next = running + part.amount;
      const amount = Math.round(-row.amount * next / original.amount) - Math.round(-row.amount * running / original.amount);
      running = next;
      return part.fundId === fundId && amount ? [{
        id: row.id + ":refund:" + index, transactionId: row.id, fundId, date: row.date, amount,
        direction: part.fundDirection === "withdrawal" ? "contribution" as const : "withdrawal" as const,
        note: row.note, merchant: row.merchant, pending: row.pending, refundOf: part.fundDirection
      }] : [];
    });
  });
  return [...state.fundEntries.filter(entry => entry.fundId === fundId).map(entry => ({
    ...entry, transactionId: undefined, pending: false, refundOf: undefined, merchant: entry.direction === "contribution" ? "Contribution" : "Withdrawal"
  })), ...fromTransactions, ...fromRefunds].sort((a, b) => b.date.localeCompare(a.date));
}
export function fundContribution(entry: ReturnType<typeof fundHistory>[number]) {
  if (entry.refundOf) return entry.refundOf === "contribution" ? -entry.amount : 0;
  return entry.direction === "contribution" ? entry.amount : 0;
}
export function fundBalance(state: State, fundId: string, through: string) {
  const fund = state.funds.find(item => item.id === fundId);
  if (fund?.accountId) {
    return balances(state, through).find(row => row.account.id === fund.accountId)?.snapshot?.amount;
  }
  return (fund && fund.openDate <= through ? fund.opening : 0) +
    total(fundHistory(state, fundId).filter(entry => entry.date <= through), entry => entry.direction === "contribution" ? entry.amount : -entry.amount);
}
export const isPaycheckDeposit = payrollDeposit;
export function paycheckDepositOptions(state: State, stub: Pick<Paystub, "id" | "date" | "net">) {
  const claimed = new Set(state.paystubs.filter(row => row.id !== stub.id).map(row => row.transactionId));
  const currentId = state.paystubs.find(row => row.id === stub.id)?.transactionId;
  const recent = active(state).filter(row => !claimed.has(row.id) &&
    (isPaycheckDeposit(row) || row.kind === "none" && row.id === currentId));
  return recent.map(row => ({
    row, suggested: row.kind !== "none" && row.amount === -stub.net && Math.abs(Date.parse(row.date) - Date.parse(stub.date)) <= 3 * 86400000
  })).sort((a, b) => Number(b.suggested) - Number(a.suggested) || b.row.date.localeCompare(a.row.date));
}
export function paycheckHoursBasis(state: State, rule: PaycheckEstimateRule | undefined = paycheckEstimateRules(state)[0]): { weeks: 1 | 2; inferred: boolean } {
  if (!rule || rule.payPeriodWeeks !== undefined || rule.hoursPerCheck !== 40) return { weeks: rule?.payPeriodWeeks ?? 1, inferred: false };

  const merchant = normalize(rule.merchant);
  const accountRules = paycheckEstimateRules(state).filter(item => item.accountId && normalize(item.merchant) === merchant);
  const deposits = state.transactions.filter(row => !row.pending && isPaycheckDeposit(row) &&
    normalize(row.merchant) === merchant && (rule.accountId ? row.accountId === rule.accountId :
      !accountRules.some(item => item.accountId === row.accountId && item.from <= row.date)));
  const dates = [...new Set(deposits.map(row => row.date))].sort().slice(-4);
  const biweekly = dates.length >= 3 && dates.slice(1).every((date, index) => {
    const days = (Date.parse(date) - Date.parse(dates[index])) / 86400000;
    return days >= 13 && days <= 15;
  });
  if (!biweekly) return { weeks: 1, inferred: false };

  const weeklyGross = Math.round(rule.hourlyRate * rule.hoursPerCheck);
  const twoWeekGross = weeklyGross * 2;
  const twoWeekNetBeforeTaxes = twoWeekGross - Math.round(twoWeekGross * rule.investmentPercent / 100) - rule.espp;
  const fitsTwoWeeks = deposits.some(row => row.date >= rule.from && row.paycheckHours === undefined && !row.paycheckHoursBreakdown && row.eligibleGrossOverride === undefined &&
    -row.amount > weeklyGross && -row.amount <= twoWeekNetBeforeTaxes);
  return fitsTwoWeeks ? { weeks: 2, inferred: true } : { weeks: 1, inferred: false };
}

function splitPaycheckHours(hours: number) {
  return { regular: Math.min(hours, REGULAR_HOURS_LIMIT), overtime: Math.max(0, hours - REGULAR_HOURS_LIMIT) };
}

export function paycheckEstimate(state: State, row: Transaction) {
  if (row.pending || !isPaycheckDeposit(row)) return undefined;
  const merchant = normalize(row.merchant);
  const matches = paycheckEstimateRules(state).filter(rule => rule.from <= row.date && normalize(rule.merchant) === merchant);
  const rule = matches.find(item => item.accountId === row.accountId) ?? matches.find(item => !item.accountId);
  if (!rule) return undefined;
  const hasPaystub = state.paystubs.some(stub => stub.transactionId === row.id || !stub.transactionId && stub.net === -row.amount &&
    Math.abs(Date.parse(stub.date) - Date.parse(row.date)) <= 3 * 86400000);
  if (hasPaystub) return undefined;
  const typicalHours = splitPaycheckHours(rule.hoursPerCheck * paycheckHoursBasis(state, rule).weeks);
  const enteredHours = row.paycheckHoursBreakdown ?? (row.paycheckHours === undefined ? undefined : splitPaycheckHours(row.paycheckHours));
  const hours = enteredHours ?? typicalHours;
  const overtimeMultiplier = rule.overtimeMultiplier ?? DEFAULT_OVERTIME_MULTIPLIER;
  const gross = row.eligibleGrossOverride ?? Math.round(rule.hourlyRate * (hours.regular + hours.overtime * overtimeMultiplier));
  return { gross, typicalHours, enteredHours, usualNet: rule.usualNet, employee401k: Math.round(gross * rule.investmentPercent / 100), espp: rule.espp };
}

export function paycheckReview(state: State, row: Transaction) {
  if (row.paycheckHours !== undefined || row.paycheckHoursBreakdown || row.eligibleGrossOverride !== undefined) return;
  const estimate = paycheckEstimate(state, row);
  if (!estimate) return;
  let usual = estimate.usualNet;
  if (usual === undefined) {
    const merchant = normalize(row.merchant);
    const recent = state.transactions.filter(item => item.date < row.date && item.accountId === row.accountId &&
      !item.pending && isPaycheckDeposit(item) && normalize(item.merchant) === merchant)
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map(item => -item.amount).sort((a, b) => a - b);
    if (recent.length < 2) return;
    usual = (recent[Math.floor((recent.length - 1) / 2)] + recent[Math.floor(recent.length / 2)]) / 2;
  }
  const difference = -row.amount - usual;
  if (Math.abs(difference) < Math.max(2500, usual * .05)) return;
  return difference > 0 ? "Deposit is higher than usual. Confirm hours worked." : "Deposit is lower than usual. Confirm hours worked.";
}

export function incomeSummary(state: State, month: string) {
  const linked = new Map(state.paystubs.flatMap(stub => stub.transactionId ? [[stub.transactionId, stub] as const] : []));
  const income = active(state).filter(row => row.kind === "income" && monthOf(row.date) === month)
    .sort((a, b) => b.date.localeCompare(a.date));
  const deposits = income.filter(row => isPaycheckDeposit(row) && !row.pending).flatMap(row => {
    const estimated = paycheckEstimate(state, row);
    const stub = linked.get(row.id);
    if (!stub && !estimated && !hasPayrollLabel(row) && row.suggestion !== "INCOME_CONTRACTOR") return [];
    const gross = stub?.gross ?? estimated?.gross;
    const net = -row.amount;
    const employee401k = estimated?.employee401k ?? (stub ? stub.traditional + stub.roth : undefined);
    const espp = estimated?.espp ?? stub?.espp;
    const investing = (employee401k ?? 0) + (espp ?? 0);
    const recorded = stub ? recordedPaycheckTaxes(stub) : undefined;
    const withholding = gross !== undefined && recorded === undefined ? estimatePaycheckWithholding(gross, net, investing) : undefined;
    const adjustment = gross !== undefined && recorded !== undefined ? gross - net - investing - recorded : undefined;
    return [{ row, estimated, gross, net, employee401k, espp, recorded, withholding, adjustment }];
  }).sort((a, b) => b.row.date.localeCompare(a.row.date));

  const sumKnown = (amounts: (number | undefined)[]) => {
    const known = amounts.filter(amount => amount !== undefined);
    return known.length ? total(known, amount => amount) : undefined;
  };
  const employee401k = sumKnown(deposits.map(check => check.employee401k));
  const espp = sumKnown(deposits.map(check => check.espp));
  const paycheckIds = new Set(deposits.map(check => check.row.id));
  const taxes = {
    recorded: sumKnown(deposits.map(check => check.recorded)),
    estimated: sumKnown(deposits.map(check => check.withholding)),
    adjustment: sumKnown(deposits.map(check => check.adjustment)),
    missing: deposits.filter(check => check.gross !== undefined && check.recorded === undefined && check.withholding === undefined).length
  };
  return {
    deposits, otherIncome: income.filter(row => !paycheckIds.has(row.id)),
    gross: sumKnown(deposits.map(check => check.gross)), net: total(deposits, check => check.net),
    employee401k, espp, investing: employee401k === undefined && espp === undefined ? undefined : (employee401k ?? 0) + (espp ?? 0),
    taxes
  };
}

const isPayrollAllocation = (type: Transaction["allocation"]) => type === "trad401k" || type === "roth401k" || type === "espp";

export function monthlySummary(state: State, month: string, range?: { from: string; to: string; account: string }) {
  const inPeriod = (date: string) => monthOf(date) === month && (!range || date >= range.from && date <= range.to);
  const deposits = new Map(state.transactions.filter(isPaycheckDeposit).map(row => [row.id, row]));
  const linked = new Set(state.paystubs.flatMap(row => row.transactionId && deposits.has(row.transactionId) ? [row.transactionId] : []));
  const excluded = new Set(state.transactions.filter(row => row.kind === "none").map(row => row.id));
  const payroll = state.paystubs.filter(row => inPeriod(row.date) && (!row.transactionId || !excluded.has(row.transactionId)) &&
    (!range?.account || row.transactionId && deposits.get(row.transactionId)?.accountId === range.account));
  const budgetPayroll = payroll.filter(row => row.incomeMode !== "deposit" || (row.transactionId && linked.has(row.transactionId)) ||
    (row.payrollSource && !payrollMayOverlap(state, row, linked)));
  const all = active(state).filter(row => row.kind !== "none");
  const rows = all.filter(row => inPeriod(row.date) && (!range?.account || row.accountId === range.account));
  const estimates = rows.flatMap(row => {
    const estimated = paycheckEstimate(state, row);
    return estimated ? [{ ...estimated, net: -row.amount }] : [];
  });
  const estimatedInvestments = { employee401k: total(estimates, row => row.employee401k), espp: total(estimates, row => row.espp) };
  const employee401k = total(budgetPayroll, row => row.traditional + row.roth) + estimatedInvestments.employee401k;
  const espp = total(budgetPayroll, row => row.espp) + estimatedInvestments.espp;
  const payrollInvested = employee401k + espp;
  const posted = new Map(all.filter(row => !row.pending).map(row => [row.id, row]));
  const manualAllocations = state.allocations.filter(row => !range?.account && inPeriod(row.date) && !isPayrollAllocation(row.type));
  const transactionAllocations = rows.flatMap(row => {
    const partner = row.transferId ? posted.get(row.transferId) : undefined;
    if (row.kind === "allocation" && row.amount > 0 && row.source !== "investment" && !isPayrollAllocation(row.allocation)) {
      const retirement = partner && recordedRetirementTransaction(partner);
      if (retirement && retirement.type !== "rothIRA") return [];
      const type = retirement?.type ?? row.allocation ?? "other";
      if (row.pending && (type === "brokerage" || type === "rothIRA")) return [];
      return [{ type, amount: row.amount }];
    }
    // Use the cash side of a linked IRA contribution. A standalone confirmed IRA deposit still represents funding.
    const hasFundingAllocation = partner?.kind === "allocation" && partner.amount > 0 &&
      partner.source !== "investment" && !isPayrollAllocation(partner.allocation);
    if (!range?.account && !row.pending && row.amount < 0 && recordedRetirementTransaction(row)?.type === "rothIRA" && !hasFundingAllocation) {
      return [{ type: "rothIRA" as const, amount: -row.amount }];
    }
    return [];
  });
  const budgetAllocations = [...manualAllocations, ...transactionAllocations];
  const investments = {
    brokerage: total(budgetAllocations.filter(row => row.type === "brokerage"), row => row.amount),
    rothIRA: total(budgetAllocations.filter(row => row.type === "rothIRA"), row => row.amount),
    employee401k, espp
  };
  const invested = payrollInvested + investments.brokerage + investments.rothIRA;
  const allocations = payrollInvested + total(budgetAllocations, row => row.amount);
  const netPaychecks = budgetPayroll.map(stub => {
    const deposit = stub.transactionId ? deposits.get(stub.transactionId) : undefined;
    return { stub, net: deposit ? -deposit.amount : stub.net };
  });
  const recordedTaxes: number[] = [];
  const estimatedWithholding: number[] = [];
  let recordedAdjustment = 0;
  let paycheckAdjustment = 0;
  const addWithholding = (gross: number, net: number, invested: number) => {
    const amount = estimatePaycheckWithholding(gross, net, invested);
    if (amount === undefined) paycheckAdjustment += net + invested - gross;
    else estimatedWithholding.push(amount);
  };
  for (const { stub, net } of netPaychecks) {
    const recorded = recordedPaycheckTaxes(stub);
    const invested = stub.traditional + stub.roth + stub.espp;
    if (recorded === undefined) addWithholding(stub.gross, net, invested);
    else {
      recordedTaxes.push(recorded);
      recordedAdjustment += stub.gross - net - invested - recorded;
    }
  }
  for (const estimate of estimates) addWithholding(estimate.gross, estimate.net, estimate.employee401k + estimate.espp);
  const taxes = {
    recorded: recordedTaxes.length ? total(recordedTaxes, amount => amount) : undefined,
    estimated: estimatedWithholding.length ? total(estimatedWithholding, amount => amount) : undefined,
    missing: netPaychecks.length + estimates.length - recordedTaxes.length - estimatedWithholding.length
  };
  const depositedIncome = total(rows.filter(row => row.kind === "income" && !linked.has(row.id)), row => -row.amount);
  const otherIncome = depositedIncome - total(estimates, row => row.net);
  const netIncome = total(netPaychecks, row => row.net) + depositedIncome;
  const paychecks = {
    gross: netPaychecks.length || estimates.length ? total(netPaychecks, row => row.stub.gross) + total(estimates, row => row.gross) : undefined,
    taxes: { ...taxes, adjustment: recordedTaxes.length ? recordedAdjustment : undefined },
    adjustment: paycheckAdjustment,
    estimated: estimates.length > 0 || budgetPayroll.some(stub => stub.estimated)
  };
  const income = netIncome + payrollInvested;
  const spending = total(categoryLines(state, month).filter(({ row }) => inPeriod(row.date) &&
    (!range?.account || row.accountId === range.account)), row => row.amount);
  const visibleTx = range?.account ? new Set(rows.map(row => row.id)) : undefined;
  const fundSavings = state.funds.map(fund => {
    const saved = total(fundHistory(state, fund.id).filter(row => inPeriod(row.date) &&
      (!visibleTx || row.transactionId && visibleTx.has(row.transactionId))), fundContribution);
    const projected = fund.monthlyGoal !== undefined && monthOf(fund.openDate) <= month &&
      (!fund.archivedOn || month < monthOf(fund.archivedOn)) ? Math.max(saved, fund.monthlyGoal) : saved;
    return { fund, saved, projected };
  });
  const funds = total(fundSavings, row => row.saved);
  return { income, netIncome, payrollInvested, esppSales: total(rows.filter(row => row.kind === "income" && row.esppSale), row => -row.amount),
    grossPay: total(payroll, row => row.gross), investments, estimatedInvestments, invested, allocations, spending, funds, fundSavings, taxes, paychecks, otherIncome,
    takeHome: income - allocations, overflow: income - allocations - spending - funds };
}
export function contributions(state: State, year: number, through = today()) {
  const estimates = state.paycheckEstimate || state.paycheckEstimates?.length ? state.transactions.flatMap(row => {
    if (row.date > through || Number(row.date.slice(0, 4)) !== year) return [];
    const estimate = paycheckEstimate(state, row);
    return estimate?.employee401k ? [{ date: row.date, amount: estimate.employee401k }] : [];
  }) : [];
  return { ...retirementContributionTotals(state, year, through, estimates), limit: state.limits.find(row => row.year === year) ?? baseContributionLimit(year) };
}
export function balances(state: State, date: string) {
  const latest = new Map<string, State["snapshots"][number]>();
  for (const entry of state.snapshots) {
    if (entry.date <= date && (latest.get(entry.accountId)?.date || "") <= entry.date) latest.set(entry.accountId, entry);
  }
  return state.accounts.map(account => {
    const snapshot = latest.get(account.id);
    return { account, snapshot, stale: !snapshot || Date.parse(date) - Date.parse(snapshot.observed) > 3 * 86400000 };
  });
}
export function netPoint(state: State, date: string) {
  const value: Record<Account["type"], number> = { cash: 0, investment: 0, retirement: 0, debt: 0 };
  const amounts = balances(state, date);
  for (const { account, snapshot } of amounts) if (snapshot) value[account.type] += snapshot.amount;
  return { date, ...value, net: value.cash + value.investment + value.retirement - value.debt,
    missing: amounts.filter(row => !row.snapshot).length };
}
const historyRanges = { "1M": 30, "3M": 90, "1Y": 365 } as const;
export type HistoryPreset = keyof typeof historyRanges | "All";
export type HistoryRange = HistoryPreset | { from: string; to: string };
function historyBounds(range: HistoryRange, date: string, earliest: string) {
  const to = typeof range === "object" && range.to < date ? range.to : date;
  const from = typeof range === "object" ? range.from : range === "All" ? earliest :
    new Date(Date.parse(to) - historyRanges[range] * 86400000).toISOString().slice(0, 10);
  return { start: from >= earliest ? from : earliest, end: to };
}
export function netHistory(state: State, range: HistoryRange, date: string) {
  if (state.snapshots.length === 0) return [];
  const earliest = state.snapshots.map(row => row.date).sort()[0];
  const { start, end } = historyBounds(range, date, earliest);
  if (start > end) return [];
  const dates = new Set([start, end, ...state.snapshots.map(row => row.date).filter(day => day >= start && day <= end)]);
  return [...dates].sort().map(day => netPoint(state, day));
}
export function accountBalanceHistory(state: State, accountId: string, range: HistoryRange, date: string) {
  const records = state.snapshots.filter(row => row.accountId === accountId).sort((a, b) => a.date.localeCompare(b.date));
  if (!records.length) return [];
  const { start, end } = historyBounds(range, date, records[0].date);
  if (start > end) return [];
  const initial = records.findLast(row => row.date <= start);
  const inRange = records.filter(row => row.date > start && row.date <= end);
  const points = initial ? [{ ...initial, date: start }, ...inRange] : inRange;
  const latest = points.at(-1);
  if (latest && latest.date < end) points.push({ ...latest, date: end });
  return points;
}
export function recurring(state: State) {
  const groups = new Map<string, Transaction[]>();
  for (const row of active(state)) {
    if (row.pending || row.kind !== "expense" || row.amount <= 0) continue;
    const key = normalize(row.merchant);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  return [...groups.entries()].flatMap(([id, records]) => {
    const [latest, previous, earlier] = records.sort((a, b) => b.date.localeCompare(a.date));
    if (!previous) return [];
    const gap = (a: Transaction, b: Transaction) => (Date.parse(a.date) - Date.parse(b.date)) / 86400000;
    const usual = (days: number) => (days >= 26 && days <= 35) || (days >= 6 && days <= 8) || (days >= 350 && days <= 380);
    const saved = state.recurrences.find(row => row.id === id);
    if (saved?.state === "dismissed" || (!saved && (!usual(gap(latest, previous)) ||
      (earlier && Math.abs(gap(latest, previous) - gap(previous, earlier)) > 5) ||
      latest.amount < previous.amount * .5 || latest.amount > previous.amount * 1.5))) return [];
    return [{ id, accountId: latest.accountId, merchant: latest.merchant, merchantLogo: latest.merchantLogo, amount: latest.amount, date: latest.date,
      increase: latest.amount > (saved?.previous ?? previous.amount), confirmed: saved?.state === "confirmed" }];
  }).sort((a, b) => b.date.localeCompare(a.date));
}
