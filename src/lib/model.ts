import { z } from "zod";
import contributionLimits from "./contribution-limits.json";
import { FIRST_CONTRIBUTION_YEAR } from "./retirement-calendar";

export const START = "2026-01-01";
export const REGULAR_HOURS_LIMIT = 80;
export const DEFAULT_OVERTIME_MULTIPLIER = 1.5;
export const FIRST_MONTH = START.slice(0, 7);
export const LAST_MONTH = "2099-12";
export const id = () => globalThis.crypto.randomUUID();
const categoryColors = ["mint", "lavender", "peach", "blue", "sand", "rose", "slate", "teal",
  "indigo", "plum", "coral", "amber", "olive", "lime", "cyan", "berry"];
export function randomColor(records: readonly { color: string }[]) {
  const used = new Set(records.map(record => record.color));
  const unused = categoryColors.filter(color => !used.has(color));
  const palette = unused.length ? unused : categoryColors;
  return palette[Math.floor(Math.random() * palette.length)];
}
export const monthOf = (date: string) => date.slice(0, 7);
export function today() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.LEDGER_TIME_ZONE || "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts();
  return ["year", "month", "day"].map((type) => parts.find(part => part.type === type)?.value).join("-");
}
export const initialMonth = () => monthOf([START, today()].sort()[1]);
export function addMonths(month: string, amount: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + amount, 1)).toISOString().slice(0, 7);
}
export const daysInMonth = (month: string) => new Date(Date.parse(addMonths(month, 1) + "-01") - 86400000).getUTCDate();
export const money = (amount: number, decimals = true) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: decimals ? 2 : 0, minimumFractionDigits: decimals ? 2 : 0
}).format(amount / 100);
export const monthLabel = (month: string, format: "long" | "short" = "long") => new Intl.DateTimeFormat("en-US", {
  month: format, year: "numeric", timeZone: "UTC"
}).format(new Date(month + "-01"));
export const shortDate = (date: string) => new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", timeZone: "UTC"
}).format(new Date(date));
export function cents(value: FormDataEntryValue | string | null) {
  const text = String(value ?? "").trim().replace(/[$,]/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) throw new Error("Enter an amount with up to two decimal places.");
  const result = Math.round(Number(text) * 100);
  if (!Number.isSafeInteger(result) || Math.abs(result) > 1e12) throw new Error("Amount is too large.");
  return result;
}

