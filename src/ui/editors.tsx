"use client";
import { useState } from "react";
import { FilePlus2, Plus } from "lucide-react";
import type { Change } from "@/lib/actions";
import { exportReport, reportTypes } from "@/lib/export";
import { incomeSummary, monthlySummary } from "@/lib/finance";
import { accountLabels, accountTypes, allocationLabels, baseContributionLimit, daysInMonth, id, money, monthOf, monthLabel, randomColor, shortDate, START, BALANCE_START, FIRST_MONTH, LAST_MONTH } from "@/lib/model";
import { CONTRIBUTION_START, FIRST_CONTRIBUTION_YEAR } from "@/lib/retirement-calendar";
import { Amount, categoryIcons, CategoryIcon, Check, Empty, Field, Form } from "./common";
import { Accounts, AllocationType, Categories, DateField, IraTaxYear, Remove, checked, numeric, optional, value, type EditorProps } from "./editor-controls";
import { BudgetEditor, FundActivity, NoteEditor } from "./detail-editors";
import { fundIconOptions } from "./fund-icon";
import { PaycheckEditor } from "./paycheck-editor";
import { PaycheckEstimateEditor } from "./paycheck-estimate-editor";
import { TransactionEditor } from "./transaction-editor";
import type { DialogRequest } from "./types";

function CategoryIconPicker({ icon = "shapes", color = "slate" }: { icon?: string; color?: string }) {
  const [selected, setSelected] = useState(icon);
  return <Field label="Icon"><span className="category-icon-picker">
    <CategoryIcon icon={selected} color={color}/>
    <select name="icon" value={selected} onChange={event => setSelected(event.target.value)}>
      {!Object.hasOwn(categoryIcons, icon) && <option value={icon}>Current icon</option>}
      {Object.entries(categoryIcons).map(([value, option]) => <option key={value} value={value}>{option.label}</option>)}
    </select>
  </span></Field>;
}
export const editorTitles: Record<DialogRequest["type"], string> = {
  transaction: "Transaction", budget: "Category budget", category: "Category", rule: "Merchant rule", fund: "Savings fund",
  fundEntry: "Fund entry", fundHistory: "Fund activity", allocation: "Contribution or allocation", paystub: "Paycheck",
  template: "Paycheck template", paycheckEstimate: "Paycheck estimate", note: "Note", account: "Account", balance: "Account balance", import: "Import transactions",
  export: "Export CSV", limits: "Annual contribution limits", reset: "Delete financial data", income: "Income and allocations", taxes: "Paycheck withholding"
};
function SavingsFundEditor({ state, dialog, month, date, save, close }: EditorProps) {
  const fund = state.funds.find(row => row.id === dialog.id);
  const used = new Set(state.funds.filter(row => row.id !== fund?.id).map(row => row.accountId));
  const accounts = state.accounts.filter(account => account.type === "cash" && !used.has(account.id));
  const initialAccount = accounts.find(account => account.id === (fund?.accountId ?? dialog.targetId));
  const [accountId, setAccountId] = useState(initialAccount?.id || "");
  const defaultDate = monthOf(date) === month ? date : month + "-01";
  return <Form submit={async data => {
    await save([{ op: "save", collection: "funds", value: {
      id: fund?.id || id(), name: value(data, "name"), color: fund?.color ?? randomColor(state.funds), icon: optional(data, "icon"),
      archivedOn: fund?.archivedOn,
      accountId: accountId || undefined, opening: accountId ? fund?.opening ?? 0 : numeric(data, "opening"),
      openDate: value(data, "date"),
      monthlyGoal: optional(data, "monthlyGoal") ? numeric(data, "monthlyGoal") || undefined : undefined,
      target: optional(data, "target") ? numeric(data, "target") : undefined, targetDate: optional(data, "targetDate")
    } }], "Fund saved.");
    close();
  }} actions={fund && <Remove remove={async () => {
    await save([{ op: "delete", collection: "funds", id: fund.id }], "Fund deleted.");
    close();
  }}/>}>
    <Field label="Fund name"><input name="name" defaultValue={fund?.name || initialAccount?.name} required maxLength={150}/></Field>
    {!!accounts.length && <Field label="Balance source"><select value={accountId} onChange={event => setAccountId(event.target.value)}>
      <option value="">Manual entries</option>
      {accounts.map(account => <option key={account.id} value={account.id}>{account.name}{account.mask ? " · " + account.mask : ""}</option>)}
    </select></Field>}
    <div className="form-grid">
      {!accountId && <Field label="Opening balance"><Amount name="opening" value={fund?.opening ?? 0}/></Field>}
      <DateField date={fund?.openDate || defaultDate} label="Fund start date"/>
    </div>
    {accountId && <p className="subdued">The fund balance follows the selected account’s recorded balance.</p>}
    <Field label="Monthly savings goal"><Amount name="monthlyGoal" value={fund?.monthlyGoal} optional/></Field>
    <div className="form-grid"><Field label="Target amount"><Amount name="target" value={fund?.target} optional/></Field>
      <Field label="Target date"><input name="targetDate" type="date" min={START} defaultValue={fund?.targetDate}/></Field></div>
    <Field label="Fund icon"><select name="icon" defaultValue={fund?.icon || ""}>
      <option value="">Automatic</option>
      {Object.entries(fundIconOptions).map(([id, option]) => <option key={id} value={id}>{option.label}</option>)}
    </select></Field>
  </Form>;
}

