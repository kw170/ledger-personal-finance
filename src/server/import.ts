import { parse } from "csv-parse/sync";
import { cents, dateSchema, id, transactionKinds, txSchema, type State } from "../lib/model";
import { categorize, matchTransfers, normalize } from "../lib/finance";
import { reconcilePayroll } from "../lib/payroll";
import { digest } from "./security";

function dateFromStatement(value?: string) {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value || "");
  return parts ? [parts[3], parts[1].padStart(2, "0"), parts[2].padStart(2, "0")].join("-") : value;
}
export function importCsv(state: State, accountId: string, text: string, reverse: boolean) {
  if (!state.accounts.some(account => account.id === accountId)) throw new Error("Choose an existing account.");
  const rows = parse(text, { bom: true, columns: (headers: string[]) => headers.map(header => normalize(header).replaceAll(" ", "_")),
    skip_empty_lines: true, trim: true, max_record_size: 24000 }) as Record<string, string>[];
  if (!rows.length || rows.length > 10000) throw new Error("CSV files must contain 1 to 10,000 data rows.");
  if (!("date" in rows[0]) || !("amount" in rows[0]) ||
    !["merchant", "description", "name"].some(field => field in rows[0])) throw new Error("CSV requires Date, Merchant or Description, and Amount columns.");
  const known = new Set(state.transactions.filter(row => row.accountId === accountId && row.source === "csv").map(row => row.sourceId));
  const occurrences = new Map<string, number>();
  let added = 0;
  for (const row of rows) {
    const date = dateSchema.parse(dateFromStatement(row.date));
    const merchant = row.merchant || row.description || row.name;
    const amount = cents(row.amount) * (reverse ? -1 : 1);
    const raw = [date, normalize(merchant || ""), amount].join("|");
    const occurrence = (occurrences.get(raw) || 0) + 1;
    occurrences.set(raw, occurrence);
    const sourceId = digest(row.id || row.transaction_id || raw + "|" + occurrence);
    if (known.has(sourceId)) continue;
    const cardPayment = /credit card (payment|autopay)|payment.?thank you|card payment|cardmember serv/i.test(merchant || "");
    const type = row.type?.toLowerCase();
    const labeled = transactionKinds.find(kind => kind === type);
    const kind = labeled === "none" ? labeled : cardPayment ? "transfer" : labeled || (amount < 0 ? "income" : "expense");
    const payroll = kind === "income" && /\b(?:adp|payroll|direct deposit|salary)\b/i.test([merchant, type].join(" "));
    state.transactions.push(categorize(state, txSchema.parse({
      id: id(), accountId, date, amount, merchant, kind, note: row.note || undefined, source: "csv",
      sourceId, pending: /^(true|1|yes|pending)$/i.test(row.pending || row.status || ""), suggestion: payroll ? "INCOME_WAGES" : row.category, cardPayment
    }), row.category, "HIGH"));
    known.add(sourceId);
    added++;
  }
  reconcilePayroll(state);
  matchTransfers(state);
  return added;
}
