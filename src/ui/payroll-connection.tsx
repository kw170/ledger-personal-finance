"use client";

import { useEffect, useState } from "react";
import { Link2, RefreshCw } from "lucide-react";
import type { State } from "@/lib/model";

type Status = { configured: boolean; mode: string; connected: boolean; monitoring: string | null; syncedAt: string | null };
type Reply = { token?: string; state?: State; payroll?: Status; result?: { checked: boolean; available?: number; received?: number } };
type LoginEvent = { accountId?: string; job?: string };
type SDK = { open: (options: {
  linkToken: string; useSecureOrigin: boolean; onLogin: (event: LoginEvent) => void; onSuccess: (event: LoginEvent) => void;
  onExit: () => void; onError: () => void;
}) => void };
let sdkLoad: Promise<SDK> | undefined;

function loadSdk() {
  const target = window as Window & { Pinwheel?: SDK };
  if (target.Pinwheel) return Promise.resolve(target.Pinwheel);
  sdkLoad ??= new Promise<SDK>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.getpinwheel.com/pinwheel-v4.js";
    script.async = true;
    script.onload = () => {
      if (target.Pinwheel) resolve(target.Pinwheel);
      else { sdkLoad = undefined; reject(new Error("Pinwheel Link did not initialize.")); }
    };
    script.onerror = () => {
      script.remove();
      sdkLoad = undefined;
      reject(new Error("Could not load Pinwheel Link."));
    };
    document.head.append(script);
  });
  return sdkLoad;
}

export function PayrollConnection({ demo, onState }: { demo: boolean; onState: (state: State) => void }) {
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  useEffect(() => {
    if (demo) return;
    const controller = new AbortController();
    fetch("/api/payroll", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(setStatus)
      .catch(() => { if (!controller.signal.aborted) setMessage("Payroll connection status is unavailable."); });
    return () => controller.abort();
  }, [demo]);

  async function request(action: string, accountId?: string) {
    const response = await fetch("/api/payroll", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, accountId })
    });
    const data: Reply & { error?: string } = await response.json();
    if (!response.ok) throw new Error(data.error || "The payroll request failed.");
    if (data.payroll) setStatus(data.payroll);
    if (data.state) onState(data.state);
    return data;
  }

  function fail(error: unknown) {
    setMessage(error instanceof Error ? error.message : "Payroll sync failed.");
    setBusy(false);
  }
  async function sync() {
    setBusy(true);
    setMessage("");
    try {
      const { result } = await request("sync");
      const count = result?.received || 0;
      setMessage(status?.mode === "sandbox" ? "Sandbox check complete. Test data stays out of your ledger." :
        count ? "Payroll is up to date." : "No paychecks returned yet. Pinwheel may still be collecting payroll data.");
    } catch (error) { fail(error); }
    finally { setBusy(false); }
  }
  async function connect() {
    setBusy(true);
    setMessage("");
    try {
      const [sdk, link] = await Promise.all([loadSdk(), request("link")]);
      if (!link.token) throw new Error("Pinwheel did not return a sign-in token.");
      let connection: Promise<Reply> | undefined;
      const complete = ({ accountId }: LoginEvent) => {
        if (!accountId || connection) return;
        connection = request("connected", accountId);
        void connection.then(() => {
          setMessage("Payroll connected. Pinwheel is collecting paychecks.");
        }).catch(fail);
      };
      sdk.open({
        linkToken: link.token, useSecureOrigin: true, onLogin: complete,
        onSuccess: event => { if (!event.job || event.job === "login") complete(event); },
        onExit: () => {
          if (connection) void connection.then(sync).catch(fail);
          else setBusy(false);
        },
        onError: () => { setMessage("Pinwheel could not finish sign-in. Try again or search for your employer in the sign-in window."); }
      });
    } catch (error) { fail(error); }
  }
  async function disconnect() {
    if (!confirmDisconnect) { setConfirmDisconnect(true); return; }
    setBusy(true);
    try {
      await request("disconnect");
      setConfirmDisconnect(false);
      setMessage("Payroll disconnected. Your imported paychecks are still in Ledger.");
    } catch (error) { fail(error); }
    finally { setBusy(false); }
  }
  const available = status?.configured && !demo;
  const summary = demo ? "Payroll connections are available in your private workspace." :
    !status ? "Checking payroll connection…" :
    !available ? "Pinwheel access is needed to connect your ADP payroll feed." :
    !status.connected ? "Sign in to ADP through Pinwheel to pull your paychecks automatically." :
    status.monitoring === "active" ? "Automatic payroll monitoring is active." :
    status.monitoring === "user_action_required" ? "Payroll needs you to sign in again." :
    status.monitoring === "unavailable" ? "This payroll account needs occasional sign-in to refresh." :
    status.monitoring === "degraded" || status.monitoring === "sync_error" ? "Payroll sync is delayed." : "Waiting for payroll data.";

  return <section className="panel payroll-connection" aria-label="Payroll connection">
    <span className="category-icon tone-mint"><Link2 size={18}/></span>
    <div className="settings-main"><strong>ADP payroll connection</strong><small>{summary}{status?.mode === "sandbox" && available ? " Sandbox mode." : ""}</small>
      {message && <small role="status">{message}</small>}</div>
    <div className="payroll-controls">
      {status?.connected && <button className="button subtle small" disabled={!available || busy} onClick={() => void sync()}><RefreshCw size={15}/> Sync paychecks</button>}
      <button className={"button small " + (status?.connected ? "subtle" : "primary")} disabled={!available || busy} onClick={() => void connect()}>
        {status?.connected ? "Reconnect payroll" : "Connect ADP"}
      </button>
      {!demo && status && !available && <a className="text-button" target="_blank" rel="noreferrer" href="https://docs.pinwheelapi.com/public/docs/dashboard">Pinwheel setup</a>}
      {status?.connected && <button className="text-button" disabled={busy} onClick={() => void disconnect()}>
        {confirmDisconnect ? "Confirm disconnect" : "Disconnect"}
      </button>}
    </div>
  </section>;
}
