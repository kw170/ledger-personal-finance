# Ledger

Ledger is a single-owner personal finance PWA built with Next.js, TypeScript, Tailwind and PostgreSQL. The budget calendar supports January 2026 through December 2099 and opens to the current month. The optional sample workspace demonstrates a populated month using fictional data and keeps any changes in the open tab.

[Set up your own hosted Ledger on Vercel](HOSTED-SETUP.md).

![Ledger’s monthly budget dashboard showing spending, savings, and category details with fictional sample data](docs/ledger-monthly-budget.png)

## Run locally

Use Node.js 24 LTS and npm.

```powershell
npm ci
npm run setup
npm run dev
```

Open http://127.0.0.1:3000. Enter the value of `LEDGER_SETUP_CODE` from the project's ignored `.env.local` file, create a password and enroll a TOTP authenticator. Keep the encryption key and your authenticator recovery information in a secure backup.

The local app uses an embedded PostgreSQL database stored in `.data/postgres`. Run one app process at a time for this database. For a separate PostgreSQL server, set `DATABASE_URL` before enrollment. The owner, sessions, financial records and connection records persist in the configured database. Financial records are validated and server mutations use a row lock. All financial amounts stored by the ledger use integer cents.

Open http://127.0.0.1:3000/demo to try fictional data while `LEDGER_DEMO=1`. In the private workspace, add accounts and categories from Settings, then enter transactions or import a bank export. CSV files use `Date`, `Merchant` or `Description`, and `Amount`. Dates can use YYYY-MM-DD or MM/DD/YYYY. A positive amount is an outflow. You can select the opposite convention at import. Use a stable `ID` or `Transaction ID` column when your bank supplies one.

Open **Monthly budget → Overflow → Paycheck** to enter a paycheck manually. Record annual base salary, current-period earnings, taxes, benefits, employee investments and employer match. Under **How should Ledger count this paycheck?**, choose **Use a bank deposit** and select the matching SoFi deposit. You can save the breakdown and link it after the deposit is imported. Ledger then counts the linked paycheck once, using the statement net pay unless you choose a custom post-tax amount. Use **Count without a bank deposit** for a paycheck that will not be imported. A paycheck template can prefill amounts that you can edit. Investment sales explicitly identified as ESPP are counted as income. Other sales can be marked as ESPP in the transaction editor.

Ledger checks the IRS once a week for the current and upcoming tax years while the worker is running. Use **Net worth → Check IRS** for an immediate check. Base limits are applied only when Ledger can verify the published figures. Use **Edit** to enter personal or catch-up limits. These custom values take precedence. The IRA limit is shared between traditional and Roth contributions. [IRS Notice 2026-66](https://www.irs.gov/pub/irs-drop/n-26-66.pdf)

## Automatic ADP payroll

Open **Income → Connect ADP** and search for ADP or your employer in Pinwheel Link. Ledger requests read access for employment, compensation and paystubs. Run with an approved Pinwheel workspace. Set `PINWHEEL_API_SECRET` in your local environment or host secret store and select `PINWHEEL_ENV=sandbox`, `development`, or `production` to match the workspace key. Rebuild and restart after changing the configuration. Sandbox checks do not write test paychecks to your ledger. A live connection requires your authorization in Pinwheel Link, and Pinwheel must enable Recurring Access for ongoing refresh on supported payroll accounts. [Pinwheel setup](https://docs.pinwheelapi.com/public/docs/platform-overview) · [Recurring Access](https://docs.pinwheelapi.com/public/docs/recurring-access)

The Ledger worker checks for updated payroll data each hour once the initial sync completes. It polls the provider over outbound HTTPS, so a private Tailscale deployment does not need a public payroll webhook. Historical paychecks for the past year are visible in Income.

An imported paycheck counts as income when it stands alone. Ledger matches a single posted payroll deposit with the same net amount within three days, and counts a linked paycheck and deposit once. When the match is uncertain, Ledger uses bank income until you review it. Connect or import SoFi separately if you want the deposit activity as well.

Net worth is the combined latest asset balances less liabilities. Select an account in **Net worth → Balance history** or click its row to view its own history and change. The range selector applies to the chart and individual account changes. Manual account balances require balance entries and are flagged stale after three days without a new observation. Locally, the worker defaults to port 3000. Set `LEDGER_JOB_URL` if you run the app on another port.

## Project checks

```powershell
npm run typecheck
npm test
npm run build
```

The fixture tests cover pending-to-posted reconciliation, card payments, category totals, rollovers, refunds, fund splits and CSV formula escaping. End-to-end bank linking needs a Plaid Sandbox account and environment credentials.
