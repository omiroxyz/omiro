import type { MetadataRoute } from "next";
import { BRAND } from "@/config/brand";
import { PAGES } from "@/config/nav";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", ...Object.keys(PAGES).map((k) => `/${k}`)].map((p) => ({ url: `${BRAND.url}${p}` }));
}
