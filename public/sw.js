self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() =>
    new Response("<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'><title>Ledger offline</title><body style='background:#f7f8f5;color:#1a2820;font:18px system-ui;padding:32px'><h1>Ledger is offline</h1><p>Reconnect to open your workspace.</p><a href='/'>Try again</a></body>", {
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
    })
  ));
});
