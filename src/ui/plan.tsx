"use client";

import { useEffect, useState } from "react";
import { Banknote, Coins, Pencil, PiggyBank, Plus, Trash2, TrendingUp, Wallet } from "lucide-react";
import { categoryActiveInMonth, monthlyBudget, planCategoryKey, planExpenseTargets, planSummary } from "@/lib/finance";
import { cents, FIRST_MONTH, id, LAST_MONTH, MAX_PLAN_ENTRIES, money, monthLabel, planKinds, planMonthSchema, planScenarios, type MonthlyPlan, type PlanScenario } from "@/lib/model";
import { Field, Form, Modal } from "./common";
import { SummaryEquation, SummaryTile } from "./summary-tile";
import type { ViewProps } from "./types";

type Entry = MonthlyPlan["entries"][number];
type Kind = Entry["kind"];
type DraftEntry = Omit<Entry, "amount" | "label"> & { label: string; amount: string };

const sections = {
  income: { title: "Income", item: "income source", example: "Side income", hint: "Use monthly take-home pay.", Icon: Banknote, tone: "mint" },
  expenses: { title: "Expenses", item: "expense category", example: "Rent", hint: "Plan how much to spend in each category.", Icon: Wallet, tone: "peach" },
  investments: { title: "Investments", item: "investment", example: "Brokerage", hint: "Include contributions paid from take-home income.", Icon: TrendingUp, tone: "blue" },
  savings: { title: "Savings funds", item: "savings fund", example: "Emergency fund", hint: "Set a monthly contribution for each fund.", Icon: PiggyBank, tone: "lavender" }
};

const sectionColumns = [["income", "expenses"], ["investments", "savings"]] as const;

function initialEntries(plan: MonthlyPlan | undefined, defaults: Record<Kind, string[]>, fillCategories: boolean): DraftEntry[] {
  let room = MAX_PLAN_ENTRIES - (plan?.entries.length ?? 0);
  return planKinds.flatMap(kind => {
    const saved = plan?.entries.filter(entry => entry.kind === kind) ?? [];
    const rows = saved.map(entry => ({ ...entry, label: entry.label ?? "Uncategorized",
      amount: entry.amount || entry.amountEntered ? (entry.amount / 100).toFixed(2) : "" }));
    const names = new Set(rows.map(row => row.label.toLowerCase()));
    const defaultsForKind = fillCategories ? [...new Set(defaults[kind])].filter(label => !names.has(label.toLowerCase())).slice(0, room) : [];
    const categories = defaultsForKind.length || rows.length || !room ? defaultsForKind : [""];
    room -= categories.length;
    return [...rows, ...categories.map((label, index) => ({ id: kind + "-category-" + index, kind, label, amount: "" }))];
  });
}

function planAmount(value: string) {
  const text = value.trim();
  if (!text) return 0;
  try {
    const amount = cents(text.replace(/^\./, "0."));
    if (amount >= 0) return amount;
  } catch {
    return undefined;
  }
}

function ApplyPlanDialog({ plan, state, month, save, close, onApplied }: Pick<ViewProps, "state" | "save" | "month"> & {
  plan: PlanScenario; close: () => void; onApplied: (month: string) => void;
}) {
  const [targetMonth, setTargetMonth] = useState(month);
  const amounts = planExpenseTargets(plan);
  const existing = new Map(monthlyBudget(state, planMonthSchema.safeParse(targetMonth).data ?? month).filter(row => row.id)
    .map(row => [planCategoryKey(row.name), row.budget]));
  return <Modal title="Apply plan to budget" close={close}>
    <Form label="Save and apply" submit={async () => {
      await save([
        { op: "savePlanScenario", value: plan },
        { op: "applyPlan", id: plan.id, month: targetMonth, recurring: true }
      ], "Saved and applied " + plan.name + " starting " + monthLabel(targetMonth) + ".");
      onApplied(targetMonth);
    }}>
      <Field label="Starting month"><input type="month" min={FIRST_MONTH} max={LAST_MONTH} value={targetMonth} required
        onChange={event => setTargetMonth(event.target.value)}/></Field>
      <p className="subdued">Save <strong>{plan.name}</strong> and replace the budget targets for the categories below from this month onward. Ledger adds any new categories.</p>
      <dl className="plan-apply-targets">{[...amounts].map(([key, target]) => <div className="summary-line" key={key}>
        <dt>{target.name}</dt><dd>{existing.has(key) && <span className="subdued">{money(existing.get(key)!)} → </span>}<strong>{money(target.amount)}</strong></dd>
      </div>)}</dl>
    </Form>
  </Modal>;
}

