# Set up your own hosted Ledger

You’ll create your own Ledger website and sign-in. Your bank connections and transactions belong to your copy. You can do the setup in a browser with **GitHub, Neon, and Vercel** accounts and an authenticator app. Plaid is optional.

The pictures highlight what to click. They’re simplified examples, so your screens may look a little different. Keep your keys and connection strings private and paste them only into the named settings.

## 1. Copy Ledger on GitHub

1. Open the [Ledger repository](https://github.com/kw170/ledger-personal-finance) and click **Fork**.
2. Set **Owner** to your own GitHub account, then click **Create fork**. The new page should show your username above the repository.

![GitHub setup illustration highlighting Fork, the Owner field, and Create fork](docs/setup/github-fork.png)

[GitHub’s fork instructions](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/fork-a-repo)

## 2. Get your database and setup keys

1. In [Neon](https://console.neon.tech/), create a new project. Open it and click **Connect**.
2. Leave **Connection pooling** on. Copy the full connection string and save it in your password manager as `DATABASE_URL`.

![Neon setup illustration highlighting Connect, Connection pooling, and Copy](docs/setup/neon-connect.png)

3. Open the [Ledger key generator](https://ledger-personal-finance-chi.vercel.app/setup-keys.html) and click **Generate keys**. Save the three values with their labels in your password manager. The page generates them on your device.

[Neon’s guide with its Connect dialog](https://neon.com/docs/connect/connection-pooling#how-to-use-connection-pooling)

## 3. Put your copy online with Vercel

1. Open [Vercel’s New Project page](https://vercel.com/new/import) and sign in with the GitHub account that owns your fork. Click **Import** beside the copy under your username. Keep the **Next.js** preset.
2. Expand **Environment Variables**. Add these values for **Production**, then click **Deploy**.

![Vercel setup illustration showing where to import the fork, enter environment variables, and deploy](docs/setup/vercel-import.png)

| Name | What to paste |
| --- | --- |
| `DATABASE_URL` | Your Neon connection string |
| `LEDGER_KEY` | The value labeled LEDGER_KEY in the key generator |
| `LEDGER_SETUP_CODE` | The value labeled LEDGER_SETUP_CODE |
| `CRON_SECRET` | The value labeled CRON_SECRET |
| `LEDGER_TIME_ZONE` | Your time zone, for example `America/Los_Angeles` |
| `LEDGER_DEMO` | `0` |

3. When the deployment is ready, open **Settings → Domains** and copy your permanent address. Under **Settings → Environment Variables**, add `LEDGER_ORIGIN` in **Production**. Use your address without the final slash, for example `https://your-ledger.vercel.app`.
4. Open **Deployments**, click **⋯** beside the latest production deployment, then click **Redeploy**. Wait for **Ready**.

![Vercel settings illustration showing Domains, LEDGER_ORIGIN, and the Redeploy menu](docs/setup/vercel-settings.png)

5. Open **your** permanent address and enter your setup code. Create a password of at least 12 characters, scan the QR code with your authenticator app, then enter the six-digit code. Once you’re signed in, remove `LEDGER_SETUP_CODE` from Vercel and redeploy. Keep the original `LEDGER_KEY` in your password manager.

[Help with Vercel environment variables](https://vercel.com/docs/environment-variables/managing-environment-variables)

## 4. Connect your bank (optional)

1. In your [Plaid dashboard](https://dashboard.plaid.com/signup), get Trial or Production access. Under **API Keys**, find your **Client ID** and **Production secret**.
2. Find **Allowed redirect URIs** and add your Ledger home address, including a final slash, for example `https://your-ledger.vercel.app/`.
3. Add the values below under **Settings → Environment Variables** in your Vercel project, select **Production**, then redeploy.

![Plaid setup illustration highlighting API Keys, Allowed redirect URIs, and where the values go in Vercel](docs/setup/plaid-setup.png)

| Name | What to paste |
| --- | --- |
| `PLAID_CLIENT_ID` | Your Plaid Client ID |
| `PLAID_SECRET` | Your Plaid Production secret |
| `PLAID_ENV` | `production` |
| `PLAID_REDIRECT_URI` | The exact home address you entered in Plaid |
| `PLAID_WEBHOOK_URL` | Your home address followed by `/api/plaid/webhook`, with a single slash between them |

4. Open your Ledger. Go to **Accounts → Connect accounts**, choose your bank, and approve the USD accounts you want to share. Back in Ledger, click **Sync all accounts** to check the import. Manual accounts and CSV imports also work without Plaid.

[Plaid setup help](https://plaid.com/docs/quickstart/) · [Plaid redirect help](https://plaid.com/docs/link/oauth/)

## 5. Turn on app updates (optional)

Your fork includes **Follow Ledger main**. It checks for new code hourly and updates your existing Vercel project. Only enable it if you trust the maintainer whose code you’re deploying. Your database and Plaid credentials stay with your project.

1. In Vercel, open **Project Settings → General** and copy **Project ID**. Open **Team Settings → General** and copy **Team ID**. Create a [Vercel access token](https://vercel.com/account/tokens) with access to your Ledger project.
2. On **your GitHub fork**, go to **Settings → Secrets and variables → Actions**. Click **New repository secret** once for each value below.

   | Name | What to paste |
   | --- | --- |
   | `VERCEL_TOKEN` | Your Vercel access token |
   | `VERCEL_ORG_ID` | Your Vercel Team ID |
   | `VERCEL_PROJECT_ID` | Your Ledger Project ID |

3. Open **Actions** on your fork and enable workflows if prompted. Click **Follow Ledger main → Run workflow**. Check **Deployments** in Vercel for a successful production deployment. If GitHub pauses the schedule after 60 days of inactivity, re-enable it under **Actions**.

![GitHub setup illustration showing where to add repository secrets and run Follow Ledger main](docs/setup/github-actions.png)

If **Follow Ledger main** is missing from an older fork, click **Sync fork → Update branch**, then return to **Actions**. Keep the same Vercel project, database, encryption key, and Plaid credentials when updating.

[GitHub secret setup](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets) · [Running a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) · [Schedule limitations](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

### Start an update as soon as the maintainer pushes

After your first **Follow Ledger main** run succeeds, you can opt in to updates that start on each push. Your original hourly setup works on its own if you prefer it.

1. Create a [fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new). Choose **Only select repositories**, select only your Ledger fork, and set **Actions** to **Read and write**. Leave other optional permissions off.
2. Give the maintainer your fork’s `owner/repo` name and that GitHub token through a secure channel. The token can manage workflow runs on your fork. Keep your Vercel token, database details, and Plaid keys private.
3. **For the maintainer:** In the original repo, go to **Settings → Secrets and variables → Actions** and add or update the `LEDGER_FOLLOWERS` repository secret. Use a JSON list like `[{"repo":"their-name/ledger-personal-finance","token":"<their fine-grained token>"}]`. Add one entry per person. In **Actions**, run **Notify Ledger followers** once to check the connection.

To stop push-triggered updates, revoke the token or ask the maintainer to remove your entry. [GitHub token instructions](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)

<details>
<summary>Common setup problems</summary>

- **Vercel can’t see your fork.** Sign in with the GitHub account that owns it and give the Vercel GitHub app access to the fork.
- **Ledger says Origin rejected.** Match `LEDGER_ORIGIN` to the permanent address you opened, then redeploy.
- **Plaid won’t connect.** Check that the redirect address matches exactly in Plaid and Vercel and that you used a Production secret.
- **Follow Ledger main fails.** Open the latest run under **Actions** and check that the three secrets point to your own Vercel project.

</details>
