"use client";

import { useState } from "react";
import { paycheckDepositOptions } from "@/lib/finance";
import { id, money, monthOf, payrollFields, shortDate, START, type Paystub, type State } from "@/lib/model";
import { Amount, Check, Field, Form } from "./common";
import { Remove, checked, numeric, optional, type EditorProps } from "./editor-controls";

type PaycheckAmounts = Omit<NonNullable<State["template"]>, "netIncludesRoth" | "netIncludesEspp">;

const amountFields: [keyof PaycheckAmounts, string][] = [
  ["gross", "Gross pay"], ["net", "Net pay on statement"], ["traditional", "Traditional 401(k)"], ["roth", "Roth 401(k)"], ["espp", "Employee stock purchase (ESPP)"]
];
const detailFields = Object.entries(payrollFields) as [keyof typeof payrollFields, string][];

export function PaycheckEditor(props: EditorProps) {
  const stub = props.state.paystubs.find(row => row.id === props.dialog.id);
  if (stub?.payrollSource) return <ImportedPaycheck {...props} stub={stub}/>;
  return <ManualPaycheck {...props}/>;
}

function ImportedPaycheck({ stub, state, dialog, save, close }: EditorProps & { stub: Paystub }) {
  const options = paycheckDepositOptions(state, stub);
  return <Form submit={async data => {
    const transactionId = optional(data, "transactionId");
    await save([{ op: "save", collection: "paystubs", value: { ...stub, transactionId, skipDepositMatch: !transactionId } }],
      transactionId ? "Paycheck and deposit linked." : "Bank deposit link cleared.");
    close();
  }}>
    <div className="editor-callout"><span>Imported payroll statement · {shortDate(stub.date)} · {money(stub.net)} net</span></div>
    <Field label="Matching bank deposit"><select name="transactionId" defaultValue={dialog.targetId || stub.transactionId || ""}>
      <option value="">Unlinked</option>
      {options.map(({ row, suggested }) => <option value={row.id} key={row.id}>{(suggested ? "Suggested · " : "") + shortDate(row.date) +
        " · " + (state.accounts.find(account => account.id === row.accountId)?.name || "Bank") + " · " + money(-row.amount) + " · " + row.merchant}</option>)}
    </select></Field>
  </Form>;
}

