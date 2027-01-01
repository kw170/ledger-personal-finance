"use client";

import { paycheckHoursBasis } from "@/lib/finance";
import { DEFAULT_OVERTIME_MULTIPLIER, id, monthOf, paycheckEstimateRules } from "@/lib/model";
import { payrollDeposit } from "@/lib/payroll";
import { Amount, Field, Form } from "./common";
import { Accounts, DateField, Remove, numeric, optional, value, type EditorProps } from "./editor-controls";

export function PaycheckEstimateEditor({ state, date, dialog, save, close }: EditorProps) {
  const rule = paycheckEstimateRules(state).find(item => item.id === dialog.id);
  const hoursBasis = rule ? paycheckHoursBasis(state, rule) : { weeks: 1, inferred: false };
  const descriptions = [...new Set(state.transactions.filter(row => payrollDeposit(row) && !row.pending).map(row => row.merchant))].sort();
  return <Form label="Save estimate" submit={async data => {
    await save([{ op: "savePaycheckEstimate", value: {
      id: rule?.id ?? id(), merchant: value(data, "merchant"), accountId: optional(data, "accountId"), from: value(data, "from"),
      hourlyRate: numeric(data, "hourlyRate"), hoursPerCheck: Number(value(data, "hoursPerCheck")),
      payPeriodWeeks: value(data, "payPeriodWeeks") === "2" ? 2 : 1,
      investmentPercent: Number(value(data, "investmentPercent")), overtimeMultiplier: Number(value(data, "overtimeMultiplier")),
      espp: numeric(data, "espp"), usualNet: optional(data, "usualNet") ? numeric(data, "usualNet") : undefined
    } }], "Paycheck estimate saved.");
    close();
  }} actions={rule && <Remove remove={async () => {
    await save([{ op: "deletePaycheckEstimate", id: rule.id }], "Paycheck estimate deleted.");
    close();
  }}/>}>
    <Field label="Paycheck description"><input name="merchant" list="paycheck-descriptions" required maxLength={150} defaultValue={rule?.merchant}/>
      <datalist id="paycheck-descriptions">{descriptions.map(description => <option key={description} value={description}/>)}</datalist>
    </Field>
    <div className="form-grid">
      <Accounts state={state} selected={rule?.accountId} required={false}/>
      <DateField label="Apply from" name="from" date={rule?.from ?? monthOf(date) + "-01"}/>
      <Field label="Hourly base pay"><Amount name="hourlyRate" value={rule?.hourlyRate}/></Field>
      <Field label="Typical hours"><input name="hoursPerCheck" type="number" min=".01" max="744" step=".01"
        inputMode="decimal" defaultValue={rule?.hoursPerCheck} required/></Field>
      <Field label="Hours entered for"><select name="payPeriodWeeks" defaultValue={hoursBasis.weeks}>
        <option value="1">Entire paycheck</option>
        <option value="2">One week of a two-week paycheck</option>
      </select></Field>
      <Field label="Overtime pay multiplier"><input name="overtimeMultiplier" type="number" min="1" max="10" step=".01"
        inputMode="decimal" defaultValue={rule?.overtimeMultiplier ?? DEFAULT_OVERTIME_MULTIPLIER} required/></Field>
      <Field label="401(k) contribution (%)"><input name="investmentPercent" type="number" min="0" max="100" step=".01"
        inputMode="decimal" defaultValue={rule?.investmentPercent ?? 8} required/></Field>
      <Field label="ESPP per paycheck"><Amount name="espp" value={rule?.espp ?? 30000}/></Field>
    </div>
    <Field label="Usual take-home deposit"><Amount name="usualNet" value={rule?.usualNet} optional/>
      <small className="subdued">Leave blank to compare with recent deposits.</small>
    </Field>
    {hoursBasis.inferred && rule && <p className="subdued">
      Using {rule.hoursPerCheck} hours a week for your two-week paychecks. Save to confirm or change the hours setting above.
    </p>}
  </Form>;
}
