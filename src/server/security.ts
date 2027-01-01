import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

function encryptionKey() {
  const key = Buffer.from(process.env.LEDGER_KEY || "", "base64");
  if (key.length !== 32) throw new Error("LEDGER_KEY must contain 32 base64-encoded bytes.");
  return key;
}
export function seal(value: string, purpose: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(purpose));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}
export function unseal(value: string, purpose: string) {
  const bytes = Buffer.from(value, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", encryptionKey(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(purpose));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8");
}
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const equal = (a: string, b: string) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
function isLocalHttp(origin: string) {
  const url = URL.parse(origin);
  return url?.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}
export function secureCookies(request: Request) {
  const origin = request.headers.get("origin") || "";
  if (origin.startsWith("https://")) return true;
  return process.env.NODE_ENV === "production" &&
    !(isLocalHttp(origin) && (process.env.LEDGER_LOCAL_DATABASE === "1" || process.env.LEDGER_LOCAL_HTTP === "1"));
}
export function inboundOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const requestUrl = new URL(request.url);
  const host = request.headers.get("host") || requestUrl.host;
  const direct = requestUrl.protocol + "//" + host;
  const configured = process.env.LEDGER_ORIGIN;
  return origin === (configured || direct) ||
    (process.env.LEDGER_LOCAL_DATABASE === "1" && origin === direct && isLocalHttp(origin));
}
