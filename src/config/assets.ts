/*
 * Every brand image of the site in one place, made from the owner's artwork: `node scripts/brand-assets.mjs <avatar> <banner>`.
 * Raise V when a file changes, so that nobody keeps an old one.
 */
const V = "?v=2";

export const ASSETS_IMG = {
  /** Round-corner mark, 192 × 192. Header and footer. */
  mark: `/brand/mark.webp${V}`,
  token: `/brand/token.webp${V}`,
  /** Share image, 1200 × 630. */
  share: `/brand/share.webp${V}`,
  favicon: `/favicon.ico${V}`,
  icon: `/icon-512.png${V}`,
  apple: `/apple-icon.png${V}`,
} as const;
