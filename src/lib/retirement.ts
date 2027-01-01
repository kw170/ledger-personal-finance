import type { State, Transaction } from "./model";
import { FIRST_CONTRIBUTION_YEAR, openIraYears } from "./retirement-calendar";

type InvestmentContribution = NonNullable<Transaction["investmentContribution"]>;
type EmployeeType = "trad401k" | "roth401k" | "employee401k";
const day = 86400000;

export function classifyInvestmentContribution(
  account: { name: string; subtype?: string | null },
  row: { name: string | null; type: string | null; subtype: string | null; amount: number; date: string }
): InvestmentContribution | undefined {
  const name = row.name?.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() || "";
  const is401k = /\b401\s*k\b/i.test(account.subtype || "") || /\b401\s*[( ]?\s*k\b/i.test(account.name);
  const isRothIRA = !is401k && (account.subtype === "roth" || /\broth\b.*\bira\b|\bira\b.*\broth\b/i.test(account.name));
  if ((!is401k && !isRothIRA) || row.amount >= 0 ||
    (row.type && row.type !== "cash" && row.type !== "transfer") ||
    /\b(roll\s*over|conversion|recharacteriz\w*|employer|match(?:ing)?|profit\s*sharing|safe\s*harbor|forfeiture|refund|return|reversal|excess|correct(?:ion|ive)|loan|dividend|interest|reinvest\w*)\b/.test(name) ||
    is401k && /\bafter\s*tax\b/.test(name) && !/\broth\b/.test(name)) return;
  if (row.subtype && !["contribution", "deposit", "transfer"].includes(row.subtype)) return;

  const labeledContribution = row.subtype === "contribution" || /\bcontributions?\b/.test(name);
  const employee = /\b(employee|elective|deferrals?|salary deduction)\b/.test(name);
  if (!labeledContribution && !employee && row.subtype !== "deposit") return;
  const posted = Number(row.date.slice(0, 4));
  const namedYear = Number((name.match(/\btax year (20\d{2}|21\d{2})\b|\b(20\d{2}|21\d{2}) (?:roth ira |ira )?contributions?\b|\bcontributions? (?:for )?(20\d{2}|21\d{2})\b/) || []).slice(1).find(Boolean));
  const year = namedYear || (/\b(?:prior|previous) (?:tax )?year\b/.test(name) ? posted - 1 : /\bcurrent (?:tax )?year\b/.test(name) ? posted : 0);
  const taxYear = isRothIRA && year >= FIRST_CONTRIBUTION_YEAR && year >= posted - 1 && year <= posted ? year : undefined;
  if (isRothIRA) return { type: labeledContribution ? "rothIRA" : "review", taxYear };
  if (!employee) return { type: "review" };
  return { type: /\broth\b/.test(name) ? "roth401k" : /\b(pre\s*tax|traditional)\b/.test(name) ? "trad401k" : "employee401k" };
}

export function isImportedRothIra(row: Transaction) {
  return row.source === "investment" && row.investmentContribution?.type === "rothIRA" && row.amount < 0 &&
    (row.kind === "transfer" || row.kind === "allocation" && row.allocation === "rothIRA");
}

export function needsIraTaxYear(row: Transaction) {
  return !row.pending && !row.removed && isImportedRothIra(row) &&
    row.taxYear === undefined && row.investmentContribution?.taxYear === undefined && openIraYears(row.date).length > 1;
}

export function recordedRetirementTransaction(row: Transaction) {
  if (row.kind === "none") return;
  const manual = row.kind === "allocation" && (!row.transferId || row.manual) &&
    (row.source === "investment" ? row.amount < 0 : row.amount > 0);
  const imported = row.source === "investment" && (!row.manual || row.kind === "transfer") ? row.investmentContribution : undefined;
  const type = manual ? row.allocation : imported?.type;
  if (type === "rothIRA" || type === "trad401k" || type === "roth401k" || type === "employee401k") {
    return { type, contributionYear: row.taxYear ?? imported?.taxYear };
  }
}

type DatedContribution = { date: string; amount: number };

function unmatchedEstimateTotal(estimates: DatedContribution[], recorded: DatedContribution[]) {
  const close = (a: DatedContribution, b: DatedContribution) => Math.abs(Date.parse(a.date) - Date.parse(b.date)) <= 3 * day;
  const byDate = (a: DatedContribution, b: DatedContribution) => a.date.localeCompare(b.date);
  const remaining = [...estimates].sort(byDate);
  for (const actual of [...recorded].sort(byDate)) {
    const index = remaining.findIndex(estimate => estimate.amount === actual.amount && close(estimate, actual));
    if (index >= 0) remaining.splice(index, 1);
  }
  return remaining.reduce((sum, row) => sum + row.amount, 0);
}

export function retirementContributionTotals(state: State, year: number, through: string, estimates: DatedContribution[] = []) {
  const included = (date: string, taxYear?: number) => date <= through && (taxYear ?? Number(date.slice(0, 4))) === year;
  const paychecks = state.paystubs.filter(row => row.date <= through).map(stub => ({
    date: stub.date, trad401k: stub.traditional, roth401k: stub.roth
  }));
  let employee401k = paychecks.filter(row => included(row.date)).reduce((sum, row) => sum + row.trad401k + row.roth401k, 0);
  let ira = 0;
  const recorded = new Map<string, DatedContribution>();
  const record401k = (source: string, date: string, amount: number) => {
    employee401k += amount;
    if (!amount || !estimates.length) return;
    const key = JSON.stringify([source, date]);
    const existing = recorded.get(key);
    if (existing) existing.amount += amount;
    else recorded.set(key, { date, amount });
  };
  for (const row of state.allocations.filter(row => included(row.date, row.taxYear))) {
    if (row.type === "rothIRA") ira += row.amount;
    if (row.type === "trad401k" || row.type === "roth401k") record401k("manual", row.date, row.amount);
  }

  const eligible = state.transactions.filter(row => !row.pending && !row.removed && !needsIraTaxYear(row));
  const transactions = eligible.flatMap(row => {
    const contribution = recordedRetirementTransaction(row);
    if (!contribution || row.date > through) return [];
    return [{ ...row, ...contribution, magnitude: Math.abs(row.amount) }];
  });
  const confirmed = new Map(transactions.map(row => [row.id, row]));
  const employeeDeposits = transactions.filter((row): row is typeof row & { type: EmployeeType } => row.type !== "rothIRA");
  const ordered = [...employeeDeposits.filter(row => row.type !== "employee401k"), ...employeeDeposits.filter(row => row.type === "employee401k")];
  for (const row of ordered) {
    const nearby = row.source === "investment"
      ? paychecks.filter(stub => Math.abs(Date.parse(row.date) - Date.parse(stub.date)) <= 3 * day) : [];
    const amount = (stub: typeof paychecks[number]) => row.type === "employee401k" ? stub.trad401k + stub.roth401k : stub[row.type];
    const matches = nearby.filter(stub => amount(stub) === row.magnitude);
    // Consume a matching paycheck component only once.
    if (matches.length === 1) {
      if (row.type !== "roth401k") matches[0].trad401k = 0;
      if (row.type !== "trad401k") matches[0].roth401k = 0;
      continue;
    }
    if (!matches.length && row.type === "employee401k") {
      const components = nearby.flatMap(stub => (["trad401k", "roth401k"] as const)
        .filter(type => stub[type] === row.magnitude).map(type => ({ stub, type })));
      if (components.length === 1) {
        const [{ stub, type }] = components;
        stub[type] = 0;
        continue;
      }
    }
    if (included(row.date, row.contributionYear)) record401k(row.accountId, row.date, row.magnitude);
  }
  for (const row of transactions) {
    if (row.type !== "rothIRA" || !included(row.date, row.contributionYear)) continue;
    if (row.amount > 0 && row.transferId && confirmed.get(row.transferId)?.type === "rothIRA") continue;
    ira += row.magnitude;
  }
  const estimated401k = unmatchedEstimateTotal(estimates, [...recorded.values()]);
  return { employee401k: employee401k + estimated401k, estimated401k, ira };
}
