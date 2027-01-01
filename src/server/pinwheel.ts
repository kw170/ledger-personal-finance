import { z } from "zod";
import { addMonths, id, monthOf, today } from "../lib/model";
import { mergePayrollStatements, normalizePayroll, type PayrollStatement } from "../lib/payroll";
import { getDb, mutateState } from "./db";

type Mode = "sandbox" | "development" | "production";
type Stored = {
  mode: Mode; user_id: string; account_id: string | null; token_id: string | null;
  expires_at: string | null; checked_at: string | null; synced_at: string | null; status: string | null; revision: number;
};
const remoteAccount = z.object({
  id: z.uuid(), end_user_id: z.string(), link_token_id: z.uuid().nullish(), platform_id: z.uuid().nullish(),
  connected: z.boolean(), monitoring_status: z.string().nullish()
});
const tokenResponse = z.object({ id: z.uuid(), token: z.string().min(1), expires: z.iso.datetime({ offset: true }), mode: z.enum(["sandbox", "development", "production"]) });
const apiBases: Record<Mode, string> = {
  sandbox: "https://sandbox.getpinwheel.com", development: "https://development.getpinwheel.com", production: "https://api.getpinwheel.com"
};
const mode = (): Mode => process.env.PINWHEEL_ENV === "production" ? "production" :
  process.env.PINWHEEL_ENV === "development" ? "development" : "sandbox";

