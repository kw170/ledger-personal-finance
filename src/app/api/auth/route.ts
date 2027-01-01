import { z, ZodError } from "zod";
import { finishSetup, logIn, logOut, setupChallenge } from "@/server/auth";
import { inboundOrigin, secureCookies } from "@/server/security";

const value = z.string().max(256);
const format = z.discriminatedUnion("action", [
  z.object({ action: z.literal("challenge"), setupCode: value }),
  z.object({ action: z.literal("setup"), setupCode: value, password: value, code: value, challenge: z.string().max(1500) }),
  z.object({ action: z.literal("login"), password: value, code: value }),
  z.object({ action: z.literal("logout") })
]);
export async function POST(request: Request) {
  if (!inboundOrigin(request)) return Response.json({ error: "Origin rejected." }, { status: 403 });
  try {
    const body = format.parse(await request.json());
    if (body.action === "challenge") return Response.json(await setupChallenge(body.setupCode), { headers: { "Cache-Control": "no-store" } });
    if (body.action === "setup") await finishSetup(body.setupCode, body.challenge, body.password, body.code, secureCookies(request));
    if (body.action === "login") await logIn(body.password, body.code, secureCookies(request));
    if (body.action === "logout") await logOut();
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof ZodError ? "Check the sign-in fields." : error instanceof Error ? error.message : "";
    const safe = /^(The setup|This workspace|Use a password|Generate a new|The authenticator|Password or authenticator|Check the sign-in)/.test(message);
    return Response.json({ error: safe ? message : "Sign-in is unavailable. Check the server configuration." }, { status: 400 });
  }
}
