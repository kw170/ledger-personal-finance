export const FIRST_CONTRIBUTION_YEAR = 2026;
export const CONTRIBUTION_START = "2026-01-01";

export function iraContributionDeadline(taxYear: number) {
  const filingYear = taxYear + 1;
  const deadline = new Date(Date.UTC(filingYear, 3, 15));
  const emancipationDay = new Date(Date.UTC(filingYear, 3, 16));
  // D.C. observes a Saturday holiday on Friday and a Sunday holiday on Monday.
  if (emancipationDay.getUTCDay() === 6) emancipationDay.setUTCDate(15);
  if (emancipationDay.getUTCDay() === 0) emancipationDay.setUTCDate(17);
  while ([0, 6].includes(deadline.getUTCDay()) || deadline.getTime() === emancipationDay.getTime()) {
    deadline.setUTCDate(deadline.getUTCDate() + 1);
  }
  return deadline.toISOString().slice(0, 10);
}

export function openIraYears(date: string) {
  const current = Number(date.slice(0, 4));
  return [current - 1, current].filter(year => year >= FIRST_CONTRIBUTION_YEAR && year <= 2199 && date <= iraContributionDeadline(year));
}
