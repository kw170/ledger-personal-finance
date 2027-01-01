"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowDownLeft, ArrowDownToLine, ArrowUpRight, Baby, BookOpen, CalendarDays, CarFront, ChevronLeft, ChevronRight,
  Circle, Coffee, Dumbbell, Film, Fuel, Gift, GraduationCap, HeartPulse, House, Laptop, PawPrint, PiggyBank, Plane,
  ReceiptText, Repeat2, Shapes, Shield, Shirt, ShoppingBag, ShoppingCart, Sparkles, TrainFront, User, Utensils,
  Wallet, Wrench, X, Zap
} from "lucide-react";
import { addMonths, monthLabel, money, FIRST_MONTH, LAST_MONTH, type Account } from "@/lib/model";

export const categoryIcons = {
  shapes: { label: "General", Icon: Shapes },
  person: { label: "Person", Icon: User },
  home: { label: "Housing", Icon: House },
  cart: { label: "Groceries", Icon: ShoppingCart },
  utensils: { label: "Dining out", Icon: Utensils },
  coffee: { label: "Coffee", Icon: Coffee },
  bolt: { label: "Utilities", Icon: Zap },
  fuel: { label: "Fuel", Icon: Fuel },
  car: { label: "Car", Icon: CarFront },
  transit: { label: "Public transit", Icon: TrainFront },
  repeat: { label: "Subscriptions", Icon: Repeat2 },
  shopping: { label: "Shopping", Icon: ShoppingBag },
  clothing: { label: "Clothing", Icon: Shirt },
  health: { label: "Health", Icon: HeartPulse },
  fitness: { label: "Fitness", Icon: Dumbbell },
  pets: { label: "Pets", Icon: PawPrint },
  childcare: { label: "Childcare", Icon: Baby },
  education: { label: "Education", Icon: GraduationCap },
  travel: { label: "Travel", Icon: Plane },
  entertainment: { label: "Entertainment", Icon: Film },
  gifts: { label: "Gifts", Icon: Gift },
  insurance: { label: "Insurance", Icon: Shield },
  taxes: { label: "Taxes and bills", Icon: ReceiptText },
  savings: { label: "Savings", Icon: PiggyBank },
  technology: { label: "Technology", Icon: Laptop },
  repairs: { label: "Repairs", Icon: Wrench },
  sparkles: { label: "Personal care", Icon: Sparkles },
  circle: { label: "Circle", Icon: Circle },
};
export function CategoryIcon({ icon, color }: { icon: string; color: string }) {
  const Icon = categoryIcons[icon as keyof typeof categoryIcons]?.Icon || Shapes;
  return <span className={"category-icon tone-" + color} aria-hidden="true"><Icon size={17} strokeWidth={1.8}/></span>;
}
export function accountLogoSource(account: Account) {
  if (account.plaidItem) return "/api/plaid/logo?" + new URLSearchParams({ item: account.plaidItem, sync: account.lastSync || "" });
  for (const label of [account.institution, account.name]) {
    if (/^discover\b/i.test(label?.trim() ?? "")) return "/merchants/discover.png";
    if (/^capital one\b/i.test(label?.trim() ?? "")) return "/merchants/capital-one.png";
  }
}
export function AccountIcon({ account, logoEnabled = true }: { account: Account; logoEnabled?: boolean }) {
  const src = logoEnabled ? accountLogoSource(account) : undefined;
  const [loaded, setLoaded] = useState<string>();
  const Icon = account.type === "debt" ? ArrowDownLeft : account.type === "cash" ? Wallet : ArrowUpRight;
  const showLogo = !!src && loaded === src;
  return <span className={"category-icon " + (account.type === "debt" ? "tone-red" : "tone-mint")} aria-hidden="true">
    {!showLogo && <Icon size={17}/>}
    {src && <img key={src} className="account-logo" hidden={!showLogo} src={src} alt="" width={24} height={24}
      ref={image => { if (image?.complete && image.naturalWidth) setLoaded(src); }}
      onLoad={() => setLoaded(src)} onError={() => setLoaded(undefined)}/>}
  </span>;
}
export function Brand() {
  return <div className="brand"><span className="brand-mark"><BookOpen size={21} strokeWidth={1.75}/></span><span>Ledger<span className="brand-dot">.</span></span></div>;
}
const calendarMonths = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
export function MonthControl({ month, onChange, min = FIRST_MONTH }: { month: string; onChange: (month: string) => void; min?: string }) {
  const [draft, setDraft] = useState<string>();
  const firstYear = Number(min.slice(0, 4));
  const lastYear = Number(LAST_MONTH.slice(0, 4));
  const year = draft?.slice(0, 4);
  return <div className="month-control">
    <button className="icon-button" title="Previous month" aria-label="Previous month" disabled={month <= min} onClick={() => onChange(addMonths(month, -1))}><ChevronLeft size={17}/></button>
    <button className="month-label" type="button" aria-haspopup="dialog" onClick={() => setDraft(month)} title="Choose month and year"><CalendarDays size={16}/>{monthLabel(month, "short")}</button>
    <button className="icon-button" title="Next month" aria-label="Next month" disabled={month >= LAST_MONTH} onClick={() => onChange(addMonths(month, 1))}><ChevronRight size={17}/></button>
    {draft && <Modal title="Choose month and year" close={() => setDraft(undefined)}>
      <Form label="Go to month" submit={() => { onChange(draft); setDraft(undefined); }}>
        <div className="form-grid">
          <Field label="Year"><select value={year} onChange={event => {
            const next = event.target.value + draft.slice(4);
            setDraft(next < min ? min : next);
          }}>
            {Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index)
              .map(option => <option key={option}>{option}</option>)}
          </select></Field>
          <Field label="Month"><select value={draft} onChange={event => setDraft(event.target.value)}>
            {Array.from({ length: 12 }, (_, index) => {
              const value = year + "-" + String(index + 1).padStart(2, "0");
              return <option key={value} value={value} disabled={value < min}>{calendarMonths.format(new Date(Date.UTC(2000, index, 1)))}</option>;
            })}
          </select></Field>
        </div>
      </Form>
    </Modal>}
  </div>;
}
export function Empty({ label, detail, action }: { label: string; detail?: string; action?: ReactNode }) {
  return <div className="empty"><span className="empty-icon"><Sparkles size={21}/></span><strong>{label}</strong>{detail && <p>{detail}</p>}{action}</div>;
}
export function Progress({ used, target, tone = "green" }: { used: number; target: number; tone?: string }) {
  const value = target > 0 ? Math.max(0, Math.min(100, used / target * 100)) : 0;
  return <div className={"progress bar-" + tone} role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}><span style={{ width: value + "%" }}/></div>;
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = old; };
  }, []);
  return <dialog className="modal" ref={dialog} onCancel={event => { event.preventDefault(); close(); }}
    aria-labelledby="modal-title">
    <div className="modal-head"><h2 id="modal-title">{title}</h2><button className="icon-button" onClick={close} aria-label="Close"><X size={21}/></button></div>
    {children}
  </dialog>;
}
export function Form({ children, submit, label = "Save", actions }: {
  children: ReactNode; submit: (data: FormData) => void | Promise<void>; label?: string; actions?: ReactNode
}) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("");
    setBusy(true);
    try { await submit(new FormData(event.currentTarget)); }
    catch (error) { setStatus(error instanceof Error ? error.message : "Try again."); }
    finally { setBusy(false); }
  }
  return <form className="editor-form" onSubmit={handle}>
    {children}
    {status && <div className="form-error" role="alert">{status}</div>}
    <div className="form-actions">{actions}<button type="submit" className="button primary" disabled={busy}>{busy ? "Working…" : label}</button></div>
  </form>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
export function Check({ name, children, checked }: { name: string; children: ReactNode; checked?: boolean }) {
  return <label className="check"><input type="checkbox" name={name} defaultChecked={checked}/><span>{children}</span></label>;
}
export function Amount({ name = "amount", value, optional, allowNegative = false }: {
  name?: string; value?: number; optional?: boolean; allowNegative?: boolean;
}) {
  return <input name={name} type="number" step=".01" min={allowNegative ? undefined : 0} required={!optional}
    placeholder="0.00" defaultValue={value === undefined ? undefined : (value / 100).toFixed(2)} inputMode="decimal"/>;
}
export function AmountText({ value, negativeOutflow = false }: { value: number; negativeOutflow?: boolean }) {
  return <span className={(negativeOutflow && value < 0 ? "amount income" : "amount")}>
    {negativeOutflow && value < 0 ? "+" + money(-value) : money(value)}
  </span>;
}
export function DownloadButton() {
  return <><ArrowDownToLine size={16}/> Download CSV</>;
}
