import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "JengaPro · Evodi Technologies",
  description: "Construction projects, site reports, materials and project finances in one workspace.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#142c40" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
