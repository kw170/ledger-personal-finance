import { syncAll } from "@/server/plaid";
import { syncPayroll } from "@/server/pinwheel";
import { refreshIrsLimits } from "@/server/irs-limits";
import { equal } from "@/server/security";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
export async function GET(request: Request) {
  const configured = process.env.CRON_SECRET;
  if (!configured || !equal(request.headers.get("Authorization") || "", "Bearer " + configured)) return new Response(null, { status: 401 });
  try {
    const mode = new URL(request.url).searchParams.get("mode") === "queued" ? "queued" : "scheduled";
    const bank = await syncAll(mode);
    const [payroll, irs] = await Promise.all([
      syncPayroll().catch(() => ({ checked: false, failed: true })),
      mode === "scheduled" ? refreshIrsLimits().then(result => result?.message).catch(() => "IRS check unavailable.") : undefined
    ]);
    return Response.json({ ...bank, payroll, irs }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch {
    return Response.json({ error: "The sync job failed." }, { status: 503 });
  }
}
