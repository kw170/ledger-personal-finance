# Ledger

Ledger is a single-owner personal finance PWA built with Next.js, TypeScript, Tailwind and PostgreSQL. The budget calendar supports January 2026 through December 2099 and opens to the current month. The optional sample workspace demonstrates a populated month using fictional data and keeps any changes in the open tab.

## Give someone their own hosted Ledger

Each owner needs a separate deployment, database, and secrets. Share the repository so they can set up a fresh copy. Share access to the source through GitHub rather than sending a copy of your workspace folder. Keep environment files, database snapshots, bank exports, account tokens, and recovery codes out of Git.

1. Import this repository as a new [Vercel project](https://vercel.com/docs/git/vercel-for-github) under the new owner's account. Select Node.js 24. Use the project's production HTTPS URL throughout setup.
2. Provision a fresh PostgreSQL database with TLS. Add the following [production environment variables](https://vercel.com/docs/environment-variables) to the new project. Use the names in [.env.example](.env.example) as a reference.

   | Variable | Value for the new instance |
   | --- | --- |
   | `DATABASE_URL` | The new database's TLS connection string |
   | `LEDGER_ORIGIN` | The new production HTTPS origin, without a trailing slash |
   | `LEDGER_KEY` | A fresh 32-byte key encoded in base64 |
   | `LEDGER_SETUP_CODE` | A fresh random code for first-time enrollment |
   | `CRON_SECRET` | A separate random secret for the background sync endpoint |
   | `LEDGER_TIME_ZONE` | The owner's IANA time zone, such as `America/Los_Angeles` |
   | `LEDGER_DEMO` | `0` |

   Run `npm run setup` in a fresh local clone to generate the three secrets in an ignored `.env.local` file. Enter the values directly in the new project's environment settings.
3. Deploy, open the new URL, and use the setup code to create the owner's password and enroll their authenticator. Remove `LEDGER_SETUP_CODE` from the hosted environment and redeploy after enrollment. Keep a secure backup of `LEDGER_KEY` so encrypted connections and sign-in data can be restored.
4. For bank sync, use the new owner's [Plaid Dashboard](https://dashboard.plaid.com/) team and their own keys. Start with Sandbox for test data. For real accounts, use production credentials available under their Plaid plan. Register the deployment's root HTTPS URL under Allowed redirect URIs, set `PLAID_REDIRECT_URI` to the registered URL, and set `PLAID_WEBHOOK_URL` to the same origin plus `/api/plaid/webhook`. Redeploy and open **Accounts → Connect accounts**. [Plaid setup and eligibility](https://plaid.com/docs/quickstart/) · [OAuth settings](https://plaid.com/docs/link/oauth/)

Manual accounts and CSV imports work without Plaid. Each separately hosted copy has its own Ledger login and budget history.

## Run locally

Use Node.js 24 LTS and npm.

```powershell
npm ci
npm run setup
npm run dev
```

Open http://127.0.0.1:3000. Enter the value of `LEDGER_SETUP_CODE` from the project's ignored `.env.local` file, create a password and enroll a TOTP authenticator. In production, remove the setup code from the environment after enrollment. Keep the encryption key and your authenticator recovery information in a secure backup.

The local app uses an embedded PostgreSQL database stored in `.data/postgres`. Run one app process at a time for this database. For a separate PostgreSQL server, set `DATABASE_URL` before enrollment. The owner, sessions, financial records and connection records persist in the configured database. Financial records are validated and server mutations use a row lock. All financial amounts stored by the ledger use integer cents.

Open http://127.0.0.1:3000/demo to try fictional data while `LEDGER_DEMO=1`. In the private workspace, add accounts and categories from Settings, then enter transactions or import a bank export. CSV files use `Date`, `Merchant` or `Description`, and `Amount`. Dates can use YYYY-MM-DD or MM/DD/YYYY. A positive amount is an outflow. You can select the opposite convention at import. Use a stable `ID` or `Transaction ID` column when your bank supplies one.

Open **Monthly budget → Overflow → Paycheck** to enter a paycheck manually. Record annual base salary, current-period earnings, taxes, benefits, employee investments and employer match. Under **How should Ledger count this paycheck?**, choose **Use a bank deposit** and select the matching SoFi deposit. You can save the breakdown and link it after the deposit is imported. Ledger then counts the linked paycheck once, using the statement net pay unless you choose a custom post-tax amount. Use **Count without a bank deposit** for a paycheck that will not be imported. A paycheck template can prefill amounts that you can edit. Investment sales explicitly identified as ESPP are counted as income. Other sales can be marked as ESPP in the transaction editor.

Ledger checks the IRS once a week for the current and upcoming tax years while the worker is running. Use **Net worth → Check IRS** for an immediate check. Base limits are applied only when Ledger can verify the published figures. Use **Edit** to enter personal or catch-up limits. These custom values take precedence. The IRA limit is shared between traditional and Roth contributions. [IRS Notice 2026-66](https://www.irs.gov/pub/irs-drop/n-26-66.pdf)

## Plaid

1. Set `PLAID_CLIENT_ID`, `PLAID_SECRET` and `PLAID_ENV=sandbox`. Restart Ledger.
2. From **Settings → Accounts**, choose the account type, then select **Connect accounts** to open Plaid. In Sandbox, use a test institution and its test login.
3. Configure `PLAID_WEBHOOK_URL` with your HTTPS origin plus `/api/plaid/webhook`. Set and register `PLAID_REDIRECT_URI` as the Ledger root URL for institutions that use OAuth.
4. Use **Sync all accounts** in Settings → Accounts to pull the latest data available to Plaid. The job below also syncs linked Items hourly and processes verified webhook updates. The ledger keeps supported transactions from January 2026 onward. Plaid history depends on the institution and the history requested when it was linked.

The bank integration uses Transactions Sync for pending/posted reconciliation and the Investments endpoints for brokerage and retirement accounts. Plaid account and transaction imports use USD. Use manual accounts and CSV for unsupported institutions. Check exact products for each institution in the Plaid dashboard and confirm pricing and production approval before switching the environment. [Coverage Explorer](https://plaid.com/docs/institutions/) · [Pricing](https://plaid.com/pricing/) · [Sandbox](https://plaid.com/docs/sandbox/)

## Automatic ADP payroll

Open **Income → Connect ADP** and search for ADP or your employer in Pinwheel Link. Ledger requests read access for employment, compensation and paystubs. Run with an approved Pinwheel workspace. Set `PINWHEEL_API_SECRET` in your local environment or host secret store and select `PINWHEEL_ENV=sandbox`, `development`, or `production` to match the workspace key. Rebuild and restart after changing the configuration. Sandbox checks do not write test paychecks to your ledger. A live connection requires your authorization in Pinwheel Link, and Pinwheel must enable Recurring Access for ongoing refresh on supported payroll accounts. [Pinwheel setup](https://docs.pinwheelapi.com/public/docs/platform-overview) · [Recurring Access](https://docs.pinwheelapi.com/public/docs/recurring-access)

The Ledger worker checks for updated payroll data each hour once the initial sync completes. It polls the provider over outbound HTTPS, so a private Tailscale deployment does not need a public payroll webhook. Historical paychecks for the past year are visible in Income.

An imported paycheck counts as income when it stands alone. Ledger matches a single posted payroll deposit with the same net amount within three days, and counts a linked paycheck and deposit once. When the match is uncertain, Ledger uses bank income until you review it. Connect or import SoFi separately if you want the deposit activity as well.

## Host over HTTPS

1. Provision PostgreSQL with encrypted storage and a trusted TLS connection. Set `DATABASE_URL` using the provider's TLS connection string and set `LEDGER_ORIGIN` to the exact public HTTPS origin without a trailing slash.
2. Set a 32-byte base64 `LEDGER_KEY`, a long random `LEDGER_SETUP_CODE`, a separate random `CRON_SECRET`, `LEDGER_TIME_ZONE`, and `LEDGER_DEMO=0`. Configure Plaid after the Sandbox integration has been tested. Keep each secret in the host's secret store.
3. Run `npm ci`, `npm run build` and `npm start`. Use an HTTPS reverse proxy or managed Node host. Apply a request size limit of 9 MB, protect administrative access and rate-limit the authentication endpoint at the edge.
4. Run `npm run worker` as a persistent background service, or schedule an authenticated GET to `/api/jobs` every hour. Provide the same `CRON_SECRET` as a bearer token. The endpoint checks linked institutions for newly available balances and transactions, including queued webhook updates. It writes one snapshot per account per day and preserves the last observation date for stale balances.
5. Enable daily encrypted backups in your PostgreSQL service. Preserve the encryption key separately and regularly test a restore into an isolated database. Data deletion clears active records and revokes connections. Backup copies expire according to the retention policy you configure.
6. Sign in on both devices at the same address. Use the phone browser’s install or Add to Home Screen command. Ledger keeps financial data out of the service worker cache.

### Vercel Hobby

Use a dedicated Postgres database such as Neon Free and link the project to a personal Hobby team. Configure the production variables from the HTTPS setup above. Use the assigned HTTPS URL for LEDGER_ORIGIN, set LEDGER_DEMO=0, and keep LEDGER_LOCAL_DATABASE unset.

For an existing local ledger, take a copy of its embedded database directory while the local server is stopped. Use that copy with the migration script before deploying. Set LEDGER_MIGRATION_DATABASE_URL to the destination TLS Postgres connection string in the migration process, and run the command below using the existing local environment. Keep the same LEDGER_KEY in the new deployment to preserve encrypted sign-in and connection data. The script requires a fresh destination and leaves existing browser sessions on the old host.

    node --env-file=.env.local --import tsx scripts/migrate-to-postgres.ts <snapshot-path>

Deploy to production. The schedule in vercel.json calls /api/jobs once an hour using CRON_SECRET. Net Worth → Refresh balances provides an immediate manual sync. Run the Vercel schedule or the local worker for the active database.

For real account connections on the Plaid Trial, set PLAID_ENV=production with the Trial production keys. Register the Ledger HTTPS URL in the Plaid dashboard and set PLAID_REDIRECT_URI to that URL. If using webhooks, set PLAID_WEBHOOK_URL to the HTTPS origin plus /api/plaid/webhook. Redeploy, then visit Settings → Accounts → Connect accounts.

Net worth is the combined latest asset balances less liabilities. Select an account in **Net worth → Balance history** or click its row to view its own history and change. The range selector applies to the chart and individual account changes. Manual account balances require balance entries and are flagged stale after three days without a new observation. Locally, the worker defaults to port 3000. Set `LEDGER_JOB_URL` if you run the app on another port.

## Project checks

```powershell
npm run typecheck
npm test
npm run build
```

The fixture tests cover pending-to-posted reconciliation, card payments, category totals, rollovers, refunds, fund splits and CSV formula escaping. End-to-end bank linking needs a Plaid Sandbox account and environment credentials.
