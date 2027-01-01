import { IRS_RELEASE_INDEX, applyPublishedLimit, irsReleaseForYear, parseIrsLimits } from "../lib/irs-limits";
import { today } from "../lib/model";
import { openIraYears } from "../lib/retirement-calendar";
import { getDb, mutateState, readState } from "./db";

async function fetchIrs(url: string) {
  const response = await fetch(url, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) throw new Error("The IRS page could not be read.");
  return response.text();
}

export async function refreshIrsLimits(year?: number, useIrs = false) {
  if (year === undefined) {
    const db = await getDb();
    const now = Date.now();
    const claim = await db.query("INSERT INTO ledger_irs_sync (id,checked_at) VALUES (1,$1) ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at WHERE ledger_irs_sync.checked_at <= $2 RETURNING id",
      [new Date(now).toISOString(), new Date(now - 7 * 86400000).toISOString()]);
    if (!claim.length) return undefined;
  }
  const date = today();
  const currentYear = Number(date.slice(0, 4));
  const years = year === undefined ? [...openIraYears(date), currentYear + 1].filter(candidate => candidate <= 2199) : [year];
  const index = await fetchIrs(IRS_RELEASE_INDEX);
  const attempts = await Promise.allSettled(years.map(async candidate => {
    const source = irsReleaseForYear(index, candidate);
    return source ? parseIrsLimits(await fetchIrs(source), candidate, source) : undefined;
  }));
  const verified = attempts.flatMap(result => result.status === "fulfilled" && result.value ? [result.value] : []);
  if (!verified.length) {
    return { state: await readState(), message: "No published IRS limits could be verified for the requested year." };
  }
  return mutateState(state => {
    let updated = 0;
    for (const limit of verified) if (applyPublishedLimit(state, limit, useIrs)) updated++;
    return { state, result: { state, message: updated ? "IRS base contribution limits verified." : "IRS limits verified. Your custom limits are still active." } };
  });
}
