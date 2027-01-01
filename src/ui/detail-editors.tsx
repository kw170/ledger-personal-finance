"use client";
import { useState } from "react";
import { FilePlus2, Plus } from "lucide-react";
import { active, categoryActiveInMonth, fundBalance, fundHistory } from "@/lib/finance";
import { daysInMonth, id, money, monthOf, shortDate, FIRST_MONTH, LAST_MONTH, START, type Fund, type Note } from "@/lib/model";
import { Amount, Check, Empty, Field, Form, Progress } from "./common";
import { Remove, checked, numeric, value, type EditorProps } from "./editor-controls";

export function BudgetEditor({ state, month, dialog, save, close, open }: EditorProps) {
  const explicit = state.budgets.find(row => row.id === dialog.targetId);
  const [category, setCategory] = useState(dialog.id || explicit?.categoryId ||
    state.categories.find(item => categoryActiveInMonth(item, month))?.id || state.categories[0]?.id || "");
  const [effective, setEffective] = useState(explicit?.month || month);
  const [scope, setScope] = useState(explicit ? !!explicit.monthOnly : undefined);
  const override = state.budgets.find(row => row.categoryId === category && row.month === effective && row.monthOnly);
  const monthOnly = scope ?? !!override;
  const scheduled = state.budgets.filter(row => row.categoryId === category && row.month <= effective && !row.monthOnly)
    .sort((a, b) => b.month.localeCompare(a.month))[0];
  const existing = monthOnly ? override ?? scheduled : scheduled;
  const categoryLastMonth = state.categories.find(row => row.id === category)?.lastMonth;
  if (!state.categories.length) return <Empty label="Add a category first" action={<button className="button primary small" onClick={() => open({ type: "category" })}>Add category</button>}/>;
  return <Form actions={monthOnly && override && <Remove remove={async () => {
    await save([{ op: "delete", collection: "budgets", id: override.id }], "Month override removed.");
    close();
  }}/>} submit={async data => {
    const exact = state.budgets.find(row => row.categoryId === category && row.month === effective && !!row.monthOnly === monthOnly);
    await save([{ op: "save", collection: "budgets", value: { id: exact?.id || id(), categoryId: category,
      month: effective, amount: numeric(data, "amount"), rollover: !monthOnly && checked(data, "rollover"), monthOnly } }], "Budget saved.");
    close();
  }}>
    <Field label="Category"><select value={category} onChange={event => setCategory(event.target.value)}>{state.categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
    <Field label="Effective month"><input type="month" min={FIRST_MONTH} max={categoryLastMonth || LAST_MONTH} value={effective} onChange={event => setEffective(event.target.value)} required/></Field>
    <Field label="Applies to"><select value={monthOnly ? "month" : "schedule"} onChange={event => setScope(event.target.value === "month")}>
      <option value="schedule">This month and following months</option><option value="month">This month only</option>
    </select></Field>
    <Field label="Monthly amount"><Amount key={existing?.id || category} value={existing?.amount}/></Field>
    {!monthOnly && <Check key={(existing?.id || category) + "-r"} name="rollover" checked={existing?.rollover}>Roll unused money into the following month</Check>}
  </Form>;
}

export function FundActivity({ fund, state, date, month, open }: EditorProps & { fund: Fund }) {
  const through = monthOf(date) === month ? date : month + "-" + daysInMonth(month);
  const amount = fundBalance(state, fund.id, through);
  const account = state.accounts.find(account => account.id === fund.accountId);
  const entries = fundHistory(state, fund.id);
  const remaining = amount === undefined ? undefined : Math.max(0, (fund.target || 0) - amount);
  const months = fund.targetDate ? Math.max(1, Math.ceil((Date.parse(fund.targetDate) - Date.parse(through)) / (30.44 * 86400000))) : 1;
  const elapsed = (Date.parse(through) - Date.parse(fund.openDate)) / Math.max(1, Date.parse(fund.targetDate || through) - Date.parse(fund.openDate));
  const targetPace = fund.opening + Math.max(0, (fund.target || 0) - fund.opening) * Math.min(1, Math.max(0, elapsed));
  return <div className="fund-activity">
    <div className="editor-callout"><strong>{fund.name} · {amount === undefined ? "No balance recorded" : money(amount)}</strong>
      {account && <span>Balance from {account.name}. Fund entries track contributions and withdrawals separately.</span>}
      {fund.target !== undefined && <>{amount !== undefined && <Progress used={amount} target={fund.target}/>}<span>{money(fund.target)} goal{fund.targetDate ? " · " + shortDate(fund.targetDate) + ", " + fund.targetDate.slice(0, 4) : ""}</span></>}
      {!!fund.target && fund.targetDate && amount !== undefined && remaining !== undefined &&
        <span>{remaining === 0 ? "Goal reached" : (account ? "" : (amount >= targetPace ? "On pace" : "Behind pace") + " · ") +
          money(Math.ceil(remaining / months)) + " needed per month"}</span>}
    </div>
    <div className="inline-actions">
      {!fund.archivedOn && <button className="button primary small" onClick={() => open({ type: "fundEntry", targetId: fund.id })}><Plus size={16}/> Entry</button>}
      <button className="button subtle small" onClick={() => open({ type: "fund", id: fund.id })}>Edit fund</button>
      <button className="button subtle small" onClick={() => open({ type: "note", target: "fund", targetId: fund.id })}><FilePlus2 size={16}/> Note</button>
    </div>
    {entries.length ? entries.map(entry => <button className="settings-row editor-line" key={entry.id} onClick={() => open(entry.transactionId ?
      { type: "transaction", id: entry.transactionId } : { type: "fundEntry", id: entry.id, targetId: fund.id })}>
      <span className="settings-main"><strong>{entry.merchant}</strong><small>{shortDate(entry.date)}{entry.pending ? " · Pending" : ""}{entry.note ? " · " + entry.note : ""}</small></span>
      <strong>{entry.direction === "contribution" ? "+" + money(entry.amount) : money(-entry.amount)}</strong>
    </button>) : <p className="subdued">There are no entries in this fund.</p>}
  </div>;
}

export function NoteEditor({ state, dialog, month, date, save, close }: EditorProps) {
  const existing = state.notes.find(item => item.id === dialog.id);
  const [target, setTarget] = useState<Note["target"]>(existing?.target || dialog.target);
  const linked = existing?.targetId || dialog.targetId;
  const choices = target === "account" ? state.accounts : target === "fund" ? state.funds : target === "category" ? state.categories :
    target === "transaction" ? active(state).map(row => ({ id: row.id, name: row.merchant + " · " + shortDate(row.date) })) : [];
  return <Form submit={async data => {
    await save([{ op: "save", collection: "notes", value: { id: existing?.id || id(), title: value(data, "title"),
      body: value(data, "body"), date: existing?.date || [START, date].sort()[1], target, targetId: target ? value(data, "targetId") : undefined } }], "Note saved."); close();
  }} actions={existing && <Remove remove={async () => { await save([{ op: "delete", collection: "notes", id: existing.id }], "Note deleted."); close(); }}/>}>
    <Field label="Title"><input name="title" defaultValue={existing?.title} required maxLength={150}/></Field>
    <Field label="Note"><textarea name="body" defaultValue={existing?.body} required rows={5} maxLength={8000}/></Field>
    <Field label="Attach to"><select value={target || ""} onChange={event => setTarget((event.target.value || undefined) as Note["target"])}>
      <option value="">Standalone note</option>{["transaction", "month", "category", "fund", "account"].map(type => <option key={type} value={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}
    </select></Field>
    {target === "month" ? <Field label="Month"><input type="month" min={FIRST_MONTH} max={LAST_MONTH} name="targetId" defaultValue={linked?.match(/^\d{4}-\d{2}$/) ? linked : month} required/></Field> :
      !!target && <Field label="Linked record"><select key={target} name="targetId" defaultValue={linked || ""} required><option value="">Select record</option>{choices.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>}
  </Form>;
}
