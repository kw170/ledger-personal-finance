# Set up your own hosted Ledger

This guide gives you a private Ledger workspace on your own Vercel URL. You’ll use a fresh PostgreSQL database, create your own Ledger sign-in, and connect your own bank accounts through Plaid.

## 1. Get a copy of the code

1. Ask the repository owner for GitHub access or a source-only ZIP. If you have access, open the repository and select **Code → Download ZIP**. Extract it on your computer. [Downloading source from GitHub](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives)
2. Sign in to [GitHub Desktop](https://desktop.github.com/) with your own GitHub account. Select **File → Add Local Repository** and choose the extracted folder containing `package.json`. When prompted, create a repository in that folder. Commit the files if GitHub Desktop shows pending changes.
3. Click **Publish repository**, keep **Keep this code private** selected, choose your personal account, and publish. Use that same GitHub account when signing in to Vercel. A personal Vercel Hobby deployment from a private repo requires the commit author to match the linked GitHub account. [GitHub Desktop publishing](https://docs.github.com/en/desktop/overview/creating-your-first-repository-using-github-desktop) · [Vercel private repository requirements](https://vercel.com/docs/git#deploying-private-git-repositories)
4. Install [Node.js 24 LTS](https://nodejs.org/en/download). You’ll use it to generate the Ledger setup secrets.

Share the source code only. Keep real `.env` files, database backups, bank exports, and another owner's deployment configuration out of the new repository.

## 2. Create a new PostgreSQL database

1. Sign in to [Neon](https://console.neon.tech/) and create a dedicated project with an empty database.
2. In the Neon project, click **Connect**, choose your database and role, and leave **Connection pooling** enabled for Vercel. Use a role that can create tables in the new database because Ledger initializes its schema at first launch.
3. Copy the complete TLS connection string. You’ll enter it as `DATABASE_URL` in Vercel. The connection string contains a database password. [Neon connection instructions](https://neon.com/docs/connect/connection-pooling)

## 3. Generate your Ledger secrets

Open a terminal in the fresh copy of the Ledger repository and run:

```sh
npm run setup
```

Open the generated `.env.local` file on your computer and keep these three values handy:

| Name | What it does |
| --- | --- |
| `LEDGER_KEY` | Encrypts your authenticator setup and bank connection data. Keep a secure backup of this exact value. |
| `LEDGER_SETUP_CODE` | Lets you create the first Ledger owner. You’ll remove it from Vercel after enrollment. |
| `CRON_SECRET` | Authorizes the scheduled sync endpoint. |

Enter these values directly into Vercel. Git already ignores `.env.local`. Each installation needs its own generated values.

## 4. Create your Vercel project

1. Sign in to [Vercel](https://vercel.com/) with your GitHub account. Select **Add New → Project**, import your private Ledger repository, and use the **Next.js** preset. Leave the root directory at the repository root and use Node.js **24.x**.
2. Before clicking **Deploy**, add these environment variables for **Production**. Select **Secret** where shown. [Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)

   | Name | Value | Type |
   | --- | --- | --- |
   | `DATABASE_URL` | The TLS connection string from Neon | Secret |
   | `LEDGER_KEY` | The value generated in step 3 | Secret |
   | `LEDGER_SETUP_CODE` | The value generated in step 3 | Secret |
   | `CRON_SECRET` | The value generated in step 3 | Secret |
   | `LEDGER_TIME_ZONE` | Your time zone, such as `America/Los_Angeles` or `America/New_York` | Config |
   | `LEDGER_DEMO` | `0` | Config |

3. Click **Deploy**. Once the build is ready, copy your stable production URL from **Settings → Domains**. Use the assigned project domain or a custom domain you own.
4. Under **Settings → Environment Variables**, add `LEDGER_ORIGIN` to **Production**. Set it to your HTTPS origin without a trailing slash, for example `https://your-ledger.vercel.app`. In **Deployments**, redeploy the production deployment so the new value takes effect. Use that same stable domain each time you sign in. [Vercel deployment settings](https://vercel.com/docs/project-configuration/project-settings)

## 5. Create your Ledger sign-in

1. Open your production URL. Enter your `LEDGER_SETUP_CODE`, choose a password of at least 12 characters, and scan the QR code with a TOTP authenticator app.
2. Enter the six-digit code from your authenticator to finish setup. Check that you can open the workspace and sign back in.
3. Remove `LEDGER_SETUP_CODE` from the production environment variables in Vercel and redeploy. Keep your authenticator backup information and `LEDGER_KEY` somewhere secure.

## 6. Get your own Plaid API keys

1. Create a team in the [Plaid Dashboard](https://dashboard.plaid.com/signup) and verify your email. Choose the Trial if your team and use case qualify, or request Production access for the products you need. Ledger uses Plaid's **Transactions** product for bank and credit card activity and **Investments** for supported brokerage and retirement accounts. This Ledger setup requests US institutions and imports USD accounts. [Plaid plans and eligibility](https://plaid.com/docs/account/billing/) · [Institution coverage](https://plaid.com/docs/institutions/)
2. In Plaid's **API Keys** section, copy the **Client ID** and the **Production secret** for live accounts. The Sandbox secret is for test accounts. If you want to try Sandbox first, use a separate test deployment and database with `PLAID_ENV=sandbox` and the Sandbox secret. [Plaid API keys and environments](https://plaid.com/docs/quickstart/)
3. In the Plaid Dashboard, find **Allowed redirect URIs** and add the root URL of your Ledger deployment, for example `https://your-ledger.vercel.app/`. Copy that exact value, including the trailing slash if you registered one. [Plaid OAuth setup](https://plaid.com/docs/link/oauth/)
4. In Vercel, add these values under **Settings → Environment Variables → Production**. Redeploy once all five are saved.

   | Name | Value | Type |
   | --- | --- | --- |
   | `PLAID_CLIENT_ID` | Your Plaid team's Client ID | Secret |
   | `PLAID_SECRET` | Your Plaid team's Production secret | Secret |
   | `PLAID_ENV` | `production` | Config |
   | `PLAID_REDIRECT_URI` | The exact root HTTPS URL you registered in Plaid | Config |
   | `PLAID_WEBHOOK_URL` | Your production origin plus `/api/plaid/webhook`, for example `https://your-ledger.vercel.app/api/plaid/webhook` | Config |

## 7. Connect your accounts and check the first sync

1. Sign in to Ledger on your production URL and open **Accounts** from the sidebar or workspace menu.
2. Choose the account type, click **Connect accounts**, and select your institution in Plaid. Sign in through the Plaid flow and choose the accounts you want to share.
3. Back in Ledger, check that the accounts appear. Use **Sync all accounts** and open **Transactions** to check the imported activity. Available history varies by institution. Manual accounts and CSV import are available for institutions that Plaid cannot connect.
4. To check automatic sync, run the project's `ledger-hourly-sync` schedule from Vercel and check the invocation logs. The schedule calls `GET /api/jobs`, which expects `CRON_SECRET` in the bearer header. If Vercel deployment protection is enabled, verify that Plaid can reach the webhook endpoint. Ledger verifies Plaid webhook requests before processing them. [Vercel Schedules](https://vercel.com/docs/migrate/workloads)

| If you see… | Check… |
| --- | --- |
| Ledger doesn't open after deploying | Check the production `DATABASE_URL` and whether the database role can create tables. |
| `Origin rejected` when saving or signing in | Open the production domain that matches `LEDGER_ORIGIN` and redeploy after correcting the variable. |
| **Connect accounts** is disabled | Check that both Plaid keys are set for Production in Vercel and that you redeployed. Choose an account type before clicking. |
| Plaid returns a redirect error | Match `PLAID_REDIRECT_URI` exactly to the URL registered in Plaid, including the final slash. |
| Plaid rejects the keys or your bank is unavailable | Match `PLAID_ENV` to your secret, and check that your Plaid team has access to the institution and product. |

## Optional maintenance

Enable encrypted database backups with your PostgreSQL provider. Keep the backup of `LEDGER_KEY` separately and test restores in an isolated database. To install Ledger on a phone, open your production URL in the browser and use **Add to Home Screen** or **Install**.

If you're moving **your own existing** local Ledger, use a stopped copy of its embedded database, a fresh destination, and the existing `LEDGER_KEY`. Set `LEDGER_MIGRATION_DATABASE_URL` to the destination's TLS connection string and run the migration before enrolling an owner on the new deployment.

```sh
node --env-file=.env.local --import tsx scripts/migrate-to-postgres.ts <snapshot-path>
```

For a non-Vercel host, build with `npm ci` and `npm run build`, then run `npm start` behind HTTPS. The same environment variables apply. Run `npm run worker` or schedule an authenticated hourly `GET /api/jobs` with `CRON_SECRET` as the bearer token.
