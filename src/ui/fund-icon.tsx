import {
  CarFront, Gift, GraduationCap, HeartPulse, House, Laptop, PawPrint, PiggyBank, Plane, ReceiptText, Shield, Users, Wrench,
  type LucideIcon
} from "lucide-react";
import type { Fund } from "@/lib/model";

export const fundIconOptions: Record<NonNullable<Fund["icon"]>, { label: string; Icon: LucideIcon; keywords?: RegExp }> = {
  savings: { label: "General savings", Icon: PiggyBank },
  emergency: { label: "Emergency", Icon: Shield, keywords: /\b(emergenc(?:y|ies)|rainy day|safety net)\b/i },
  travel: { label: "Travel", Icon: Plane, keywords: /\b(travel|vacations?|trips?|flights?|honeymoon|cruise)\b/i },
  car: { label: "Car", Icon: CarFront, keywords: /\b(cars?|auto|vehicle|gas|tires|licen[cs]e plates)\b/i },
  pets: { label: "Pets", Icon: PawPrint, keywords: /\b(pets?|vets?|cats?|dogs?|pupp(?:y|ies)|kittens?)\b/i },
  home: { label: "Home", Icon: House, keywords: /\b(home|house|housing|rent|mortgage|down payment|furniture)\b/i },
  education: { label: "Education", Icon: GraduationCap, keywords: /\b(school|college|tuition|education|student|books)\b/i },
  health: { label: "Health", Icon: HeartPulse, keywords: /\b(health|medical|dental|vision|therapy|doctor|hospital)\b/i },
  gifts: { label: "Gifts", Icon: Gift, keywords: /\b(gifts?|presents?|birthdays?|christmas|holidays?)\b/i },
  family: { label: "Family", Icon: Users, keywords: /\b(family|kids?|children|childcare|baby|wedding)\b/i },
  taxes: { label: "Taxes", Icon: ReceiptText, keywords: /\b(tax|taxes|irs)\b/i },
  projects: { label: "Projects and repairs", Icon: Wrench, keywords: /\b(projects?|repairs?|renovation|maintenance|tools)\b/i },
  technology: { label: "Technology", Icon: Laptop, keywords: /\b(technology|tech|computers?|laptops?|phones?|electronics|gaming)\b/i }
};

export function FundIcon({ fund }: { fund: Pick<Fund, "name" | "color" | "icon"> }) {
  const option = fund.icon ? fundIconOptions[fund.icon] :
    Object.values(fundIconOptions).find(entry => entry.keywords?.test(fund.name)) ?? fundIconOptions.savings;
  const Icon = option.Icon;
  return <span className={"category-icon tone-" + fund.color} aria-hidden="true"><Icon size={17} strokeWidth={1.8}/></span>;
}
