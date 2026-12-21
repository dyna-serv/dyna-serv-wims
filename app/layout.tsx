import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/600.css";
import "./globals.css";

// Co-locates every route's serverless function with the Supabase database
// (ap-southeast-1 / Singapore) instead of Vercel's iad1 (US East) default. Pinned to sin1 on 2026-12-10 (decision D6); previously hnd1 (Tokyo).
// Every authenticated page does at least one DB round trip (session/grants
// resolution via middleware + requirePermission()) plus its own queries —
// with compute and database on opposite sides of the Pacific, each of those
// paid a ~200ms+ one-way network cost before any actual query work started.
// See specs/00-steering/revision-log.md's "Vercel/Supabase region mismatch"
// entry (2026-08-17). Root-layout-level `preferredRegion` applies to every
// route unless a more specific segment overrides it (Next.js App Router
// convention on Vercel).
export const preferredRegion = "sin1";

export const metadata: Metadata = {
  title: "Dyna-Serv WIMS",
  description: "Dyna-Serv Warehouse Inventory Management System",
  icons: {
    icon: "/logo-hd.png",
    apple: "/logo-hd.png",
  },
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="font-body bg-background text-text-primary antialiased">
        {children}
      </body>
    </html>
  );
}
