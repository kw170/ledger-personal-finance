import { ArrowUpRight, ReceiptText, type LucideIcon } from "lucide-react";
import { money } from "@/lib/model";
import { paycheckWithholdingTotal, type PaycheckTaxes } from "@/lib/payroll";

type EquationTerm = { label: string; amount?: number; operator?: "+" | "−"; highlightNegative?: boolean };

export function SummaryEquation({ label, terms }: { label: string; terms: EquationTerm[] }) {
  return <div className="summary-equation" role="group" aria-label={label}>
    {terms.map(({ label: term, amount, operator = "−", highlightNegative }, index) => {
      const isResult = index === terms.length - 1;
      const isOperand = index !== 0 && !isResult;
      const negative = isResult && highlightNegative && (amount ?? 0) < 0;
      const value = amount === undefined ? "—" : isOperand && amount < 0 ? `(${money(amount)})` : money(amount);
      return <span key={term} className="summary-equation-term">
        {index !== 0 && <>
          <span className="summary-equation-operator" aria-hidden="true">{isResult ? "=" : operator}</span>
          <span className="sr-only">{isResult ? "Equals" : operator === "+" ? "Plus" : "Minus"}</span>
        </>}
        <span className={"summary-equation-value" + (isResult ? " summary-equation-result" : "") + (negative ? " summary-negative" : "")}>
          <span>{term}</span><strong>{value}</strong>
        </span>
      </span>;
    })}
  </div>;
}

export function SummaryTile({ label, amount, detail, Icon, tone, featured, click, highlightNegative }: {
  label: string; amount?: number; detail: string; Icon: LucideIcon; tone: string; featured?: boolean; click?: () => void; highlightNegative?: boolean;
}) {
  const negative = highlightNegative && (amount ?? 0) < 0;
  return <div className={"summary-card panel" + (featured ? " summary-featured" : "") + (negative ? " summary-negative" : "")}>
    <div className="summary-top">
      <span className={"summary-icon tone-" + tone}><Icon size={19} strokeWidth={1.8} aria-hidden="true"/></span>
      {click && <button className="icon-button summary-link" aria-label={"View " + label.toLowerCase() + " details"} onClick={click}><ArrowUpRight size={18}/></button>}
    </div>
    <span className="summary-label">{label}</span>
    <strong>{amount === undefined ? "—" : money(amount)}</strong>
    <span className="summary-detail">{detail}</span>
  </div>;
}

export function paycheckTaxesTile(taxes: PaycheckTaxes, click: () => void) {
  const { recorded, estimated, adjustment } = taxes;
  const detail = estimated !== undefined ? "Includes estimated taxes and deductions" :
    adjustment ? "Includes other payroll adjustments" : recorded !== undefined ? "Recorded on paystubs" : "Set up paycheck estimates in Settings";
  return { label: "Taxes", amount: paycheckWithholdingTotal(taxes), detail, Icon: ReceiptText, tone: "sand", click };
}
