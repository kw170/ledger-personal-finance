"use client";

import { useState } from "react";
import { FilePlus2, Plus, Trash2 } from "lucide-react";
import { active, categoryActiveInMonth, normalize, outgoingSavingsTransfer, paycheckEstimate, paycheckReview } from "@/lib/finance";
import { FIRST_CONTRIBUTION_YEAR } from "@/lib/retirement-calendar";
import { id, money, monthOf, REGULAR_HOURS_LIMIT, shortDate, transactionKinds, type Split, type Transaction } from "@/lib/model";
import type { Change } from "@/lib/actions";
import { Amount, Check, Empty, Field, Form } from "./common";
import { Accounts, AllocationType, Categories, DateField, IraTaxYear, Remove, checked, numeric, optional, value, type EditorProps } from "./editor-controls";

export function TransactionEditor({ state, dialog, month, date, save, close, open, run }: EditorProps) {
  const row = state.transactions.find(item => item.id === dialog.id);
  const defaultDate = row?.date || (monthOf(date) === month ? date : month + "-01");
  const [transactionDate, setTransactionDate] = useState(defaultDate);
  const [kind, setKind] = useState<Transaction["kind"]>(row?.kind || "expense");
  const fullFund = row?.splits?.length === 1 && row.amount > 0 && row.splits[0].fundDirection === "withdrawal"
    ? row.splits[0].fundId : undefined;
  const [fundId, setFundId] = useState(fullFund || "");
  const [splits, setSplits] = useState<Array<{ key: string; part?: Split }>>(
    (fullFund ? [] : row?.splits || []).map((part, index) => ({ key: String(index), part }))
  );
  const [splitError, setSplitError] = useState("");
  if (!state.accounts.length) return <Empty label="Add an account first" action={<button className="button primary small" onClick={() => open({ type: "account" })}><Plus size={16}/> Add account</button>}/>;
  const imported = !!row?.source;
  const estimate = row && kind === "income" ? paycheckEstimate(state, row) : undefined;
  const hoursReview = row && estimate ? paycheckReview(state, row) : undefined;
  const importedRoth = row?.investmentContribution?.type === "rothIRA" && (kind === "transfer" || kind === "allocation");
  const partner = state.transactions.find(item => item.id === row?.transferId);
  const savingsTransfer = kind === "transfer" ? outgoingSavingsTransfer(state, row) : undefined;
  const funds = state.funds.filter(fund => !fund.archivedOn ||
    row?.splits?.some(part => part.fundId === fund.id) || savingsTransfer?.splits?.some(part => part.fundId === fund.id));
  const canUseFund = kind === "expense" && (!imported || row.amount > 0) && funds.length > 0;
  const related = row ? state.notes.filter(note => note.target === "transaction" && note.targetId === row.id) : [];
  const transactionMonth = monthOf(transactionDate);
  const priorMonth = row && monthOf(row.date) === transactionMonth;
  const categoryOptions = (original?: string) => state.categories.filter(category =>
    categoryActiveInMonth(category, transactionMonth) || (priorMonth && category.id === original));

  function useRemaining(form: HTMLFormElement | null, key: string) {
    const target = form?.elements.namedItem("amount-" + key);
    if (!form || !(target instanceof HTMLInputElement)) return;
    try {
      const data = new FormData(form);
      const total = imported ? Math.abs(row.amount) : numeric(data, "amount");
      const allocated = splits.reduce((sum, split) => {
        const field = "amount-" + split.key;
        if (split.key === key || !value(data, field)) return sum;
        const amount = numeric(data, field);
        if (amount < 0) throw new Error("Enter positive split amounts.");
        return sum + amount;
      }, 0);
      if (!allocated) throw new Error("Enter another split amount first.");
      if (total <= allocated) throw new Error("There’s no balance left for this split. Check the other amounts.");
      target.value = ((total - allocated) / 100).toFixed(2);
      setSplitError("");
    } catch (error) {
      setSplitError(error instanceof Error ? error.message : "Could not calculate the remaining balance.");
    }
  }

  return <>
    {row && partner && <div className="editor-callout"><strong>{row.transferStatus === "confirmed" ? "Confirmed transfer" : "Suggested transfer"}</strong>
      <span>{partner.merchant} · {shortDate(partner.date)} · {money(Math.abs(partner.amount))}</span>
      <div className="inline-actions">{row.transferStatus !== "confirmed" && <button className="button primary small" onClick={() => run(async () => { await save([{ op: "transfer", id: row.id, confirm: true }], "Transfer confirmed."); close(); })}>Confirm</button>}
        <button className="button subtle small" onClick={() => run(async () => { await save([{ op: "transfer", id: row.id, confirm: false }], "Transfer match undone."); close(); })}>Undo match</button></div></div>}
    {!row?.manual && row?.investmentContribution?.type === "review" && <div className="editor-callout">
      <span>If this was your own retirement contribution, {partner ? "undo the transfer match, then choose" : "choose"} Allocation and select its contribution type.</span>
    </div>}
    <Form submit={async data => {
      const magnitude = imported ? Math.abs(row.amount) : numeric(data, "amount");
      if (magnitude <= 0) throw new Error("Enter an amount greater than zero.");
      const amount = imported ? row.amount : kind === "income" || kind === "refund" || checked(data, "inflow") ? -magnitude : magnitude;
      const parts = kind === "expense" ? splits.map(({ key }) => {
        const [slot, targetId] = value(data, "target-" + key).split(":");
        const part: Split = { amount: Math.sign(amount) * numeric(data, "amount-" + key) };
        if (slot === "category") part.categoryId = targetId;
        else { part.fundId = targetId; part.fundDirection = slot === "save" ? "contribution" : "withdrawal"; }
        return part;
      }) : [];
      if (canUseFund && fundId && !parts.length) parts.push({ amount, fundId, fundDirection: "withdrawal" });
      if (parts.length && parts.reduce((sum, part) => sum + part.amount, 0) !== amount) throw new Error("Split amounts must add up to the transaction total.");
      const categoryId = kind === "expense" && !parts.length ? optional(data, "categoryId") : partner ? row?.categoryId : undefined;
      const merchant = value(data, "merchant");
      const categoryChanged = kind !== row?.kind || categoryId !== row?.categoryId || parts.length > 0 || !!row?.splits?.length;
      const confirmCategory = checked(data, "confirmCategory") || checked(data, "rule");
      const taxYear = Number(value(data, "taxYear")) || undefined;
      let paycheckHoursBreakdown = row?.paycheckHoursBreakdown;
      if (estimate) {
        const regular = optional(data, "regularHours");
        const overtime = optional(data, "overtimeHours");
        if ((regular === undefined) !== (overtime === undefined)) {
          throw new Error("Enter both regular and overtime hours, using 0 where needed.");
        }
        paycheckHoursBreakdown = regular === undefined ? undefined : { regular: Number(regular), overtime: Number(overtime) };
      }
      const patch: Transaction = { ...row, id: row?.id || id(), date: imported ? row.date : value(data, "date"), merchant,
        accountId: imported ? row.accountId : value(data, "accountId"), amount, kind, categoryId,
        cardPayment: imported || kind === "none" ? row?.cardPayment : kind === "transfer" && checked(data, "cardPayment"),
        pending: imported ? row.pending : checked(data, "pending"), manual: !checked(data, "autoMatch") && (categoryChanged || confirmCategory || !!row?.manual),
        review: !row && kind === "expense" && !categoryId && !parts.length,
        reviewed: !!row,
        splits: parts.length ? parts : undefined, note: optional(data, "note"), refundFor: kind === "refund" ? optional(data, "refundFor") : undefined,
        allocation: kind === "allocation" ? optional(data, "allocation") as Transaction["allocation"] : undefined,
        taxYear: importedRoth && taxYear === row?.investmentContribution?.taxYear ? undefined : taxYear,
        paycheckHours: estimate ? undefined : row?.paycheckHours, paycheckHoursBreakdown,
        eligibleGrossOverride: estimate ? (optional(data, "eligibleGrossOverride") ? numeric(data, "eligibleGrossOverride") : undefined) : row?.eligibleGrossOverride,
        esppSale: kind === "income" && checked(data, "esppSale")
      };
      const changes: Change[] = [{ op: "save", collection: "transactions", value: patch }];
      const contributionFund = optional(data, "contributionFund");
      if (row && savingsTransfer && contributionFund !== savingsTransfer.splits?.[0]?.fundId) {
        changes.push({ op: "fundTransfer", id: row.id, fundId: contributionFund });
      }
      if (checked(data, "rule") && categoryId) {
        const existing = state.rules.find(rule => normalize(rule.merchant) === normalize(merchant));
        changes.push({ op: "save", collection: "rules", value: { id: existing?.id || id(), merchant, categoryId } });
      }
      await save(changes, "Transaction saved."); close();
    }} actions={row && !row.source && !partner && <Remove remove={async () => { await save([{ op: "delete", collection: "transactions", id: row.id }], "Transaction deleted."); close(); }}/>}>
      <Field label="Merchant or description"><input name="merchant" defaultValue={row?.merchant} required maxLength={150}/></Field>
      {imported ? <div className="editor-callout"><span>{shortDate(row.date)} · {state.accounts.find(account => account.id === row.accountId)?.name} · {money(row.amount)}{row.pending ? " · Pending" : ""}</span></div> :
        <div className="form-grid"><Accounts state={state} selected={row?.accountId || (state.accounts.length === 1 ? state.accounts[0].id : undefined)}/><DateField date={defaultDate} onChange={setTransactionDate}/></div>}
      <div className="form-grid">
        {!imported && <Field label="Amount"><Amount value={row ? Math.abs(row.amount) : undefined}/></Field>}
        <Field label="Transaction type"><select value={kind} onChange={event => setKind(event.target.value as Transaction["kind"])} disabled={!!partner}>
          {transactionKinds.filter(item => !row?.cardPayment || item === "transfer" || item === "none").map(item => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}</select></Field>
      </div>
      {kind === "none" && <p className="subdued">This transaction stays in your history and is excluded from the monthly budget.</p>}
      {!imported && kind === "none" && <Check name="inflow" checked={!!row && row.amount < 0}>Money received</Check>}
      {!imported && kind === "transfer" && <><Check name="inflow" checked={!!row && row.amount < 0}>Incoming transfer</Check><Check name="cardPayment" checked={row?.cardPayment}>Credit card payment</Check><Check name="autoMatch" checked={!row || !row.manual}>Look for the other side of this transfer</Check></>}
      {savingsTransfer && funds.length > 0 && <>
        <Field label="Savings contribution"><select name="contributionFund" defaultValue={savingsTransfer.splits?.[0]?.fundId || ""}>
          <option value="">No savings contribution</option>
          {funds.map(fund => <option key={fund.id} value={fund.id}>{fund.name}</option>)}
        </select></Field>
        <p className="subdued">Records the outgoing amount once in the selected fund.</p>
      </>}
      {canUseFund && !splits.length && <Field label="Paid from"><select name="fundId" value={fundId} onChange={event => setFundId(event.target.value)}>
        <option value="">Monthly budget</option>
        <optgroup label="Savings funds">{funds.map(fund => <option key={fund.id} value={fund.id}>{fund.name}</option>)}</optgroup>
      </select></Field>}
      {kind === "expense" && !splits.length && !(canUseFund && fundId) && <><Categories categories={categoryOptions(row?.categoryId)} selected={row?.categoryId}/>{row?.review && row.categoryId && <Check name="confirmCategory">Confirm the selected category</Check>}<Check name="rule">Use this category for future transactions from this merchant</Check></>}
      {canUseFund && fundId && !splits.length && <p className="subdued">This expense will appear in the fund’s activity and stay out of your category budgets.</p>}
      {kind === "expense" && !(canUseFund && fundId && !splits.length) && <>
        {splits.map(({ key, part }, index) => {
          const selected = part?.categoryId ? "category:" + part.categoryId : part?.fundId ? (part.fundDirection === "contribution" ? "save:" : "withdraw:") + part.fundId : "";
          return <div className="split-row" key={key} onChange={() => setSplitError("")}>
            <Field label={"Split " + (index + 1)}><select name={"target-" + key} defaultValue={selected} required>
              <option value="">Choose destination</option>
              <optgroup label="Categories">{categoryOptions(part?.categoryId).map(category => <option key={category.id} value={"category:" + category.id}>{category.name}</option>)}</optgroup>
              <optgroup label="Savings funds">{funds.flatMap(fund => [<option key={"save:" + fund.id} value={"save:" + fund.id}>{fund.name} contribution</option>, <option key={"withdraw:" + fund.id} value={"withdraw:" + fund.id}>{fund.name} withdrawal</option>])}</optgroup>
            </select></Field><Field label="Amount"><Amount name={"amount-" + key} value={part && Math.abs(part.amount)}/></Field>
            <button className="icon-button" type="button" aria-label={"Remove split " + (index + 1)} onClick={() => {
              setSplits(splits.filter(item => item.key !== key));
              setSplitError("");
            }}><Trash2 size={17}/></button>
            {index > 0 && <button className="text-button split-remaining" type="button"
              aria-label={"Use remaining for split " + (index + 1)} onClick={event => useRemaining(event.currentTarget.form, key)}>Use remaining</button>}
          </div>;
        })}
        {splitError && <p className="form-error" role="alert">{splitError}</p>}
        <button className="text-button align-start" type="button" onClick={() => setSplits([...splits, { key: id() }])}><Plus size={16}/> {splits.length ? "Add split" : "Split transaction"}</button>
      </>}
      {kind === "refund" && <Field label="Original purchase"><select name="refundFor" defaultValue={row?.refundFor || ""} required>
        <option value="">Choose purchase</option>{active(state).filter(item => item.id !== row?.id && (item.kind === "expense" || item.kind === "none" && item.id === row?.refundFor) && item.amount > 0)
          .sort((a, b) => b.date.localeCompare(a.date)).map(item => <option key={item.id} value={item.id}>{shortDate(item.date)} · {item.merchant} · {money(item.amount)}</option>)}
      </select></Field>}
      {kind === "allocation" && <AllocationType selected={row?.allocation}/>}
      {importedRoth && row ? <IraTaxYear date={row.date} selected={row.taxYear ?? row.investmentContribution?.taxYear}/> :
        kind === "allocation" && <Field label="Contribution tax year"><input name="taxYear" type="number" min={FIRST_CONTRIBUTION_YEAR}
          max="2199" placeholder={(row?.date || defaultDate).slice(0, 4)} defaultValue={row?.taxYear ?? row?.investmentContribution?.taxYear}/></Field>}
      {estimate && <>
        {hoursReview && <div className="editor-callout"><strong>Review paycheck hours</strong><span>{hoursReview}</span></div>}
        <fieldset className="form-grid">
          <legend className="section-kicker">Paycheck hours</legend>
          <Field label="Regular hours"><input name="regularHours" type="number" min="0" max={REGULAR_HOURS_LIMIT} step=".01" inputMode="decimal"
            placeholder={String(estimate.typicalHours.regular)} defaultValue={estimate.enteredHours?.regular}/></Field>
          <Field label="Overtime hours"><input name="overtimeHours" type="number" min="0" max="744" step=".01" inputMode="decimal"
            placeholder={String(estimate.typicalHours.overtime)} defaultValue={estimate.enteredHours?.overtime}/></Field>
        </fieldset>
        <p className="subdued">Enter hours for the whole paycheck. Hours above {REGULAR_HOURS_LIMIT} go in overtime.</p>
        <Field label="Eligible gross pay override"><Amount name="eligibleGrossOverride" value={row?.eligibleGrossOverride} optional/></Field>
        <p className="subdued">A gross pay override takes priority over hours and can include bonuses.</p>
      </>}
      {kind === "income" && <Check name="esppSale" checked={row?.esppSale}>ESPP sale proceeds</Check>}
      {!imported && <Check name="pending" checked={row?.pending}>Pending transaction</Check>}
      <Field label="Transaction note"><textarea name="note" rows={3} defaultValue={row?.note} placeholder="Add a note…" maxLength={8000}/></Field>
      {!!related.length && <div className="inline-actions">{related.map(note => <button type="button" className="text-button" key={note.id} onClick={() => open({ type: "note", id: note.id })}><FilePlus2 size={16}/>{note.title}</button>)}</div>}
    </Form>
  </>;
}
