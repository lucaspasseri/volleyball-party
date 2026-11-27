import type { Metadata, Viewport } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800.css";
import "./globals.css";
import { MotionProvider } from "@/components/motion/reveal";
import { siteOrigin } from "@/lib/site-origin";

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  title: "Convite de vôlei",
};

export const viewport: Viewport = { themeColor: "#173e52" };

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>
        <noscript>
          <style>
            {
              ".hero-copy > *, .hero-art, .hero-ball, .birthday-stamp { opacity: 1 !important; transform: none !important; }"
            }
          </style>
        </noscript>
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  );
}
