import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TPHRC — System Uptime Monitor",
  description:
    "Clean Next.js uptime monitor with real-time HTTP probes and zero database.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-[#f7f9f8] font-sans text-[#111815]">
        {children}
      </body>
    </html>
  );
}
