---
quick_task: 20261211-seo-favicons-titles
title: Add full favicon suite, PWA manifest, SEO/OG metadata, and dynamic per-route page titles
status: complete
completed: 2026-12-11
---

# Quick Task Summary: SEO, Favicons, and Dynamic Page Titles

**Replaced the default Vite `<title>client</title>` and broken `/favicon.svg` with a full ARadhana favicon/PWA icon suite, `1200x630` Open Graph card, `robots.txt`/`sitemap.xml`, structured data, and dynamic per-route page titles and meta tags.**

## Changes Made

- **Favicons, PWA & Social Assets (`client/public/`):**
  - Generated `favicon.ico` (16/32/48), `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png` (180x180), `icon-192.png`, `icon-512.png`, and `og-image.png` (1200x630) from ARadhana's official logos.
  - Added `site.webmanifest`, `robots.txt`, and `sitemap.xml`.
- **HTML & Dynamic Route SEO:**
  - Updated `client/index.html` with full title, description, keywords, canonical URL, `theme-color` (light/dark), favicons, Open Graph, Twitter Card (`summary_large_image`), and JSON-LD `WebApplication` schema.
  - Added `client/src/components/RouteSeo.tsx` mounted at the router root in `client/src/App.tsx` to update `document.title`, meta description, canonical URL, OG/Twitter tags, and `robots` (`index, follow` on public routes; `noindex, nofollow` on authenticated/admin routes).
- **Verification:**
  - Added `client/tests/seo.spec.ts` verifying dynamic titles/meta and 200 responses for all 10 static SEO/icon assets.
  - Passed `client:lint --max-warnings 0`, `client:test:lint`, `client:test:typecheck`, `client:test:unit`, `client:build`, Playwright `seo.spec.ts`, and `node scripts/verify-baseline-inventory.mjs`.
