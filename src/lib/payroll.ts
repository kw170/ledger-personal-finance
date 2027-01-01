import { id, paystubSchema, type Paystub, type State, type Transaction } from "./model";

export function payrollDeposit(row: Transaction) {
  return !row.removed && row.kind === "income" && row.amount < 0 && !row.transferId && !row.esppSale;
}
export function estimatePaycheckWithholding(gross: number, net: number, invested: number) {
  const remainder = gross - net - invested;
  return gross > 0 && remainder >= 0 ? remainder : undefined;
}

export type PaycheckTaxes = { recorded?: number; estimated?: number; adjustment?: number; missing: number };

export function paycheckWithholdingTotal({ recorded, estimated, adjustment }: PaycheckTaxes) {
  return recorded === undefined && estimated === undefined ? undefined : (recorded ?? 0) + (estimated ?? 0) + (adjustment ?? 0);
}

export function recordedPaycheckTaxes(stub: Paystub) {
  const taxLines = stub.payrollLines?.filter(line => line.group === "Taxes");
  if (taxLines?.length) return taxLines.reduce((total, line) => total + line.amount, 0);
  const { federalTax, stateTax, localTax, socialSecurityTax, medicareTax } = stub.details ?? {};
  const recorded = [federalTax, stateTax, localTax, socialSecurityTax, medicareTax].filter(amount => amount !== undefined);
  return recorded.length ? recorded.reduce((total, amount) => total + amount, 0) : undefined;
}
export function hasPayrollLabel(row: Transaction) {
  return row.suggestion?.startsWith("INCOME_WAGES") || /\b(adp|payroll|direct deposit|salary)\b/i.test(row.merchant);
}
const closeDate = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 3 * 86400000;

export function reconcilePayroll(state: State) {
  const pending = state.paystubs.filter(stub => stub.payrollSource && !stub.transactionId && !stub.skipDepositMatch);
  if (!pending.length) return;
  const claimed = new Set(state.paystubs.flatMap(stub => stub.transactionId ? [stub.transactionId] : []));
  const deposits = state.transactions.filter(row => payrollDeposit(row) && !row.pending && !claimed.has(row.id) && hasPayrollLabel(row));
  const matching = (stub: Paystub, row: Transaction) => row.amount === -stub.net && closeDate(stub.date, row.date);
  for (const stub of pending) {
    const matches = deposits.filter(row => matching(stub, row));
    if (matches.length === 1 && pending.filter(other => matching(other, matches[0])).length === 1) stub.transactionId = matches[0].id;
  }
}
export function payrollMayOverlap(state: State, stub: Paystub, linked: Set<string>) {
  return state.transactions.some(row => payrollDeposit(row) && !linked.has(row.id) && closeDate(stub.date, row.date) &&
    (hasPayrollLabel(row) || row.amount === -stub.net));
}

