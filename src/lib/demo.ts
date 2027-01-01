import { emptyState, type State, type Transaction } from "./model";

export const DEMO_DATE = "2027-01-21";
export function demoState(): State {
  const state = emptyState();
  state.accounts = [
    { id: "checking", name: "Everyday Checking", institution: "Checking account", type: "cash", mask: "2841" },
    { id: "card", name: "Rewards Card", institution: "Credit card", type: "debt", mask: "6098" },
    { id: "savings", name: "High-Yield Savings", institution: "Savings account", type: "cash", mask: "3044" },
    { id: "brokerage", name: "Brokerage", institution: "Investment account", type: "investment", mask: "4017" },
    { id: "retirement", name: "401(k)", institution: "Retirement account", type: "retirement", mask: "7381" }
  ];
  const categories: [string, string, string, string, number, boolean?][] = [
    ["housing", "Rent", "home", "lavender", 145000, true], ["groceries", "Groceries", "cart", "mint", 40000],
    ["restaurants", "Restaurants", "utensils", "peach", 25000], ["utilities", "Utilities", "bolt", "blue", 18000, true],
    ["gas", "Gas", "fuel", "sand", 15000], ["subscriptions", "Subscriptions", "repeat", "lavender", 9000, true],
    ["fun", "Fun", "sparkles", "rose", 16000], ["misc", "Flex / Misc.", "shapes", "slate", 22000]
  ];
  state.categories = categories.map(([id, name, icon, color, , fixed]) => ({ id, name, icon, color, fixed: !!fixed }));
  state.budgets = categories.map(([categoryId, , , , amount]) => ({
    id: "budget-" + categoryId, categoryId, month: "2027-01", amount, rollover: false
  }));
  const rows: [string, string, string, number, string?, boolean?][] = [
    ["01", "Maple Street Apartments", "checking", 145000, "housing"],
    ["03", "Trader Joe’s", "card", 5989, "groceries"], ["07", "Whole Foods Market", "card", 7845, "groceries"],
    ["13", "Trader Joe’s", "card", 6212, "groceries"], ["17", "Whole Foods Market", "card", 5326, "groceries"],
    ["20", "Trader Joe’s", "card", 7128, "groceries", true],
    ["04", "Juniper Coffee", "card", 1875, "restaurants"], ["09", "Little Oven Pizza", "card", 5275, "restaurants"],
    ["14", "Sunday Diner", "card", 4960, "restaurants"], ["18", "Banyan Kitchen", "card", 7145, "restaurants"],
    ["21", "Juniper Coffee", "card", 2240, "restaurants", true],
    ["05", "City Electric", "checking", 8235, "utilities"], ["12", "Fiber Internet", "card", 5500, "utilities"],
    ["06", "Shell", "card", 4538, "gas"], ["16", "Chevron", "card", 4812, "gas"],
    ["06", "Spotify", "card", 1199, "subscriptions"], ["10", "iCloud+", "card", 299, "subscriptions"], ["15", "Netflix", "card", 1799, "subscriptions"],
    ["10", "Neighborhood Cinema", "card", 4800, "fun"], ["11", "Bookshop", "card", 3240, "fun"],
    ["03", "Corner Pharmacy", "card", 2280, "misc"], ["19", "Northside Hardware", "card", 1675],
    ["21", "Square • Local market", "card", 2850]
  ];
  const expenseRows: Transaction[] = rows.map(([date, merchant, accountId, amount, categoryId, pending], index) => ({
    id: "t-" + index, date: "2027-01-" + date, merchant, accountId, amount, kind: "expense", categoryId, pending, review: !categoryId
  }));
  state.transactions = [...expenseRows,
    { id: "income", date: "2027-01-15", merchant: "Payroll deposit", amount: -548000, accountId: "checking", kind: "income" },
    { id: "card-in", date: "2027-01-18", merchant: "Payment thank you", amount: -90000, accountId: "card", kind: "transfer", cardPayment: true, transferId: "card-out", transferStatus: "confirmed" },
    { id: "card-out", date: "2027-01-18", merchant: "Credit card payment", amount: 90000, accountId: "checking", kind: "transfer", cardPayment: true, transferId: "card-in", transferStatus: "confirmed" },
    { id: "brokerage-allocation", date: "2027-01-16", merchant: "Brokerage contribution", amount: 35000, accountId: "checking", kind: "allocation", allocation: "brokerage" }
  ];
  state.funds = [
    { id: "emergency", name: "Emergency fund", color: "mint", opening: 425000, openDate: "2027-01-01", target: 750000, targetDate: "2027-12-31" },
    { id: "travel", name: "Travel", color: "blue", opening: 95000, openDate: "2027-01-01", target: 220000, targetDate: "2027-08-01" },
    { id: "house", name: "House", color: "lavender", opening: 175000, openDate: "2027-01-01", target: 600000, targetDate: "2028-06-01" }
  ];
  state.fundEntries = [
    { id: "entry-1", fundId: "emergency", date: "2027-01-16", amount: 35000, direction: "contribution", note: "January contribution" },
    { id: "entry-2", fundId: "travel", date: "2027-01-16", amount: 20000, direction: "contribution" },
    { id: "entry-3", fundId: "house", date: "2027-01-16", amount: 10000, direction: "contribution" }
  ];
  const days = ["01", "04", "07", "10", "13", "16", "19", "21"];
  const values = [
    [320000, 68000, 614000, 1130500, 2284800],
    [312000, 72100, 615800, 1138200, 2292500],
    [295000, 91200, 616400, 1146000, 2304200],
    [288600, 101500, 616400, 1148500, 2302800],
    [269300, 114000, 619300, 1150900, 2310300],
    [701950, 131000, 681400, 1196000, 2373600],
    [600450, 55000, 683700, 1209400, 2380200],
    [578860, 74329, 684500, 1217600, 2389100]
  ];
  state.snapshots = days.flatMap((day, index) => state.accounts.map((account, number) => ({
    id: account.id + ":2027-01-" + day, accountId: account.id, date: "2027-01-" + day, observed: "2027-01-" + day, amount: values[index][number]
  })));
  state.notes = [{ id: "january-note", title: "January budget", body: "Check utilities after the first full billing cycle.", date: "2027-01-15", target: "month", targetId: "2027-01" }];
  state.transactions.find(row => row.id === "t-3")!.note = "Weekly grocery run";
  state.paystubs = [{ id: "example-pay", date: "2027-01-15", gross: 720000, postTax: 548000, net: 548000,
    traditional: 48000, roth: 12000, espp: 18000, netIncludesRoth: true, netIncludesEspp: true, estimated: true,
    transactionId: "income", incomeMode: "deposit", provider: "adp", employer: "Sample employer", annualSalary: 17280000,
    details: { regularPay: 720000, federalTax: 56000, stateTax: 22000, socialSecurityTax: 41500, medicareTax: 10400, employerMatch: 24000 } }];
  return state;
}
