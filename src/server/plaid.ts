import { decodeProtectedHeader, importJWK, jwtVerify, type JWK } from "jose";
import { getDb, mutateState } from "./db";
import { digest, equal, seal, unseal } from "./security";
import { categorize, matchTransfers, normalize } from "../lib/finance";
import { reconcilePayroll } from "../lib/payroll";
import { classifyInvestmentContribution } from "../lib/retirement";
import { syncSoFiVaults } from "../lib/sofi-vaults";
import { START, id, today, merchantLogoSchema, type Account, type State, type Transaction } from "../lib/model";

type Product = "transactions" | "investments";
type Item = { id: string; secret: string; cursor: string | null; product: Product; institution: string; synced_at: string | null; queued: boolean; logo_checked_at: string | Date | null; history_start: string | null };
type PlaidAccount = { account_id: string; name: string; official_name?: string | null; mask?: string; type: string; subtype?: string | null; balances: { current: number | null; iso_currency_code: string | null } };
type PlaidTransaction = {
  transaction_id: string; pending_transaction_id?: string; account_id: string; amount: number; date: string; name: string;
  merchant_name?: string | null; logo_url?: string | null; pending: boolean; iso_currency_code: string | null;
  personal_finance_category?: { primary: string; detailed: string; confidence_level?: string };
};
type Investment = { investment_transaction_id: string; cancel_transaction_id?: string | null; account_id: string; amount: number | null; date: string; name: string | null; type: string | null; subtype: string | null; iso_currency_code: string | null };
class PlaidError extends Error {
  constructor(readonly code: string) { super("Plaid returned " + code + "."); }
}
export const plaidReady = () => !!process.env.PLAID_CLIENT_ID && !!process.env.PLAID_SECRET;
async function plaid<T>(path: string, body: object, timeout = 25000): Promise<T> {
  if (!plaidReady()) throw new Error("Plaid is disabled. Add Plaid API credentials to enable linking.");
  const environment = process.env.PLAID_ENV === "production" ? "production" : "sandbox";
  const result = await fetch("https://" + environment + ".plaid.com" + path, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(timeout),
    headers: { "Content-Type": "application/json", "PLAID-CLIENT-ID": process.env.PLAID_CLIENT_ID!, "PLAID-SECRET": process.env.PLAID_SECRET!, "Plaid-Version": "2020-09-14" },
    body: JSON.stringify(body)
  });
  const response = await result.json();
  if (!result.ok) throw new PlaidError(/^[A-Z0-9_]+$/.test(response.error_code || "") ? response.error_code : "REQUEST_FAILURE");
  return response as T;
}
async function getItem(id: string) {
  const [item] = await (await getDb()).query<Item>("SELECT * FROM ledger_plaid_item WHERE id=$1", [id]);
  return item;
}

async function fetchInstitutionLogo(institutionId?: string | null) {
  if (!institutionId) return null;
  try {
    const { institution } = await plaid<{ institution: { logo: string | null } }>("/institutions/get_by_id", {
      institution_id: institutionId, country_codes: ["US"], options: { include_optional_metadata: true }
    }, 5000);
    const logo = institution.logo;
    return typeof logo === "string" && logo.length <= 131072 && /^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(logo) ? logo : null;
  } catch {
    return undefined;
  }
}
export async function linkToken(product: Product, itemId?: string, selectAccounts = false) {
  if (selectAccounts && !itemId) throw new Error("Choose an existing account connection.");
  const base = {
    client_name: "Ledger", country_codes: ["US"], language: "en",
    user: { client_user_id: "ledger-owner" }, webhook: process.env.PLAID_WEBHOOK_URL || undefined,
    redirect_uri: process.env.PLAID_REDIRECT_URI || undefined
  };
  if (itemId) {
    const item = await getItem(itemId);
    if (!item) throw new Error("This account connection is unavailable.");
    return plaid<{ link_token: string }>("/link/token/create", {
      ...base, access_token: unseal(item.secret, "plaid:" + item.id),
      ...(selectAccounts ? { update: { account_selection_enabled: true } } : {})
    });
  }
  const allSubtypes = { account_subtypes: ["all"] };
  const accountFilters = product === "investments"
    ? { investment: allSubtypes }
    : { depository: allSubtypes, credit: allSubtypes, loan: allSubtypes };
  return plaid<{ link_token: string }>("/link/token/create", {
    ...base, products: [product], account_filters: accountFilters,
    transactions: product === "transactions" ? { days_requested: 730 } : undefined
  });
}
export async function exchangeToken(publicToken: string, product: Product, institution: string) {
  const found = await plaid<{ access_token: string; item_id: string }>("/item/public_token/exchange", { public_token: publicToken });
  const db = await getDb();
  await db.query("INSERT INTO ledger_plaid_item(id,secret,product,institution) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING",
    [found.item_id, seal(found.access_token, "plaid:" + found.item_id), product, institution]);
  return syncItem(found.item_id);
}

