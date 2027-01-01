import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ledger",
  description: "A private workspace for your spending, savings and net worth.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/ledger.svg", apple: "/icon-192.png" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Ledger" }
};
export const viewport: Viewport = { themeColor: "#f7f8f5", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
