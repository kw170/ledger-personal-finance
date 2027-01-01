"use client";

import { useEffect, useState } from "react";
import {
  Banknote, Bell, BookOpen, ChartNoAxesCombined, ChevronsUpDown, Landmark,
  CircleCheck, ClipboardList, Ellipsis, LayoutGrid, List, PanelLeftClose, PanelLeftOpen, Plus, Settings, X
} from "lucide-react";
import { applyChanges, type Change } from "@/lib/actions";
import { active, inReviewQueue, monthlyBudget, pace, recurring } from "@/lib/finance";
import { emptyState, monthOf, FIRST_MONTH, START, type State } from "@/lib/model";
import { isSoFi, sofiFundSuggestions } from "@/lib/sofi-vaults";
import { Brand, Field, Form, Modal, MonthControl } from "./common";
import { BudgetView } from "./budget";
import { IncomeView } from "./income";
import { inTransactionHistory, TransactionsView, type TransactionFilter } from "./transactions";
import { NetWorthView } from "./net-worth";
import { PlanView } from "./plan";
import { Editor, editorTitles } from "./editors";
import { NotesView, SettingsView, WorkspaceMenu, type Product, type SettingsTab } from "./settings";
import type { DialogRequest, ViewProps } from "./types";
import type { Request } from "./editor-controls";

type Page = "budget" | "plan" | "transactions" | "income" | "worth" | "accounts" | "settings" | "notes";
const pages = [
  { id: "budget", text: "Monthly budget", mobile: "Budget", Icon: LayoutGrid },
  { id: "plan", text: "Plan", mobile: "Plan", Icon: ClipboardList },
  { id: "transactions", text: "Transactions", mobile: "Transactions", Icon: List },
  { id: "income", text: "Income", mobile: "Income", Icon: Banknote },
  { id: "worth", text: "Net worth", mobile: "Net worth", Icon: ChartNoAxesCombined }
] as const;
type LinkData = { token: string; product: Product; item?: string };
type LinkOptions = {
  token: string; receivedRedirectUri?: string;
  onSuccess: (publicToken: string, metadata: { institution?: { name?: string } }) => void;
  onExit: () => void;
};
type PlaidWindow = Window & { Plaid?: { create(options: LinkOptions): { open(): void; destroy(): void } } };
let linkLoader: Promise<void> | undefined;
function loadPlaid() {
  if ((window as PlaidWindow).Plaid) return Promise.resolve();
  linkLoader ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => { linkLoader = undefined; reject(new Error("Plaid Link could not load.")); };
    document.head.appendChild(script);
  });
  return linkLoader;
}

async function loadLedger(signal?: AbortSignal): Promise<{ state: State; date: string }> {
  const response = await fetch("/api/ledger", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Could not reload your saved balances.");
  return response.json();
}

function readNotificationKeys(storageKey: string): Set<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(stored)) return new Set();
    return new Set(stored.filter((key): key is string => typeof key === "string").map(key => {
      // Older removal alerts used the account's last sync time as part of the key.
      if (key.startsWith('["vault","remove",')) {
        try {
          const [, , accountId] = JSON.parse(key);
          if (typeof accountId === "string") return JSON.stringify(["vault", "remove", accountId]);
        } catch {
          return key;
        }
      }
      return key;
    }));
  } catch {
    return new Set();
  }
}

