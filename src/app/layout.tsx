import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { BRAND, DOMAIN_LIVE } from "@/config/brand";
import { ASSETS_IMG } from "@/config/assets";
import { Footer } from "@/components/site/Footer";
import { Header } from "@/components/site/Header";
import { WalletModalProvider } from "@/components/wallet/WalletButton";
import { WalletProvider } from "@/components/wallet/WalletProvider";
import "./globals.css";

const text = localFont({ src: "../fonts/host-grotesk-latin.woff2", weight: "300 700", variable: "--font-text", display: "swap" });
const dot = localFont({ src: "../fonts/handjet-latin.woff2", weight: "300", variable: "--font-dot", display: "swap" });

const title = `${BRAND.name}: ${BRAND.tagline}`;
const image = { url: ASSETS_IMG.share, width: 1200, height: 630, alt: `${BRAND.name}. ${BRAND.slogan}` };
export const metadata: Metadata = {
  metadataBase: new URL(BRAND.url),
  title: { default: title, template: `%s | ${BRAND.name}` },
  description: BRAND.description,
  applicationName: BRAND.name,
  openGraph: { type: "website", siteName: BRAND.name, title, description: BRAND.description, url: "/", images: [image] },
  twitter: { card: "summary_large_image", title, description: BRAND.description, images: [image], ...(BRAND.hasX ? { site: BRAND.xHandle } : {}) },
  icons: { icon: [{ url: ASSETS_IMG.favicon, sizes: "48x48" }, { url: ASSETS_IMG.icon, type: "image/png", sizes: "512x512" }], apple: ASSETS_IMG.apple },
  robots: DOMAIN_LIVE ? { index: true, follow: true } : { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#6d45ff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${text.variable} ${dot.variable}`}>
      <body>
        <a href="#content" className="skip">Go to the page text</a>
        <WalletProvider>
          <WalletModalProvider>
            <Header />
            {children}
            <Footer />
          </WalletModalProvider>
        </WalletProvider>
      </body>
    </html>
  );
}
