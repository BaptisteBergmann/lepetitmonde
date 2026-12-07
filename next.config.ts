import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const isDev = process.env.NODE_ENV === "development";

// Baseline CSP. script-src keeps 'unsafe-inline' because Next's App Router
// emits inline bootstrap scripts and nonces would need proxy.ts support;
// browsers ignore 'unsafe-inline' once a hash or nonce is present, so hashing
// only the theme script would break hydration. Follow-up: nonce-based CSP.
// Cloudflare Turnstile (human check on signup): applied globally because the
// CSP is one static header; the script only loads where the widget renders.
const turnstileHost = "https://challenges.cloudflare.com"

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${turnstileHost}`,
  `frame-src ${turnstileHost}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  `connect-src 'self' data: blob:${isDev ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  // No includeSubDomains: the domain's other subdomains may not be HTTPS-only.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
];

const nextConfig: NextConfig = {
  output: "standalone",
  images: { unoptimized: true },
  // Pure-JS PDF engine (fontkit, yoga): loaded by Node at runtime instead of being bundled,
  // and copied into the standalone output by the file tracer.
  serverExternalPackages: ["@react-pdf/renderer"],
  // The PDF fonts are read from disk by path (src/utils/report/fonts.ts), which the tracer
  // can't see, so list them for the standalone image.
  outputFileTracingIncludes: {
    "/api/report/[babyId]": ["./src/assets/fonts/**"],
  },
  // Comma-separated hosts allowed to load the dev server (LAN / Tailscale IPs),
  // set in the developer's own mise.toml.
  allowedDevOrigins: (process.env.ALLOWED_DEV_ORIGINS ?? "localhost")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default withNextIntl(nextConfig);
