import { fundSchema, id, randomColor, type Account, type Fund, type State } from "./model";

type VaultAccount = {
  account_id: string;
  name: string;
  official_name?: string | null;
  type: string;
  subtype?: string | null;
  balances: { iso_currency_code: string | null };
};

const vaultName = /\b(?:vault|bucket)s?\b/i;
const mainSavingsName = /^(?:sofi\s+)?(?:checking\s*(?:and|&)\s*)?savings(?:\s+account)?$/i;
export const isSoFi = (institution?: string) => /\bsofi\b/i.test(institution ?? "");

export function syncSoFiVaults(state: State, item: { id: string; institution: string }, rows: VaultAccount[]) {
  if (!isSoFi(item.institution)) return;
  const seen = new Map(rows.map(row => [row.account_id, row]));
  const deposits = rows.filter(row => row.type === "depository" && row.balances.iso_currency_code === "USD");
  const depositIds = new Set(deposits.map(row => row.account_id));
  const mainSavings = deposits.find(row => row.subtype === "savings" && mainSavingsName.test(row.name.trim()));
  const linkedFunds = new Map(state.funds.filter(fund => fund.accountId).map(fund => [fund.accountId, fund]));

  for (const account of state.accounts) {
    if (account.plaidItem !== item.id || !account.sourceId || account.type !== "cash") continue;
    const fund = linkedFunds.get(account.id);
    const row = seen.get(account.sourceId);
    if (row) {
      delete account.sofiVaultMissingSince;
      const label = [row.name, row.official_name].filter(Boolean).join(" ");
      const separateSavings = mainSavings && row !== mainSavings && (row.subtype === "savings" || row.subtype === "cash management") &&
        !mainSavingsName.test(row.name.trim());
      if (row !== mainSavings && depositIds.has(row.account_id) && row.subtype !== "checking" &&
        (account.sofiVault || vaultName.test(label) || separateSavings)) {
        const providerName = row.name.trim().slice(0, 150).trimEnd();
        const previousName = account.sofiVaultName ?? account.name;
        if (providerName && providerName !== previousName) {
          if (fund && (account.sofiVaultName || fund.name === previousName)) fund.name = providerName;
          if (account.name === previousName) account.name = providerName;
        }
        if (providerName) account.sofiVaultName = providerName;
        if (account.sofiVault !== "addDismissed") account.sofiVault = "available";
      } else {
        account.sofiVault = undefined;
      }
      continue;
    }
    if (!deposits.length || (!account.sofiVault && !vaultName.test(account.name))) continue;
    if ((!fund || fund.archivedOn) && account.sofiVault === "addDismissed") continue;
    if (account.sofiVault !== "removeDismissed") {
      if (account.sofiVault === "unseen") account.sofiVaultMissingSince = new Date().toISOString();
      account.sofiVault = account.sofiVault === "unseen" || account.sofiVault === "missing" ? "missing" : "unseen";
    }
  }
}

export function sofiFundSuggestions(state: State) {
  return state.accounts.flatMap<{ action: "add" | "remove"; account: Account; fund?: Fund }>(account => {
    if (!account.plaidItem || !account.sofiVault) return [];
    const fund = state.funds.find(row => row.accountId === account.id);
    if (account.sofiVault === "available" && account.connection === "connected" && (!fund || fund.archivedOn)) {
      return [{ action: "add", account, fund }];
    }
    if (account.sofiVault === "missing" && fund && !fund.archivedOn) {
      return [{ action: "remove", account, fund }];
    }
    return [];
  });
}

export function decideSoFiFund(state: State, accountId: string, action: "add" | "remove", approve: boolean, date: string, startDate?: string) {
  const suggestion = sofiFundSuggestions(state).find(row => row.account.id === accountId && row.action === action);
  if (!suggestion) return;
  const { account, fund } = suggestion;
  if (!approve) {
    account.sofiVault = action === "add" ? "addDismissed" : "removeDismissed";
  } else if (action === "remove") {
    if (fund) fund.archivedOn = date;
  } else if (fund) {
    fund.archivedOn = undefined;
  } else {
    if (!startDate) throw new Error("Choose a start date for this savings fund.");
    state.funds.push(fundSchema.parse({ id: id(), name: account.name, color: randomColor(state.funds),
      accountId, opening: 0, openDate: startDate }));
  }
}
