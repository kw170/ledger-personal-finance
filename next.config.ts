import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    const production = process.env.NODE_ENV === "production";
    const plaid = process.env.PLAID_ENV === "production" ? "https://production.plaid.com" : "https://sandbox.plaid.com";
    const payrollFrames = process.env.PINWHEEL_API_SECRET ? " https://*.getpinwheel.com" : "";
    const payrollScript = process.env.PINWHEEL_API_SECRET ? " https://cdn.getpinwheel.com/pinwheel-v4.js" : "";
    const policy = ["default-src 'self' https://cdn.plaid.com", "base-uri 'self'", "form-action 'self'", "object-src 'none'", "frame-ancestors 'none'", "frame-src https://cdn.plaid.com" + payrollFrames, "script-src 'self' 'unsafe-inline' https://cdn.plaid.com/link/v2/stable/link-initialize.js" + payrollScript, "style-src 'self' 'unsafe-inline'", "connect-src 'self' https://cdn.plaid.com " + plaid + payrollFrames, "img-src 'self' data: https://cdn.plaid.com https://plaid-merchant-logos.plaid.com", "font-src 'self'", "worker-src 'self' blob:"].join("; ");
    return [{ source: "/:path*", headers: [
      ...(production ? [{ key: "Content-Security-Policy", value: policy }] : []),
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }
    ] }];
  }
};

export default config;