const key = z.string().min(1).max(150);
const name = z.string().trim().min(1).max(150);
const amount = z.number().int().min(-1e12).max(1e12);
const positive = amount.min(0);
export const dateSchema = z.iso.date().refine(date => date >= START && date <= "2199-12-31", "Enter a date from 2026 onward.");
export const contributionYearSchema = z.number().int().min(FIRST_CONTRIBUTION_YEAR).max(2199);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .refine(value => value >= FIRST_MONTH && value <= LAST_MONTH, "Enter a month from January 2026 through December 2099.");
const timed = z.iso.datetime();
export const accountTypes = ["cash", "investment", "retirement", "debt"] as const;
export const transactionKinds = ["expense", "income", "transfer", "allocation", "refund", "none"] as const;
export const allocationTypes = ["trad401k", "roth401k", "tithing", "rothIRA", "espp", "brokerage", "other"] as const;
export const allocationLabels: Record<(typeof allocationTypes)[number], string> = {
  trad401k: "Traditional 401(k)", roth401k: "Roth 401(k)", tithing: "Tithing", rothIRA: "Roth IRA",
  espp: "ESPP", brokerage: "Brokerage", other: "Other"
};
export const accountLabels: Record<(typeof accountTypes)[number], string> = {
  cash: "Cash", investment: "Investments", retirement: "Retirement", debt: "Debt"
};
export const accountSchema = z.object({
  id: key, name, type: z.enum(accountTypes), institution: z.string().max(150).optional(), mask: z.string().max(12).optional(),
  plaidItem: key.optional(), sourceId: key.optional(), lastSync: timed.optional(),
  sofiVault: z.enum(["available", "unseen", "missing", "addDismissed", "removeDismissed"]).optional(),
  sofiVaultName: name.optional(), sofiVaultMissingSince: timed.optional(),
  connection: z.enum(["connected", "reconnect", "disconnected", "error"]).optional()
});
export const categorySchema = z.object({
  id: key, name, icon: z.string().max(30), color: z.string().regex(/^[a-z]{3,14}$/), fixed: z.boolean(), lastMonth: month.optional()
});
export const splitSchema = z.object({
  amount, categoryId: key.optional(), fundId: key.optional(), fundDirection: z.enum(["contribution", "withdrawal"]).optional()
}).refine(part => Number(!!part.categoryId) + Number(!!part.fundId) === 1 && !!part.fundId === !!part.fundDirection, "Choose a category or fund for each split.");
export const merchantLogoSchema = z.url({ protocol: /^https$/, hostname: /^plaid-merchant-logos\.plaid\.com$/ }).max(500);
export const txSchema = z.object({
  id: key, accountId: key, date: dateSchema, merchant: name, amount: amount.refine(n => n !== 0),
  merchantLogo: merchantLogoSchema.optional(), eligibleGrossOverride: positive.optional(), paycheckHours: z.number().min(0).max(744).optional(),
  paycheckHoursBreakdown: z.object({
    regular: z.number().min(0).max(REGULAR_HOURS_LIMIT), overtime: z.number().min(0).max(744)
  }).refine(hours => hours.regular + hours.overtime <= 744, "Enter up to 744 hours for one paycheck.").optional(),
  kind: z.enum(transactionKinds), categoryId: key.optional(), note: z.string().max(8000).optional(),
  pending: z.boolean().optional(), manual: z.boolean().optional(), review: z.boolean().optional(), reviewed: z.boolean().optional(),
  source: z.enum(["plaid", "investment", "csv"]).optional(), sourceId: key.optional(), suggestion: z.string().max(150).optional(),
  splits: z.array(splitSchema).max(30).optional(), transferId: key.optional(),
  transferStatus: z.enum(["suggested", "confirmed", "dismissed"]).optional(), refundFor: key.optional(),
  allocation: z.enum(allocationTypes).optional(), taxYear: contributionYearSchema.optional(),
  investmentContribution: z.object({
    type: z.enum(["trad401k", "roth401k", "employee401k", "rothIRA", "review"]),
    taxYear: contributionYearSchema.optional()
  }).optional(),
  esppSale: z.boolean().optional(), cardPayment: z.boolean().optional(), removed: z.boolean().optional()
}).superRefine((row, ctx) => {
  const savingsTransfer = row.kind === "transfer" && row.amount > 0 && !row.cardPayment && row.source !== "investment" &&
    row.splits?.length === 1 && row.splits[0].fundDirection === "contribution";
  if (row.splits?.length && ((row.kind !== "expense" && !savingsTransfer) ||
    row.splits.some(part => Math.sign(part.amount) !== Math.sign(row.amount)) ||
    row.splits.reduce((sum, part) => sum + part.amount, 0) !== row.amount)) {
    ctx.addIssue({ code: "custom", message: "Expense splits must equal the original amount." });
  }
  if ((row.kind === "income" || row.kind === "refund") && row.amount > 0) {
    ctx.addIssue({ code: "custom", message: "Income and refunds require a negative amount." });
  }
});
export const BALANCE_START = "2000-01-01";
const balanceDate = z.iso.date().refine(date => date >= BALANCE_START && date <= "2199-12-31", "Enter a balance date from 2000 onward.");
export const snapshotSchema = z.object({ id: key, accountId: key, date: balanceDate, amount, observed: balanceDate });
export const budgetSchema = z.object({ id: key, categoryId: key, month, amount: positive, rollover: z.boolean(), monthOnly: z.boolean().optional() });
export const ruleSchema = z.object({ id: key, merchant: name, categoryId: key });
const fundIcons = ["savings", "emergency", "travel", "home", "car", "education", "health", "gifts", "family", "pets", "taxes", "projects", "technology"] as const;
export const fundSchema = z.object({
  id: key, name, color: z.string().regex(/^[a-z]{3,14}$/), icon: z.enum(fundIcons).optional(), opening: positive, openDate: dateSchema,
  target: positive.optional(), targetDate: dateSchema.optional(), monthlyGoal: amount.min(1).optional(), accountId: key.optional(),
  archivedOn: dateSchema.optional()
});
export const fundEntrySchema = z.object({ id: key, fundId: key, date: dateSchema, amount: positive, direction: z.enum(["contribution", "withdrawal"]), note: z.string().max(8000).optional() });
const paycheckValues = {
  gross: positive, postTax: positive, net: positive, traditional: positive, roth: positive, espp: positive,
  netIncludesRoth: z.boolean(), netIncludesEspp: z.boolean()
};
export const payrollFields = {
  regularPay: "Regular or salary pay",
  overtimePay: "Overtime pay",
  bonusPay: "Bonus or commission",
  federalTax: "Federal income tax",
  stateTax: "State income tax",
  localTax: "Local income tax",
  socialSecurityTax: "Social Security",
  medicareTax: "Medicare",
  pretaxBenefits: "Pre-tax benefits",
  hsa: "Employee HSA",
  otherDeductions: "Other deductions",
  employerMatch: "Employer retirement match"
} as const;
const payrollDetails = z.object({
  regularPay: positive.optional(), overtimePay: positive.optional(), bonusPay: positive.optional(),
  federalTax: positive.optional(), stateTax: positive.optional(), localTax: positive.optional(),
  socialSecurityTax: positive.optional(), medicareTax: positive.optional(), pretaxBenefits: positive.optional(),
  hsa: positive.optional(), otherDeductions: positive.optional(), employerMatch: positive.optional()
});
export const paystubSchema = z.object({
  id: key, date: z.iso.date(), ...paycheckValues, estimated: z.boolean(), transactionId: key.optional(),
  provider: z.enum(["adp", "other"]).optional(), employer: name.optional(), annualSalary: positive.optional(),
  details: payrollDetails.optional(), incomeMode: z.enum(["deposit", "manual"]).optional(),
  documentFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  payrollSource: z.object({ account: z.uuid(), statement: z.uuid(), periodStart: z.iso.date().optional(), periodEnd: z.iso.date().optional() }).optional(),
  payrollLines: z.array(z.object({ group: z.enum(["Earnings", "Taxes", "Deductions", "Contributions"]), label: name, amount })).max(240).optional(),
  skipDepositMatch: z.boolean().optional()
}).refine(row => row.date <= "2199-12-31" && (row.payrollSource ? row.date >= "2020-01-01" : row.date >= START), "Enter a paycheck date in the supported range.");
export type Paystub = z.infer<typeof paystubSchema>;
export const templateSchema = z.object(paycheckValues);
export const paycheckEstimateSchema = z.object({
  merchant: name, from: dateSchema, hourlyRate: amount.min(1), hoursPerCheck: z.number().min(.01).max(744),
  investmentPercent: z.number().min(0).max(100), espp: positive, usualNet: amount.min(1).optional(),
  payPeriodWeeks: z.union([z.literal(1), z.literal(2)]).optional(), overtimeMultiplier: z.number().min(1).max(10).optional()
});
export const LEGACY_PAYCHECK_ESTIMATE_ID = "legacy-paycheck-estimate";
export const paycheckEstimateRuleSchema = paycheckEstimateSchema.extend({ id: key, accountId: key.optional() });
export const MAX_PAYCHECK_ESTIMATES = 50;
export const allocationSchema = z.object({
  id: key, date: dateSchema, type: z.enum(allocationTypes), amount: positive,
  taxYear: contributionYearSchema.optional(), note: z.string().max(8000).optional()
});
export const noteSchema = z.object({
  id: key, title: name, body: z.string().trim().min(1).max(8000), date: dateSchema,
  target: z.enum(["transaction", "month", "category", "fund", "account"]).optional(), targetId: key.optional()
});
const limitSchema = z.object({ id: key, year: contributionYearSchema, employee401k: positive, ira: positive,
  source: z.string().regex(/^https:\/\/www\.irs\.gov\/[a-z0-9/.-]+$/).optional(), manual: z.boolean().optional() });
