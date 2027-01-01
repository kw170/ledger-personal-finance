import assert from "node:assert/strict";
import { test } from "node:test";
import { accountBalanceHistory, balances, netHistory } from "../src/lib/finance";
import { applyPublishedLimit, irsReleaseForYear, parseIrsLimits } from "../src/lib/irs-limits";
import { emptyState, snapshotSchema } from "../src/lib/model";

test("account charts use only that account's history and preserve an observed baseline", () => {
  const state = emptyState();
  state.accounts.push({ id: "cash", type: "cash", name: "Bank" }, { id: "card", type: "debt", name: "Card" },
    { id: "unknown", type: "cash", name: "Waiting on a balance" });
  state.snapshots = [
    { id: "c1", accountId: "cash", date: "2027-01-03", observed: "2027-01-03", amount: 320000 },
    { id: "c2", accountId: "cash", date: "2027-02-01", observed: "2027-02-01", amount: 375000 },
    { id: "d1", accountId: "card", date: "2027-02-07", observed: "2027-02-07", amount: 50000 }
  ];
  const account = accountBalanceHistory(state, "cash", "1M", "2027-02-12");
  assert.deepEqual(account.map(({ date, amount, observed }) => [date, amount, observed]), [
    ["2027-01-13", 320000, "2027-01-03"], ["2027-02-01", 375000, "2027-02-01"], ["2027-02-12", 375000, "2027-02-01"]
  ]);
  assert.equal(accountBalanceHistory(state, "unknown", "1M", "2027-02-12").length, 0);
  const combined = netHistory(state, "1M", "2027-02-12");
  assert.equal(combined.at(-1)?.net, 325000);
  assert.equal(combined.at(-1)?.missing, 1);
  const custom = { from: "2027-01-27", to: "2027-02-05" };
  assert.deepEqual(accountBalanceHistory(state, "cash", custom, "2027-02-12").map(row => row.date),
    ["2027-01-27", "2027-02-01", "2027-02-05"]);
  assert.deepEqual(netHistory(state, custom, "2027-02-12").map(row => row.net), [320000, 375000, 375000]);
  assert.deepEqual(netHistory(state, { from: "2027-02-01", to: "2027-01-03" }, "2027-02-12"), []);
  assert.deepEqual(accountBalanceHistory(state, "card", custom, "2027-02-12"), []);
  assert.ok(balances(state, "2027-02-12").find(row => row.account.id === "cash")?.stale);
  state.snapshots.push(snapshotSchema.parse({ id: "c0", accountId: "cash", date: "2026-12-12", observed: "2026-12-12", amount: 300000 }));
  assert.equal(accountBalanceHistory(state, "cash", "All", "2027-02-12")[0].date, "2026-12-12");
});

test("verified IRS base limits do not replace custom limits", () => {
  const source = "https://www.irs.gov/newsroom/401k-limit-increases-to-25500-for-2027-ira-limit-remains-7500";
  const index = '<h2>2027</h2><a href="/newsroom/401k-limit-increases-to-25500-for-2027-ira-limit-remains-7500">401(k) limit increases for 2027</a><h2>2026</h2><a href="https://example.com/newsroom/next">401(k) limits</a>';
  assert.equal(irsReleaseForYear(index, 2027), source);
  assert.equal(irsReleaseForYear(index, 2026), undefined);
  const official = '<h1>401(k) limit increases to $25,500 for 2027, IRA limit remains $7,500</h1>' +
    '<h2>Highlights of changes for 2027</h2>' +
    '<p>The annual contribution limit for employees who participate in 401(k), 403(b), and 457 plans is increased to $25,500, up from $24,500 for 2026.</p>' +
    '<p>The limit on annual contributions to an Individual Retirement Account remains $7,500. The IRA catch-up limit remains $1,100.</p>';
  const parsed = parseIrsLimits(official, 2027, source);
  assert.deepEqual(parsed, { year: 2027, employee401k: 2550000, ira: 750000, source });
  assert.equal(parseIrsLimits(official, 2028, source), undefined);
  assert.equal(parseIrsLimits(official.replace("$25,500, up from", "$24,500, up from"), 2027, source), undefined);
  const state = emptyState();
  assert.equal(applyPublishedLimit(state, parsed!), true);
  const saved = state.limits.find(row => row.year === 2027)!;
  saved.manual = true;
  saved.ira = 600000;
  assert.equal(applyPublishedLimit(state, parsed!), false);
  Object.assign(saved, { manual: undefined, source: undefined });
  assert.equal(applyPublishedLimit(state, parsed!), false);
  assert.equal(saved.ira, 600000);
  assert.equal(applyPublishedLimit(state, parsed!, true), true);
  assert.equal(saved.ira, 750000);
});
