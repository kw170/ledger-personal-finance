"use client";

import { useState } from "react";
import { ArrowDownToLine, ArrowUpRight, Banknote, BookOpen, ChevronRight, FileUp, Landmark, Link2, Plus, RefreshCw, Search, Settings, ShieldCheck } from "lucide-react";
import { accountLabels, money, monthLabel, paycheckEstimateRules, shortDate } from "@/lib/model";
import { isSoFi } from "@/lib/sofi-vaults";
import { AccountIcon, CategoryIcon, Empty } from "./common";
import { FundIcon } from "./fund-icon";
import type { ViewProps } from "./types";

export type Product = "transactions" | "investments";
type AccountFilter = "all" | Product;
const accountFilters = { all: "All accounts", transactions: "Bank and credit cards", investments: "Investments and retirement" };

const settingsTabs = ["Categories", "Rules", "Budgets", "Savings funds", "Paycheck estimates", "Import & export"] as const;
export type SettingsTab = (typeof settingsTabs)[number];
type SettingsProps = ViewProps & {
  tab: SettingsTab | "Accounts"; setTab: (tab: SettingsTab) => void; plaidEnabled: boolean; sandbox: boolean;
  connect: (product: Product, id?: string, selectAccounts?: boolean) => Promise<void>;
  sync: () => Promise<void>;
  disconnect: (id: string) => Promise<void>;
};
export function SettingsView({ state, month, open, tab, setTab, plaidEnabled, sandbox, connect, sync, disconnect, run }: SettingsProps) {
  const [filter, setFilter] = useState<AccountFilter>("all");
  const [product, setProduct] = useState<Product | "">("");
  const [opening, setOpening] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnectId, setDisconnectId] = useState("");
  const estimates = paycheckEstimateRules(state);
  const accounts = filter === "all" ? state.accounts : state.accounts.filter(account => filter === "transactions"
    ? account.type === "cash" || account.type === "debt"
    : account.type === "investment" || account.type === "retirement");
  const sofiAccountRows = new Map<string, string>();
  for (const account of accounts) {
    if (account.plaidItem && account.type === "cash" && isSoFi(account.institution) &&
      (!sofiAccountRows.has(account.plaidItem) || /^SoFi Savings$/i.test(account.name))) {
      sofiAccountRows.set(account.plaidItem, account.id);
    }
  }
  async function syncAccounts() {
    setSyncing(true);
    try {
      await sync();
    } finally {
      setSyncing(false);
    }
  }
  async function openPlaid(selectedProduct: Product, item?: string, selectAccounts?: boolean) {
    if (opening) return;
    setOpening(true);
    try {
      await connect(selectedProduct, item, selectAccounts);
    } finally {
      setOpening(false);
    }
  }
  return <section className="panel settings-panel">
    {tab !== "Accounts" && <div className="tab-strip" aria-label="Settings sections">
      {settingsTabs.map(item =>
        <button key={item} className={tab === item ? "active-tab" : ""} onClick={() => setTab(item)}>{item}</button>)}
    </div>}
    {tab === "Accounts" && <>
      <div className="panel-heading"><div><h2>Accounts</h2><p>Manage connected and manual accounts.</p></div><button className="button subtle small" onClick={() => open({ type: "account" })}><Plus size={16}/> Manual account</button></div>
      <div className="settings-box"><div><strong>Plaid</strong>
        {!plaidEnabled ? <p>Plaid needs API credentials before you can connect an account.</p> :
          sandbox && <p>Sandbox mode uses test accounts.</p>}</div>
        <form className="plaid-connect-actions" onSubmit={event => {
          event.preventDefault();
          if (plaidEnabled && product) run(() => openPlaid(product));
        }}>
          {plaidEnabled && <select aria-label="Account type" required disabled={opening} value={product}
            onChange={event => setProduct(event.target.value as Product)}>
            <option value="" disabled>Choose account type</option>
            <option value="transactions">{accountFilters.transactions}</option>
            <option value="investments">{accountFilters.investments}</option>
          </select>}
          <button className="button primary small" type="submit" disabled={!plaidEnabled || opening}>
            <Link2 size={16}/> {opening ? "Opening Plaid…" : "Connect accounts"}
          </button>
          {!plaidEnabled && <a className="text-button" href="https://plaid.com/docs/account/billing/#trial-plans" target="_blank" rel="noreferrer">Plaid Trial setup <ArrowUpRight size={14}/></a>}
        </form>
      </div>
      <section className="settings-list" aria-label="Account list">
        <div className="account-list-controls">
          <select aria-label="Show accounts" value={filter} onChange={event => {
            setFilter(event.target.value as AccountFilter);
            setDisconnectId("");
          }}>
            {Object.entries(accountFilters).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button className="button subtle small" disabled={syncing || !state.accounts.some(account => account.plaidItem)} onClick={() => run(syncAccounts)}>
            <RefreshCw size={16}/> {syncing ? "Syncing accounts…" : "Sync all accounts"}
          </button>
        </div>
        {accounts.map(account => <div className="settings-row" key={account.id}>
          <AccountIcon account={account}/>
          <button className="settings-main settings-link" onClick={() => open({ type: "account", id: account.id })}><strong>{account.name} {account.mask && "··" + account.mask}</strong><small>{accountLabels[account.type]} · {account.institution || "Manual"}{state.funds.some(fund => fund.accountId === account.id) && " · Savings fund"}{account.lastSync && " · Last sync " + new Date(account.lastSync).toLocaleString()}</small></button>
          {account.connection === "reconnect" && <button className="button subtle small" onClick={() => run(() => connect("transactions", account.plaidItem))}><Link2 size={15}/> Reconnect</button>}
          {plaidEnabled && account.plaidItem && sofiAccountRows.get(account.plaidItem) === account.id &&
            <button className="button subtle small" disabled={opening}
              onClick={() => run(() => openPlaid("transactions", account.plaidItem, true))}>Manage shared accounts</button>}
          {account.plaidItem && (disconnectId === account.id ? <><button className="button danger small" onClick={() => run(async () => { await disconnect(account.plaidItem!); setDisconnectId(""); })}>Disconnect institution</button><button className="text-button" onClick={() => setDisconnectId("")}>Cancel</button></> :
            <button className="text-button" onClick={() => setDisconnectId(account.id)}>Disconnect</button>)}
          {account.connection === "error" && <small className="attention">Sync failed</small>}
          <button className="icon-button" aria-label={"Add balance to " + account.name} onClick={() => open({ type: "balance", targetId: account.id })}><Plus size={17}/></button>
        </div>)}
        {!accounts.length && <Empty label={filter === "all" ? "No accounts yet" :
          filter === "transactions" ? "No bank or credit accounts yet" : "No investment or retirement accounts yet"}
          detail="Add an account manually or connect an institution."/>}
      </section>
    </>}
    {tab === "Categories" && <>
      <div className="panel-heading"><div><h2>Categories</h2><p>Customize how spending is grouped.</p></div><button className="button primary small" onClick={() => open({ type: "category" })}><Plus size={16}/> New category</button></div>
      {state.categories.length ? <div className="settings-list">{state.categories.map(category => <div className="settings-row" key={category.id}>
        <CategoryIcon icon={category.icon} color={category.color}/><button className="settings-main settings-link" onClick={() => open({ type: "category", id: category.id })}><strong>{category.name}</strong>
          <small>{category.fixed ? "Fixed expense" : "Variable expense"}{category.lastMonth && " · Ends " + monthLabel(category.lastMonth)}</small></button>
        <button className="icon-button" aria-label={"Edit " + category.name} onClick={() => open({ type: "category", id: category.id })}><ArrowUpRight size={17}/></button>
      </div>)}</div> : <Empty label="No categories yet"/>}
    </>}
    {tab === "Rules" && <>
      <div className="panel-heading"><div><h2>Merchant rules</h2><p>Automatically categorize matching merchants.</p></div><button className="button primary small" onClick={() => open({ type: "rule" })}><Plus size={16}/> New rule</button></div>
      {state.rules.length ? <div className="settings-list">{state.rules.map(rule => <div className="settings-row" key={rule.id}><span className="category-icon tone-mint"><Link2 size={17}/></span>
        <button className="settings-main settings-link" onClick={() => open({ type: "rule", id: rule.id })}><strong>{rule.merchant}</strong><small>{state.categories.find(row => row.id === rule.categoryId)?.name}</small></button>
        <button className="icon-button" aria-label={"Edit rule for " + rule.merchant} onClick={() => open({ type: "rule", id: rule.id })}><ArrowUpRight size={17}/></button>
      </div>)}</div> : <Empty label="No rules yet" detail="Create a rule here or while categorizing a transaction."/>}
    </>}
    {tab === "Budgets" && <>
      <div className="panel-heading"><div><h2>Budget schedule</h2><p>Recurring budgets and single-month amounts.</p></div><button className="button primary small" onClick={() => open({ type: "budget" })}><Plus size={16}/> Set budget</button></div>
      {state.budgets.length ? <div className="settings-list">{[...state.budgets].sort((a, b) => b.month.localeCompare(a.month)).map(budget => <div className="settings-row" key={budget.id}>
        <span className="category-icon tone-mint"><Banknote size={17}/></span><button className="settings-main settings-link" onClick={() => open({ type: "budget", id: budget.categoryId, targetId: budget.id })}>
          <strong>{state.categories.find(row => row.id === budget.categoryId)?.name}</strong><small>{monthLabel(budget.month)}{budget.monthOnly ? " · This month only" : budget.rollover ? " · Rollover" : ""}</small></button>
        <strong>{money(budget.amount)}</strong><button className="icon-button" aria-label="Edit budget" onClick={() => open({ type: "budget", id: budget.categoryId, targetId: budget.id })}><ArrowUpRight size={17}/></button>
      </div>)}</div> : <Empty label="No scheduled budgets yet" detail={"Add a budget for " + monthLabel(month) + " or schedule one for later."}/>}
    </>}
    {tab === "Savings funds" && <>
      <div className="panel-heading"><h2>Savings funds</h2>
        <button className="button primary small" onClick={() => open({ type: "fund" })}><Plus size={16}/> New fund</button>
      </div>
      {state.funds.length ? <section className="settings-list" aria-label="Savings fund list">
        {state.funds.map(fund => {
          const source = state.accounts.find(account => account.id === fund.accountId);
          const start = shortDate(fund.openDate) + ", " + fund.openDate.slice(0, 4);
          return <button type="button" className="settings-row" key={fund.id} onClick={() => open({ type: "fund", id: fund.id })}>
            <FundIcon fund={fund}/>
            <span className="settings-main"><strong>{fund.name}</strong>
              <small>{source ? source.institution || source.name : "Manual entries"} · Starts {start}{fund.archivedOn && " · Archived"}</small>
            </span>
            <ChevronRight size={17} aria-hidden="true"/>
          </button>;
        })}
      </section> : <Empty label="No savings funds yet"/>}
    </>}
    {tab === "Paycheck estimates" && <>
      <div className="panel-heading">
        <div><h2>Paycheck estimates</h2><p>Match each job by its deposit description and, when needed, the receiving account.</p></div>
        <button className="button primary small" onClick={() => open({ type: "paycheckEstimate" })}><Plus size={16}/> New estimate</button>
      </div>
      {estimates.length ? <div className="settings-list">{estimates.map(rule => {
        const account = state.accounts.find(item => item.id === rule.accountId);
        return <div className="settings-row" key={rule.id}>
          <span className="category-icon tone-mint" aria-hidden="true"><Banknote size={17}/></span>
          <button className="settings-main settings-link" onClick={() => open({ type: "paycheckEstimate", id: rule.id })}>
            <strong>{rule.merchant}</strong>
            <small>{account?.name ?? "All accounts"} · {money(rule.hourlyRate)}/hour · {rule.investmentPercent}% 401(k) · {money(rule.espp)} ESPP</small>
          </button>
          <button className="icon-button" aria-label={"Edit estimate for " + rule.merchant + (account ? " at " + account.name : "")}
            onClick={() => open({ type: "paycheckEstimate", id: rule.id })}><ArrowUpRight size={17}/></button>
        </div>;
      })}</div> : <Empty label="No paycheck estimates yet" detail="Add an estimate for each job you want to track."/>}
    </>}
    {tab === "Import & export" && <><div className="panel-heading"><div><h2>Import &amp; export</h2><p>Import bank transactions or export reports as CSV.</p></div></div>
      <div className="settings-actions">
        <button className="button subtle small" onClick={() => open({ type: "import" })}><FileUp size={16}/> Import CSV</button>
        <button className="button primary small" onClick={() => open({ type: "export" })}><ArrowDownToLine size={16}/> Export CSV</button>
      </div>
      <div className="export-list">{["Transactions", "Monthly summary", "Budget vs actual", "Fund history", "Net worth history", "Notes"].map(title =>
        <button key={title} className="settings-row" onClick={() => open({ type: "export", title })}><span className="category-icon tone-mint"><ArrowDownToLine size={16}/></span><strong>{title}</strong><ArrowUpRight size={16}/></button>)}</div>
      <div className="settings-box danger-box"><div><strong>Delete financial data</strong><p>Disconnect institutions and clear the workspace’s financial records.</p></div><button className="button danger small" onClick={() => open({ type: "reset" })}>Delete data</button></div>
    </>}
  </section>;
}

