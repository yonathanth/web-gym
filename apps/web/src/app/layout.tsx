import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import type { CSSProperties, ReactNode } from "react";
import { buildThemePalette, paletteToCssVars } from "@gym/shared";
import { getPublicSettings } from "@/lib/server-api";
import { Providers } from "./providers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { businessName } = await getPublicSettings();
  return {
    title: { default: businessName, template: `%s · ${businessName}` },
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fdfdfd",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { themeColor } = await getPublicSettings();
  const themeVars = paletteToCssVars(buildThemePalette(themeColor)) as CSSProperties;

  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} style={themeVars}>
      <body className="min-h-dvh bg-bg font-sans text-text antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
