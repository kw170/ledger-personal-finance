import { setTimeout } from "node:timers/promises";

const origin = process.env.LEDGER_JOB_URL || process.env.LEDGER_ORIGIN || "http://127.0.0.1:3000";
const secret = process.env.CRON_SECRET;
const interval = 60 * 60 * 1000;
if (!secret) throw new Error("CRON_SECRET is required.");

const url = new URL("/api/jobs", origin);
if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
  throw new Error("Use HTTPS for a remote job endpoint.");
}

for (;;) {
  try {
    const result = await fetch(url, {
      headers: { Authorization: "Bearer " + secret },
      redirect: "error",
      signal: AbortSignal.timeout(120000)
    });
    if (!result.ok) console.error("Ledger job returned HTTP " + result.status);
  } catch {
    console.error("Ledger job endpoint was unreachable.");
  }
  await setTimeout(interval);
}