export function NotesView({ state, open }: ViewProps) {
  const [search, setSearch] = useState("");
  const hits = [...state.notes].sort((a, b) => b.date.localeCompare(a.date)).filter(row => (row.title + " " + row.body).toLowerCase().includes(search.trim().toLowerCase()));
  const transactionNotes = state.transactions.filter(row => !row.removed && row.note && (row.merchant + " " + row.note).toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="panel">
    <div className="panel-heading"><div><h2>All notes</h2><p>Notes from across your workspace.</p></div><button className="button primary small" onClick={() => open({ type: "note" })}><Plus size={16}/> New note</button></div>
    <div className="notes-search"><label className="search-box"><Search size={17}/><input aria-label="Search notes" type="search" placeholder="Search notes" value={search} onChange={event => setSearch(event.target.value)}/></label></div>
    {!hits.length && !transactionNotes.length && <Empty label={search ? "No matching notes" : "No notes yet"}/>}
    <div className="notes-grid">
      {hits.map(note => <button key={note.id} className="note-card" onClick={() => open({ type: "note", id: note.id })}>
        <span className="note-meta"><BookOpen size={15}/>{note.target || "standalone"} · {shortDate(note.date)}</span><strong>{note.title}</strong><p>{note.body}</p></button>)}
      {transactionNotes.map(row => <button key={row.id} className="note-card" onClick={() => open({ type: "transaction", id: row.id })}>
        <span className="note-meta"><BookOpen size={15}/>transaction · {shortDate(row.date)}</span><strong>{row.merchant}</strong><p>{row.note}</p></button>)}
    </div>
  </section>;
}

export function WorkspaceMenu({ select, demo }: { select: (page: "accounts" | "notes" | "settings") => void; demo: boolean }) {
  return <div className="workspace-menu">
    <button onClick={() => select("accounts")}><Landmark size={16}/> Accounts</button>
    <button onClick={() => select("notes")}><BookOpen size={16}/> Notes</button>
    <button onClick={() => select("settings")}><Settings size={16}/> Settings</button>
    {demo ? <a href="/"><ShieldCheck size={16}/> Private workspace</a> : <button onClick={async () => {
      const response = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) });
      if (response.ok) window.location.assign("/");
    }}><ShieldCheck size={16}/> Sign out</button>}
  </div>;
}
