"use client";

import { useMemo, useState } from "react";
import { ArrowLeftRight, ArrowUpRight, Filter, Repeat2, Search } from "lucide-react";
import type { ClassificationConfirmation } from "@/lib/actions";
import { active, canConfirmCardPayment, canConfirmClassification, categoryActiveInMonth, inReviewQueue, matchedTransfer, normalize, outgoingSavingsTransfer, paycheckReview, recurring } from "@/lib/finance";
import { money, monthOf, shortDate, transactionKinds, type Account } from "@/lib/model";
import { AccountIcon, accountLogoSource, CategoryIcon, Empty } from "./common";
import type { ViewProps } from "./types";

const merchantBrands: [RegExp, string][] = [
  [/^(amazon|amzn)\b/i, "amazon"],
  [/^chagee\b/i, "chagee"],
  [/^shake shack\b/i, "shake-shack"],
  [/^vanguard\b/i, "vanguard"],
  [/^lpl financial\b/i, "lpl"],
  [/^capital one\b/i, "capital-one"],
  [/^discover\b/i, "discover"],
];

function MerchantIcon({ merchant, logo, icon, color, account, transfer, internal }: {
  merchant: string; logo?: string; icon: string; color: string; account?: Account; transfer?: boolean; internal?: boolean;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const brand = merchantBrands.find(([pattern]) => pattern.test(merchant.trim()))?.[1];
  const merchantSources = [logo, brand && "/merchants/" + brand + ".png"];
  const bankLogo = account && accountLogoSource(account);
  const candidates = internal ? [bankLogo, ...merchantSources] : [...merchantSources, bankLogo];
  const src = candidates.find(url => url && !failed.includes(url));
  if (!src) {
    if (account && transfer) return <span className="category-icon tone-mint" aria-hidden="true"><ArrowLeftRight size={17}/></span>;
    return account ? <AccountIcon account={account} logoEnabled={false}/> : <CategoryIcon icon={icon} color={color}/>;
  }
  return <span className="category-icon merchant-logo">
    <img key={src} src={src} width={24} height={24} alt="" loading="lazy" onError={() => setFailed(previous => [...previous, src])}/>
  </span>;
}

const transactionHistoryStart = "2026-12-01";
export const inTransactionHistory = (row: { date: string }) => row.date >= transactionHistoryStart;

export type TransactionFilter = "all" | "review" | "recurring";
export function TransactionsView({ state, month, open, save, run, tab, onTab }: ViewProps & {
  tab: TransactionFilter; onTab: (tab: TransactionFilter) => void;
}) {
  const [search, setSearch] = useState("");
  const [account, setAccount] = useState("");
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState("");
  const [period, setPeriod] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState("");
  const [page, setPage] = useState(1);
  const [confirming, setConfirming] = useState(false);
  const all = active(state).filter(inTransactionHistory);
  const paycheckReviews = new Map(all.flatMap(row => {
    const reason = paycheckReview(state, row);
    return reason ? [[row.id, reason] as const] : [];
  }));
  const reviewIds = new Set(all.filter(inReviewQueue).map(row => row.id));
  const repeats = recurring(state).filter(inTransactionHistory);
  const alerts = repeats.filter(row => !row.confirmed || row.increase).length;
  const rows = useMemo(() => all.filter(row =>
    (tab !== "review" || reviewIds.has(row.id)) && (!account || row.accountId === account) &&
    (!category || row.categoryId === category || row.splits?.some(part => part.categoryId === category) ||
      category === "uncategorized" && !row.categoryId && !row.splits?.length && row.kind === "expense") &&
    (!kind || row.kind === kind) && (period !== "month" || monthOf(row.date) === month) &&
    (!search || (row.merchant + " " + (row.note || "") + " " + row.date + " " + state.notes.filter(note => note.target === "transaction" && note.targetId === row.id)
      .map(note => note.title + " " + note.body).join(" ")).toLowerCase().includes(search.toLowerCase()))
  ).sort((a, b) => b.date.localeCompare(a.date) || a.merchant.localeCompare(b.merchant)), [
    all, reviewIds, tab, account, category, period, month, search, kind, state.notes
  ]);
  const pageSize = 25;
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(last, page);
  const visible = rows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const selectedRows = selected.filter(id => rows.some(row => row.id === id));
  const bulkMonths = new Set(rows.filter(row => selectedRows.includes(row.id)).map(row => monthOf(row.date)));
  const bulkCategories = state.categories.filter(item => [...bulkMonths].some(month => categoryActiveInMonth(item, month)));
  const allSelected = !!visible.length && visible.every(row => selected.includes(row.id));
  const categoryIds = new Set(state.categories.map(category => category.id));
  const confirmations = new Map<string, ClassificationConfirmation>();
  if (tab === "review") {
    const transactions = new Map(state.transactions.map(row => [row.id, row]));
    for (const row of rows) {
      const partner = row.transferId ? matchedTransfer(row, transactions.get(row.transferId)) : undefined;
      if (partner) { confirmations.set(row.id, { id: row.id, transferId: partner.id }); continue; }
      if (canConfirmCardPayment(row)) { confirmations.set(row.id, { id: row.id, cardPayment: true }); continue; }
      if (!canConfirmClassification(row)) continue;
      if (row.kind === "income") confirmations.set(row.id, { id: row.id });
      else if (row.categoryId && categoryIds.has(row.categoryId)) confirmations.set(row.id, { id: row.id, categoryId: row.categoryId });
    }
  }
  const filtered = !!(search || account || category || kind || period !== "all");

  function confirm(transactions: ClassificationConfirmation[]) {
    setConfirming(true);
    run(async () => {
      try {
        const message = transactions.length === 1 ? "Transaction confirmed." : "Confirmed " + transactions.length + " transactions.";
        await save([{ op: "confirmClassifications", transactions }], message);
        const confirmed = new Set(transactions.flatMap(transaction => transaction.transferId ? [transaction.id, transaction.transferId] : [transaction.id]));
        setSelected(current => current.filter(id => !confirmed.has(id)));
      } finally {
        setConfirming(false);
      }
    });
  }

  return <div className="view-stack">
    {alerts > 0 && <div className="transaction-alerts">
      <button className="alert-card panel" onClick={() => onTab("recurring")}><span className="category-icon tone-lavender"><Repeat2 size={18}/></span><span><strong>{alerts} recurring {alerts === 1 ? "alert" : "alerts"}</strong><small>New patterns and price changes</small></span><ArrowUpRight size={17}/></button>
    </div>}
    <section className={"panel transactions-panel" + (tab === "review" ? " tx-review" : "")}>
      <div className="tab-strip" aria-label="Transaction views">
        {([["all", "All transactions"], ["review", "Needs review"], ["recurring", "Recurring"]] as const).map(([key, label]) =>
          <button type="button" className={tab === key ? "active-tab" : ""} key={key} onClick={() => { setPage(1); onTab(key); }}>{label}</button>)}
      </div>
      {tab === "recurring" ? (
        repeats.length ? <div className="settings-list">{repeats.map(row => <div className="settings-row" key={row.id}>
          <MerchantIcon merchant={row.merchant} logo={row.merchantLogo} icon="repeat" color="lavender"
            account={state.accounts.find(account => account.id === row.accountId)}/>
          <div className="settings-main"><strong>{row.merchant}</strong><small>{row.increase ? "Price increased" : row.confirmed ? "Confirmed recurring charge" : "New recurring pattern"} · {shortDate(row.date)}</small></div>
          <strong className="amount expense">{money(-row.amount)}</strong>
          <button className="button subtle small" onClick={() => run(() => save([{ op: "save", collection: "recurrences", value: { id: row.id, state: "dismissed" } }], "Recurring charge dismissed."))}>Dismiss</button>
          {(!row.confirmed || row.increase) && <button className="button primary small" onClick={() => run(() => save([{ op: "save", collection: "recurrences", value: { id: row.id, state: "confirmed", previous: row.amount } }], "Recurring charge confirmed."))}>Confirm</button>}
        </div>)}</div> : <Empty label="No recurring patterns yet" detail="Repeating charges will appear here when there is enough history."/>
      ) : <>
        <div className="transaction-filters">
          <label className="search-box"><Search size={17}/><input type="search" placeholder="Search transactions" aria-label="Search transactions" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }}/></label>
          <div className="filter-controls"><Filter size={16}/>
            <select aria-label="Filter account" value={account} onChange={event => { setAccount(event.target.value); setPage(1); }}><option value="">All accounts</option>{state.accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
            <select aria-label="Filter category" value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}><option value="">All categories</option><option value="uncategorized">Uncategorized</option>{state.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
            <select aria-label="Filter type" value={kind} onChange={event => { setKind(event.target.value); setPage(1); }}><option value="">All types</option>{transactionKinds.map(item => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}</select>
            <select aria-label="Filter month" value={period} onChange={event => { setPeriod(event.target.value); setPage(1); }}><option value="all">All dates</option><option value="month">Selected month</option></select>
          </div>
        </div>
        {confirmations.size > 0 && <div className="review-confirm-bar">
          <span>Categories, income, matched transfers, and card payments</span>
          <button className="button primary small" type="button" disabled={confirming}
            title="Confirms across all pages and approves both sides of matched transfers"
            onClick={() => confirm([...confirmations.values()])}>
            {filtered ? "Confirm matching" : "Confirm all"} ({confirmations.size})
          </button>
        </div>}
        {selectedRows.length > 0 && <div className="bulk-bar"><strong>{selectedRows.length} selected</strong>
          <select aria-label="Bulk category" value={bulk} onChange={event => setBulk(event.target.value)}><option value="">Choose category</option>{bulkCategories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          <button className="button primary small" disabled={!bulkCategories.some(item => item.id === bulk)} onClick={() => run(async () => {
            await save([{ op: "categorize", ids: selectedRows, categoryId: bulk }], "Eligible expenses updated.");
            setSelected([]);
          })}>Apply category</button>
          {tab === "review" && <button className="button subtle small" onClick={() => run(async () => {
            await save(Array.from({ length: Math.ceil(selectedRows.length / 500) }, (_, index) =>
              ({ op: "reviewTransactions", ids: selectedRows.slice(index * 500, (index + 1) * 500) })));
            setSelected([]);
          })}>Mark reviewed</button>}
          <button className="text-button" onClick={() => setSelected([])}>Clear</button>
        </div>}
        {rows.length ? <>
          <div className="tx-grid table-labels"><span><input type="checkbox" aria-label="Select this page" checked={allSelected} onChange={() => setSelected(allSelected ? selected.filter(id => !visible.some(row => row.id === id)) : [...new Set([...selected, ...visible.map(row => row.id)])])}/></span><span>Merchant</span><span>Date</span><span>Account</span><span>Category</span><span>Amount</span></div>
          <div>{visible.map(row => {
            const hoursReview = paycheckReviews.get(row.id);
            const isExpense = row.kind === "expense" && row.amount > 0;
            const cat = state.categories.find(item => item.id === row.categoryId);
            const confirmation = confirmations.get(row.id);
            const confirmationLabel = row.cardPayment ? "card payment" : confirmation?.transferId ? "transfer" :
              row.kind === "income" ? "income" : cat?.name ?? "category";
            const savingsTransfer = outgoingSavingsTransfer(state, row);
            const withdrawal = row.splits?.length === 1 && row.splits[0].fundDirection === "withdrawal" ? row.splits[0] : undefined;
            const fundId = savingsTransfer?.splits?.[0]?.fundId ?? withdrawal?.fundId;
            const fund = fundId && state.funds.find(item => item.id === fundId);
            const type = row.kind === "none" ? "None" : row.cardPayment ? "Card payment" : fund ? fund.name + (row.kind === "transfer" ? " contribution" : "") : row.splits?.length ? "Split" : row.kind === "expense" ? cat?.name || "Uncategorized" : row.kind[0].toUpperCase() + row.kind.slice(1);
            const account = state.accounts.find(item => item.id === row.accountId);
            const paired = row.transferId ? state.transactions.find(item => item.id === row.transferId && !item.removed) : undefined;
            const pairedAccount = paired && state.accounts.find(item => item.id === paired.accountId);
            const institution = normalize(account?.institution ?? "");
            const sameBank = Boolean(account && pairedAccount && (
              (account.plaidItem && account.plaidItem === pairedAccount.plaidItem) ||
              (institution && institution === normalize(pairedAccount.institution ?? ""))
            ));
            const transfer = !row.cardPayment && (row.kind === "transfer" || row.kind === "allocation" && sameBank);
            const internal = transfer && (sameBank || /\bvault\b/i.test(row.merchant));
            const logoAccount = !account?.plaidItem && internal && pairedAccount?.plaidItem ? pairedAccount : account;
            const accountName = account?.name;
            return <div className="tx-record" key={row.id}>
              <span className="tx-check"><input type="checkbox" aria-label={"Select " + row.merchant} checked={selected.includes(row.id)} onChange={() => setSelected(selected.includes(row.id) ? selected.filter(id => id !== row.id) : [...selected, row.id])}/></span>
              <button className="tx-grid tx-row" onClick={() => open({ type: "transaction", id: row.id })}>
                <span className="tx-merchant"><MerchantIcon merchant={row.merchant} logo={row.merchantLogo} icon={cat?.icon || "shapes"} color={cat?.color || "slate"}
                  account={logoAccount} transfer={transfer} internal={internal}/><span><strong>{row.merchant}</strong><small>{row.note || accountName}</small></span></span>
                <span className="tx-date subdued">{shortDate(row.date)}</span><span className="tx-account subdued">{accountName}</span>
                <span className={"tx-category" + (reviewIds.has(row.id) ? " attention" : "")} title={reviewIds.has(row.id) && hoursReview || (fund ? type : undefined)}>{reviewIds.has(row.id) && hoursReview ? "Review hours" : type}</span>
                <span className={"tx-amount amount" + (row.amount < 0 ? " income" : isExpense ? " expense" : "")}><strong>{row.amount < 0 ? "+" + money(-row.amount) : money(isExpense ? -row.amount : row.amount)}</strong>{row.pending && <small className="pending-label">Pending</small>}</span>
              </button>
              {confirmation && <button type="button" className="button subtle small tx-confirm" disabled={confirming}
                aria-label={"Confirm " + confirmationLabel + " for " + row.merchant}
                onClick={() => confirm([confirmation])}>Confirm</button>}
            </div>;
          })}</div>
          <div className="pagination"><span>{(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, rows.length)} of {rows.length} transactions</span><button className="button subtle small" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>Previous</button><button className="button subtle small" disabled={safePage >= last} onClick={() => setPage(safePage + 1)}>Next</button></div>
        </> : <Empty label={tab === "review" ? "No transactions to review" : "No transactions to show"} detail={tab === "review" ? "New transactions and unresolved items appear here." : "Adjust your filters or import a bank CSV from Settings."}/>}
      </>}
    </section>
  </div>;
}