const recurrenceSchema = z.object({ id: key, state: z.enum(["confirmed", "dismissed"]), previous: positive.optional() });
const reviewSchema = z.object({ id: month, balances: z.boolean(), budget: z.boolean() });

export const planKinds = ["income", "expenses", "investments", "savings"] as const;
export const MAX_PLAN_ENTRIES = 500;
export const planMonthSchema = month;
export const monthlyPlanSchema = z.object({
  entries: z.array(z.object({ id: key, kind: z.enum(planKinds), label: name.optional(), amount: positive, amountEntered: z.boolean().optional() })).max(MAX_PLAN_ENTRIES)
    .refine(entries => new Set(entries.map(entry => entry.id)).size === entries.length, "Plan entries must have unique IDs.")
});
export type MonthlyPlan = z.infer<typeof monthlyPlanSchema>;
export const planScenarioSchema = monthlyPlanSchema.extend({ id: key, name });
export type PlanScenario = z.infer<typeof planScenarioSchema>;

export const stateSchema = z.object({
  accounts: z.array(accountSchema), transactions: z.array(txSchema), categories: z.array(categorySchema),
  snapshots: z.array(snapshotSchema), budgets: z.array(budgetSchema), rules: z.array(ruleSchema),
  funds: z.array(fundSchema), fundEntries: z.array(fundEntrySchema), paystubs: z.array(paystubSchema),
  allocations: z.array(allocationSchema), notes: z.array(noteSchema), limits: z.array(limitSchema),
  recurrences: z.array(recurrenceSchema), reviews: z.array(reviewSchema), template: templateSchema.optional(),
  paycheckEstimate: paycheckEstimateSchema.optional(),
  paycheckEstimates: z.array(paycheckEstimateRuleSchema).max(MAX_PAYCHECK_ESTIMATES).optional(),
  planScenarios: z.array(planScenarioSchema).optional(),
  monthlyPlans: z.record(planMonthSchema, monthlyPlanSchema).optional(), monthlyPlan: monthlyPlanSchema.optional()
});
export type State = z.infer<typeof stateSchema>;
export function planScenarios(state: State): PlanScenario[] {
  const dated = Object.entries(state.monthlyPlans ?? {}).sort(([a], [b]) => b.localeCompare(a))
    .map(([month, plan]) => ({ ...plan, id: "plan-" + month, name: monthLabel(month) }));
  return [...(state.planScenarios ?? []), ...dated, ...(state.monthlyPlan ?
    [{ ...state.monthlyPlan, id: "previous-plan", name: "Previous plan" }] : [])];
}
export type PaycheckEstimateRule = z.infer<typeof paycheckEstimateRuleSchema>;
export function paycheckEstimateRules(state: State): PaycheckEstimateRule[] {
  return state.paycheckEstimates ?? (state.paycheckEstimate ? [{ ...state.paycheckEstimate, id: LEGACY_PAYCHECK_ESTIMATE_ID }] : []);
}
export type Account = z.infer<typeof accountSchema>;
export type Transaction = z.infer<typeof txSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Split = z.infer<typeof splitSchema>;
export type Fund = z.infer<typeof fundSchema>;
export type Note = z.infer<typeof noteSchema>;

export const recordSchemas = {
  accounts: accountSchema, categories: categorySchema, transactions: txSchema, snapshots: snapshotSchema,
  budgets: budgetSchema, rules: ruleSchema, funds: fundSchema, fundEntries: fundEntrySchema, paystubs: paystubSchema,
  allocations: allocationSchema, notes: noteSchema, limits: limitSchema, recurrences: recurrenceSchema, reviews: reviewSchema
};
export type Collection = keyof typeof recordSchemas;

export function baseContributionLimit(year: number): State["limits"][number] | undefined {
  const row = contributionLimits[String(year) as keyof typeof contributionLimits];
  return row ? { id: String(year), year, employee401k: row.employee401k * 100, ira: row.ira * 100, source: row.source } : undefined;
}

export function emptyState(): State {
  return {
    accounts: [], transactions: [], categories: [], snapshots: [], budgets: [], rules: [], funds: [], fundEntries: [],
    paystubs: [], allocations: [], notes: [], limits: Object.entries(contributionLimits).map(([year, row]) => ({ id: year, year: Number(year), employee401k: row.employee401k * 100, ira: row.ira * 100, source: row.source })),
    recurrences: [], reviews: []
  };
}
