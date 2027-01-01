import { PGlite } from "@electric-sql/pglite";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { emptyState } from "../src/lib/model";
import { getDb } from "../src/server/db";

const tables = ["ledger_owner", "ledger_plaid_item", "ledger_payroll", "ledger_irs_sync"];

async function migrate() {
  const targetUrl = process.env.LEDGER_MIGRATION_DATABASE_URL;
  const snapshotPath = process.argv[2];
  if (!targetUrl || !snapshotPath || Buffer.from(process.env.LEDGER_KEY || "", "base64").length !== 32) {
    throw new Error("Set LEDGER_MIGRATION_DATABASE_URL and use the local LEDGER_KEY. Provide a stopped copy of the embedded database.");
  }
  const sourcePath = resolve(snapshotPath);
  if (!(await stat(sourcePath)).isDirectory()) throw new Error("The database snapshot must be a directory.");
  const source = new PGlite(sourcePath);
  let workspace: string | undefined;
  const records = new Map<string, string>();
  try {
    const result = await source.query<{ data: string }>("SELECT data::text FROM ledger_workspace WHERE id=1");
    workspace = result.rows[0]?.data;
    if (!workspace) throw new Error("The source database has no ledger workspace.");
    for (const table of tables) {
      const { rows } = await source.query<{ data: string }>(
        "SELECT COALESCE(jsonb_agg(to_jsonb(record)), '[]'::jsonb)::text AS data FROM " + table + " AS record"
      );
      records.set(table, rows[0].data);
    }
  } finally {
    await source.close();
  }

  process.env.DATABASE_URL = targetUrl;
  const destination = await getDb();
  await destination.transaction(async sql => {
    const [current] = await sql.query<{ empty: boolean }>(
      "SELECT data = $1::text::jsonb AS empty FROM ledger_workspace WHERE id=1 FOR UPDATE", [JSON.stringify(emptyState())]
    );
    if (!current?.empty) throw new Error("The destination already has workspace data.");
    for (const table of [...tables, "ledger_session"]) {
      if ((await sql.query("SELECT 1 FROM " + table + " LIMIT 1")).length) {
        throw new Error("The destination already has records. Use a fresh database before deploying.");
      }
    }
    await sql.query("UPDATE ledger_workspace SET data=$1::text::jsonb WHERE id=1", [workspace]);
    for (const [table, data] of records) {
      await sql.query("INSERT INTO " + table + " SELECT * FROM jsonb_populate_recordset(NULL::" + table + ", $1::text::jsonb)", [data]);
    }
  });
}

migrate().then(() => {
  console.log("Ledger data migrated. Sign in again on the new site.");
  process.exit(0);
}).catch(error => {
  const detail = error instanceof Error && /^(Set LEDGER|The database snapshot|The source database|The destination)/.test(error.message)
    ? " " + error.message : "";
  const code = error instanceof Error && "code" in error && /^[A-Z0-9_]+$/.test(String(error.code)) ? " (" + error.code + ")" : "";
  console.error("Migration did not complete" + code + "." + detail);
  process.exit(1);
});