type Line = { name?: string | null; category?: string | null; type?: string | null; amount?: number | null };
export type PayrollStatement = {
  id: string; account_id: string; currency?: string | null; pay_date?: string | null; pay_period_start?: string | null; pay_period_end?: string | null;
  gross_pay_amount?: number | null; net_pay_amount?: number | null; earnings?: Line[] | null;
  taxes?: Line[] | null; deductions?: Line[] | null; employer_contributions?: Line[] | null;
};
type PayRate = { compensation_amount?: number | null; compensation_unit?: string | null; currency?: string | null };
const cat = (row: Line) => (row.category || "").toLowerCase();
const text = (row: Line) => [row.name, row.category, row.type].join(" ").toLowerCase();
const valid = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 1e12;
const sum = (rows: Line[]) => rows.length ? Math.max(0, rows.reduce((total, row) => total + (valid(row.amount) ? row.amount : 0), 0)) : undefined;
const dated = (value?: string | null) => /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value! : undefined;
const four01 = (line: Line) => /401[\s(]*k/i.test(text(line));
const roth = (line: Line) => four01(line) && /\broth\b/.test(text(line));
const employer = (line: Line) => /\bemployer\b.*\b(match|contribution)\b|\b(match|contribution)\b.*\bemployer\b|401[\s(]*k\)?\s+match/.test(text(line));
const espp = (line: Line) => /\bespp\b|employee stock purchase/.test(text(line));

export function normalizePayroll(row: PayrollStatement, platform: string, employerName?: string, rate?: PayRate): Paystub | undefined {
  if (row.currency?.toLowerCase() !== "usd" || !valid(row.gross_pay_amount) || !valid(row.net_pay_amount)) return;
  const date = dated(row.pay_date);
  if (!date) return;
  const earnings = row.earnings || [];
  const taxes = row.taxes || [];
  const deductions = (row.deductions || []).filter(line => !employer(line));
  const match = [...(row.employer_contributions || []).filter(line => four01(line) || employer(line)), ...(row.deductions || []).filter(employer)];
  const months = rate?.compensation_unit === "monthly" ? 12 : ["annual", "annually", "yearly", "year"].includes(rate?.compensation_unit || "") ? 1 : 0;
  const annual = rate?.currency?.toLowerCase() === "usd" && valid(rate.compensation_amount) && months ? rate.compensation_amount * months : undefined;
  const groupLines = { Earnings: earnings, Taxes: taxes, Deductions: deductions, Contributions: match };
  const payrollLines = Object.entries(groupLines).flatMap(([group, lines]) => lines.flatMap(line =>
    valid(line.amount) ? [{ group, label: (line.name?.trim() || line.category?.replaceAll("_", " ") || group).slice(0, 150), amount: line.amount }] : [])
  ).slice(0, 240);

  const parsed = paystubSchema.safeParse({
    id: id(), date, estimated: false, provider: /\badp\b|myadp/i.test(platform) ? "adp" : "other",
    employer: employerName?.trim().slice(0, 150) || undefined, annualSalary: valid(annual) && annual >= 0 ? annual : undefined,
    gross: row.gross_pay_amount, net: row.net_pay_amount, postTax: row.net_pay_amount, incomeMode: "deposit",
    traditional: sum(deductions.filter(line => four01(line) && !roth(line) && /\btrad(itional)?\b|\bpre[_ -]?tax\b/.test(text(line)))) || 0,
    roth: sum(deductions.filter(roth)) || 0, espp: sum(deductions.filter(espp)) || 0,
    netIncludesRoth: true, netIncludesEspp: true,
    payrollSource: { account: row.account_id, statement: row.id, periodStart: dated(row.pay_period_start), periodEnd: dated(row.pay_period_end) },
    payrollLines,
    details: {
      regularPay: sum(earnings.filter(line => /^(salary|regular|hourly)$/.test(cat(line)))),
      overtimePay: sum(earnings.filter(line => cat(line) === "overtime")),
      bonusPay: sum(earnings.filter(line => ["bonus", "commission"].includes(cat(line)))),
      federalTax: sum(taxes.filter(line => cat(line) === "federal_income")),
      stateTax: sum(taxes.filter(line => ["state", "state_income"].includes(cat(line)))),
      localTax: sum(taxes.filter(line => ["local", "local_income"].includes(cat(line)))),
      medicareTax: sum(taxes.filter(line => cat(line) === "medicare")),
      socialSecurityTax: sum(taxes.filter(line => cat(line) === "social_security")),
      hsa: sum(deductions.filter(line => /\bhsa\b|health savings account/.test(text(line)))),
      employerMatch: sum(match)
    }
  });
  return parsed.success ? parsed.data : undefined;
}
export function mergePayrollStatements(state: State, incoming: Paystub[]) {
  const remoteIds = new Set(incoming.map(row => row.payrollSource?.statement));
  const sameCheck = (a: Paystub, b: Paystub) => a.date === b.date && a.gross === b.gross && a.net === b.net &&
    (!a.employer || !b.employer || a.employer.toLowerCase() === b.employer.toLowerCase());
  const samePeriod = (a: Paystub, b: Paystub) => {
    const x = a.payrollSource, y = b.payrollSource;
    return !!x && !!y && !!x.periodStart && !!x.periodEnd && x.account === y.account &&
      x.periodStart === y.periodStart && x.periodEnd === y.periodEnd && a.date === b.date;
  };
  for (const record of incoming) {
    if (!record.payrollSource) continue;
    const exact = state.paystubs.find(stub => stub.payrollSource?.statement === record.payrollSource?.statement);
    if (exact) {
      Object.assign(exact, { ...record, id: exact.id, transactionId: exact.transactionId, skipDepositMatch: exact.skipDepositMatch,
        annualSalary: record.annualSalary ?? exact.annualSalary, employer: record.employer ?? exact.employer });
      continue;
    }
    const possible = state.paystubs.filter(stub => stub.payrollSource ?
      !remoteIds.has(stub.payrollSource.statement) && samePeriod(stub, record) :
      (stub.provider === record.provider || !stub.provider) && sameCheck(stub, record));
    const existing = possible.length === 1 && incoming.filter(stub =>
      possible[0].payrollSource ? samePeriod(possible[0], stub) : sameCheck(possible[0], stub)).length === 1 ? possible[0] : undefined;
    if (existing) {
      Object.assign(existing, { ...record, id: existing.id, transactionId: existing.transactionId,
        skipDepositMatch: existing.skipDepositMatch, documentFingerprint: existing.documentFingerprint,
        annualSalary: record.annualSalary ?? existing.annualSalary, employer: record.employer ?? existing.employer });
    } else {
      state.paystubs.push(record);
    }
  }
  reconcilePayroll(state);
}
