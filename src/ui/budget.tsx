"use client";

import { useRef, useState } from "react";
import {
  ArrowUpRight, Banknote, ChevronRight,
  Coins, FilePlus2, PiggyBank, Plus, SlidersHorizontal, TrendingUp, Wallet
} from "lucide-react";
import { fundBalance, fundHistory, monthlyBudget, monthlySummary, pace, total } from "@/lib/finance";
import { daysInMonth, money, monthLabel, monthOf, shortDate } from "@/lib/model";
import { CategoryIcon, Empty, Progress } from "./common";
import { FundIcon } from "./fund-icon";
import { paycheckTaxesTile, SummaryEquation, SummaryTile } from "./summary-tile";
import type { ViewProps } from "./types";

const categoryColors = ["#3e8568", "#4f83a4", "#868f46", "#c17d3e", "#8765a8", "#4c9a94", "#b55e77", "#a07157"];
const pieRadius = 39;
const pieCircumference = 2 * Math.PI * pieRadius;
const budgetMoney = (amount: number) => money(amount, amount % 100 !== 0);
const goalPercent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
export function BudgetView({ state, date, month, open, showIncome, forecast }: ViewProps & { showIncome: () => void; forecast: boolean }) {
  const budgets = monthlyBudget(state, month).map(row => {
    const spent = forecast && row.fixed && row.budget > 0 ? Math.max(row.spent, row.budget) : row.spent;
    return { ...row, actual: row.spent, spent, remaining: row.budget - spent };
  }).sort((a, b) => b.spent - a.spent || b.budget - a.budget);
  const summary = monthlySummary(state, month);
  const forecastSpending = total(budgets, row => row.spent - row.actual);
  const spending = summary.spending + forecastSpending;
  const { investments, estimatedInvestments, paychecks, fundSavings } = summary;
  const visibleFunds = fundSavings.filter(({ fund }) => month >= monthOf(fund.openDate) &&
    (!fund.archivedOn || month < monthOf(fund.archivedOn)));
  const savings = forecast ? total(fundSavings, row => row.projected) : summary.funds;
  const investmentRows = [
    { name: "Brokerage", amount: investments.brokerage },
    { name: "Roth IRA", amount: investments.rothIRA }
  ].filter(row => row.amount > 0);
  const companyInvestmentRows = [
    { name: "401(k)", amount: investments.employee401k, estimated: estimatedInvestments.employee401k },
    { name: "ESPP", amount: investments.espp, estimated: estimatedInvestments.espp }
  ].filter(row => row.amount > 0);
  const available = budgets.reduce((sum, row) => sum + row.budget, 0);
  const used = Math.max(0, spending);
  const ratio = available ? Math.round(used / available * 100) : 0;
  const [categoryId, select] = useState<string>();
  const [expanded, setExpanded] = useState<string>();
  const [fundView, setFundView] = useState<"balance" | "saved">("saved");
  const mobileDetails = useRef<HTMLDivElement>(null);
  const investmentsPanel = useRef<HTMLElement>(null);
  const selected = budgets.find(row => row.id === categoryId) || budgets[0];
  const pieCategories = budgets.filter(row => row.spent > 0).map(row => {
    const index = state.categories.findIndex(category => category.id === row.id);
    const color = index < 0 ? "#808b93" : categoryColors[index] ?? `hsl(${index * 137.5 % 360} 42% 48%)`;
    return { ...row, color };
  });
  const pieSpent = pieCategories.reduce((sum, row) => sum + row.spent, 0);
  const selectedSlice = pieCategories.find(row => row.id === selected?.id);
  const selectedShare = selectedSlice ? (selectedSlice.spent / pieSpent) * 100 : 0;
  let pieOffset = 0;
  const slices = pieCategories.map(row => {
    const length = row.spent / pieSpent * pieCircumference;
    const gap = pieCategories.length === 1 ? 0 : Math.min(2.4, length * 0.22);
    const offset = pieOffset + gap / 2;
    pieOffset += length;
    return { ...row, length: length - gap, offset };
  });

  const openCategoryFromChart = (id: string) => {
    select(id);
    setExpanded(id);
    requestAnimationFrame(() => {
      const details = mobileDetails.current;
      if (details?.getClientRects().length) details.scrollIntoView({ block: "start" });
    });
  };
  const selectCategory = (id: string) => {
    select(id);
    setExpanded(expanded === id ? undefined : id);
  };
  const monthEnd = month + "-" + daysInMonth(month);
  const asOf = date.slice(0, 7) === month ? date : monthEnd;
  const otherAllocations = summary.allocations - summary.invested;
  const grossTile = { label: "Gross pay", amount: paychecks.gross, Icon: Banknote, tone: "blue", click: showIncome,
    detail: paychecks.gross === undefined ? "From paycheck estimates or linked paystubs" :
      paychecks.estimated ? "Includes gross pay estimates" : "Before taxes and payroll deductions" };
  const taxesTile = paycheckTaxesTile(paychecks.taxes, () => open({ type: "taxes", targetId: "budget" }));
  const deductions = [
    { label: forecast ? "Projected spending" : "Spent", amount: spending, detail: available ? ratio + "% of monthly budget" : "Across expense categories", Icon: Wallet, tone: "peach" },
    { label: forecast ? "Projected savings" : "Saved", amount: savings,
      detail: forecast ? "Includes remaining monthly savings goals" : "Savings fund contributions", Icon: PiggyBank, tone: "lavender" },
    { label: "Invested", amount: summary.invested, detail: "Company and personal contributions", Icon: TrendingUp, tone: "blue",
      click: () => investmentsPanel.current?.scrollIntoView({ block: "start" }) }
  ];
  const overflow = summary.overflow - forecastSpending - (savings - summary.funds);
  const overflowTile = { label: forecast ? "Projected overflow" : "Overflow", amount: overflow,
    detail: overflow < 0 ? "Shortfall for the month" : "Remaining for the month", Icon: Coins, tone: "mint", featured: true, highlightNegative: true,
    click: forecast ? undefined : () => open({ type: "income" }) };
  const incomeTerms = paychecks.gross === undefined ? [{ label: "Income received", amount: summary.netIncome }] : [
    grossTile,
    ...(taxesTile.amount === undefined ? [] : [taxesTile]),
    ...(summary.otherIncome ? [{ label: "Other income", amount: summary.otherIncome, operator: "+" as const }] : []),
    ...(paychecks.adjustment ? [{ label: "Paycheck adjustment", amount: paychecks.adjustment, operator: "+" as const }] : [])
  ];
  const equation = [
    ...incomeTerms,
    ...deductions,
    ...(otherAllocations !== 0 ? [{ label: "Other allocations", amount: otherAllocations }] : []),
    overflowTile
  ];
  function detail(row: typeof selected) {
    if (!row) return null;
    return <>
      <div className="detail-intro">
        <div className="category-heading"><CategoryIcon icon={row.icon} color={row.color}/><div><h3>{row.name}</h3><p>{row.rows.length} {row.rows.length === 1 ? "transaction" : "transactions"}</p></div></div>
        <div className="detail-total"><strong>{money(row.spent)}</strong>{(row.budget > 0 || row.monthOnly) && <span>of {budgetMoney(row.budget)}</span>}</div>
        {row.spent !== row.actual && <p className="subdued forecast-detail">{money(row.actual)} spent · {money(row.spent - row.actual)} projected</p>}
        <Progress used={row.spent} target={row.budget} tone={!row.fixed && row.spent > row.budget ? "amber" : "green"}/>
        <div className="detail-foot"><span>{row.budget || row.monthOnly ? row.fixed ? money(Math.max(0, row.remaining)) + " remaining" :
          money(Math.abs(row.remaining)) + (row.remaining < 0 ? " over budget" : " remaining") : "No budget set"}</span>
          {row.budget > 0 && <span>{Math.round(row.spent / row.budget * 100)}% used</span>}</div>
      </div>
      <div className="detail-transactions">
        <div className="section-kicker">Transactions</div>
        {row.rows.length ? [...row.rows].sort((a, b) => b.row.date.localeCompare(a.row.date)).map(({ row: item, amount }, index) =>
          <button className="detail-row" key={item.id + index} onClick={() => open({ type: "transaction", id: item.id })}>
            <span className="detail-date">{shortDate(item.date)}</span>
            <span className="detail-merchant"><strong>{item.merchant}</strong><span>{state.accounts.find(account => account.id === item.accountId)?.name}{item.note ? " · " + item.note : ""}</span></span>
            <span className="detail-amount"><strong>{money(amount)}</strong>{item.pending && <span className="pending-label">Pending</span>}</span>
          </button>) : <p className="subdued note-empty">There are no transactions in this category.</p>}
      </div>
      <div className="detail-actions">
        {row.id && <button className="text-button" onClick={() => open({ type: "budget", id: row.id })}>Edit budget <ArrowUpRight size={14}/></button>}
        <button className="text-button" onClick={() => open({ type: "note", target: row.id ? "category" : "month", targetId: row.id || month })}><FilePlus2 size={15}/> Add note</button>
      </div>
    </>;
  }
  return <div className="view-stack">
    <section className="summary-totals" aria-label="Monthly totals">
      <div className="summary-grid budget-summary">
        {[grossTile, taxesTile, ...deductions, overflowTile].map(tile => <SummaryTile key={tile.label} {...tile}/>)}
      </div>
      <SummaryEquation label="Overflow calculation" terms={equation}/>
      {forecast && <p className="subdued forecast-detail">Forecast fills fixed expense budgets and monthly savings goals.</p>}
    </section>
    <div className="budget-grid">
      <section className="panel category-panel">
        <div className="panel-heading">
          <div><h2>Category budgets</h2><p>Spending against your plan for {monthLabel(month).split(" ")[0]}.</p></div>
          <button className="button subtle small" onClick={() => open({ type: "budget" })}><SlidersHorizontal size={15}/><span>Edit budgets</span></button>
        </div>
        {budgets.length ? <>
          <div className="budget-overview">
            <div><strong>{money(used)}</strong><span> {forecast ? "projected of" : "spent of"} {budgetMoney(available)}</span></div><span>{money(Math.abs(available - used))} {available >= used ? "left" : "over"}</span>
            {!!slices.length && <figure className="budget-pie" aria-label="Category shares of monthly spending">
              <div className="budget-pie-chart">
                <svg viewBox="0 0 100 100" className="budget-pie-ring" role="group" aria-label="Select a category">
                  {slices.map(row => <circle key={row.id} className="budget-pie-slice" role="button" tabIndex={0}
                    aria-label={row.name + " · " + money(row.spent)} aria-pressed={row.id === selected?.id}
                    cx="50" cy="50" r={pieRadius} fill="none" stroke={row.color}
                    strokeDasharray={`${row.length} ${pieCircumference - row.length}`} strokeDashoffset={-row.offset}
                    transform="rotate(-90 50 50)" onClick={() => openCategoryFromChart(row.id)} onKeyDown={event => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      openCategoryFromChart(row.id);
                    }}>
                    <title>{row.name + " · " + money(row.spent)}</title>
                  </circle>)}
                </svg>
                {selectedSlice && <div className="budget-pie-center" aria-hidden="true">
                  <strong>{selectedShare < 1 ? "<1%" : Math.round(selectedShare) + "%"}</strong>
                  <span title={selectedSlice.name}>{selectedSlice.name}</span>
                </div>}
              </div>
            </figure>}
          </div>
          <div className="budget-table" role="table" aria-label="Category budgets">
            <div className="budget-columns table-labels" role="row"><span role="columnheader">Category</span><span role="columnheader">{forecast ? "Forecast" : "Spent"}</span><span role="columnheader">Budget</span><span role="columnheader">Used</span><span/></div>
            {budgets.map(row => {
              const rate = row.budget > 0 ? Math.round(row.spent / row.budget * 100) : 0;
              const status = pace(row.spent, row.budget, month, row.fixed, date);
              const warn = !!status;
              const warning = status === "At limit" && row.remaining < 0
                ? "Over by " + budgetMoney(-row.remaining) : status;
              return <div className="budget-record" role="rowgroup" key={row.id}>
                <button className={"budget-columns category-row" + (selected?.id === row.id ? " selected" : "")}
                  aria-expanded={expanded === row.id}
                  onClick={() => selectCategory(row.id)}>
                  <span className="category-cell">
                    <CategoryIcon icon={row.icon} color={row.color}/>
                    <span className="category-label"><strong>{row.name}</strong>
                      {warning && <small className="category-warning">{warning}</small>}
                    </span>
                  </span>
                  <span className="amount">{money(row.spent)}</span>
                  <span className="amount subdued">{row.budget || row.monthOnly ? budgetMoney(row.budget) : "—"}</span>
                  <span className={"budget-pace" + (warn ? " attention" : "")}>
                    <Progress used={row.spent} target={row.budget} tone={warn ? "amber" : "green"}/>
                    <span>{row.budget ? rate + "%" : "—"}</span>
                  </span>
                  <ChevronRight size={16} className="category-arrow"/>
                </button>
                {expanded === row.id && <div className="mobile-details" ref={mobileDetails}>{detail(row)}</div>}
              </div>;
            })}
          </div>
        </> : <Empty label="Plan your first category" detail="Create a category and set its monthly spending target." action={<button className="button primary small" onClick={() => open({ type: "category" })}><Plus size={16}/> Add category</button>}/>}
      </section>
      <section className="panel breakdown-panel" aria-label="Selected category details">
        <div className="panel-heading"><div><h2>Category details</h2><p>What makes up the total.</p></div><span className="panel-heading-icon"><Wallet size={18}/></span></div>
        {selected ? detail(selected) : <Empty label="No category selected" detail="Add a category to see its transactions here."/>}
      </section>
    </div>
    <section className="panel funds-panel">
      <div className="panel-heading">
        <div><h2>Savings funds</h2><p>{fundView === "saved" ? (forecast ? "Projected contributions in " : "Contributions in ") + monthLabel(month) : "Track the money you’ve set aside."}</p></div>
        <button className="button subtle small" onClick={() => open({ type: "fund" })}><Plus size={16}/> New fund</button>
      </div>
      {visibleFunds.length ? <>
        <div className="range-tabs fund-view-tabs" role="group" aria-label="Savings fund view">
          <button type="button" aria-pressed={fundView === "saved"} className={fundView === "saved" ? "active-range" : ""}
            onClick={() => setFundView("saved")}>{forecast ? "Projected savings" : "Saved this month"}</button>
          <button type="button" aria-pressed={fundView === "balance"} className={fundView === "balance" ? "active-range" : ""}
            onClick={() => setFundView("balance")}>Balance</button>
        </div>
        <div className="fund-grid">{visibleFunds.map(({ fund, saved, projected }) => {
          const showingBalance = fundView === "balance";
          const amount = showingBalance ? fundBalance(state, fund.id, asOf) : forecast ? projected : saved;
          const goal = showingBalance ? fund.target : fund.monthlyGoal;
          return <button className="fund-card" key={fund.id} onClick={() => open({ type: "fundHistory", id: fund.id })}>
            <span className="fund-card-heading"><FundIcon fund={fund}/><strong>{fund.name}</strong></span>
            {amount === undefined ? <span className="fund-card-detail">No balance recorded</span> :
              <strong className="fund-card-amount">{money(amount, !showingBalance || !!fund.accountId)}</strong>}
            {!!goal && amount !== undefined && <div className="fund-card-progress">
              <div className="fund-card-goal">
                <span>{budgetMoney(goal)} {showingBalance ? "goal" : "monthly goal"}</span>
                {showingBalance && <strong>{goalPercent.format(Math.max(0, amount) / goal)}</strong>}
              </div>
              <Progress used={amount} target={goal}/>
            </div>}
            {!showingBalance && amount !== saved && <span className="fund-card-detail">{money(saved)} saved so far</span>}
            {showingBalance && !fund.accountId && !goal && <span className="fund-card-detail">{fundHistory(state, fund.id).length} entries</span>}
          </button>;
        })}</div>
      </> : <Empty label="No savings funds yet" detail="Set a goal or start tracking a savings pot."/>}
    </section>
    <section className="panel investments-panel" ref={investmentsPanel} aria-labelledby="monthly-investments-heading">
      <div className="panel-heading">
        <div><h2 id="monthly-investments-heading">Investments</h2><p>Contributions in {monthLabel(month)}</p></div>
        <button className="button subtle small" onClick={() => open({ type: "allocation", targetId: "brokerage" })}><Plus size={16}/> Add contribution</button>
      </div>
      {investmentRows.length > 0 || companyInvestmentRows.length > 0 ? <dl className="settings-list">
        <div className="settings-row"><dt className="settings-main"><strong>Total invested</strong></dt><dd className="amount income"><strong>{money(summary.invested)}</strong></dd></div>
        {investmentRows.map(row => <div className="settings-row" key={row.name}>
          <dt className="settings-main">{row.name}</dt>
          <dd className="amount">{money(row.amount)}</dd>
        </div>)}
        {companyInvestmentRows.length > 0 && <>
          <div className="settings-row">
            <dt className="settings-main"><strong>Company investing</strong></dt><dd className="amount"><strong>{money(summary.payrollInvested)}</strong></dd>
          </div>
          {companyInvestmentRows.map(row => <div className="settings-row investment-component" key={row.name}>
            <dt className="settings-main">{row.name}{!!row.estimated && <small>{money(row.estimated)} estimated</small>}</dt>
            <dd className="amount">{money(row.amount)}</dd>
          </div>)}
        </>}
      </dl> : <Empty label="No investment contributions this month"/>}
    </section>
  </div>;
}
