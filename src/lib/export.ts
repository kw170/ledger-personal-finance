import { active, budgetCategoryLines, categoryLines, fundContribution, fundHistory, monthlyBudget, monthlySummary, netPoint } from "./finance";
import { addMonths, daysInMonth, monthOf, START, today, type State } from "./model";

export const reportTypes = ["Transactions", "Monthly summary", "Budget vs actual", "Fund history", "Net worth history", "Notes"] as const;
type Report = typeof reportTypes[number];
type Row = (string | number | undefined)[];

export function csv(rows: Row[]) {
  return rows.map(row => row.map(value => {
    if (typeof value === "number") return String(value);
    const text = value || "";
    const safe = /^(?:[\s\uFEFF]*[=+\-@]|[\t\r\n])/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
}

export function exportReport(state: State, options: { report: Report; from: string; to: string; account: string; category: string }) {
  const { report, account, category } = options;
  const from = options.from || START;
  const to = options.to || [today(), START, ...state.transactions.map(row => row.date), ...state.snapshots.map(row => row.date), ...state.fundEntries.map(row => row.date)].sort().at(-1)!;
  if (from > to) throw new Error("The end date must be on or after the start date.");
  if (Number(to.slice(0, 4)) - Number(from.slice(0, 4)) > 25) throw new Error("Choose a date range within 25 years.");
  const within = (date: string) => date >= from && date <= to;
  const accountName = (id?: string) => state.accounts.find(row => row.id === id)?.name || "";
  const categoryName = (id?: string) => state.categories.find(row => row.id === id)?.name || "";
  const months: string[] = [];
  for (let date = monthOf(from); date <= monthOf(to); date = addMonths(date, 1)) months.push(date);
  const sliced: State = { ...state, transactions: state.transactions.filter(row => !account || row.accountId === account) };
  const linesForReport = report === "Transactions" ? categoryLines : budgetCategoryLines;
  const ledger = (month: string) => linesForReport(state, month).filter(line =>
    within(line.row.date) && (!account || line.row.accountId === account) && (!category || line.categoryId === category));
  const categoryMonth = (month: string, id: string) => ledger(month).filter(line => (line.categoryId || "") === id).reduce((sum, row) => sum + row.amount, 0);
  const filtered = { ...state, accounts: state.accounts.filter(row => !account || row.id === account) };

  if (report === "Transactions") {
    const rows: Row[] = [];
    for (const row of active(sliced).filter(row => within(row.date)).sort((a, b) => b.date.localeCompare(a.date))) {
      const parts = row.kind === "expense" || row.kind === "refund" ? ledger(monthOf(row.date)).filter(line => line.row.id === row.id) : [];
      const base = [row.date, row.merchant, accountName(row.accountId), row.kind];
      if (parts.length) {
        for (const part of parts) rows.push([...base, categoryName(part.categoryId), "", part.amount / 100, row.pending ? "Pending" : "Posted", row.note]);
      }
      if (!category) {
        for (const part of row.splits?.filter(part => part.fundId) || []) {
          rows.push([...base, "", state.funds.find(fund => fund.id === part.fundId)?.name, part.amount / 100, row.pending ? "Pending" : "Posted", row.note]);
        }
        if (!row.splits?.length && !parts.length) rows.push([...base, categoryName(row.categoryId), "", row.amount / 100, row.pending ? "Pending" : "Posted", row.note]);
      }
    }
    return csv([["Date", "Merchant", "Account", "Type", "Category", "Fund", "Amount", "Status", "Note"], ...rows]);
  }
  if (report === "Budget vs actual") return csv([["Month", "Category", "Budget", "Actual", "Remaining"], ...months.flatMap(month =>
    monthlyBudget(state, month).filter(row => !category || row.id === category).map(row => {
      const amount = categoryMonth(month, row.id);
      return [month, row.name, row.budget / 100, amount / 100, (row.budget - amount) / 100];
    }))]);
  if (report === "Fund history") return csv([["Date", "Fund", "Type", "Amount", "Merchant", "Note"],
    ...state.funds.flatMap(fund => fundHistory(sliced, fund.id).filter(row => within(row.date) && (!account || row.transactionId)).map(row =>
      [row.date, fund.name, row.direction, row.amount / 100, row.merchant, row.note]))]);
  if (report === "Net worth history") {
    const dates = [...new Set(state.snapshots.filter(row => within(row.date)).map(row => row.date))].sort();
    return csv([["Date", "Cash", "Investments", "Retirement", "Debt", "Net worth", "Missing balances"], ...dates.map(date => {
      const row = netPoint(filtered, date);
      return [date, row.cash / 100, row.investment / 100, row.retirement / 100, row.debt / 100, row.net / 100, row.missing];
    })]);
  }
  if (report === "Notes") return csv([["Date", "Title", "Note", "Linked to", "Reference"],
    ...state.notes.filter(note => {
      const tx = note.target === "transaction" ? state.transactions.find(row => row.id === note.targetId) : undefined;
      return within(note.date) && (!account || tx?.accountId === account || note.target === "account" && note.targetId === account) &&
        (!category || tx?.categoryId === category || tx?.splits?.some(part => part.categoryId === category) || note.target === "category" && note.targetId === category);
    }).map(row => [row.date, row.title, row.body, row.target, row.targetId])]);

  const summary = months.map(month => {
    const result = monthlySummary(state, month, { from, to, account });
    result.spending = ledger(month).reduce((sum, row) => sum + row.amount, 0);
    result.overflow = result.takeHome - result.spending - result.funds;
    return result;
  });
  const item = (label: string, values: number[]): Row => [label, ...values.map(value => value / 100), values.reduce((sum, value) => sum + value, 0) / 100];
  return csv([["Item", ...months, "Total"],
    ...(!category ? [
      item("Income", summary.map(row => row.income)), item("Allocations", summary.map(row => row.allocations)),
      item("Take home", summary.map(row => row.takeHome))
    ] : []),
    ...[...state.categories, { id: "", name: "Uncategorized" }].filter(row => !category || row.id === category)
      .map(row => item(row.name, months.map(month => categoryMonth(month, row.id)))),
    item("Spending", summary.map(row => row.spending)),
    ...(!category ? [item("Fund contributions", summary.map(row => row.funds)), item("Overflow", summary.map(row => row.overflow))] : []),
    ...(!category && !account && state.funds.length ? state.funds.map(fund => {
      const history = fundHistory(state, fund.id);
      return item(fund.name + " contributions", months.map(month =>
        history.filter(row => row.date >= month + "-01" && row.date <= month + "-" + daysInMonth(month) && within(row.date))
          .reduce((sum, row) => sum + fundContribution(row), 0)));
    }) : [])
  ]);
}
