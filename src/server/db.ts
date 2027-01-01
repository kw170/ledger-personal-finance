import type { PGlite, Transaction } from "@electric-sql/pglite";
import postgres from "postgres";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { emptyState, stateSchema, type State } from "../lib/model";

type Sql = { query: <T>(statement: string, values?: unknown[]) => Promise<T[]> };
type Database = Sql & { transaction: <T>(run: (connection: Sql) => Promise<T>) => Promise<T> };
const globals = globalThis as typeof globalThis & { ledgerDb?: Promise<Database> };

function embeddedConnection(db: PGlite | Transaction): Sql {
  return { query: async <T>(statement: string, values: unknown[] = []) => (await db.query<T>(statement, values)).rows };
}

async function connect(): Promise<Database> {
  const url = process.env.DATABASE_URL;
  let db: Database;
  if (url) {
    const client = postgres(url, { max: 8, onnotice: () => {} });
    db = {
      query: <T>(statement: string, values: unknown[] = []) => Promise.resolve(client.unsafe(statement, values as never[]) as unknown as Promise<T[]>),
      transaction: async <T>(run: (connection: Sql) => Promise<T>) => {
        const result = await client.begin(async connection => ({ value: await run({
          query: <R>(statement: string, values: unknown[] = []) => Promise.resolve(connection.unsafe(statement, values as never[]) as unknown as Promise<R[]>)
        }) }));
        return result.value;
      }
    };
  } else {
    if (process.env.NODE_ENV === "production" && process.env.LEDGER_LOCAL_DATABASE !== "1") throw new Error("Set DATABASE_URL for production.");
    const path = resolve(/*turbopackIgnore: true*/ process.env.LEDGER_DATA_DIR || ".data/postgres");
    await mkdir(path, { recursive: true });
    const { PGlite } = await import("@electric-sql/pglite");
    const client = new PGlite(path);
    await client.waitReady;
    db = { ...embeddedConnection(client), transaction: run => client.transaction(tx => run(embeddedConnection(tx))) };
  }
  await db.transaction(async sql => {
    await sql.query("SELECT pg_advisory_xact_lock(72816)");
    await sql.query("CREATE TABLE IF NOT EXISTS ledger_workspace (id integer PRIMARY KEY CHECK(id=1), data jsonb NOT NULL)");
    await sql.query("CREATE TABLE IF NOT EXISTS ledger_owner (id integer PRIMARY KEY CHECK(id=1), password text NOT NULL, otp text NOT NULL, last_otp bigint NOT NULL, attempts integer NOT NULL DEFAULT 0, next_attempt timestamptz)");
    await sql.query("CREATE TABLE IF NOT EXISTS ledger_session (token text PRIMARY KEY, expires timestamptz NOT NULL)");
    await sql.query("CREATE TABLE IF NOT EXISTS ledger_plaid_item (id text PRIMARY KEY, secret text NOT NULL, product text NOT NULL, institution text NOT NULL, cursor text, synced_at text, queued boolean NOT NULL DEFAULT true)");
    await sql.query("ALTER TABLE ledger_plaid_item ADD COLUMN IF NOT EXISTS logo text, ADD COLUMN IF NOT EXISTS logo_checked_at timestamptz, ADD COLUMN IF NOT EXISTS history_start text");
    await sql.query("CREATE TABLE IF NOT EXISTS ledger_payroll (mode text PRIMARY KEY, user_id text NOT NULL, account_id text, token_id text, expires_at text, status text, checked_at text, synced_at text, revision integer NOT NULL DEFAULT 0)");
    await sql.query("CREATE TABLE IF NOT EXISTS ledger_irs_sync (id integer PRIMARY KEY CHECK(id=1), checked_at timestamptz NOT NULL)");
    await sql.query("INSERT INTO ledger_workspace (id,data) VALUES (1,$1::text::jsonb) ON CONFLICT (id) DO NOTHING", [JSON.stringify(emptyState())]);
  });
  return db;
}

export function getDb() {
  globals.ledgerDb ??= connect().catch(error => {
    globals.ledgerDb = undefined;
    throw error;
  });
  return globals.ledgerDb;
}

export async function readState(): Promise<State> {
  const db = await getDb();
  const [row] = await db.query<{ data: State }>("SELECT data FROM ledger_workspace WHERE id=1");
  return stateSchema.parse(row.data);
}
export async function mutateState<T>(work: (state: State, sql: Sql) => Promise<{ state: State; result: T }> | { state: State; result: T }) {
  const db = await getDb();
  return db.transaction(async sql => {
    const [row] = await sql.query<{ data: State }>("SELECT data FROM ledger_workspace WHERE id=1 FOR UPDATE");
    const { state, result } = await work(stateSchema.parse(row.data), sql);
    await sql.query("UPDATE ledger_workspace SET data=$1::text::jsonb WHERE id=1", [JSON.stringify(state)]);
    return result;
  });
}
