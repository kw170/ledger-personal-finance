import { z } from "zod";
import { session } from "@/server/auth";
import { readState } from "@/server/db";
import { createPayrollLink, disconnectPayroll, finishPayrollLink, payrollStatus, syncPayroll } from "@/server/pinwheel";
import { inboundOrigin } from "@/server/security";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const headers = { "Cache-Control": "no-store" };
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link") }),
  z.object({ action: z.literal("connected"), accountId: z.uuid() }),
  z.object({ action: z.literal("sync") }),
  z.object({ action: z.literal("disconnect") })
]);

export async function GET() {
  if (!await session()) return Response.json({ error: "Sign in to continue." }, { status: 401, headers });
  return Response.json(await payrollStatus(), { headers });
}
export async function POST(request: Request) {
  if (!inboundOrigin(request)) return Response.json({ error: "Origin rejected." }, { status: 403, headers });
  if (!await session()) return Response.json({ error: "Sign in to continue." }, { status: 401, headers });
  try {
    const body = actionSchema.parse(await request.json());
    if (body.action === "link") return Response.json(await createPayrollLink(), { headers });
    if (body.action === "connected") await finishPayrollLink(body.accountId);
    if (body.action === "disconnect") await disconnectPayroll();
    const result = body.action === "sync" ? await syncPayroll(true) : undefined;
    return Response.json({ payroll: await payrollStatus(), state: await readState(), result }, { headers });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "";
    const safe = /^(Pinwheel |The Pinwheel|The payroll connection|This account does not match|Start |Set PINWHEEL)/.test(detail);
    return Response.json({ error: safe ? detail : "Could not complete the payroll request." }, { status: 400, headers });
  }
}