export function Editor(props: EditorProps) {
  const { state, date, month, dialog, open, save, close, request, demo } = props;
  const defaultDate = monthOf(date) === month ? date : month + "-01";
  const saveOne = async (collection: Extract<Change, { op: "save" }>["collection"], value: unknown, message: string) => {
    await save([{ op: "save", collection, value }], message); close();
  };
  const removeOne = (collection: Extract<Change, { op: "delete" }>["collection"], recordId: string) =>
    <Remove remove={async () => { await save([{ op: "delete", collection, id: recordId }], "Deleted."); close(); }}/>;
  if (dialog.type === "transaction") return <TransactionEditor {...props}/>;
  if (dialog.type === "paycheckEstimate") return <PaycheckEstimateEditor {...props}/>;
  if (dialog.type === "paystub" || dialog.type === "template") return <PaycheckEditor {...props}/>;
  if (dialog.type === "budget") return <BudgetEditor {...props}/>;
  if (dialog.type === "note") return <NoteEditor {...props}/>;
  if (dialog.type === "category") {
    const row = state.categories.find(row => row.id === dialog.id);
    const removedWithCategory = row ? [
      state.budgets.some(budget => budget.categoryId === row.id) && "budget targets",
      state.rules.some(rule => rule.categoryId === row.id) && "merchant rules"
    ].filter(Boolean) : [];
    const hasNotes = row && state.notes.some(note => note.target === "category" && note.targetId === row.id);
    return <Form actions={row && removeOne("categories", row.id)} submit={data => saveOne("categories", {
      id: row?.id || id(), name: value(data, "name"), icon: value(data, "icon"), color: row?.color ?? randomColor(state.categories),
      fixed: checked(data, "fixed"), lastMonth: optional(data, "lastMonth")
    }, "Category saved.")}>
      <Field label="Name"><input name="name" defaultValue={row?.name} required maxLength={150}/></Field>
      <CategoryIconPicker icon={row?.icon} color={row?.color}/>
      <Field label="Last month (optional)"><input type="month" name="lastMonth" min={FIRST_MONTH} max={LAST_MONTH} defaultValue={row?.lastMonth}/></Field>
      <p className="subdued">This category stays in your budget through the last month you choose. Leave it blank to keep using the category.</p>
      <Check name="fixed" checked={row?.fixed}>Fixed cost · skip pace warnings</Check>
      {(removedWithCategory.length > 0 || hasNotes) && <p className="subdued">
        {removedWithCategory.length > 0 && `Deleting this category also removes its ${removedWithCategory.join(" and ")}.`}
        {hasNotes && " Linked notes stay in Notes and lose their category attachment."}
      </p>}
    </Form>;
  }
  if (dialog.type === "rule") {
    const row = state.rules.find(row => row.id === dialog.id);
    return <Form actions={row && removeOne("rules", row.id)} submit={data => saveOne("rules", {
      id: row?.id || id(), merchant: value(data, "merchant"), categoryId: value(data, "categoryId")
    }, "Rule saved.")}><Field label="Merchant name"><input name="merchant" defaultValue={row?.merchant} required maxLength={150}/></Field>
      <Categories categories={state.categories} selected={row?.categoryId} required/></Form>;
  }
  if (dialog.type === "fund") return <SavingsFundEditor {...props}/>;
  if (dialog.type === "fundHistory") {
    const fund = state.funds.find(row => row.id === dialog.id);
    return fund ? <FundActivity {...props} fund={fund}/> : <Empty label="Fund unavailable"/>;
  }
  if (dialog.type === "fundEntry") {
    const row = state.fundEntries.find(row => row.id === dialog.id);
    return <Form actions={row && removeOne("fundEntries", row.id)} submit={data => saveOne("fundEntries", {
      id: row?.id || id(), fundId: value(data, "fundId"), date: value(data, "date"), direction: value(data, "direction"),
      amount: numeric(data, "amount"), note: optional(data, "note")
    }, "Fund entry saved.")}>
      <Field label="Savings fund"><select name="fundId" defaultValue={row?.fundId || dialog.targetId} required>{state.funds
        .filter(fund => !fund.archivedOn || fund.id === row?.fundId).map(fund => <option key={fund.id} value={fund.id}>{fund.name}</option>)}</select></Field>
      <div className="form-grid"><DateField date={row?.date || defaultDate}/><Field label="Type"><select name="direction" defaultValue={row?.direction || "contribution"}><option value="contribution">Contribution</option><option value="withdrawal">Withdrawal</option></select></Field></div>
      <Field label="Amount"><Amount value={row?.amount}/></Field><Field label="Note"><textarea name="note" defaultValue={row?.note} rows={3}/></Field>
    </Form>;
  }
  if (dialog.type === "account") {
    const row = state.accounts.find(row => row.id === dialog.id);
    const fund = row && state.funds.find(fund => fund.accountId === row.id);
    return <Form actions={row && !row.plaidItem && removeOne("accounts", row.id)} submit={async data => {
      const accountId = row?.id || id();
      const changes: Change[] = [{ op: "save", collection: "accounts", value: { id: accountId,
        name: value(data, "name"), type: value(data, "type"), institution: optional(data, "institution"), mask: optional(data, "mask") } }];
      if (!row && optional(data, "opening")) changes.push({ op: "save", collection: "snapshots", value: { id: accountId + ":" + date,
        accountId, date, observed: date, amount: numeric(data, "opening") } });
      await save(changes, "Account saved."); close();
    }}>
      <Field label="Account name"><input name="name" defaultValue={row?.name} required maxLength={150}/></Field>
      <Field label="Type"><select name="type" defaultValue={row?.type || "cash"}>{accountTypes.map(type => <option key={type} value={type}>{accountLabels[type]}</option>)}</select></Field>
      <div className="form-grid"><Field label="Institution"><input name="institution" defaultValue={row?.institution} maxLength={150}/></Field>
        <Field label="Last four digits"><input name="mask" defaultValue={row?.mask} maxLength={4} inputMode="numeric" pattern="[0-9]{4}"/></Field></div>
      {!row && <Field label={"Opening balance on " + shortDate(date)}><Amount name="opening" optional allowNegative/></Field>}
      {row?.type === "cash" && <button type="button" className="text-button align-start"
        onClick={() => open({ type: "fund", id: fund?.id, targetId: row.id })}>
        {fund ? "Edit savings fund" : "Use as savings fund"}
      </button>}
      {row && <button type="button" className="text-button align-start" onClick={() => open({ type: "note", target: "account", targetId: row.id })}><FilePlus2 size={16}/> Add account note</button>}
    </Form>;
  }
  if (dialog.type === "balance") {
    if (!state.accounts.length) return <Empty label="Add an account first" action={<button className="button subtle small" onClick={() => open({ type: "account" })}>Add account</button>}/>;
    const latest = state.snapshots.filter(row => row.accountId === dialog.targetId && row.date <= date).sort((a, b) => b.date.localeCompare(a.date))[0];
    return <Form submit={data => {
      const accountId = value(data, "accountId"); const selectedDate = value(data, "date");
      const existing = state.snapshots.find(row => row.accountId === accountId && row.date === selectedDate);
      return saveOne("snapshots", { id: existing?.id || accountId + ":" + selectedDate, accountId, date: selectedDate, observed: selectedDate, amount: numeric(data, "amount") }, "Balance saved.");
    }}>
      <Accounts state={state} selected={dialog.targetId}/><DateField date={date} min={BALANCE_START}/><Field label="Balance"><Amount value={latest?.amount} allowNegative/></Field>
      <p className="subdued">Enter debt owed as a positive balance.</p>
    </Form>;
  }
  if (dialog.type === "allocation") return <AllocationEditor {...props} defaultDate={defaultDate}/>;
  if (dialog.type === "taxes") {
    const { taxes } = dialog.targetId === "budget" ? monthlySummary(state, month).paychecks : incomeSummary(state, month);
    return <div className="fund-activity">
      <div className="editor-callout">
        <strong>{monthLabel(month)}</strong>
        {taxes.recorded !== undefined && <div className="summary-line"><span>Recorded taxes</span><strong>{money(taxes.recorded)}</strong></div>}
        {taxes.estimated !== undefined && <div className="summary-line"><span>Estimated taxes and other withholding</span><strong>{money(taxes.estimated)}</strong></div>}
        {!!taxes.adjustment && <div className="summary-line"><span>Other payroll adjustments</span><strong>{money(taxes.adjustment)}</strong></div>}
        {taxes.recorded === undefined && taxes.estimated === undefined && <span>Set up Paycheck estimates in Settings to calculate withholding from your deposits.</span>}
      </div>
      <p className="subdued">Estimated withholding = gross pay − ESPP − 401(k) − bank deposit. The remainder can also include other payroll deductions, such as insurance.</p>
      {taxes.missing > 0 && <p className="subdued">{taxes.missing === 1 ? "One paycheck needs" : taxes.missing + " paychecks need"} a gross amount that covers take-home pay and the recorded investment deductions.</p>}
    </div>;
  }
  if (dialog.type === "income") {
    const current = monthlySummary(state, month);
    return <div className="fund-activity">
      <div className="editor-callout"><strong>{monthLabel(month)}</strong>
        {[["Income received", current.netIncome], ["401(k) and ESPP added back", current.payrollInvested], ["Budget income", current.income],
          ["Invested (including payroll)", current.invested], ["Other allocations", current.allocations - current.invested], ["Expenses", current.spending],
          ["Fund contributions", current.funds], ["Overflow", current.overflow]].map(([title, total]) =>
          <div className="summary-line" key={title}><span>{title}</span><strong>{money(Number(total))}</strong></div>)}</div>
      <div className="inline-actions"><button className="button primary small" onClick={() => open({ type: "paystub" })}><Plus size={16}/> Paycheck</button>
        <button className="button subtle small" onClick={() => open({ type: "allocation" })}><Plus size={16}/> Allocation</button></div>
      {state.allocations.filter(row => monthOf(row.date) === month).map(row => <button className="settings-row editor-line" key={row.id} onClick={() => open({ type: "allocation", id: row.id })}><strong>{allocationLabels[row.type]}</strong><span>{money(row.amount)}</span></button>)}
    </div>;
  }
  if (dialog.type === "limits") return <LimitsEditor {...props}/>;
  if (dialog.type === "import") {
    if (!state.accounts.length) return <Empty label="Add an account before importing" action={<button className="button primary small" onClick={() => open({ type: "account" })}>Add account</button>}/>;
    return <Form label="Import transactions" submit={async data => {
      if (demo) throw new Error("Open your private workspace to import financial data.");
      data.set("action", "csv"); data.set("reverse", String(checked(data, "reverse")));
      await request(data); close();
    }}>
      <Accounts state={state}/><Field label="CSV file"><input name="file" type="file" accept=".csv,text/csv" required/></Field>
      <p className="subdued">Use YYYY-MM-DD or MM/DD/YYYY dates and Date, Merchant or Description, and Amount columns. If your SoFi export shows withdrawals as negative, select the option below. An ID column improves duplicate detection.</p>
      <Check name="reverse">My file uses negative amounts for purchases</Check>
    </Form>;
  }
  if (dialog.type === "export") return <Form label="Download CSV" submit={data => {
    const report = value(data, "report") as typeof reportTypes[number];
    const content = exportReport(state, { report, from: value(data, "from"), to: value(data, "to"), account: value(data, "accountId"), category: value(data, "category") });
    const url = URL.createObjectURL(new Blob(["\uFEFF", content], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = report.toLowerCase().replaceAll(" ", "-") + ".csv"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000); close();
  }}>
    <Field label="Report"><select name="report" defaultValue={dialog.title || "Monthly summary"}>{reportTypes.map(report => <option key={report}>{report}</option>)}</select></Field>
    <div className="form-grid"><DateField date={month + "-01"} label="From" name="from" min={dialog.title === "Net worth history" ? BALANCE_START : START}/><DateField date={month + "-" + daysInMonth(month)} label="Through" name="to" min={dialog.title === "Net worth history" ? BALANCE_START : START}/></div>
    <Accounts state={state} required={false}/>
    <Field label="Category"><select name="category"><option value="">All categories</option>{state.categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
  </Form>;
  if (dialog.type === "reset") return <Form label="Delete financial data" submit={async data => {
    if (value(data, "confirmation") !== "DELETE") throw new Error("Type DELETE to confirm.");
    await request({ action: "reset", confirmation: "DELETE" }); close();
  }}>
    <p className="subdued">This removes accounts, transactions, budgets, notes and other financial records from Ledger. Connected institutions will be disconnected.</p>
    <Field label="Type DELETE to confirm"><input name="confirmation" required autoComplete="off"/></Field>
  </Form>;
  return null;
}
function AllocationEditor({ state, date, defaultDate, dialog, open, save, close }: EditorProps & { defaultDate: string }) {
  const row = state.allocations.find(entry => entry.id === dialog.id);
  const fromNetWorth = dialog.targetId === "rothIRA";
  const fromInvestments = dialog.targetId === "brokerage";
  const [type, setType] = useState(row?.type ?? (fromNetWorth ? "rothIRA" : fromInvestments ? "brokerage" : "other"));
  const [contributedOn, setContributedOn] = useState(row?.date || (fromNetWorth ? date : defaultDate));
  const isRetirement = type === "rothIRA" || type === "trad401k" || type === "roth401k";
  const recorded = fromNetWorth && !row ? state.allocations.filter(entry => entry.type === "rothIRA" || entry.type === "trad401k" || entry.type === "roth401k")
    .sort((a, b) => b.date.localeCompare(a.date)) : [];
  return <>
    <Form actions={row && <Remove remove={async () => {
      await save([{ op: "delete", collection: "allocations", id: row.id }], "Contribution deleted.");
      close();
    }}/>} submit={async data => {
      await save([{ op: "save", collection: "allocations", value: {
        id: row?.id || id(), date: contributedOn, type, amount: numeric(data, "amount"),
        taxYear: optional(data, "taxYear") ? Number(value(data, "taxYear")) : undefined, note: optional(data, "note")
      }}], isRetirement ? "Contribution saved." : "Allocation saved.");
      close();
    }}>
      <AllocationType selected={type} onChange={setType} options={fromInvestments ? ["brokerage", "rothIRA"] : undefined}/>
      <div className="form-grid">
        <Field label="Date"><input name="date" type="date" min={isRetirement ? CONTRIBUTION_START : START} max="2199-12-31"
          value={contributedOn} required onChange={event => setContributedOn(event.target.value)}/></Field>
        <Field label="Amount"><Amount value={row?.amount}/></Field>
      </div>
      {type === "rothIRA" ? <IraTaxYear key={contributedOn} date={contributedOn} selected={row?.date === contributedOn ? row.taxYear : undefined}/> :
        isRetirement && <Field label="Contribution tax year"><input type="number" name="taxYear" min={FIRST_CONTRIBUTION_YEAR}
          max="2199" defaultValue={row?.taxYear} placeholder={contributedOn.slice(0, 4)}/></Field>}
      <Field label="Note"><textarea name="note" rows={2} defaultValue={row?.note}/></Field>
    </Form>
    {recorded.length > 0 && <div className="fund-activity">
      <h3>Recorded contributions</h3>
      {recorded.map(entry => <button className="settings-row editor-line" type="button" key={entry.id}
        onClick={() => open({ type: "allocation", id: entry.id, targetId: "rothIRA" })}>
        <strong>{allocationLabels[entry.type]} · {entry.taxYear ?? entry.date.slice(0, 4)}</strong><span>{money(entry.amount)}</span>
      </button>)}
    </div>}
  </>;
}

function LimitsEditor({ state, date, save, close, request, run, demo }: EditorProps) {
  const [year, setYear] = useState(Math.max(FIRST_CONTRIBUTION_YEAR, Number(date.slice(0, 4))));
  const current = state.limits.find(row => row.year === year) ?? baseContributionLimit(year);
  return <Form label="Save custom limits" actions={!demo && <button type="button" className="button subtle small" onClick={() => run(async () => {
    const result = await request({ action: "refreshLimits", year, useIrs: true });
    if (result.state?.limits.some(row => row.year === year && row.source && !row.manual)) close();
  })}>Use IRS base limits</button>} submit={async data => {
    await save([{ op: "save", collection: "limits", value: { id: current?.id || String(year), year,
      employee401k: numeric(data, "employee"), ira: numeric(data, "ira"), manual: true } }], "Contribution limits saved."); close();
  }}>
    <Field label="Tax year"><input type="number" min={FIRST_CONTRIBUTION_YEAR} max="2199" value={year || ""} required onChange={event => setYear(Number(event.target.value))}/></Field>
    <Field label="Combined employee 401(k) limit"><Amount name="employee" key={"employee" + year} value={current?.employee401k}/></Field>
    <Field label="Shared traditional and Roth IRA limit"><Amount name="ira" key={"ira" + year} value={current?.ira}/></Field>
    <a className="text-button align-start" target="_blank" rel="noreferrer" href="https://www.irs.gov/newsroom/inflation-adjusted-tax-items-by-tax-year">IRS limits by tax year</a>
  </Form>;
}
