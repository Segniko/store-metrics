import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Store Metrics — Live Merchant Order & Return Dashboard",
  description:
    "Live Next.js TypeScript dashboard for Store Order History (May–October 2025) with per-metric date functions, customer_id filtering, return_date tracking, and OpenRouter Q&A.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
