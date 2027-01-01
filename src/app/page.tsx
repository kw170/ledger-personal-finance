import { AuthScreen } from "@/ui/auth-screen";
import { Workspace } from "@/ui/workspace";
import { ownerExists, session } from "@/server/auth";
import { readState } from "@/server/db";
import { plaidReady } from "@/server/plaid";
import { today } from "@/lib/model";

export const dynamic = "force-dynamic";
export default async function Home() {
  if (!await session()) return <AuthScreen hasOwner={await ownerExists()} demo={process.env.LEDGER_DEMO === "1"}/>;
  return <Workspace initial={await readState()} date={today()} plaidEnabled={plaidReady()} sandbox={process.env.PLAID_ENV !== "production"}/>;
}
