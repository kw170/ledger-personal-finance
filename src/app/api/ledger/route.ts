import { z, ZodError } from "zod";
import { applyChanges } from "@/lib/actions";
import { contributionYearSchema, emptyState, today } from "@/lib/model";
import { session } from "@/server/auth";
import { mutateState, readState } from "@/server/db";
import { importCsv } from "@/server/import";
import { disconnect, disconnectAll, exchangeToken, linkToken, syncAll, syncItem } from "@/server/plaid";
import { inboundOrigin } from "@/server/security";
import { disconnectPayroll } from "@/server/pinwheel";
import { refreshIrsLimits } from "@/server/irs-limits";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const headers = { "Cache-Control": "no-store" };
const token = z.string().min(1).max(250);
const product = z.enum(["transactions", "investments"]);
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("changes"), changes: z.unknown() }),
  z.object({ action: z.literal("link"), product, item: token.optional(), selectAccounts: z.boolean().optional() }),
  z.object({ action: z.literal("exchange"), token, product, institution: z.string().max(150) }),
  z.object({ action: z.literal("sync"), item: token.optional() }),
  z.object({ action: z.literal("disconnect"), item: token }),
  z.object({ action: z.literal("refreshLimits"), year: contributionYearSchema, useIrs: z.boolean().optional() }),
  z.object({ action: z.literal("reset"), confirmation: z.literal("DELETE") })
]);
export async function GET() {
  if (!await session()) return Response.json({ error: "Sign in to continue." }, { status: 401, headers });
  return Response.json({ state: await readState(), date: today() }, { headers });
}
export async function POST(request: Request) {
  if (!inboundOrigin(request)) return Response.json({ error: "Origin rejected." }, { status: 403, headers });
  if (!await session()) return Response.json({ error: "Sign in to continue." }, { status: 401, headers });
  const isUpload = request.headers.get("content-type")?.startsWith("multipart/form-data");
  try {
    if (Number(request.headers.get("content-length")) > 8500000) throw new Error("The upload is too large.");
    if (isUpload) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) throw new Error("Choose a file to upload.");
      if (form.get("action") !== "csv" || file.size > 2 * 1024 * 1024) throw new Error("Choose a CSV under 2 MB.");
      const content = await file.text();
      const result = await mutateState(state => {
        const imported = importCsv(state, String(form.get("accountId")), content, form.get("reverse") === "true");
        return { state, result: { state, message: imported + " transactions imported." } };
      });
      return Response.json(result, { headers });
    }
    const body = bodySchema.parse(await request.json());
    if (body.action === "changes") {
      return Response.json(await mutateState(state => {
        const updated = applyChanges(state, body.changes);
        return { state: updated, result: { state: updated } };
      }), { headers });
    }
    if (body.action === "link") return Response.json(await linkToken(body.product, body.item, body.selectAccounts), { headers });
    if (body.action === "refreshLimits") {
      try { return Response.json(await refreshIrsLimits(body.year, body.useIrs), { headers }); }
      catch { return Response.json({ error: "Could not check the IRS. Your saved limits are still available." }, { status: 502, headers }); }
    }
    let message = "";
    if (body.action === "exchange") message = await exchangeToken(body.token, body.product, body.institution);
    if (body.action === "sync") {
      if (body.item) message = await syncItem(body.item);
      else {
        const result = await syncAll("all");
        message = result.synced + " synced · " + result.failed + " failed";
      }
    }
    if (body.action === "disconnect") {
      await disconnect(body.item);
      message = "Account connection removed.";
    }
    if (body.action === "reset") {
      await disconnectPayroll(true);
      await disconnectAll();
      await mutateState(() => ({ state: emptyState(), result: null }));
      message = "Financial data deleted.";
    }
    return Response.json({ state: await readState(), date: today(), message }, { headers });
  } catch (error) {
    if (error instanceof ZodError) {
      return Response.json({ error: "Check the form. " + error.issues.slice(0, 2).map(issue => issue.message).join(" ") }, { status: 400, headers });
    }
    const message = error instanceof Error ? error.message : "";
    const known = /^(Choose|Select|Enter|An account|A budget|A limit|A rule|A paystub|Account|Balance account|Category|This category is used in \d+ transactions?, including |Split category|Split fund|Fund|Note attachment|Transfer|Expense splits|Imported transaction|Use the import|Connection fields|Card payments|Undo|This transfer|The upload|CSV|Plaid|This account connection)/.test(message);
    const fallback = isUpload ? "Ledger could not import that file. Check the file and try again." : "Ledger could not complete that request. Try again.";
    return Response.json({ error: known ? message : fallback }, { status: 400, headers });
  }
}
