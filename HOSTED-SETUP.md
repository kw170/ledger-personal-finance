# Set up your own hosted Ledger

You’ll have your own Ledger address, login, and bank connections. You can do everything below in your browser. There’s no software to install on your computer.

Have a GitHub account, a Vercel account, a Neon account for your database, and an authenticator app on your phone. Add a Plaid account if you want bank sync. **Paste secrets only into the settings named below. Never put them in a GitHub file.**

## 1. Get Ledger online

1. On [Ledger’s GitHub page](https://github.com/kw170/ledger-personal-finance), click **Fork → Create fork** under your own account. A fork is your copy of the app’s code.
2. In [Neon](https://console.neon.tech/), create a project, click **Connect**, and copy the full connection string. This is your new, empty database.
3. Open the [Ledger key generator](https://ledger-personal-finance-chi.vercel.app/setup-keys.html), click **Generate keys**, and save the three values in your password manager. The page generates them on your device.
4. In [Vercel](https://vercel.com/new/import), **Import** your fork. Keep the **Next.js** preset. Add these **Production** environment variables before clicking **Deploy**.

   | Name | What to paste |
   | --- | --- |
   | `DATABASE_URL` | Your Neon connection string |
   | `LEDGER_KEY` | The value with the same name from the key generator |
   | `LEDGER_SETUP_CODE` | The value with the same name from the key generator |
   | `CRON_SECRET` | The value with the same name from the key generator |
   | `LEDGER_TIME_ZONE` | Your time zone, such as `America/Los_Angeles` |
   | `LEDGER_DEMO` | `0` |

5. Copy your permanent address from **Settings → Domains**. Under **Settings → Environment Variables**, add `LEDGER_ORIGIN` with that address and no trailing slash. Under **Deployments**, open the latest deployment’s **⋯ → Redeploy**. [Vercel environment variable help](https://vercel.com/docs/environment-variables/managing-environment-variables)
6. Open your Ledger address. Enter your setup code, create a password of at least 12 characters, and scan the QR code with your authenticator app. After you sign in, remove `LEDGER_SETUP_CODE` from Vercel and redeploy. Keep your original `LEDGER_KEY` backed up.

## 2. Connect your bank (optional)

1. In [Plaid](https://dashboard.plaid.com/signup), use your own team with Trial or Production access. In **API Keys**, find your **Client ID** and **Production secret**. Add your Ledger home address, such as `https://your-ledger.vercel.app/`, to Plaid’s **Allowed redirect URIs**. [Plaid setup help](https://plaid.com/docs/quickstart/) · [Redirect URI help](https://plaid.com/docs/link/oauth/)
2. Add these **Production** environment variables in Vercel, then redeploy.

   | Name | What to paste |
   | --- | --- |
   | `PLAID_CLIENT_ID` | Your Plaid Client ID |
   | `PLAID_SECRET` | Your Plaid Production secret |
   | `PLAID_ENV` | `production` |
   | `PLAID_REDIRECT_URI` | The exact address you added in Plaid |
   | `PLAID_WEBHOOK_URL` | Your Ledger address followed by `/api/plaid/webhook` |

3. In Ledger, go to **Accounts → Connect accounts**, choose your bank, and approve the accounts you want to share. Select **Sync all accounts** to check the import. Ledger supports USD accounts. You can also use manual accounts and CSV imports without Plaid.

## 3. Get updates automatically (optional)

Your copy already includes **Follow Ledger main**. It checks the original project every hour and deploys new code to your existing Vercel project. Use it only if you trust the upstream maintainer. Your own database, encryption key, and bank credentials stay in Vercel.

1. In Vercel, copy your **Project ID** from **Project Settings → General** and **Team ID** from **Team Settings → General**. Create a [Vercel access token](https://vercel.com/account/tokens) with access to your Ledger project.
2. In **your GitHub fork**, open **Settings → Secrets and variables → Actions → New repository secret**. Add these three values. [GitHub’s secret setup](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)

   | Name | What to paste |
   | --- | --- |
   | `VERCEL_TOKEN` | Your Vercel access token |
   | `VERCEL_ORG_ID` | Your Vercel Team ID |
   | `VERCEL_PROJECT_ID` | Your Ledger Project ID |

3. In the fork’s **Actions** tab, enable workflows if prompted. Choose **Follow Ledger main → Run workflow**. In Vercel, check **Deployments** for a new production deployment. Updates then run on the hourly schedule. If GitHub pauses the schedule after 60 days without repository activity, re-enable it from **Actions**. [GitHub’s schedule limitations](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

If you forked before **Follow Ledger main** was added, click **Sync fork → Update branch** on your fork first. When updating, keep the same Vercel project, `DATABASE_URL`, `LEDGER_KEY`, and Plaid credentials to retain your bank connections and history.

### Start an update as soon as the maintainer pushes

Once your first **Follow Ledger main** run succeeds, you can opt in to push-triggered updates. The maintainer tells GitHub to start the workflow in your fork. Your own workflow deploys to your own Vercel project.

1. In your [GitHub token settings](https://github.com/settings/personal-access-tokens/new), create a **fine-grained token**. Set **Repository access** to **Only select repositories**, select your Ledger fork, and set **Actions** to **Read and write**. Leave the other optional permissions off. This token can manage Actions runs in that fork. [GitHub token instructions](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
2. Give the maintainer your fork’s `owner/repo` name and the GitHub token through a secure channel. Keep your Vercel token, database details, and Plaid keys to yourself. If you prefer to keep the GitHub token to yourself as well, the hourly check works on its own.
3. **For the maintainer:** In the original repo’s **Settings → Secrets and variables → Actions**, create or update the `LEDGER_FOLLOWERS` repository secret. Use a JSON list such as `[{"repo":"their-name/ledger-personal-finance","token":"<their fine-grained token>"}]`. Add one entry per person. Run **Notify Ledger followers → Run workflow** once to check the connection. Future pushes to `main` trigger it automatically.

To stop push-triggered updates, revoke the token or ask the maintainer to remove your entry. You can still run **Follow Ledger main** yourself or use its hourly check.

<details>
<summary>Common setup problems</summary>

- **Vercel can’t see your fork.** Sign in with the GitHub account that owns it and grant the Vercel GitHub app access to it.
- **Ledger says Origin rejected.** Check that `LEDGER_ORIGIN` matches the permanent address you opened, then redeploy.
- **Plaid won’t connect.** Check that the redirect address matches exactly in Plaid and Vercel and that you used a Production secret.
- **Follow Ledger main fails.** Open the latest run under **Actions** and check that the three secrets point to your own Vercel project.

</details>
