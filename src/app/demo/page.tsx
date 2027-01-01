import { notFound } from "next/navigation";
import { demoState, DEMO_DATE } from "@/lib/demo";
import { Workspace } from "@/ui/workspace";

export const dynamic = "force-dynamic";
export default function Demo() {
  if (process.env.LEDGER_DEMO !== "1") notFound();
  return <Workspace initial={demoState()} date={DEMO_DATE} demo sandbox plaidEnabled={false}/>;
}
