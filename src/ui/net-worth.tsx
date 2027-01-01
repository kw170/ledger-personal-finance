"use client";

import { useId, useRef, useState } from "react";
import { ChartNoAxesCombined, CreditCard, FilePlus2, Landmark, Plus, RefreshCw } from "lucide-react";
import { accountBalanceHistory, balances, contributions, netHistory, netPoint, type HistoryPreset, type HistoryRange } from "@/lib/finance";
import { accountLabels, accountTypes, BALANCE_START, money, shortDate } from "@/lib/model";
import { needsIraTaxYear } from "@/lib/retirement";
import { openIraYears } from "@/lib/retirement-calendar";
import { AccountIcon, Empty } from "./common";
import { SummaryEquation } from "./summary-tile";
import type { ViewProps } from "./types";

const ranges: HistoryPreset[] = ["1M", "3M", "1Y", "All"];
const colors = { net: "#277454", cash: "#6aa087", investment: "#7b9ab1", retirement: "#9983b3", debt: "var(--red)" };
const chartNames = { net: "Net worth", ...accountLabels };
type Series = keyof typeof colors;
type Point = { date: string; amount: number; observed?: string };
function difference(points: Point[]) {
  const first = points[0];
  const last = points.at(-1);
  return points.length > 1 && (!first.observed || first.observed !== last?.observed) ? last!.amount - first.amount : undefined;
}
const signed = (amount?: number) => amount === undefined ? "—" : (amount > 0 ? "+" : "") + money(amount);
const dateWithYear = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function NetWorthView({ state, date, open, run, refreshBalances }: ViewProps & { refreshBalances: () => Promise<void> }) {
  const [range, setRange] = useState<HistoryRange>("1M");
  const [draft, setDraft] = useState<{ from: string; to: string }>();
  const [refreshing, setRefreshing] = useState(false);
  const [selection, setSelection] = useState("net");
  const [hover, setHover] = useState<number>();
  const chart = useRef<HTMLElement>(null);
  const gradient = useId();
  const rangeForm = useId();
  const current = netPoint(state, date);
  const accounts = balances(state, date);
  const selected = accounts.find(row => "account:" + row.account.id === selection);
  const series = selection in colors ? selection as Series : "net";
  const chartName = selected?.account.name || chartNames[series];
  const chartType = selected?.account.type || series;
  const color = colors[chartType];
  const known = accounts.filter(row => row.snapshot).length;
  const hasLinkedAccounts = accounts.some(row => row.account.plaidItem);
  const assets = current.cash + current.investment + current.retirement;
  const history = netHistory(state, range, date);
  const aggregate = history.map(row => ({ date: row.date, amount: row.net }));
  const accountHistories = new Map(accounts.map(row => [row.account.id, accountBalanceHistory(state, row.account.id, range, date)]));
  const points = selected ? accountHistories.get(selected.account.id) || [] : history.map(row => ({ date: row.date, amount: row[series] }));
  const change = difference(points);
  const netChange = difference(aggregate);
  const year = Number(date.slice(0, 4));
  const retirement = contributions(state, year, date);
  const contributionRows = [
    { plan: "401(k)", year, amount: retirement.employee401k, limit: retirement.limit?.employee401k, estimate: retirement.estimated401k },
    ...openIraYears(date).map(taxYear => {
      const totals = taxYear === year ? retirement : contributions(state, taxYear, date);
      return { plan: "Roth IRA", year: taxYear, amount: totals.ira, limit: totals.limit?.ira, estimate: undefined };
    })
  ];
  const iraYearReview = state.transactions.filter(row => row.date <= date && needsIraTaxYear(row));
  const contributionMoney = (amount?: number) => amount === undefined ? "—" : money(amount, amount % 100 !== 0);
  const minDay = Date.parse(points[0]?.date || date);
  const maxDay = Date.parse(points.at(-1)?.date || date);
  const values = points.map(row => row.amount);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const pad = Math.max(Math.round((high - low) * .14), Math.round(Math.abs(high) * .015), 100);
  const lower = low - pad;
  const upper = high + pad;
  const plot = points.map(row => ({
    x: minDay === maxDay ? 400 : (Date.parse(row.date) - minDay) / (maxDay - minDay) * 800,
    y: 200 - (row.amount - lower) / (upper - lower) * 190
  }));
  const path = plot.map((point, index) => (index ? "L " : "M ") + point.x + " " + point.y).join(" ");
  const currentPoint = hover === undefined ? undefined : points[hover];
  const latestPoint = points.at(-1);
  const crossYear = (points[0]?.date.slice(0, 4) || "") !== (latestPoint?.date.slice(0, 4) || "");
  const dateLabel = (day: string) => crossYear ? dateWithYear.format(new Date(day)) : shortDate(day);
  const netWorthTile = { label: "Net worth", amount: known ? current.net : undefined, Icon: ChartNoAxesCombined, color: "mint",
    featured: true, detail: netChange === undefined ? "Assets less liabilities" : signed(netChange) + " across the selected range" };
  const balanceTiles = [
    { label: "Total assets", amount: known ? assets : undefined, Icon: Landmark, color: "blue", featured: false, detail: "Cash, investments and retirement" },
    { label: "Total liabilities", amount: known ? current.debt : undefined, Icon: CreditCard, color: "red", featured: false, detail: "Outstanding account debt" }
  ];

  async function updateBalances() {
    setRefreshing(true);
    try { await refreshBalances(); }
    finally { setRefreshing(false); }
  }

  function selectHistory(history: string, fromAccountList = false) {
    setSelection(history);
    setHover(undefined);
    if (fromAccountList) {
      chart.current?.scrollIntoView({ block: "start" });
      chart.current?.focus({ preventScroll: true });
    }
  }

  return <div className="view-stack">
    <section className="summary-totals" aria-label="Net worth totals">
      <div className="summary-grid three">
        {[netWorthTile, ...balanceTiles].map(({ label, amount, Icon, color, featured, detail }) => <div className={"summary-card panel" + (featured ? " summary-featured" : "")} key={label}>
          <span className={"summary-icon tone-" + color}><Icon size={19}/></span><span className="summary-label">{label}</span>
          <strong className={color === "red" ? "debt-amount" : undefined}>{amount === undefined ? "—" : money(amount)}</strong><span className="summary-detail">{detail}</span>
        </div>)}
      </div>
      <SummaryEquation label="Net worth calculation" terms={[...balanceTiles, netWorthTile]}/>
    </section>
    <section className="panel chart-panel net-history-panel" ref={chart} tabIndex={-1} aria-label="Balance history">
      <div className="panel-heading">
        <div><h2>Balance history</h2>
          {current.missing > 0 && !selected && <p>Some accounts are missing a balance.</p>}
        </div>
        <div className="range-tabs" role="group" aria-label="Chart range">{ranges.map(item => <button type="button" aria-pressed={!draft && range === item} className={!draft && range === item ? "active-range" : ""} key={item}
          onClick={() => { setRange(item); setDraft(undefined); setHover(undefined); }}>{item}</button>)}
          <button type="button" aria-pressed={!!draft} aria-expanded={!!draft} aria-controls={draft ? rangeForm : undefined} className={draft ? "active-range" : ""}
            onClick={() => setDraft(draft && typeof range !== "object" ? undefined : typeof range === "object" ? range : { from: history[0]?.date || date, to: date })}>Custom</button>
        </div>
      </div>
      {draft && <form id={rangeForm} className="net-date-range" onSubmit={event => {
        event.preventDefault();
        setRange(draft);
        setHover(undefined);
      }}>
        <label><span>From</span><input type="date" value={draft.from} min={BALANCE_START} max={draft.to || date} required
          onChange={event => setDraft({ ...draft, from: event.target.value })}/></label>
        <label><span>Through</span><input type="date" value={draft.to} min={draft.from || BALANCE_START} max={date} required
          onChange={event => setDraft({ ...draft, to: event.target.value })}/></label>
        <button className="button subtle small" type="submit">Apply range</button>
      </form>}
      {typeof range === "object" && <p className="net-applied-range" role="status">{dateWithYear.formatRange(new Date(range.from), new Date(range.to))}</p>}
      <div className="net-chart-controls">
        <label><span>Show history for</span><select aria-label="Show history for" value={selected || selection in colors ? selection : "net"} onChange={event => selectHistory(event.target.value)}>
          <option value="net">Net worth · all accounts</option>
          {accounts.length > 0 && <optgroup label="Individual accounts">{accounts.map(({ account }) => <option key={account.id} value={"account:" + account.id}>{account.name}</option>)}</optgroup>}
          <optgroup label="Account groups">{accountTypes.map(type => <option key={type} value={type}>{accountLabels[type]}</option>)}</optgroup>
        </select></label>
        <div className="net-chart-figure">
          <strong className={chartType === "debt" ? "debt-amount" : undefined}>{latestPoint ? money((currentPoint || latestPoint).amount) : "—"}</strong>
          <small>{currentPoint ? dateWithYear.format(new Date(currentPoint.date)) :
            change === undefined ? "No change history yet" : signed(change) + " since " + dateLabel(points[0].date)}</small>
        </div>
      </div>
      {points.length ? <div className="chart">
        <div className="chart-labels">{[1, .75, .5, .25, 0].map(ratio => <span key={ratio}>{money(lower + (upper - lower) * ratio, false)}</span>)}</div>
        <div className="chart-body" onPointerLeave={() => setHover(undefined)}>
          <svg viewBox="0 0 800 205" preserveAspectRatio="none" role="img" aria-label={chartName + " over time"}
            onPointerMove={event => {
              const rect = event.currentTarget.getBoundingClientRect();
              const x = (event.clientX - rect.left) / rect.width * 800;
              let index = 0;
              for (let i = 1; i < plot.length; i++) if (Math.abs(plot[i].x - x) < Math.abs(plot[index].x - x)) index = i;
              setHover(index);
            }}>
            <defs><linearGradient id={gradient} x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".2"/><stop offset="100%" stopColor={color} stopOpacity=".015"/></linearGradient></defs>
            {[10, 58, 105, 153, 200].map(y => <line key={y} x1="0" x2="800" y1={y} y2={y} stroke="#e5ebe6" strokeDasharray="4 5"/>)}
            {plot.length > 1 && <path d={path + " L 800 200 L 0 200 Z"} fill={"url(#" + gradient + ")"}/>}
            <path d={path} stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" fill="none"/>
            {(hover !== undefined || plot.length === 1) && <circle cx={plot[hover || 0]?.x} cy={plot[hover || 0]?.y} r="4" fill={color}/>}
          </svg>
          <div className="chart-dates">{[...new Set([points[0].date, points[Math.floor(points.length / 2)].date, latestPoint!.date])].map(day => <span key={day}>{dateLabel(day)}</span>)}</div>
        </div>
      </div> : (selected ? selected.snapshot : known) ? <Empty label="No balance history in this range" detail="Choose a later end date to see your first recorded balance."/> :
        <Empty label="No balance history yet" detail={selected ? "Add a balance for this account to start its history." : "Add a balance snapshot or sync an account to start the chart."}
          action={<button className="button subtle small" onClick={() => open({ type: accounts.length ? "balance" : "account", targetId: selected?.account.id })}><Plus size={16}/> {accounts.length ? "Add balance" : "Add account"}</button>}/>}
    </section>
    <div className="budget-grid bottom-grid">
      <section className="panel">
        <div className="panel-heading balance-heading"><div><h2>Account balances</h2><p>Latest balances and changes over the selected period.</p></div>
          <div className="balance-actions">
            <button className="button subtle small" disabled={refreshing} onClick={() => run(updateBalances)}><RefreshCw size={15}/> {refreshing ? "Refreshing…" : "Refresh balances"}</button>
            <button className="button subtle small" onClick={() => open({ type: accounts.length ? "balance" : "account" })}><Plus size={16}/> {accounts.length ? "Add balance" : "Add account"}</button>
          </div>
        </div>
        {hasLinkedAccounts && <p className="balance-sync-note">Linked accounts sync hourly. Refresh pulls the latest balances Plaid has available.</p>}
        {!accounts.length && <Empty label="No accounts yet"/>}
        {accountTypes.filter(type => accounts.some(row => row.account.type === type)).map(type => <div className="balance-group" key={type}>
          <div className="section-kicker">{accountLabels[type]}</div>
          {accounts.filter(row => row.account.type === type).map(({ account, snapshot, stale }) => {
            const isSelected = selected?.account.id === account.id;
            const move = difference(accountHistories.get(account.id) || []);
            return <div className={"settings-row account-balance-row" + (isSelected ? " selected" : "")} key={account.id}>
              <button className="balance-chart-link" type="button" aria-pressed={isSelected} aria-label={"View balance history for " + account.name}
                onClick={() => selectHistory("account:" + account.id, true)}>
                <AccountIcon account={account}/>
                <span className="settings-main"><strong>{account.name}</strong><small>{snapshot ? (stale ? "Stale · " : "") + shortDate(snapshot.observed) : "No balance recorded"}</small></span>
                <span className="balance-values"><strong className={type === "debt" ? "debt-amount" : undefined}>{snapshot ? money(snapshot.amount) : "—"}</strong><small>{move === undefined ? "No change history" : signed(move) + " change"}</small></span>
              </button>
              <button className="icon-button" aria-label={"Record balance for " + account.name} onClick={() => open({ type: "balance", targetId: account.id })}><Plus size={17}/></button>
              <button className="icon-button" aria-label={"Add note to " + account.name} onClick={() => open({ type: "note", target: "account", targetId: account.id })}><FilePlus2 size={17}/></button>
            </div>;
          })}
        </div>)}
      </section>
      <section className="panel limit-panel">
        <div className="panel-heading">
          <h2>Contribution limits</h2>
          <button className="text-button" onClick={() => open({ type: "limits" })}>Edit limits</button>
        </div>
        <div className="contribution-table-wrap">
          <table className="contribution-table" aria-label="Contribution limits by tax year">
            <thead><tr><th scope="col">Tax year</th><th scope="col">Contributed</th><th scope="col">Limit</th><th scope="col">Left</th></tr></thead>
            <tbody>{contributionRows.map(({ plan, year, amount, limit, estimate }) => <tr key={plan + year}>
              <th scope="row">{plan} <span>{year}</span></th>
              <td>{contributionMoney(amount)}{!!estimate && <small className="contribution-estimate">Includes {contributionMoney(estimate)} estimated</small>}</td>
              <td>{contributionMoney(limit)}</td>
              <td>{contributionMoney(limit === undefined ? undefined : limit - amount)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="limit-actions">
          <button className="text-button" onClick={() => open({ type: "allocation", targetId: "rothIRA" })}><Plus size={16}/> Record contribution</button>
          {iraYearReview.length > 0 && <button className="text-button" onClick={() => open({ type: "transaction", id: iraYearReview[0].id })}>
            Assign tax year ({iraYearReview.length})
          </button>}
        </div>
      </section>
    </div>
  </div>;
}
