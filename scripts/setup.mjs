import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

const setup = randomBytes(20).toString("hex");
const contents = [
  "LEDGER_KEY=" + randomBytes(32).toString("base64"),
  "LEDGER_SETUP_CODE=" + setup,
  "LEDGER_DEMO=1",
  "LEDGER_TIME_ZONE=America/Los_Angeles",
  "CRON_SECRET=" + randomBytes(32).toString("hex"),
  "PLAID_ENV=sandbox",
  ""
].join("\n");
try {
  await writeFile(new URL("../.env.local", import.meta.url), contents, { flag: "wx", mode: 0o600 });
  console.log("Created .env.local. Use the LEDGER_SETUP_CODE in that file to enroll your authenticator.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log(".env.local already exists. Its settings were left intact.");
}