export function Workspace({ initial, date: initialDate, demo = false, plaidEnabled, sandbox }: {
  initial: State; date: string; demo?: boolean; plaidEnabled: boolean; sandbox: boolean;
}) {
  const [state, setState] = useState(initial);
  const [date, setDate] = useState(initialDate);
  const [page, setPage] = useState<Page>("budget");
  const [planOpened, setPlanOpened] = useState(false);
  const [month, setMonth] = useState(monthOf([START, date].sort()[1]));
  const [forecast, setForecast] = useState(false);
  const [incomeMonth, setIncomeMonth] = useState(monthOf(date));
  const incomeStart = [FIRST_MONTH, monthOf(date)].sort()[0];
  const [dialog, setDialog] = useState<DialogRequest>();
  const [selectedVault, setSelectedVault] = useState<string>();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [menu, setMenu] = useState<"account" | "alerts">();
  const [settings, setSettings] = useState<SettingsTab>("Categories");
  const [toast, setToast] = useState<{ message: string; error?: boolean }>();
  const [readNotifications, setReadNotifications] = useState<Set<string>>();
  const notificationStorageKey = demo ? "ledger-demo-read-notifications" : "ledger-read-notifications";
  const vaultSuggestions = sofiFundSuggestions(state).map(suggestion => ({
    ...suggestion,
    key: JSON.stringify(suggestion.action === "add"
      ? ["vault", "add", suggestion.account.id, suggestion.fund?.archivedOn]
      : suggestion.account.sofiVaultMissingSince
        ? ["vault missing", suggestion.account.id, suggestion.account.sofiVaultMissingSince]
        : ["vault", "remove", suggestion.account.id])
  }));
  const vaultSuggestion = menu === "alerts" ? vaultSuggestions.find(suggestion => selectedVault === suggestion.key) : undefined;
  const reviewingVault = !!vaultSuggestion;
  const transactionAlertKeys = active(state).filter(row => inTransactionHistory(row) && inReviewQueue(row))
    .map(row => JSON.stringify(["transaction", row.id]));
  const recurringAlertKeys = recurring(state).filter(row => inTransactionHistory(row) && (row.increase || !row.confirmed))
    .map(row => JSON.stringify(row.increase ? ["recurring increase", row.id, row.date, row.amount] : ["recurring pattern", row.id]));
  const monthAlerts = monthlyBudget(state, month).flatMap(row => {
    const status = pace(row.spent, row.budget, month, row.fixed, date);
    return status ? [{ label: row.name + " · " + status, key: JSON.stringify(["budget", month, row.id, status]) }] : [];
  });
  const alertCount = transactionAlertKeys.length;
  const defaultTxnTab = alertCount > 0 ? "review" : "all";
  const [txnTab, setTxnTab] = useState<TransactionFilter>(defaultTxnTab);
  const recurringCount = recurringAlertKeys.length;
  const alertKeys = [...transactionAlertKeys, ...recurringAlertKeys, ...monthAlerts.map(row => row.key), ...vaultSuggestions.map(row => row.key)];
  const isUnread = (keys: string[]) => !!readNotifications && keys.some(key => !readNotifications.has(key));
  const hasUnreadAlerts = isUnread(alertKeys);
  const title = pages.find(item => item.id === page)?.text || ({ accounts: "Accounts", settings: "Settings", notes: "Notes" } as Partial<Record<Page, string>>)[page];
  const close = () => setDialog(undefined);
  const open = (request: DialogRequest) => { setMenu(undefined); setDialog(request); };

  function announce(message: string, error?: boolean) {
    setToast({ message, error });
  }
  useEffect(() => {
    setReadNotifications(readNotificationKeys(notificationStorageKey));
    function syncReadNotifications(event: StorageEvent) {
      if (event.key !== notificationStorageKey) return;
      const stored = readNotificationKeys(notificationStorageKey);
      setReadNotifications(current => new Set([...(current ?? []), ...stored]));
    }
    window.addEventListener("storage", syncReadNotifications);
    return () => window.removeEventListener("storage", syncReadNotifications);
  }, [notificationStorageKey]);
  function markNotificationsRead(keys: string[]) {
    const read = new Set([...readNotificationKeys(notificationStorageKey), ...(readNotifications ?? []), ...keys]);
    setReadNotifications(read);
    try {
      localStorage.setItem(notificationStorageKey, JSON.stringify([...read]));
    } catch {
      // This tab can still track read notifications when storage is unavailable.
    }
  }
  function notificationRow(label: string, keys: string[], view: () => void) {
    const unread = isUnread(keys);
    return <button type="button" className="notification-row" key={keys[0]} aria-label={unread ? label + ", unread" : undefined}
      onClick={() => { markNotificationsRead(keys); view(); }}>
      <span>{label}</span>{unread && <span className="notification-dot" aria-hidden="true"/>}
    </button>;
  }
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 5200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!demo && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, [demo]);
  useEffect(() => {
    const esc = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(undefined); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  useEffect(() => {
    const valid = [...pages.map(item => item.id), "accounts", "settings", "notes"];
    function restore() {
      const hash = window.location.hash.slice(1);
      if (hash === "plan") setPlanOpened(true);
      if (valid.includes(hash)) setPage(hash as Page);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useEffect(() => {
    const showsBalances = page === "worth" || (page === "budget" && state.funds.some(fund => fund.accountId));
    const hasSoFi = state.accounts.some(account => account.plaidItem && (account.sofiVault || isSoFi(account.institution)));
    if (demo || (!showsBalances && !hasSoFi) || dialog || reviewingVault) return;
    const controller = new AbortController();
    async function reloadVisibleBalances() {
      if (document.visibilityState !== "visible") return;
      try {
        const updated = await loadLedger(controller.signal);
        if (controller.signal.aborted) return;
        setState(current => current === state ? updated.state : current);
        setDate(updated.date);
      } catch {
        // Keep the current view when a background check fails.
      }
    }
    const timer = window.setInterval(reloadVisibleBalances, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", reloadVisibleBalances);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", reloadVisibleBalances);
    };
  }, [demo, page, dialog, state, reviewingVault]);
  function navigate(next: Page, transactionTab: TransactionFilter = defaultTxnTab) {
    if (next === "plan") setPlanOpened(true);
    if (next === "transactions") setTxnTab(transactionTab);
    setPage(next); setMenu(undefined); window.scrollTo({ top: 0 });
    if (window.location.hash !== "#" + next) window.history.replaceState(null, "", "#" + next);
  }
  function run(work: () => void | Promise<void>) {
    Promise.resolve().then(work).catch(error => announce(error instanceof Error ? error.message : "Try again.", true));
  }
  async function api<T>(body: FormData | Record<string, unknown>): Promise<T> {
    const isForm = body instanceof FormData;
    const response = await fetch("/api/ledger", { method: "POST", headers: isForm ? undefined : { "Content-Type": "application/json" },
      body: isForm ? body : JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "The request failed.");
    return data as T;
  }
  const request: Request = async body => {
    const resetting = !(body instanceof FormData) && body.action === "reset";
    if (demo && resetting) {
      setPlanOpened(false);
      setState(emptyState()); announce("Sample data cleared."); return {};
    }
    const result = await api<Awaited<ReturnType<Request>> & { date?: string }>(body);
    if (resetting) setPlanOpened(false);
    if (result.state) setState(result.state);
    if (result.date) setDate(result.date);
    if (result.message) announce(result.message);
    return result;
  };
  async function refreshBalances() {
    if (demo) {
      announce("Sample balances are up to date.");
      return;
    }
    if (state.accounts.some(account => account.plaidItem)) {
      await request({ action: "sync" });
      return;
    }
    const result = await loadLedger();
    setState(result.state);
    setDate(result.date);
    announce("Reloaded saved balances.");
  }
  async function save(changes: Change[], message?: string) {
    if (demo) setState(applyChanges(state, changes));
    else await request({ action: "changes", changes });
    if (message) announce(message);
  }
  async function showLink(data: LinkData, redirect?: string) {
    await loadPlaid();
    const plaid = (window as PlaidWindow).Plaid;
    if (!plaid) throw new Error("Plaid Link is unavailable.");
    const handler = plaid.create({
      token: data.token, receivedRedirectUri: redirect,
      onSuccess: (publicToken, metadata) => {
        sessionStorage.removeItem("ledger-plaid-link"); handler.destroy();
        if (redirect) window.history.replaceState(null, "", "/#accounts");
        run(async () => {
          const result = await request(data.item ? { action: "sync", item: data.item } : {
            action: "exchange", token: publicToken, product: data.product, institution: metadata.institution?.name || "Linked institution"
          });
          if (!result.message) announce("Account connected.");
          navigate("accounts");
        });
      },
      onExit: () => { sessionStorage.removeItem("ledger-plaid-link"); handler.destroy(); if (redirect) window.history.replaceState(null, "", "/#accounts"); }
    });
    handler.open();
  }
  async function connect(product: Product, item?: string, selectAccounts?: boolean) {
    const result = await api<{ link_token: string }>({ action: "link", product, item, selectAccounts });
    const data = { token: result.link_token, product, item };
    sessionStorage.setItem("ledger-plaid-link", JSON.stringify(data));
    await showLink(data);
  }
  useEffect(() => {
    if (demo || !new URLSearchParams(window.location.search).has("oauth_state_id")) return;
    const saved = sessionStorage.getItem("ledger-plaid-link");
    if (saved) run(() => showLink(JSON.parse(saved), window.location.href));
  // OAuth Link must only initialize once after redirect.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo]);
  const props: ViewProps = { state, date, month, open, save, run };
  const sidebarAction = sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar";
  const SidebarIcon = sidebarCollapsed ? PanelLeftOpen : PanelLeftClose;
  return <div className={sidebarCollapsed ? "workspace sidebar-collapsed" : "workspace"}>
    <aside className="sidebar" id="workspace-sidebar">
      <div className="sidebar-header">
        <button className="brand-button" onClick={() => navigate("budget")} aria-label="Ledger home"><Brand/></button>
      </div>
      <div className="sidebar-nav">
        <div className="nav-caption">Workspace</div>
        <nav aria-label="Main navigation">{pages.map(({ id, text, Icon }) => <button key={id} className={page === id ? "current" : ""} aria-current={page === id ? "page" : undefined}
          aria-label={sidebarCollapsed && id === "transactions" && alertCount > 0 ? `Transactions, ${alertCount} to review` : sidebarCollapsed ? text : undefined}
          title={sidebarCollapsed ? text : undefined} onClick={() => navigate(id)}><Icon size={19} strokeWidth={1.75}/><span>{text}</span>{id === "transactions" && alertCount > 0 && <small>{alertCount}</small>}</button>)}</nav>
        <div className="nav-divider"/>
        <nav aria-label="Workspace tools">
          <button className={page === "accounts" ? "current" : ""} aria-label="Accounts" title={sidebarCollapsed ? "Accounts" : undefined} aria-current={page === "accounts" ? "page" : undefined} onClick={() => navigate("accounts")}><Landmark size={18} strokeWidth={1.75}/><span>Accounts</span></button>
          <button className={page === "notes" ? "current" : ""} aria-label="Notes" title={sidebarCollapsed ? "Notes" : undefined} aria-current={page === "notes" ? "page" : undefined} onClick={() => navigate("notes")}><BookOpen size={18} strokeWidth={1.75}/><span>Notes</span></button>
          <button className={page === "settings" ? "current" : ""} aria-label="Settings" title={sidebarCollapsed ? "Settings" : undefined} aria-current={page === "settings" ? "page" : undefined} onClick={() => navigate("settings")}><Settings size={19} strokeWidth={1.75}/><span>Settings</span></button>
        </nav>
      </div>
      <div className="sidebar-bottom">
        {menu === "account" && <WorkspaceMenu select={navigate} demo={demo}/>}
        <button className="profile" aria-label="Workspace menu" title={sidebarCollapsed ? "Workspace menu" : undefined} onClick={() => setMenu(menu === "account" ? undefined : "account")} aria-expanded={menu === "account"}>
          <span className="avatar">{demo ? "S" : "L"}</span><span><strong>{demo ? "Sample workspace" : "Personal workspace"}</strong><small>{demo ? "Example data" : "Private ledger"}</small></span><ChevronsUpDown size={15}/>
        </button>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <div className="topbar-navigation">
          <button className="icon-button sidebar-toggle" type="button" aria-label={sidebarAction} title={sidebarAction}
            aria-expanded={!sidebarCollapsed} aria-controls="workspace-sidebar" onClick={() => setSidebarCollapsed(!sidebarCollapsed)}><SidebarIcon size={19}/></button>
          <div className="breadcrumbs"><span>Workspace</span><span className="crumb-separator">/</span><strong>{title}</strong></div>
        </div>
        <div className="mobile-brand"><Brand/></div>
        <div className="top-actions">
          <button className="icon-button bell-button" aria-label="Notifications" aria-expanded={menu === "alerts"} onClick={() => {
            setSelectedVault(undefined);
            setMenu(menu === "alerts" ? undefined : "alerts");
          }}><Bell size={19} strokeWidth={1.8}/>{hasUnreadAlerts && <span aria-hidden="true"/>}</button>
          <button className="icon-button mobile-menu-button" aria-label="Workspace menu" onClick={() => setMenu(menu === "account" ? undefined : "account")}><Ellipsis size={22}/></button>
          <span className="top-separator"/>
          <button className="button primary top-add" aria-label="Add transaction" onClick={() => open({ type: "transaction" })}><Plus size={18}/> <span>Add transaction</span></button>
        </div>
        {menu === "account" && <div className="mobile-menu"><WorkspaceMenu select={navigate} demo={demo}/></div>}
        {menu === "alerts" && <div className="alert-popover" aria-label="Notifications">
          <div><strong>Notifications</strong><button className="icon-button" aria-label="Close notifications" onClick={() => setMenu(undefined)}><X size={17}/></button></div>
          {vaultSuggestion ? <>
            <button type="button" onClick={() => setSelectedVault(undefined)}>Back to notifications</button>
            <Form key={selectedVault} label={vaultSuggestion.action === "add" ? (vaultSuggestion.fund ? "Restore fund" : "Add fund") : "Remove fund"}
              submit={async data => {
                await save([{ op: "sofiFund", accountId: vaultSuggestion.account.id, action: vaultSuggestion.action, approve: true,
                  startDate: String(data.get("startDate") || "") || undefined }]);
                setSelectedVault(undefined);
              }}
              actions={<button type="button" className="button subtle" onClick={() => run(async () => {
                await save([{ op: "sofiFund", accountId: vaultSuggestion.account.id, action: vaultSuggestion.action, approve: false }]);
                setSelectedVault(undefined);
              })}>{vaultSuggestion.action === "add" ? "Don't add" : "Keep fund"}</button>}>
              {vaultSuggestion.action === "add" ? <>
                <p>Plaid shared <strong>{vaultSuggestion.account.name}</strong> as a separate SoFi account.</p>
                {vaultSuggestion.fund
                  ? <p>Restore its linked Savings fund?</p>
                  : <Field label="Fund start date"><input type="date" name="startDate" min={START} max="2199-12-31" required/></Field>}
              </> :
                <p>Plaid no longer lists <strong>{vaultSuggestion.account.name}</strong>. Remove <strong>{vaultSuggestion.fund?.name}</strong> from Savings funds and keep its history?</p>}
            </Form>
          </> : <>
            {!alertKeys.length && <p>You’re caught up.</p>}
            {vaultSuggestions.map(({ action, account, fund, key }) => {
              const label = action === "remove" ? "Remove " : fund ? "Restore " : "Add ";
              return notificationRow(label + (fund?.name ?? account.name) + " · SoFi savings fund", [key], () => setSelectedVault(key));
            })}
            {alertCount > 0 && notificationRow(alertCount + " transactions need review", transactionAlertKeys, () => navigate("transactions", "review"))}
            {recurringCount > 0 && notificationRow(recurringCount + " recurring charge alerts", recurringAlertKeys, () => navigate("transactions", "recurring"))}
            {monthAlerts.map(row => notificationRow(row.label, [row.key], () => navigate("budget")))}
          </>}
        </div>}
      </header>
      <main className="main-content">
        <div className="page-heading">
          <h1>{title}</h1>
          <div className="page-actions">
            {(page === "budget" || page === "transactions") && <MonthControl month={month} onChange={setMonth}/>}
            {page === "budget" && <div className="range-tabs budget-view-switch" role="group" aria-label="Budget view">
              <button type="button" aria-pressed={!forecast} className={!forecast ? "active-range" : ""} onClick={() => setForecast(false)}>Actual</button>
              <button type="button" aria-pressed={forecast} className={forecast ? "active-range" : ""} onClick={() => setForecast(true)}>Forecast</button>
            </div>}
            {page === "income" && <MonthControl month={incomeMonth} onChange={setIncomeMonth} min={incomeStart}/>}
          </div>
        </div>
        {page === "budget" && <BudgetView {...props} forecast={forecast} showIncome={() => navigate("income")}/>}
        {planOpened && <div hidden={page !== "plan"}>
          <PlanView active={page === "plan"} demo={demo} state={state} month={month} save={save} onApplied={targetMonth => {
            setMonth(targetMonth); setForecast(false); navigate("budget");
          }}/>
        </div>}
        {page === "transactions" && <TransactionsView {...props} tab={txnTab} onTab={setTxnTab}/>}
        {page === "income" && <IncomeView {...props} month={incomeMonth}/>}
        {page === "worth" && <NetWorthView {...props} refreshBalances={refreshBalances}/>}
        {page === "notes" && <NotesView {...props}/>}
        {(page === "settings" || page === "accounts") && <SettingsView key={page} {...props} tab={page === "accounts" ? "Accounts" : settings} setTab={setSettings} plaidEnabled={plaidEnabled} sandbox={sandbox}
          connect={connect} sync={async () => { await request({ action: "sync" }); }} disconnect={async item => { await request({ action: "disconnect", item }); }}/>}
      </main>
    </div>
    <nav className="bottom-nav" aria-label="Mobile navigation">{pages.map(({ id, mobile, Icon }) => {
      const reviewCount = id === "transactions" ? alertCount : 0;
      return <button key={id} className={page === id ? "current" : ""} aria-current={page === id ? "page" : undefined}
        aria-label={reviewCount > 0 ? `${mobile}, ${reviewCount} to review` : undefined}
        onClick={() => navigate(id)}>
        <span className="bottom-nav-icon" aria-hidden="true"><Icon size={21} strokeWidth={1.8}/>
          {reviewCount > 0 && <span className="bottom-nav-count">{reviewCount}</span>}
        </span>
        <span>{mobile}</span>
      </button>;
    })}</nav>
    {dialog && <Modal title={dialog.type === "transaction" && !dialog.id ? "Add transaction" : editorTitles[dialog.type]} close={close}>
      <Editor key={[dialog.type, dialog.id, dialog.targetId].join(":")} {...props} month={page === "income" ? incomeMonth : month} dialog={dialog} close={close} request={request} demo={demo}/>
    </Modal>}
    {toast && <div className={"toast" + (toast.error ? " toast-error" : "")} role={toast.error ? "alert" : "status"}>{!toast.error && <CircleCheck size={17}/>}<span>{toast.message}</span><button className="icon-button" onClick={() => setToast(undefined)} aria-label="Dismiss message"><X size={15}/></button></div>}
  </div>;
}
