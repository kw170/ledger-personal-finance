import seedLimits from "./contribution-limits.json";
import type { State } from "./model";

export const IRS_RELEASE_INDEX = "https://www.irs.gov/newsroom/inflation-adjusted-tax-items-by-tax-year";
type PublishedLimit = { year: number; employee401k: number; ira: number; source: string };

function plainText(html: string) {
  return html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&rsquo;|&#8217;/gi, "’")
    .replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim();
}

export function irsReleaseForYear(indexHtml: string, year: number) {
  const headings = [...indexHtml.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
  const slot = headings.findIndex(heading => plainText(heading[1]) === String(year));
  if (slot < 0) return undefined;
  const section = indexHtml.slice(headings[slot].index! + headings[slot][0].length, headings[slot + 1]?.index);
  const candidates = [...section.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .filter(anchor => /401\s*\(k\)|pension (?:plan|limit)|retirement.plan limit/i.test(plainText(anchor[2])))
    .map(anchor => URL.parse(anchor[1], IRS_RELEASE_INDEX))
    .filter(url => url?.origin === "https://www.irs.gov" && /^\/newsroom\/[a-z0-9-]+$/.test(url.pathname) && !url.search && !url.hash);
  return candidates.length === 1 ? candidates[0]?.href : undefined;
}

const dollar = "(\\$[0-9][0-9,]*)(?![0-9,])";
const changeVerb = "(?:is increased to|increases? to|rises? to|rose to|is set at|remains(?: unchanged)?|stays(?: at)?|is unchanged at|unchanged at)";
const head401 = new RegExp("401\\s*\\(k\\)\\s+(?:employee\\s+)?(?:contribution\\s+)?limit\\s+" + changeVerb + "\\s+" + dollar, "i");
const headIra = new RegExp("\\bIRA\\s+(?:contribution\\s+)?limit\\s+" + changeVerb + "\\s+" + dollar, "i");
const body401 = new RegExp("^(?:The )?annual contribution limit for employees who participate in 401\\(k\\)[^.!?]{0,180}?" + changeVerb + "\\s+" + dollar, "i");
const bodyIra = new RegExp("^(?:The )?limit on annual contributions to (?:an )?Individual Retirement Account(?:s| \\(IRA\\))?\\s+" + changeVerb + "\\s+" + dollar, "i");

function amount(match: RegExpMatchArray | null | undefined) {
  const number = Number(match?.[1]?.replace(/[$,]/g, ""));
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

export function parseIrsLimits(html: string, year: number, source: string): PublishedLimit | undefined {
  if (!/^https:\/\/www\.irs\.gov\/newsroom\/[a-z0-9-]+$/.test(source)) return;
  const title = plainText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "");
  const paragraphs = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(match => plainText(match[1]));
  const explicitlyThisYear = new RegExp("\\b(?:for|in) (?:tax year )?" + year + "\\b", "i");
  if (!explicitlyThisYear.test(title) &&
      ![...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].some(match => explicitlyThisYear.test(plainText(match[1])))) return;
  const h401 = amount(title.match(head401)), hi = amount(title.match(headIra));
  const b401 = amount(paragraphs.map(text => text.match(body401)).find(Boolean));
  const bi = amount(paragraphs.map(text => text.match(bodyIra)).find(Boolean));
  if ((h401 && b401 && h401 !== b401) || (hi && bi && hi !== bi)) return;
  const employee401k = b401 ?? h401;
  const ira = bi ?? hi;
  if (!employee401k || !ira || employee401k < 10000 || employee401k > 100000 || ira < 3000 || ira >= employee401k) return;
  return { year, employee401k: employee401k * 100, ira: ira * 100, source };
}

export function applyPublishedLimit(state: State, published: PublishedLimit, useIrs = false) {
  const current = state.limits.find(limit => limit.year === published.year);
  const seed = seedLimits[String(published.year) as keyof typeof seedLimits];
  const seeded = seed && current?.employee401k === seed.employee401k * 100 && current?.ira === seed.ira * 100;
  if (!useIrs && current && (current.manual || (!current.source && !seeded))) return false;
  if (current) Object.assign(current, published, { manual: false });
  else state.limits.push({ id: String(published.year), ...published });
  return true;
}
