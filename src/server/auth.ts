import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";
import { cookies } from "next/headers";
import { getDb } from "./db";
import { digest, equal, seal, unseal } from "./security";

const cookieName = "ledger-session";
const duration = 7 * 86400;
const scryptAsync = promisify(scrypt);
const otpFor = (secret: string) => new OTPAuth.TOTP({ issuer: "Ledger", label: "Owner", secret: OTPAuth.Secret.fromBase32(secret) });

export async function session() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return false;
  const db = await getDb();
  return (await db.query("SELECT token FROM ledger_session WHERE token=$1 AND expires>now()", [digest(token)])).length === 1;
}
export async function ownerExists() {
  const db = await getDb();
  return (await db.query("SELECT id FROM ledger_owner WHERE id=1")).length === 1;
}
function checkSetup(code: string) {
  if (!process.env.LEDGER_SETUP_CODE || !equal(code, process.env.LEDGER_SETUP_CODE)) throw new Error("The setup code is incorrect.");
}
export async function setupChallenge(code: string) {
  checkSetup(code);
  if (await ownerExists()) throw new Error("This workspace already has an owner.");
  const secret = new OTPAuth.Secret({ size: 20 }).base32;
  return {
    secret, qr: await QRCode.toDataURL(otpFor(secret).toString(), { width: 200 }),
    token: seal(JSON.stringify({ secret, expiry: Date.now() + 15 * 60000 }), "setup")
  };
}
async function passwordDigest(password: string, salt: string) {
  return (await scryptAsync(password, salt, 64) as Buffer).toString("hex");
}
function validCounter(secret: string, code: string, now: number) {
  if (!/^\d{6}$/.test(code)) return null;
  const delta = otpFor(secret).validate({ token: code, window: 1, timestamp: now });
  return delta === null ? null : Math.floor(now / 30000) + delta;
}
async function setSession(token: string, secure: boolean) {
  (await cookies()).set(cookieName, token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: duration });
}
export async function finishSetup(setupCode: string, challenge: string, password: string, code: string, secure: boolean) {
  checkSetup(setupCode);
  if (password.length < 12 || password.length > 256) throw new Error("Use a password with 12 to 256 characters.");
  let payload: { secret: string; expiry: number };
  try {
    payload = JSON.parse(unseal(challenge, "setup"));
  } catch {
    throw new Error("Generate a new setup QR code to continue.");
  }
  const now = Date.now();
  if (payload.expiry < now) throw new Error("The setup QR code expired. Generate a new one.");
  const counter = validCounter(payload.secret, code, now);
  if (counter === null) throw new Error("The authenticator code is incorrect.");
  const salt = randomBytes(16).toString("hex");
  const passwordHash = await passwordDigest(password, salt);
  const token = randomBytes(32).toString("base64url");
  const db = await getDb();
  await db.transaction(async sql => {
    const found = await sql.query("INSERT INTO ledger_owner (id,password,otp,last_otp) VALUES (1,$1,$2,$3) ON CONFLICT DO NOTHING RETURNING id", [
      salt + ":" + passwordHash, seal(payload.secret, "owner-mfa"), counter
    ]);
    if (!found.length) throw new Error("This workspace already has an owner.");
    await sql.query("INSERT INTO ledger_session (token,expires) VALUES ($1,$2)", [digest(token), new Date(now + duration * 1000).toISOString()]);
  });
  await setSession(token, secure);
}
export async function logIn(password: string, code: string, secure: boolean) {
  const now = Date.now();
  const token = randomBytes(32).toString("base64url");
  const db = await getDb();
  const success = await db.transaction(async sql => {
    const [owner] = await sql.query<{ password: string; otp: string; last_otp: number; attempts: number; next_attempt: string | Date | null }>(
      "SELECT password,otp,last_otp,attempts,next_attempt FROM ledger_owner WHERE id=1 FOR UPDATE"
    );
    if (!owner || (owner.next_attempt && new Date(owner.next_attempt).getTime() > now)) return false;
    const [salt, expected] = owner.password.split(":");
    const counter = validCounter(unseal(owner.otp, "owner-mfa"), code, now);
    const valid = equal(await passwordDigest(password, salt), expected) && counter !== null && counter > Number(owner.last_otp);
    if (!valid) {
      const attempts = Math.min(owner.attempts + 1, 16);
      const delay = attempts >= 5 ? Math.min(900, 2 ** (attempts - 4) * 5) : 0;
      await sql.query("UPDATE ledger_owner SET attempts=$1,next_attempt=$2 WHERE id=1", [attempts, new Date(now + delay * 1000).toISOString()]);
      return false;
    }
    await sql.query("UPDATE ledger_owner SET last_otp=$1,attempts=0,next_attempt=NULL WHERE id=1", [counter]);
    await sql.query("DELETE FROM ledger_session WHERE expires<now()");
    await sql.query("INSERT INTO ledger_session (token,expires) VALUES ($1,$2)", [digest(token), new Date(now + duration * 1000).toISOString()]);
    return true;
  });
  if (!success) throw new Error("Password or authenticator code was rejected. Wait briefly before retrying.");
  await setSession(token, secure);
}
export async function logOut() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (token) await (await getDb()).query("DELETE FROM ledger_session WHERE token=$1", [digest(token)]);
  jar.delete(cookieName);
}
