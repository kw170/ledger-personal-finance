"use client";
import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { openIraYears } from "@/lib/retirement-calendar";
import { allocationLabels, allocationTypes, cents, START, type Category, type State } from "@/lib/model";
import { Field } from "./common";
import type { DialogRequest, ViewProps } from "./types";

export const value = (data: FormData, field: string) => String(data.get(field) || "").trim();
export const optional = (data: FormData, field: string) => value(data, field) || undefined;
export const numeric = (data: FormData, field: string) => cents(data.get(field));
export const checked = (data: FormData, field: string) => data.has(field);
export type Request = (body: FormData | Record<string, unknown>) => Promise<{ state?: State; message?: string }>;
export type EditorProps = ViewProps & { dialog: DialogRequest; request: Request; close: () => void; demo: boolean };
export function DateField({ date, label = "Date", name = "date", min = START, onChange }: {
  date: string; label?: string; name?: string; min?: string; onChange?: (date: string) => void
}) {
  return <Field label={label}><input type="date" name={name} defaultValue={date} min={min} max="2199-12-31"
    onChange={onChange && (event => onChange(event.target.value))} required/></Field>;
}
export function Categories({ categories, selected, required }: { categories: Category[]; selected?: string; required?: boolean }) {
  return <Field label="Category"><select name="categoryId" defaultValue={selected || ""} required={required}><option value="">{required ? "Choose category" : "Uncategorized"}</option>
    {categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>;
}
export function Accounts({ state, selected, required = true }: { state: State; selected?: string; required?: boolean }) {
  return <Field label="Account"><select name="accountId" required={required} defaultValue={selected || ""}><option value="">{required ? "Choose account" : "All accounts"}</option>{state.accounts.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>;
}
export function AllocationType({ selected, onChange, options = allocationTypes }: {
  selected?: string; onChange?: (type: (typeof allocationTypes)[number]) => void; options?: readonly (typeof allocationTypes)[number][];
}) {
  return <Field label="Allocation type"><select name="allocation" defaultValue={selected || "other"}
    onChange={event => onChange?.(event.target.value as (typeof allocationTypes)[number])}>{options.map(type => <option key={type} value={type}>{allocationLabels[type]}</option>)}</select></Field>;
}
export function IraTaxYear({ date, selected }: { date: string; selected?: number }) {
  const years = [...new Set([...openIraYears(date), ...(selected === undefined ? [] : [selected])])].sort();
  return <Field label="Contribution tax year"><select name="taxYear" defaultValue={selected ?? (years.length === 1 ? years[0] : "")} required>
    <option value="" disabled>Choose tax year</option>
    {years.map(year => <option key={year} value={year}>{year}</option>)}
  </select></Field>;
}
export function Remove({ remove }: { remove: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const errorNotice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorNotice.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  async function select() {
    if (!confirm) {
      setConfirm(true);
      setError("");
      return;
    }
    setBusy(true);
    try {
      await remove();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not delete. Try again.");
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  }
  return <>
    {error && <div className="form-error" role="alert" ref={errorNotice}>{error}</div>}
    <button className="button danger small" type="button" onClick={select} disabled={busy}>
      <Trash2 size={15}/>{busy ? "Deleting…" : confirm ? "Confirm delete" : "Delete"}
    </button>
  </>;
}