function accountType(row: PlaidAccount): Account["type"] {
  if (row.type === "credit" || row.type === "loan") return "debt";
  if (/401|ira|roth|pension|retirement|403|457|keogh/i.test(row.subtype || "")) return "retirement";
  return row.type === "investment" ? "investment" : "cash";
}
function balanceId(accountId: string, date: string) { return accountId + ":" + date; }
function updateAccounts(state: State, item: Item, rows: PlaidAccount[], synced: string) {
  const todayDate = today();
  for (const row of rows) {
    if (row.balances.iso_currency_code !== "USD") continue;
    let account = state.accounts.find(account => account.plaidItem === item.id && account.sourceId === row.account_id);
    if (!account) {
      account = { id: id(), name: row.name || "Linked account", institution: item.institution, mask: row.mask,
        plaidItem: item.id, sourceId: row.account_id, type: accountType(row) };
      state.accounts.push(account);
    }
    account.connection = "connected";
    account.lastSync = synced;
    if (row.balances.current === null) continue;
    const key = balanceId(account.id, todayDate);
    state.snapshots = state.snapshots.filter(snapshot => snapshot.id !== key);
    state.snapshots.push({ id: key, accountId: account.id, amount: Math.round(row.balances.current * 100), date: todayDate, observed: todayDate });
  }
}
export function mergeBankRows(state: State, itemId: string, rows: PlaidTransaction[], removed: { transaction_id: string }[]) {
  const replaced = new Set<string>();
  const removedIds = new Set(removed.map(row => row.transaction_id));
  const explicitPendingIds = new Set(rows.map(row => row.pending_transaction_id));
  const possibleReplacement = (source: PlaidTransaction, prior: Transaction) =>
    !source.pending && !source.pending_transaction_id && prior.amount === Math.round(source.amount * 100) &&
    normalize(prior.merchant) === normalize(source.merchant_name || source.name) &&
    Date.parse(source.date) >= Date.parse(prior.date) && Date.parse(source.date) - Date.parse(prior.date) <= 7 * 86400000;
  for (const source of rows) {
    const account = state.accounts.find(account => account.plaidItem === itemId && account.sourceId === source.account_id);
    if (!account || source.iso_currency_code !== "USD" || source.date < START || Math.round(source.amount * 100) === 0) continue;
    const find = (key?: string) => key && state.transactions.find(row => row.source === "plaid" && row.sourceId === key && row.accountId === account.id) || undefined;
    const current = find(source.transaction_id);
    const potential = source.pending || source.pending_transaction_id ? [] : state.transactions.filter(row => row.pending &&
      row.accountId === account.id && row.source === "plaid" && row.sourceId && removedIds.has(row.sourceId) &&
      !explicitPendingIds.has(row.sourceId) && !replaced.has(row.id) && possibleReplacement(source, row));
    const inferred = potential.length === 1 && new Set(rows.filter(posted => posted.account_id === source.account_id &&
      possibleReplacement(posted, potential[0])).map(posted => posted.transaction_id)).size === 1 ? potential[0] : undefined;
    const previous = find(source.pending_transaction_id) || inferred;
    const prior = current || previous;
    if (previous) {
      replaced.add(previous.id);
      if (current && previous.id !== current.id) {
        for (const note of state.notes) if (note.target === "transaction" && note.targetId === previous.id) note.targetId = current.id;
        for (const row of state.transactions) {
          if (row.refundFor === previous.id) row.refundFor = current.id;
          if (row.transferId === previous.id) row.transferId = current.id;
        }
        for (const row of state.paystubs) if (row.transactionId === previous.id) row.transactionId = current.id;
        state.transactions = state.transactions.filter(row => row.id !== previous.id);
      }
    }
    const primary = source.personal_finance_category?.primary;
    const detailed = source.personal_finance_category?.detailed;
    const amount = Math.round(source.amount * 100);
    const cardPayment = detailed === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" ||
      /credit card (payment|autopay)|payment.?thank you|card payment|cardmember serv/i.test(source.name);
    const splitDelta = prior?.splits?.length ? amount - prior.amount : 0;
    let splits = prior?.splits?.map((part, index) => index === prior.splits!.length - 1 ? { ...part, amount: part.amount + splitDelta } : part);
    let newReview = splitDelta !== 0;
    if (splits?.some(part => Math.sign(part.amount) !== Math.sign(amount))) {
      const originalParts = prior?.splits;
      if (prior && originalParts?.length && Math.sign(prior.amount) === Math.sign(amount) && Math.abs(amount) >= originalParts.length) {
        let remaining = Math.abs(amount);
        splits = originalParts.map((part, index) => {
          const remainder = originalParts.length - index - 1;
          const share = remainder ? Math.max(1, Math.min(remaining - remainder, Math.round(Math.abs(part.amount * amount / prior.amount)))) : remaining;
          remaining -= share;
          return { ...part, amount: Math.sign(amount) * share };
        });
      } else {
        splits = undefined;
      }
      newReview = true;
    }
    let kind: Transaction["kind"] = cardPayment || primary?.startsWith("TRANSFER_") ? "transfer" : amount < 0 ? "income" : "expense";
    const savingsTransfer = prior?.kind === "transfer" && prior.splits?.[0]?.fundDirection === "contribution";
    if (prior?.kind === "none") kind = "none";
    else if (prior && (prior.manual || prior.transferId || (savingsTransfer && amount > 0)) && !cardPayment) kind = prior.kind;
    if ((kind === "income" || kind === "refund") && amount > 0) { kind = "expense"; newReview = true; }
    const entry: Transaction = {
      ...prior, id: prior?.id || id(), accountId: account.id, date: source.date, amount,
      merchant: (source.merchant_name || source.name || "Transaction").slice(0, 150), source: "plaid", sourceId: source.transaction_id,
      merchantLogo: merchantLogoSchema.safeParse(source.logo_url).data ?? prior?.merchantLogo,
      pending: source.pending, cardPayment, kind,
      splits: kind === "expense" || (kind === "transfer" && savingsTransfer && !cardPayment && amount > 0) ? splits : undefined,
      refundFor: kind === "refund" ? prior?.refundFor : undefined, removed: false,
      reviewed: prior?.reviewed && prior.amount === amount && prior.kind === kind,
      review: newReview || prior?.review || (kind === "transfer" && !cardPayment && !prior?.transferId && !prior?.manual),
      suggestion: detailed
    };
    const mapped = categorize(state, entry, detailed, source.personal_finance_category?.confidence_level);
    if (prior) Object.assign(prior, mapped);
    else state.transactions.push(mapped);
  }
  for (const marker of removed) {
    const row = state.transactions.find(row => row.source === "plaid" && row.sourceId === marker.transaction_id &&
      state.accounts.some(account => account.id === row.accountId && account.plaidItem === itemId));
    if (row && !replaced.has(row.id)) {
      row.removed = true;
      const partner = row.transferId && state.transactions.find(item => item.id === row.transferId);
      if (partner) {
        partner.transferId = undefined;
        partner.transferStatus = undefined;
        partner.reviewed = false;
        partner.kind = partner.cardPayment ? "transfer" : partner.amount > 0 ? "expense" : "income";
        partner.review = !partner.cardPayment && !partner.splits?.length;
      }
      row.transferId = undefined;
      row.transferStatus = undefined;
      for (const related of state.transactions.filter(item => item.refundFor === row.id)) {
        related.refundFor = undefined;
        related.review = true;
      }
      for (const stub of state.paystubs.filter(stub => stub.transactionId === row.id)) stub.transactionId = undefined;
    }
  }
}
async function bankChanges(accessToken: string, initialCursor: string | null) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const changes: PlaidTransaction[] = [];
    const removed: { transaction_id: string }[] = [];
    let cursor = initialCursor || undefined;
    try {
      for (let count = 0; count < 120; count++) {
        const page = await plaid<{ added: PlaidTransaction[]; modified: PlaidTransaction[]; removed: typeof removed; next_cursor: string; has_more: boolean; accounts: PlaidAccount[] }>(
          "/transactions/sync", { access_token: accessToken, cursor, count: 500 });
        changes.push(...page.added, ...page.modified);
        removed.push(...page.removed);
        cursor = page.next_cursor;
        if (!page.has_more) return { changes, removed, cursor };
      }
      throw new Error("Plaid pagination exceeded its sync limit.");
    } catch (error) {
      if (!(error instanceof PlaidError && error.code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" && attempt < 2)) throw error;
    }
  }
  throw new Error("Plaid could not finish this update.");
}
async function investmentChanges(accessToken: string) {
  const end = today();
  const list: Investment[] = [];
  if (end < START) return list;
  const start = new Date(Date.parse(end) - 729 * 86400000).toISOString().slice(0, 10);
  for (let offset = 0; offset < 20000; offset += 100) {
    const page = await plaid<{ investment_transactions: Investment[]; total_investment_transactions: number }>("/investments/transactions/get", {
      access_token: accessToken, start_date: [START, start].sort()[1], end_date: end, options: { offset, count: 100 }
    });
    list.push(...page.investment_transactions);
    if (list.length >= page.total_investment_transactions || !page.investment_transactions.length) return list;
  }
  throw new Error("Investment pagination exceeded its sync limit.");
}
export function mergeInvestments(state: State, itemId: string, rows: Investment[], accounts: Pick<PlaidAccount, "account_id" | "name" | "subtype">[]) {
  const linkedAccounts = new Map(state.accounts.filter(account => account.plaidItem === itemId).map(account => [account.sourceId, account]));
  const providerAccounts = new Map(accounts.map(account => [account.account_id, account]));
  const linkedIds = new Set([...linkedAccounts.values()].map(account => account.id));
  const imported = new Map(state.transactions.filter(row => row.source === "investment" && linkedIds.has(row.accountId)).map(row => [row.sourceId, row]));
  const cancelled = new Set(rows.flatMap(row => row.cancel_transaction_id ? [row.cancel_transaction_id] : []));
  for (const row of rows) {
    const account = linkedAccounts.get(row.account_id);
    if (!account || row.iso_currency_code !== "USD" || row.date < START || row.amount === null ||
      !Math.round(row.amount * 100) || row.cancel_transaction_id) continue;
    const previous = imported.get(row.investment_transaction_id);
    const name = row.name?.trim() || "";
    const esppSale = /sell/i.test(row.type + " " + row.subtype) && /\bESPP\b|employee stock purchase/i.test(name);
    const investmentContribution = classifyInvestmentContribution(providerAccounts.get(row.account_id) || account, { ...row, amount: row.amount });
    const amount = Math.round(row.amount * 100);
    const entry: Transaction = {
      ...previous, id: previous?.id || id(), accountId: account.id, source: "investment", sourceId: row.investment_transaction_id,
      merchant: name.slice(0, 150) || "Investment activity", date: row.date, amount,
      reviewed: previous?.reviewed && previous.amount === amount && previous.investmentContribution?.type === investmentContribution?.type,
      kind: previous?.kind === "none" || previous?.manual || previous?.transferId ? previous.kind : esppSale ? "income" : "transfer",
      esppSale: previous?.manual ? previous.esppSale : esppSale, investmentContribution, removed: cancelled.has(row.investment_transaction_id)
    };
    if (previous) Object.assign(previous, entry);
    else {
      state.transactions.push(entry);
      imported.set(row.investment_transaction_id, entry);
    }
  }
  for (const key of cancelled) {
    const original = imported.get(key);
    if (original) original.removed = true;
  }
}
export async function syncItem(itemId: string) {
  const item = await getItem(itemId);
  if (!item) return "Disconnected";
  const token = unseal(item.secret, "plaid:" + item.id);
  try {
    const accounts = await plaid<{ accounts: PlaidAccount[]; item: { institution_id?: string | null } }>("/accounts/get", { access_token: token });
    const lastLogoCheck = item.logo_checked_at ? new Date(item.logo_checked_at).getTime() : 0;
    const [bank, investments, logo] = await Promise.all([
      item.product === "transactions" ? bankChanges(token, item.history_start === START ? item.cursor : null) : undefined,
      item.product === "investments" ? investmentChanges(token).catch(error => {
        if (error instanceof PlaidError && error.code === "PRODUCT_NOT_READY") return null;
        throw error;
      }) : undefined,
      Date.now() - lastLogoCheck >= 30 * 86400000 ? fetchInstitutionLogo(accounts.item?.institution_id) : undefined
    ]);
    const now = new Date().toISOString();
    return mutateState(async (state, sql) => {
      const [current] = await sql.query<Item>("SELECT * FROM ledger_plaid_item WHERE id=$1 FOR UPDATE", [itemId]);
      if (!current || current.cursor !== item.cursor || current.synced_at !== item.synced_at) return { state, result: "Already updated" };
      updateAccounts(state, item, accounts.accounts, now);
      syncSoFiVaults(state, item, accounts.accounts);
      if (bank) mergeBankRows(state, item.id, bank.changes, bank.removed);
      if (investments) mergeInvestments(state, item.id, investments, accounts.accounts);
      reconcilePayroll(state);
      matchTransfers(state);
      await sql.query("UPDATE ledger_plaid_item SET cursor=$1, synced_at=$2, queued=$3, history_start=$4 WHERE id=$5", [
        bank?.cursor || null, now, investments === null, bank?.cursor ? START : item.history_start, itemId
      ]);
      if (logo !== undefined) {
        await sql.query("UPDATE ledger_plaid_item SET logo=$1, logo_checked_at=$2::text::timestamptz WHERE id=$3", [logo, now, itemId]);
      }
      return { state, result: investments === null ? "Investment history is still being prepared." : "Synced" };
    });
  } catch (error) {
    if (error instanceof PlaidError) {
      const reconnect = ["ITEM_LOGIN_REQUIRED", "PENDING_EXPIRATION", "USER_PERMISSION_REVOKED", "ITEM_NOT_FOUND"].includes(error.code);
      await mutateState(async (state, sql) => {
        const [current] = await sql.query<Item>("SELECT * FROM ledger_plaid_item WHERE id=$1 FOR UPDATE", [itemId]);
        if (current && current.synced_at === item.synced_at) {
          for (const account of state.accounts.filter(account => account.plaidItem === itemId)) account.connection = reconnect ? "reconnect" : "error";
          await sql.query("UPDATE ledger_plaid_item SET queued=false,synced_at=$1 WHERE id=$2", [new Date().toISOString(), itemId]);
        }
        return { state, result: null };
      });
    }
    throw error;
  }
}
export async function syncAll(mode: "scheduled" | "queued" | "all") {
  const db = await getDb();
  const all = await db.query<Item>("SELECT * FROM ledger_plaid_item");
  const selected = mode === "queued" ? all.filter(item => item.queued) : all;
  const outcomes = await Promise.allSettled(selected.map(item => syncItem(item.id)));
  if (mode === "scheduled") {
    const date = today();
    await mutateState(state => {
      for (const account of state.accounts) {
        if (state.snapshots.some(row => row.accountId === account.id && row.date === date)) continue;
        const latest = state.snapshots.filter(row => row.accountId === account.id && row.date < date).sort((a, b) => b.date.localeCompare(a.date))[0];
        if (latest) state.snapshots.push({ ...latest, id: balanceId(account.id, date), date });
      }
      return { state, result: null };
    });
  }
  return { synced: outcomes.filter(row => row.status === "fulfilled").length, failed: outcomes.filter(row => row.status === "rejected").length };
}
export async function disconnect(itemId: string) {
  const item = await getItem(itemId);
  if (item) {
    try {
      await plaid("/item/remove", { access_token: unseal(item.secret, "plaid:" + item.id) });
    } catch (error) {
      if (!(error instanceof PlaidError && ["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN", "USER_PERMISSION_REVOKED"].includes(error.code))) throw error;
    }
  }
  await mutateState(async (state, sql) => {
    await sql.query("DELETE FROM ledger_plaid_item WHERE id=$1", [itemId]);
    for (const account of state.accounts.filter(account => account.plaidItem === itemId)) {
      account.connection = "disconnected";
      account.plaidItem = undefined;
    }
    return { state, result: null };
  });
}
export async function disconnectAll() {
  const items = await (await getDb()).query<{ id: string }>("SELECT id FROM ledger_plaid_item");
  for (const item of items) await disconnect(item.id);
}
export async function verifyWebhook(token: string, body: string) {
  const header = decodeProtectedHeader(token);
  if (header.alg !== "ES256" || !header.kid) return false;
  const { key } = await plaid<{ key: JWK & { expired_at?: number } }>("/webhook_verification_key/get", { key_id: header.kid });
  if (key.expired_at && key.expired_at < Date.now() / 1000) return false;
  const { payload } = await jwtVerify(token, await importJWK(key, "ES256"), { algorithms: ["ES256"], maxTokenAge: "5m" });
  return typeof payload.request_body_sha256 === "string" && equal(digest(body), payload.request_body_sha256);
}
export async function queueWebhook(itemId: string, reconnect: boolean) {
  await mutateState(async (state, sql) => {
    await sql.query("UPDATE ledger_plaid_item SET queued=true WHERE id=$1", [itemId]);
    if (reconnect) for (const account of state.accounts.filter(row => row.plaidItem === itemId)) account.connection = "reconnect";
    return { state, result: null };
  });
}
