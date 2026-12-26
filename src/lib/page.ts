import type { Metadata } from "next";
import { BRAND } from "@/config/brand";
import { ASSETS_IMG } from "@/config/assets";
import { PAGES, type PageKey } from "@/config/nav";

/** Title, description, canonical and share card of an inner page. */
export function pageMeta(key: PageKey, description: string): Metadata {
  const title = PAGES[key];
  const images = [{ url: ASSETS_IMG.share, width: 1200, height: 630, alt: `${BRAND.name}. ${BRAND.slogan}` }];
  return {
    title,
    description,
    alternates: { canonical: `/${key}` },
    openGraph: { type: "website", siteName: BRAND.name, title: `${title} | ${BRAND.name}`, description, url: `/${key}`, images },
    twitter: { card: "summary_large_image", title: `${title} | ${BRAND.name}`, description, images },
  };
}
