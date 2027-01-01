import { queueWebhook, verifyWebhook } from "@/server/plaid";
export async function POST(request: Request) {
  try {
    const token = request.headers.get("Plaid-Verification");
    const body = await request.text();
    if (!token || body.length > 128000 || !(await verifyWebhook(token, body))) return new Response(null, { status: 401 });
    const event = JSON.parse(body);
    if (typeof event.item_id === "string") await queueWebhook(event.item_id, event.error?.error_code === "ITEM_LOGIN_REQUIRED" || event.webhook_code === "PENDING_EXPIRATION");
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 400 });
  }
}
