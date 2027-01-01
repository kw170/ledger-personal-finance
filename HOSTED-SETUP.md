# Set up your own hosted Ledger

You’ll start with an empty Ledger on your own web address. First get Ledger running on Vercel. Then connect your bank through Plaid.

Before you start, get your own GitHub, Vercel, and Neon accounts, install [Node.js 24 LTS](https://nodejs.org/en/download), and have an authenticator app on your phone. You can create a Plaid account when you’re ready to connect a bank.

Keep passwords, API keys, setup codes, and database connection strings out of GitHub. Enter them directly in your own Vercel project.

## Part 1. Get Ledger online

### 1. Put a copy of Ledger in your GitHub account

1. Ask the person sharing Ledger for GitHub access or a ZIP of the source. If you have access, choose **Code → Download ZIP** on GitHub. Unzip it. [GitHub’s download steps](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives)
2. In [GitHub Desktop](https://desktop.github.com/), choose **File → Add Local Repository** and select the folder that contains `package.json`. Create a repository there when prompted and commit the files if GitHub Desktop shows changes to commit.
3. Click **Publish repository** and leave **Keep this code private** checked. Publish under your personal GitHub account. Use the same account for GitHub Desktop and Vercel. [GitHub’s publishing screenshots](https://docs.github.com/en/desktop/overview/creating-your-first-repository-using-github-desktop#part-4-publishing-your-repository-to-github) · [Vercel requirements for private repos](https://vercel.com/docs/git#deploying-private-git-repositories)

### 2. Create the database and generate your setup codes

1. In [Neon](https://console.neon.tech/), create a fresh project for Ledger. Click **Connect**, leave **Connection pooling** on, and copy the full connection string. This is the value for `DATABASE_URL`. [Neon’s Connect dialog with screenshots](https://neon.com/docs/connect/connection-pooling#how-to-use-connection-pooling)
2. Open a terminal in the Ledger folder, where `package.json` is, and run:

   ```sh
   npm run setup
   ```

3. Open the new `.env.local` file in a text editor. The script puts three secret values there for you: `LEDGER_KEY`, `LEDGER_SETUP_CODE`, and `CRON_SECRET`. Keep this file on your computer. Git ignores it.

### 3. Deploy to Vercel

1. In [Vercel](https://vercel.com/new/import), choose **Add New → Project → Import** next to your Ledger repository. Keep the **Next.js** preset and the default root folder. Use **Node.js 24.x** in project settings. [Vercel’s import walkthrough](https://vercel.com/docs/git/vercel-for-github)
2. Open **Environment Variables** before deploying. Add these entries for **Production**, one row at a time. [Vercel’s environment variable controls](https://vercel.com/docs/environment-variables/managing-environment-variables)

   | Name | What to paste | Type |
   | --- | --- | --- |
   | `DATABASE_URL` | The entire connection string from Neon | Secret |
   | `LEDGER_KEY` | Your value from `.env.local` | Secret |
   | `LEDGER_SETUP_CODE` | Your value from `.env.local` | Secret |
   | `CRON_SECRET` | Your value from `.env.local` | Secret |
   | `LEDGER_TIME_ZONE` | Your time zone, such as `America/New_York` | Config |
   | `LEDGER_DEMO` | `0` | Config |

3. Click **Deploy**. When it’s ready, copy the permanent address from **Settings → Domains**, such as `https://your-ledger.vercel.app`.
4. Back in **Settings → Environment Variables**, add `LEDGER_ORIGIN` as a **Production Config** variable. Paste that address with **no trailing slash**. Then go to **Deployments → ⋯ → Redeploy** on your production deployment. Vercel applies new variable values on the next deployment. [Vercel’s redeploy instructions](https://vercel.com/docs/environment-variables/managing-environment-variables)

### 4. Create your Ledger login

![Ledger’s first-time setup screen with an empty Workspace setup code field and a Continue button](docs/ledger-guide-owner.png)

1. Open your permanent Vercel address. In **Workspace setup code**, paste the `LEDGER_SETUP_CODE` from your `.env.local` and click **Continue**.
2. Create a password of at least 12 characters. Scan the QR code with your authenticator app, enter its six-digit code, and click **Create workspace**.
3. After your workspace opens, remove `LEDGER_SETUP_CODE` from Vercel’s production variables and redeploy. Keep a secure backup of the original `LEDGER_KEY` and your authenticator credentials so you can recover access.

**Ledger is ready to use.** You can enter accounts manually or import a CSV now. Continue below for automatic bank sync.

## Part 2. Connect your bank with Plaid

### 5. Copy your Plaid keys into Vercel

1. Create your own team in the [Plaid Dashboard](https://dashboard.plaid.com/signup). Apply for the Trial if you qualify, or get Production access for **Transactions** for bank and card accounts and **Investments** for brokerage accounts. This copy of Ledger links US institutions and imports USD accounts. [Plaid plans and eligibility](https://plaid.com/docs/account/billing/) · [Institution coverage](https://plaid.com/docs/institutions/)
2. In Plaid, open **API Keys** and copy your **Client ID** and **Production secret**. Both are developer credentials from Plaid. You’ll sign in to your bank later through the Connect accounts flow. [Where Plaid lists your API keys](https://plaid.com/docs/quickstart/)
3. In Plaid, open **Allowed redirect URIs** and add the root address of your app, for example `https://your-ledger.vercel.app/`. Plaid returns you to this address after bank sign-in. [Plaid redirect instructions](https://plaid.com/docs/link/oauth/)
4. Go back to your Vercel project’s **Settings → Environment Variables**. Add these five entries for **Production**, then redeploy.

   | Name | What to paste | Type |
   | --- | --- | --- |
   | `PLAID_CLIENT_ID` | Your Plaid Client ID | Secret |
   | `PLAID_SECRET` | Your Plaid Production secret | Secret |
   | `PLAID_ENV` | `production` | Config |
   | `PLAID_REDIRECT_URI` | The exact address you entered in Plaid, including the final slash if you used one | Config |
   | `PLAID_WEBHOOK_URL` | Your permanent address followed by `/api/plaid/webhook`, such as `https://your-ledger.vercel.app/api/plaid/webhook` | Config |

### 6. Link and sync your accounts

![Ledger’s Accounts screen with Bank and credit cards selected and the Connect accounts button visible](docs/ledger-guide-accounts.png)

*The screenshot uses an empty Sandbox workspace. It shows where to click on the same Accounts screen you’ll use for live connections.*

1. In Ledger, open **Accounts** from the sidebar or mobile workspace menu. Select the account type and click **Connect accounts**.
2. Pick your bank in Plaid, sign in through its connection flow, and choose which accounts to share.
3. Back in Ledger, confirm the accounts are listed. Click **Sync all accounts**, then open **Transactions** to check the import. The date range depends on what the bank provides.

## If something doesn’t work

| What you see | What to check |
| --- | --- |
| Vercel can’t find the repo | Use the GitHub account that owns your private copy. From Vercel’s import page, grant it access to that repo. |
| The deployed page fails to load | Check that `DATABASE_URL` contains the full Neon connection string and that the database role can create tables. |
| Ledger says `Origin rejected` | Make sure the browser address matches `LEDGER_ORIGIN`. Save the correction and redeploy. |
| **Connect accounts** is disabled | Choose an account type. If Ledger says Plaid credentials are missing, check the two Plaid keys in Vercel and redeploy. |
| Plaid reports a redirect or key error | Match the redirect address exactly between Plaid and Vercel. Live connections need the Production secret and `PLAID_ENV=production`. |

<details>
<summary>Optional setup and maintenance</summary>

- **Try test accounts first.** Use a separate test deployment and database with `PLAID_ENV=sandbox` and your Plaid Sandbox secret.
- **Check automatic sync.** Run the `ledger-hourly-sync` schedule from Vercel and check the invocation logs. It calls `GET /api/jobs` with `CRON_SECRET` as a bearer token. If you enable Vercel Deployment Protection, check that Plaid can still reach the webhook. Ledger verifies Plaid webhook requests before processing them. [Vercel Schedules](https://vercel.com/docs/migrate/workloads)
- **Back up your data.** Enable encrypted database backups and keep a secure copy of the original `LEDGER_KEY` separately. Test restores in an isolated database.
- **Install Ledger on your phone.** Open your Ledger address in your phone’s browser and choose **Add to Home Screen** or **Install**.
- **Move an existing Ledger you own.** Use a stopped copy of its embedded database, a fresh destination, and the existing `LEDGER_KEY`. Set `LEDGER_MIGRATION_DATABASE_URL` to the destination’s TLS connection string and run the following from the repository before enrolling an owner on the new deployment:

  ```sh
  node --env-file=.env.local --import tsx scripts/migrate-to-postgres.ts <snapshot-path>
  ```

- **Use another host.** Run `npm ci`, `npm run build`, then `npm start` behind HTTPS. Use the same environment variables. Run `npm run worker` or schedule an authenticated hourly `GET /api/jobs`.

</details>
