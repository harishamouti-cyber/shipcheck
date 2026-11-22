import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

const cabinet = localFont({
  src: [
    { path: "./fonts/cabinet-grotesk-700.woff2", weight: "700" },
    { path: "./fonts/cabinet-grotesk-800.woff2", weight: "800" },
  ],
  variable: "--font-cabinet",
  display: "swap",
});
const satoshi = localFont({
  src: [
    { path: "./fonts/satoshi-400.woff2", weight: "400" },
    { path: "./fonts/satoshi-500.woff2", weight: "500" },
    { path: "./fonts/satoshi-700.woff2", weight: "700" },
  ],
  variable: "--font-satoshi",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "ShipCheck: catch App Store and Google Play rejections before you submit", template: "%s · ShipCheck" },
  description:
    "ShipCheck checks iOS, macOS and Android apps against App Store and Google Play rules before you submit. Code rules decide, every finding shows the file and line. Free CLI and GitHub Action.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3010"),
  openGraph: { title: "ShipCheck", description: "Pull a proof of your app before you ship it." },
};

export const viewport: Viewport = { themeColor: "#00a3e0" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${cabinet.variable} ${satoshi.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