export function PlanView({ active, demo, state, month, save, onApplied }: Pick<ViewProps, "state" | "month" | "save"> & {
  active: boolean; demo: boolean; onApplied: (month: string) => void
}) {
  const [newPlans, setNewPlans] = useState<{ id: string; name: string }[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>();
  const [names, setNames] = useState<Record<string, string>>({});
  const savedPlans = planScenarios(state);
  const plans = [...savedPlans, ...newPlans.filter(plan => !savedPlans.some(saved => saved.id === plan.id))];
  if (!plans.length || selectedId === "first-plan" && !plans.some(plan => plan.id === selectedId)) {
    plans.unshift({ id: "first-plan", name: "Plan 1" });
  }
  const selected = plans.find(plan => plan.id === selectedId) ?? plans[0];
  const planId = selected.id;
  const planName = names[planId] ?? selected.name;
  const saved = savedPlans.find(plan => plan.id === planId);
  const savedId = saved?.id;
  const hasSavedPlans = savedPlans.length > 0;
  const selectionKey = demo ? "ledger-demo-last-plan" : "ledger-last-plan";
  const suggestions: Record<Kind, string[]> = {
    income: ["Paychecks", "Side income", "Bonuses", "Other income"],
    expenses: state.categories.filter(category => categoryActiveInMonth(category, month)).map(category => category.name),
    investments: ["Brokerage", "Roth IRA", "Traditional IRA", "Other investments"],
    savings: state.funds.filter(fund => !fund.archivedOn).map(fund => fund.name)
  };
  const [drafts, setDrafts] = useState<Record<string, DraftEntry[]>>({});
  const entries = drafts[planId] ?? initialEntries(saved, { ...suggestions, income: ["Paychecks"], investments: [] }, !saved);
  const [applying, setApplying] = useState<PlanScenario>();
  const [deleting, setDeleting] = useState(false);
  const [naming, setNaming] = useState<"new" | "rename">();
  const [error, setError] = useState<{ planId: string; message: string }>();
  useEffect(() => {
    if (selectedId !== undefined) return;
    let restoredId: string | null = null;
    try {
      const stored = localStorage.getItem(selectionKey);
      if (savedPlans.some(plan => plan.id === stored)) restoredId = stored;
    } catch {
      // Use the default plan if browser storage is unavailable.
    }
    setSelectedId(restoredId);
  }, [selectedId, selectionKey, savedPlans]);
  useEffect(() => {
    if (selectedId === undefined) return;
    try {
      if (savedId) localStorage.setItem(selectionKey, savedId);
      else if (!hasSavedPlans) localStorage.removeItem(selectionKey);
    } catch {
      // The selected plan remains available for this session.
    }
  }, [hasSavedPlans, savedId, selectedId, selectionKey]);
  useEffect(() => {
    if (active) return;
    setApplying(undefined);
    setDeleting(false);
    setNaming(undefined);
  }, [active]);
  const amounts = new Map(entries.map(entry => [entry.id, planAmount(entry.amount)]));
  const invalidEntries = entries.some(entry => amounts.get(entry.id) === undefined);
  const planEntries = entries.flatMap(({ id, kind, label, amount: input }) => {
    const amount = amounts.get(id);
    const name = label.trim();
    return amount !== undefined && (name || amount) ? [{ id, kind, label: name || undefined, amount,
      amountEntered: input.trim() ? true : undefined }] : [];
  });
  const totals = planSummary(planEntries);
  const currentPlan = { id: planId, name: planName.trim(), entries: planEntries };
  const unassigned = { label: "Left to assign", amount: invalidEntries ? undefined : totals.available, highlightNegative: true };

  function updateRows(next: (rows: DraftEntry[]) => DraftEntry[]) {
    setDrafts(current => ({ ...current, [planId]: next(current[planId] ?? entries) }));
  }

  function changeEntry(entryId: string, patch: Partial<Pick<DraftEntry, "label" | "amount">>) {
    updateRows(current => current.map(entry => entry.id === entryId ? { ...entry, ...patch } : entry));
  }

  function addEntry(kind: Kind) {
    const key = id();
    updateRows(current => [...current, { id: key, kind, label: "", amount: "" }]);
    requestAnimationFrame(() => document.getElementById("plan-entry-" + key)?.focus());
  }

  function addPlan(name: string) {
    const plan = { id: id(), name };
    setNewPlans(current => [...(planId === "first-plan" && !saved && !current.some(row => row.id === planId)
      ? [{ id: planId, name: selected.name }, ...current] : current), plan]);
    setSelectedId(plan.id);
  }

  function validatePlan() {
    if (!currentPlan.name) {
      setError({ planId, message: "Enter a name for this plan." });
      return false;
    }
    if (invalidEntries) {
      setError({ planId, message: "Enter non-negative dollar amounts with up to two decimal places." });
      return false;
    }
    if (entries.some(entry => amounts.get(entry.id) && !entry.label.trim())) {
      setError({ planId, message: "Name each category that has a planned amount." });
      return false;
    }
    setError(undefined);
    return true;
  }

  function openApplyPlan() {
    if (!validatePlan()) return;
    if (!planExpenseTargets(currentPlan).size) {
      setError({ planId, message: "Enter an amount for at least one expense category to apply this plan." });
      return;
    }
    setApplying(currentPlan);
  }

  async function deletePlan() {
    if (saved) await save([{ op: "deletePlanScenario", id: planId }], "Plan deleted.");
    setNewPlans(current => current.filter(plan => plan.id !== planId));
    setNames(current => {
      const next = { ...current };
      delete next[planId];
      return next;
    });
    setDrafts(current => {
      const next = { ...current };
      delete next[planId];
      return next;
    });
    setSelectedId(null);
    setError(undefined);
    setDeleting(false);
  }

  function categorySection(kind: Kind) {
    const { title, item, example, hint, Icon, tone } = sections[kind];
    const rows = entries.filter(entry => entry.kind === kind);
    const validAmounts = rows.every(entry => amounts.get(entry.id) !== undefined);
    const categoryList = "plan-categories-" + kind;
    return <section className="panel plan-section" key={kind} aria-labelledby={"plan-section-" + kind}>
      <div className="plan-section-header">
        <span className={"category-icon tone-" + tone}><Icon size={18} aria-hidden="true"/></span>
        <h3 id={"plan-section-" + kind}>{title}</h3>
        <strong>{validAmounts ? money(totals[kind]) : "—"}</strong>
      </div>
      <p className="plan-section-hint">{hint}</p>
      <datalist id={categoryList}>{[...new Set(suggestions[kind])].map(name => <option key={name} value={name}/>)}</datalist>
      {rows.length > 0 && <div className="plan-entries">
        <div className="plan-entry plan-entry-labels" aria-hidden="true"><span>{kind === "savings" ? "Fund" : "Category"}</span><span>Planned amount</span></div>
        {rows.map((entry, index) => {
          const rowName = item + " " + (index + 1);
          return <div key={entry.id} className="plan-entry">
            <input id={"plan-entry-" + entry.id} aria-label={rowName + " name"} placeholder={example} maxLength={150} list={categoryList}
              value={entry.label} onChange={event => changeEntry(entry.id, { label: event.target.value })}/>
            <span className="plan-money"><span aria-hidden="true">$</span><input inputMode="decimal"
              aria-label={(entry.label.trim() || rowName) + " planned amount"} aria-invalid={amounts.get(entry.id) === undefined}
              placeholder="0.00" value={entry.amount} onChange={event => changeEntry(entry.id, { amount: event.target.value })}/></span>
            <button className="icon-button plan-remove" type="button" aria-label={"Remove " + (entry.label.trim() || rowName)}
              onClick={() => updateRows(current => current.filter(row => row.id !== entry.id))}><Trash2 size={16}/></button>
          </div>;
        })}
      </div>}
      <button className="text-button plan-add" type="button" onClick={() => addEntry(kind)} disabled={entries.length >= MAX_PLAN_ENTRIES}>
        <Plus size={16}/> Add {item}
      </button>
    </section>;
  }

  return <><div className="view-stack plan">
    <div className="panel plan-picker">
      <label>Current plan<select value={planId} onChange={event => setSelectedId(event.target.value)}>
        {plans.map(plan => <option key={plan.id} value={plan.id}>{names[plan.id]?.trim() || plan.name}</option>)}
      </select></label>
      <div className="plan-actions">
        <button type="button" className="button subtle" onClick={() => setNaming("rename")}><Pencil size={15}/> Rename</button>
        <button type="button" className="button subtle" onClick={() => setNaming("new")}><Plus size={16}/> New plan</button>
        {(saved || planId !== "first-plan" || drafts[planId] || names[planId]) &&
          <button type="button" className="button danger" aria-label="Delete plan" onClick={() => setDeleting(true)}>
            <Trash2 size={15}/><span>Delete<span className="plan-delete-suffix"> plan</span></span>
          </button>}
      </div>
      {((!saved && planId !== "first-plan") || planName !== selected.name) &&
        <p className="plan-picker-status subdued">Apply this plan to your budget to save it.</p>}
    </div>
    <section className="summary-totals" aria-label="Plan summary">
      <div className="summary-grid three plan-summary">
        <SummaryTile label="Planned income" amount={invalidEntries ? undefined : totals.income} detail="Monthly take-home income" Icon={Banknote} tone="mint"/>
        <SummaryTile label="Planned outflows" amount={invalidEntries ? undefined : totals.assigned} detail="Expenses, investments, and savings" Icon={Wallet} tone="blue"/>
        <SummaryTile {...unassigned} detail={invalidEntries ? "Check the amounts marked below" :
          totals.available < 0 ? "Planned outflows exceed income" : "Income remaining in your plan"} Icon={Coins} tone="mint" featured/>
      </div>
      <SummaryEquation label="Monthly plan calculation" terms={[
        ...planKinds.map(kind => ({ label: sections[kind].title, amount: invalidEntries ? undefined : totals[kind] })), unassigned
      ]}/>
    </section>
    <div className="plan-editor-heading">
      <h2>Planned categories</h2>
      <button type="button" className="button primary" onClick={openApplyPlan}>Apply to budget</button>
    </div>
    {error?.planId === planId && <p className="form-error" role="alert">{error.message}</p>}
    <div className="plan-editor-grid">
      {sectionColumns.map(kinds => <div className="plan-editor-column" key={kinds[0]}>{kinds.map(categorySection)}</div>)}
    </div>
  </div>
    {active && naming && <Modal title={naming === "new" ? "New plan" : "Rename plan"} close={() => setNaming(undefined)}>
      <Form label={naming === "new" ? "Start plan" : "Update name"} submit={data => {
        const name = String(data.get("name") ?? "").trim();
        if (!name) throw new Error("Enter a name for this plan.");
        if (naming === "new") addPlan(name);
        else setNames(current => ({ ...current, [planId]: name }));
        setNaming(undefined);
      }}>
        <Field label="Plan name"><input name="name" defaultValue={naming === "rename" ? planName : undefined}
          maxLength={150} required autoFocus/></Field>
      </Form>
    </Modal>}
    {active && deleting && <Modal title="Delete plan?" close={() => setDeleting(false)}>
      <Form label="Delete plan" submit={deletePlan}
        actions={<button type="button" className="button subtle" onClick={() => setDeleting(false)}>Cancel</button>}>
        <p>Delete <strong>{planName}</strong>? Any budget targets already applied from this plan will stay in your budget.</p>
      </Form>
    </Modal>}
    {active && applying && <ApplyPlanDialog plan={applying} state={state} month={month} save={save} close={() => setApplying(undefined)} onApplied={onApplied}/>}
  </>;
}