class PayrollApiError extends Error {
  constructor(readonly status: number) { super("Pinwheel could not complete the payroll request (HTTP " + status + ")."); }
}
async function pinwheel<T>(path: string, data?: Record<string, unknown>): Promise<{ data: T; meta?: { next_cursor?: string | null } }> {
  const secret = process.env.PINWHEEL_API_SECRET;
  if (!secret) throw new Error("Set PINWHEEL_API_SECRET to enable the payroll connection.");
  const response = await fetch(apiBases[mode()] + path, {
    method: data ? "POST" : "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json", "Pinwheel-Version": "2025-07-08", "X-API-SECRET": secret },
    body: data ? JSON.stringify(data) : undefined
  });
  if (!response.ok) throw new PayrollApiError(response.status);
  return response.status === 204 ? { data: undefined as T } : await response.json();
}
async function getConnection() {
  const [row] = await (await getDb()).query<Stored>("SELECT * FROM ledger_payroll WHERE mode=$1", [mode()]);
  return row;
}
export async function payrollStatus() {
  const row = await getConnection();
  return {
    configured: !!process.env.PINWHEEL_API_SECRET, mode: mode(), connected: !!row?.account_id,
    monitoring: row?.status || null, syncedAt: row?.synced_at || null
  };
}
export async function createPayrollLink() {
  const db = await getDb();
  await db.query("INSERT INTO ledger_payroll(mode,user_id) VALUES ($1,$2) ON CONFLICT(mode) DO NOTHING", [mode(), id()]);
  const row = await getConnection();
  if (!row) throw new Error("The payroll connection is unavailable.");
  const link = tokenResponse.parse((await pinwheel("/v1/link_tokens", {
    org_name: "Ledger", solution: "Verify", features: ["employment", "income", "paystubs"],
    ...(row.account_id ? { account_id: row.account_id } : { end_user_id: row.user_id })
  })).data);
  if (link.mode !== row.mode) throw new Error("The Pinwheel API key does not match PINWHEEL_ENV.");
  const updated = await db.query("UPDATE ledger_payroll SET token_id=$1,expires_at=$2,revision=revision+1 WHERE mode=$3 AND revision=$4 RETURNING mode",
    [link.id, link.expires, row.mode, row.revision]);
  if (!updated.length) throw new Error("Start the payroll connection again.");
  return { token: link.token };
}
export async function finishPayrollLink(accountId: string) {
  const row = await getConnection();
  if (!row?.token_id || !row.expires_at || Date.parse(row.expires_at) < Date.now()) throw new Error("Start a new payroll sign-in.");
  const account = remoteAccount.parse((await pinwheel("/v1/accounts/" + accountId)).data);
  if (account.id !== accountId || account.end_user_id !== row.user_id ||
    (row.account_id ? row.account_id !== accountId : account.link_token_id !== row.token_id)) {
    throw new Error("This account does not match the active payroll sign-in.");
  }
  const db = await getDb();
  const updated = await db.query("UPDATE ledger_payroll SET account_id=$1,status=$2,checked_at=NULL,token_id=NULL,expires_at=NULL,revision=revision+1 WHERE mode=$3 AND revision=$4 RETURNING mode",
    [account.id, account.monitoring_status || (account.connected ? "waiting" : "unavailable"), row.mode, row.revision]);
  if (!updated.length) throw new Error("Start the payroll connection again.");
}
async function optional<T>(path: string) {
  try { return (await pinwheel<T>(path)).data; }
  catch (error) {
    if (error instanceof PayrollApiError && [403, 404].includes(error.status)) return undefined;
    throw error;
  }
}
async function listStatements(accountId: string, sandbox: boolean) {
  const all: PayrollStatement[] = [];
  const params = new URLSearchParams({ limit: "100" });
  if (!sandbox) params.set("from_pay_date", addMonths(monthOf(today()), -12) + "-01");
  for (let page = 0; page < 30; page++) {
    const result = await pinwheel<PayrollStatement[]>("/v1/accounts/" + accountId + "/paystubs?" + params.toString());
    if (!Array.isArray(result.data)) throw new Error("Pinwheel returned an unexpected paystub response.");
    all.push(...result.data.filter(row => row.account_id === accountId));
    const cursor = result.meta?.next_cursor;
    if (!cursor || sandbox) return all;
    params.set("cursor", cursor);
  }
  throw new Error("Pinwheel’s payroll result exceeds the sync limit.");
}
export async function syncPayroll(force = false) {
  if (!process.env.PINWHEEL_API_SECRET) return { checked: false };
  const row = await getConnection();
  if (!row?.account_id) return { checked: false };
  const interval = row.synced_at ? 60 * 60000 : 5 * 60000;
  if (!force && row.checked_at && Date.now() - Date.parse(row.checked_at) < interval) return { checked: false };
  const db = await getDb();
  const checkTime = new Date().toISOString();
  const claim = await db.query<{ revision: number }>("UPDATE ledger_payroll SET checked_at=$1,revision=revision+1 WHERE mode=$2 AND revision=$3 RETURNING revision",
    [checkTime, row.mode, row.revision]);
  if (!claim.length) return { checked: false };
  const revision = claim[0].revision;
  try {
    const path = "/v1/accounts/" + row.account_id;
    const account = remoteAccount.parse((await pinwheel(path)).data);
    if (account.id !== row.account_id || account.end_user_id !== row.user_id) throw new Error("Pinwheel returned a different payroll account.");
    const monitoring = account.monitoring_status || (account.connected ? "waiting" : "user_action_required");
    const sandbox = row.mode === "sandbox";
    const [paychecks, employment, income, platform] = await Promise.all([
      listStatements(account.id, sandbox).catch(error => {
        if (error instanceof PayrollApiError && error.status === 404) return null;
        throw error;
      }),
      sandbox ? undefined : optional<{ employer_name?: string }>(path + "/employment"),
      sandbox ? undefined : optional<{ compensation_amount?: number; compensation_unit?: string; currency?: string }>(path + "/income"),
      sandbox || !account.platform_id ? undefined : optional<{ name?: string }>("/v1/platforms/" + account.platform_id)
    ]);
    const statements = new Map(paychecks?.map(item => [item.id, item]));
    const ordered = [...statements.values()].sort((a, b) => (b.pay_date || "").localeCompare(a.pay_date || ""));
    const normalized = sandbox ? [] : ordered.flatMap((item, index) => {
      const stub = normalizePayroll(item, platform?.name || "", employment?.employer_name, index === 0 ? income : undefined);
      return stub ? [stub] : [];
    });
    return mutateState<{ checked: boolean; available?: number; received?: number }>(async (state, sql) => {
      const claimed = await sql.query("UPDATE ledger_payroll SET status=$1,synced_at=COALESCE($2,synced_at) WHERE mode=$3 AND revision=$4 RETURNING mode",
        [monitoring, paychecks?.length ? checkTime : null, row.mode, revision]);
      if (!claimed.length) return { state, result: { checked: false } };
      mergePayrollStatements(state, normalized);
      return { state, result: { checked: true, available: paychecks?.length || 0, received: normalized.length } };
    });
  } catch (error) {
    await db.query("UPDATE ledger_payroll SET status='sync_error' WHERE mode=$1 AND revision=$2", [row.mode, revision]);
    throw error;
  }
}
export async function disconnectPayroll(allModes = false) {
  const db = await getDb();
  const row = await getConnection();
  if (allModes) {
    const [other] = await db.query("SELECT mode FROM ledger_payroll WHERE mode<>$1 AND account_id IS NOT NULL", [mode()]);
    if (other) throw new Error("Disconnect the payroll account in its configured Pinwheel environment before deleting all data.");
  }
  if (row?.account_id) {
    try { await pinwheel("/v1/accounts/" + row.account_id + "/disable_monitoring", {}); }
    catch (error) {
      if (!(error instanceof PayrollApiError) || error.status !== 404) throw error;
    }
  }
  if (allModes) await db.query("DELETE FROM ledger_payroll");
  else await db.query("DELETE FROM ledger_payroll WHERE mode=$1", [mode()]);
}