function ManualPaycheck({ state, date, month, dialog, save, close }: EditorProps) {
  const stub = state.paystubs.find(row => row.id === dialog.id);
  const deposit = state.transactions.find(row => row.id === dialog.targetId);
  const template = dialog.type === "template";
  const existing = template ? state.template : stub || state.template;
  const currentDate = [START, monthOf(date) === month ? date : month + "-01"].sort()[1];
  const initialNet = deposit && !stub ? -deposit.amount : existing?.net;
  const [estimated, setEstimated] = useState(stub?.estimated ?? !!state.template);
  const [dateValue, setDateValue] = useState(stub?.date || deposit?.date || currentDate);
  const [netValue, setNetValue] = useState(initialNet === undefined ? "" : (initialNet / 100).toFixed(2));
  const [provider, setProvider] = useState<Paystub["provider"]>(stub?.provider || "adp");
  const [mode, setMode] = useState<"deposit" | "manual">(deposit ? "deposit" : stub?.incomeMode || (stub && !stub.transactionId ? "manual" : "deposit"));
  const [depositId, setDeposit] = useState(deposit?.id || stub?.transactionId || "");
  const [custom, setCustom] = useState(!!existing && (existing.net !== existing.postTax || !existing.netIncludesRoth || !existing.netIncludesEspp));
  const candidates = paycheckDepositOptions(state, { id: stub?.id || "", date: dateValue, net: Math.round(Number(netValue) * 100) });
  const selected = candidates.find(({ row }) => row.id === depositId)?.row;
  const suggested = candidates.filter(option => option.suggested);

  return <Form actions={stub && <Remove remove={async () => {
    await save([{ op: "delete", collection: "paystubs", id: stub.id }], "Paycheck deleted.");
    close();
  }}/>} submit={async data => {
    const net = numeric(data, "net");
    const transactionId = mode === "deposit" ? optional(data, "transactionId") : undefined;
    const draft = {
      gross: numeric(data, "gross"), postTax: custom ? numeric(data, "postTax") : net, net,
      traditional: optional(data, "traditional") ? numeric(data, "traditional") : 0,
      roth: optional(data, "roth") ? numeric(data, "roth") : 0,
      espp: optional(data, "espp") ? numeric(data, "espp") : 0,
      netIncludesRoth: !custom || checked(data, "netIncludesRoth"),
      netIncludesEspp: !custom || checked(data, "netIncludesEspp")
    };
    if (!template && mode === "manual" && suggested.length) throw new Error("A bank deposit matches this paycheck. Use the bank deposit option and link it to count the paycheck once.");
    const details = Object.fromEntries(detailFields.flatMap(([key]) => optional(data, key) ? [[key, numeric(data, key)]] : []));
    await save([template ? { op: "template", value: draft } : {
      op: "save", collection: "paystubs", value: {
        ...draft, id: stub?.id || id(), date: dateValue, estimated, transactionId, incomeMode: mode, provider,
        employer: optional(data, "employer"), annualSalary: optional(data, "annualSalary") ? numeric(data, "annualSalary") : undefined,
        documentFingerprint: stub?.documentFingerprint, details
      }
    }], template ? "Template saved." : transactionId ? "Paycheck saved and deposit linked." : "Paycheck saved.");
    close();
  }}>
    {!template && <>
      <div className="form-grid">
        <Field label="Payroll provider"><select value={provider} onChange={event => setProvider(event.target.value as Paystub["provider"])}><option value="adp">ADP</option><option value="other">Other</option></select></Field>
        <Field label="Pay date"><input name="date" type="date" min={START} max="2199-12-31" required value={dateValue} onChange={event => setDateValue(event.target.value)}/></Field>
        <Field label="Employer"><input name="employer" defaultValue={stub?.employer} maxLength={150}/></Field>
        <Field label="Annual base salary (optional)"><Amount name="annualSalary" value={stub?.annualSalary} optional/></Field>
      </div>
    </>}
    <div className="form-grid">
      {amountFields.map(([key, label]) => <Field key={key} label={label}>{key === "net" ?
        <input name="net" type="number" min="0" step=".01" inputMode="decimal" required value={netValue} onChange={event => setNetValue(event.target.value)}/> :
        <Amount name={key} value={existing?.[key]} optional={key !== "gross"}/>}</Field>)}
    </div>
    {!template && <details className="paycheck-more">
      <summary>Earnings, taxes, benefits and employer match</summary>
      <div className="form-grid">{detailFields.map(([key, label]) =>
        <Field label={label} key={key}><Amount name={key} value={stub?.details?.[key]} optional/></Field>)}</div>
    </details>}
    {!template && <>
      <Field label="How should Ledger count this paycheck?"><select name="incomeMode" value={mode} onChange={event => setMode(event.target.value as typeof mode)}>
        <option value="deposit">Use a bank deposit</option><option value="manual">Count without a bank deposit</option>
      </select></Field>
      {mode === "deposit" ? <>
        <Field label="Matching bank deposit"><select name="transactionId" value={depositId} onChange={event => setDeposit(event.target.value)}>
          <option value="">Link later</option>
          {candidates.map(({ row, suggested }) => <option key={row.id} value={row.id}>
            {(suggested ? "Suggested · " : "") + shortDate(row.date) + " · " + (state.accounts.find(account => account.id === row.accountId)?.name || "Bank") +
              " · " + row.merchant + " · " + money(-row.amount)}
          </option>)}
        </select></Field>
        {selected && -selected.amount !== Math.round(Number(netValue) * 100) &&
          <div className="editor-callout"><span>The linked deposit differs from the statement’s net pay. Check for a split direct deposit before saving.</span></div>}
        <p className="subdued">{depositId ? "This paycheck and its linked deposit count once in your budget." :
          "You can save the breakdown now. Ledger will use bank income until you link the paycheck."}</p>
      </> : <p className="subdued">Use this for paychecks with no transaction in Ledger.</p>}
    </>}
    <label className="check"><input type="checkbox" checked={custom} onChange={event => setCustom(event.target.checked)}/> Use a custom post-tax amount in the budget</label>
    {custom && <>
      <Field label="Post-tax income"><Amount name="postTax" value={existing?.postTax}/></Field>
      <Check name="netIncludesRoth" checked={existing?.netIncludesRoth ?? true}>Post-tax amount already excludes Roth 401(k)</Check>
      <Check name="netIncludesEspp" checked={existing?.netIncludesEspp ?? true}>Post-tax amount already excludes ESPP</Check>
    </>}
    {!template && <label className="check"><input type="checkbox" checked={estimated} onChange={event => setEstimated(event.target.checked)}/> Estimated paycheck</label>}
  </Form>;
}
