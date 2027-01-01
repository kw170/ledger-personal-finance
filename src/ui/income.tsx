"use client";

import { Banknote, ChevronDown, TrendingUp, Wallet } from "lucide-react";
import { incomeSummary, inReviewQueue, paycheckReview } from "@/lib/finance";
import { money, shortDate } from "@/lib/model";
import { Empty } from "./common";
import { paycheckTaxesTile, SummaryEquation, SummaryTile } from "./summary-tile";
import type { ViewProps } from "./types";

export function IncomeView({ state, month, open }: Pick<ViewProps, "state" | "month" | "open">) {
  const { deposits, otherIncome, gross, net, taxes, investing, employee401k, espp } = incomeSummary(state, month);
  const grossChecks = deposits.filter(check => check.gross !== undefined);
  const hasEstimates = grossChecks.some(check => check.estimated);
  const grossDetail = !grossChecks.length ? "From paycheck estimates or linked paystubs" :
    grossChecks.length < deposits.length ? `${grossChecks.length} of ${deposits.length} deposits${hasEstimates ? " · includes estimates" : ""}` :
    hasEstimates ? "Includes gross pay estimates" : "Recorded on linked paystubs";
  const investingDetail = investing === undefined ? "401(k) and ESPP deductions" :
    `401(k) ${money(employee401k ?? 0)} · ESPP ${money(espp ?? 0)}`;
  const tiles = [
    { label: "Gross pay", amount: gross, detail: grossDetail, Icon: Banknote, tone: "blue" },
    paycheckTaxesTile(taxes, () => open({ type: "taxes" })),
    { label: "Company investing", amount: investing, detail: investingDetail, Icon: TrendingUp, tone: "lavender" },
    { label: "Net pay", amount: net, detail: "Pay deposits received", Icon: Wallet, tone: "mint" }
  ];
  return <div className="view-stack">
    <section className="summary-totals" aria-label="Income breakdown">
      <div className="summary-grid income-summary">
        {tiles.map(tile => <SummaryTile key={tile.label} {...tile}/>)}
      </div>
      <SummaryEquation label="Net pay calculation" terms={tiles}/>
      {(grossChecks.length < deposits.length || taxes.missing > 0) &&
        <p className="income-summary-note subdued">Some deposits have incomplete paycheck details, so the totals may differ.</p>}
    </section>
    <section className="panel">
      <div className="panel-heading"><h2>Pay deposits</h2></div>
      {deposits.length ? <div className="settings-list">{deposits.map(({ row, estimated, gross, recorded, withholding, employee401k, espp }) => {
        const account = state.accounts.find(item => item.id === row.accountId);
        const taxes = recorded ?? withholding;
        const hoursReview = inReviewQueue(row) ? paycheckReview(state, row) : undefined;
        return <details className="paycheck-record" key={row.id}>
          <summary className="paycheck-summary">
            <span className="category-icon tone-mint" aria-hidden="true"><Banknote size={17}/></span>
            <span className="settings-main">
              <strong>{row.merchant}</strong>
              <small>{shortDate(row.date)}{account && " · " + account.name}</small>
              {hoursReview && <small className="attention">Needs review</small>}
            </span>
            <span className="paycheck-totals">
              <span><small>{estimated ? "Gross pay (est.)" : "Gross pay"}</small><strong className="amount">{gross === undefined ? "—" : money(gross)}</strong></span>
              <span><small>Net pay</small><strong className="amount income">{money(-row.amount)}</strong></span>
            </span>
            <ChevronDown size={18} className="paycheck-disclosure" aria-hidden="true"/>
          </summary>
          <div className="paycheck-deductions">
            <dl className="paycheck-amounts">
              <div><dt>{recorded === undefined ? "Estimated withholding" : "Recorded taxes"}</dt>
                <dd className="amount">{taxes === undefined ? "—" : money(taxes)}</dd></div>
              <div><dt>{estimated ? "ESPP (est.)" : "ESPP"}</dt><dd className="amount">{espp === undefined ? "—" : money(espp)}</dd></div>
              <div><dt>{estimated ? "401(k) (est.)" : "401(k)"}</dt>
                <dd className="amount">{employee401k === undefined ? "—" : money(employee401k)}</dd></div>
            </dl>
            <div className="paycheck-actions">
              {hoursReview && <span className="attention">{hoursReview}</span>}
              {estimated?.enteredHours && <span className="subdued">{estimated.enteredHours.regular} regular hours · {estimated.enteredHours.overtime} OT hours</span>}
              <button type="button" className="button subtle small" onClick={() => open({ type: "transaction", id: row.id })}>Edit paycheck</button>
            </div>
          </div>
        </details>;
      })}</div> : <Empty label="No pay deposits this month"/>}
    </section>
    {otherIncome.length > 0 && <section className="panel" aria-labelledby="other-income-title">
      <div className="panel-heading"><h2 id="other-income-title">Other income transactions</h2></div>
      <div className="settings-list">{otherIncome.map(row => {
        const account = state.accounts.find(item => item.id === row.accountId);
        return <button className="settings-row other-income-row" key={row.id} onClick={() => open({ type: "transaction", id: row.id })}>
          <span className="category-icon tone-mint" aria-hidden="true"><Banknote size={17}/></span>
          <span className="settings-main"><strong>{row.merchant}</strong><small>{shortDate(row.date)}{account && " · " + account.name}{row.pending && " · Pending"}</small></span>
          <strong className="amount income">{money(-row.amount)}</strong>
        </button>;
      })}</div>
    </section>}
  </div>;
}
