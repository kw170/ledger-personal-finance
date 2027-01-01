import { session } from "@/server/auth";
import { getDb } from "@/server/db";

export async function GET(request: Request) {
  if (!await session()) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  const item = new URL(request.url).searchParams.get("item");
  const [row] = item && item.length <= 150
    ? await (await getDb()).query<{ logo: string | null }>("SELECT logo FROM ledger_plaid_item WHERE id=$1", [item])
    : [];
  if (!row?.logo) return new Response(null, { status: 404, headers: { "Cache-Control": "private, max-age=60" } });
  return new Response(Buffer.from(row.logo, "base64"), {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" }
  });
}
