# Set up your own hosted Ledger

You’ll start with an empty Ledger on your own web address. First get Ledger running on Vercel. Then connect your bank through Plaid.

Before you start, get your own GitHub, Vercel, and Neon accounts and have an authenticator app on your phone. You can create a Plaid account when you’re ready to connect a bank. Everything below runs in your browser, Vercel, or GitHub Actions. You don’t need to install Node.js, npm, Git, or GitHub Desktop on your computer.

Keep passwords, API keys, setup codes, and database connection strings out of GitHub. Enter them directly in your own Vercel project.

## Part 1. Get Ledger online

### 1. Put a copy of Ledger in your GitHub account

1. Open the [Ledger repository](https://github.com/kw170/ledger-personal-finance) and click **Fork**.
2. Choose your personal GitHub account as the owner, keep **Copy the main branch only** selected, and click **Create fork**. Use that same GitHub account in Vercel. [GitHub’s fork instructions](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/fork-a-repo)

Vercel’s Git integration requires you to own personal-account repositories you import. The fork gives you a project you can deploy under your account. The [automatic update steps below](#part-3-automatically-follow-upstream-main) keep your hosted app current with the original repo. [Vercel’s repository permissions](https://vercel.com/docs/git/vercel-for-github#personal-account-repositories)

### 2. Create the database and generate your setup codes

1. In [Neon](https://console.neon.tech/), create a fresh project for Ledger. Click **Connect**, leave **Connection pooling** on, and copy the full connection string. This is the value for `DATABASE_URL`. [Neon’s Connect dialog with screenshots](https://neon.com/docs/connect/connection-pooling#how-to-use-connection-pooling)
2. In a new browser tab, open `about:blank`. Open the browser’s developer console and run these lines. They generate three random values in your browser.

   ```js
   const bytes = size => crypto.getRandomValues(new Uint8Array(size));
   const hex = size => Array.from(bytes(size), byte => byte.toString(16).padStart(2, "0")).join("");
   console.table({
     LEDGER_KEY: btoa(String.fromCharCode(...bytes(32))),
     LEDGER_SETUP_CODE: hex(20),
     CRON_SECRET: hex(32),
   });
   ```

3. Save those values in your password manager. You’ll paste them into your Vercel project in the next step.

### 3. Deploy to Vercel

1. In [Vercel](https://vercel.com/new/import), choose **Add New → Project → Import** next to your Ledger repository. Keep the **Next.js** preset and the default root folder. Use **Node.js 24.x** in project settings. [Vercel’s import walkthrough](https://vercel.com/docs/git/vercel-for-github)
2. Open **Environment Variables** before deploying. Add these entries for **Production**, one row at a time. [Vercel’s environment variable controls](https://vercel.com/docs/environment-variables/managing-environment-variables)

   | Name | What to paste | Type |
   | --- | --- | --- |
   | `DATABASE_URL` | The entire connection string from Neon | Secret |
   | `LEDGER_KEY` | The base64 key you generated in your browser | Secret |
   | `LEDGER_SETUP_CODE` | The setup code you generated in your browser | Secret |
   | `CRON_SECRET` | The separate sync secret you generated in your browser | Secret |
   | `LEDGER_TIME_ZONE` | Your time zone, such as `America/New_York` | Config |
   | `LEDGER_DEMO` | `0` | Config |

3. Click **Deploy**. When it’s ready, copy the permanent address from **Settings → Domains**, such as `https://your-ledger.vercel.app`.
4. Back in **Settings → Environment Variables**, add `LEDGER_ORIGIN` as a **Production Config** variable. Paste that address with **no trailing slash**. Then go to **Deployments → ⋯ → Redeploy** on your production deployment. Vercel applies new variable values on the next deployment. [Vercel’s redeploy instructions](https://vercel.com/docs/environment-variables/managing-environment-variables)

### 4. Create your Ledger login

![Ledger’s first-time setup screen with an empty Workspace setup code field and a Continue button](docs/ledger-guide-owner.png)

1. Open your permanent Vercel address. In **Workspace setup code**, paste the `LEDGER_SETUP_CODE` you generated and click **Continue**.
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

## Part 3. Automatically follow upstream main

The workflow below checks the original Ledger repository every hour and deploys the latest `main` commit when it changes. Use **Run workflow** to check immediately. Keep using the same Vercel project so its URL, database, and bank connections carry over. A deployment uses that project’s existing production environment variables. Keep `DATABASE_URL`, `LEDGER_KEY`, and your Plaid credentials in Vercel. Anyone who can change the upstream code you deploy can change what runs with those credentials, so use automatic updates only for a maintainer you trust.

1. In Vercel, copy the **Project ID** from **Project Settings → General** and the **Team ID** from **Team Settings → General** for the team that owns the project. Create a Vercel access token with deployment access to your Ledger project. Use a narrowly scoped token when available. [Vercel CI credentials](https://vercel.com/docs/git/external-pipelines#configure-vercel-credentials)
2. In **your GitHub fork**, open **Settings → Secrets and variables → Actions**. Add these three **repository secrets**. Keep your database and Plaid credentials in Vercel. [GitHub Actions secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)

   | Name | Value |
   | --- | --- |
   | `VERCEL_TOKEN` | Your Vercel access token |
   | `VERCEL_ORG_ID` | Your Vercel Team ID |
   | `VERCEL_PROJECT_ID` | Your existing Ledger Project ID |

3. In your fork, choose **Add file → Create new file**. Name it `.github/workflows/follow-ledger.yml`, paste the workflow below, and commit it to the default branch.

   ```yaml
   name: Follow Ledger main

   on:
     workflow_dispatch:
     schedule:
       - cron: '23 * * * *'

   permissions:
     contents: read

   concurrency:
     group: ledger-production

   jobs:
     deploy:
       runs-on: ubuntu-latest
       steps:
         - uses: actions/setup-node@48b55a011bda9f5d6aeb4c2d9c7362e8dae4041e # v6.4.0
           with:
             node-version: 24
         - name: Deploy new upstream code to Vercel
           env:
             VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}
             VERCEL_ORG_ID: ${{ secrets.VERCEL_ORG_ID }}
             VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}
           run: |
             set -euo pipefail
             : "${VERCEL_TOKEN:?Add VERCEL_TOKEN in Actions secrets}"
             : "${VERCEL_ORG_ID:?Add VERCEL_ORG_ID in Actions secrets}"
             : "${VERCEL_PROJECT_ID:?Add VERCEL_PROJECT_ID in Actions secrets}"
             cd "$RUNNER_TEMP"
             git clone --depth 1 --branch main https://github.com/kw170/ledger-personal-finance.git ledger-upstream
             commit=$(git -C ledger-upstream rev-parse HEAD)
             mkdir ledger-deploy
             git -C ledger-upstream archive HEAD | tar -x -C ledger-deploy
             cd ledger-deploy
             npm install --global vercel@69.12.0
             deployments=$(vercel list --environment production --status READY --meta "ledgerUpstreamSha=$commit" --json)
             if jq -e '.deployments | length > 0' <<< "$deployments" >/dev/null; then
               echo "Ledger commit $commit has already been deployed."
               exit 0
             fi
             vercel deploy --prod --yes --meta "ledgerUpstreamSha=$commit"
   ```

4. In **Actions**, enable workflows for the fork if GitHub prompts you. Open **Follow Ledger main → Run workflow**, then check **Deployments** in Vercel for a successful production deployment. GitHub can delay scheduled jobs and disables them on public repositories after 60 days of inactivity. Re-enable the workflow from **Actions** if scheduled checks stop. [GitHub workflow schedules](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## If something doesn’t work

| What you see | What to check |
| --- | --- |
| Vercel can’t find the repo | Use the GitHub account that owns your fork. From Vercel’s import page, grant it access to the fork. |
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
</details>
