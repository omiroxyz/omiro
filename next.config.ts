import type { NextConfig } from "next";

/*
 * Content-Security-Policy. connect-src is 'self' only: a page of this site cannot send anything to another host, so a message can
 * leave the browser only through this site's own sealed route. Next.js inline bootstrap scripts need 'unsafe-inline' without a nonce
 * setup (a nonce would make every page dynamic). Browser wallets inject from their extension, which a page CSP does not block, and
 * hand over their icons as data: images. Nothing is framed.
 */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'none'",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Only a build into .next-e2e talks to the test enclave in testing/. A normal build has no switch for it. */
const E2E = process.env.NEXT_DIST_DIR === ".next-e2e";

const nextConfig: NextConfig = {
  // Next writes agent instruction files at the repo root unless this is off. The public repository carries no Markdown but its README.
  agentRules: false,
  // Put metadata in <head> for every client, so titles, canonicals and share cards are in the first HTML any link previewer reads.
  htmlLimitedBots: /.*/,
  // Self-contained server for the Docker image.
  output: "standalone",
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST_DIR || ".next",
  outputFileTracingExcludes: { "*": ["contracts/**", "testing/**"] },
  ...(E2E ? { turbopack: { resolveAlias: { tinfoil: "./testing/tinfoil.ts", "@/lib/server/enclave": "./testing/server-enclave.ts" } } } : {}),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
