"use client";

import { useId, useState } from "react";
import { ArrowUpRight, LockKeyhole, ShieldCheck } from "lucide-react";
import { Brand, Field, Form } from "./common";

export function AuthScreen({ hasOwner, demo }: { hasOwner: boolean; demo: boolean }) {
  const [challenge, setChallenge] = useState<{ secret: string; qr: string; token: string }>();
  const [setupCode, setSetupCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordId = useId();
  async function submit(data: FormData) {
    const action = hasOwner ? "login" : challenge ? "setup" : "challenge";
    const result = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...Object.fromEntries(data.entries()), action, setupCode: challenge ? setupCode : data.get("setupCode"), challenge: challenge?.token }) });
    const response = await result.json();
    if (!result.ok) throw new Error(response.error);
    if (action === "challenge") { setSetupCode(String(data.get("setupCode"))); setChallenge(response); }
    else window.location.assign("/");
  }
  return <main className="auth">
    <div className="auth-card">
      <Brand/>
      <span className="auth-lock"><LockKeyhole size={23}/></span>
      <h1>{hasOwner ? "Welcome back" : "Set up your ledger"}</h1>
      <p>{hasOwner ? "Sign in to your private finance workspace." : "Protect your workspace with a password and an authenticator app."}</p>
      <Form key={String(!!challenge)} submit={submit} label={hasOwner ? "Sign in" : challenge ? "Create workspace" : "Continue"}>
        {!hasOwner && !challenge && <Field label="Workspace setup code"><input name="setupCode" type="password" autoComplete="off" required/></Field>}
        {(hasOwner || challenge) && <>
          {challenge && <div className="auth-qr"><img src={challenge.qr} width={166} height={166} alt="Authenticator setup QR code"/><p>Scan with your authenticator app or enter this key.</p><code>{challenge.secret}</code></div>}
          <div className="field">
            <label htmlFor={passwordId}>Password</label>
            <div className="auth-password">
              <input id={passwordId} name="password" type={showPassword ? "text" : "password"}
                autoComplete={hasOwner ? "current-password" : "new-password"} minLength={hasOwner ? 1 : 12} required/>
              <button className="button subtle small" type="button" aria-controls={passwordId}
                onClick={() => setShowPassword(visible => !visible)}>
                {showPassword ? "Hide password" : "Show password"}
              </button>
            </div>
          </div>
          <Field label="Authenticator code"><input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" placeholder="000000" required/></Field>
        </>}
      </Form>
      {demo && <a className="auth-demo" href="/demo">Open sample workspace <ArrowUpRight size={15}/></a>}
      <div className="auth-foot"><ShieldCheck size={15}/> Multi-factor authentication required</div>
    </div>
  </main>;
}
