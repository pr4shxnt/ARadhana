---
quick_task: 20261211-seo-favicons-titles
title: Add full favicon suite, PWA manifest, SEO/OG metadata, and dynamic per-route page titles
date: 2026-12-11
status: executing
---

# Quick Plan: SEO, Favicons, and Dynamic Page Titles

1. Generate crisp multi-size favicons (`favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`) and `1200x630` `og-image.png` from `client/public/logo_icon.png` and `client/public/full_logo.png`.
2. Add `client/public/site.webmanifest`, `client/public/robots.txt`, and `client/public/sitemap.xml`.
3. Replace default Vite `<title>client</title>` and missing `/favicon.svg` in `client/index.html` with complete favicon, PWA, Open Graph, Twitter Card, canonical, and JSON-LD `WebApplication` metadata.
4. Add `client/src/components/RouteSeo.tsx` and wire it at the router root in `client/src/App.tsx` so every route updates `document.title`, meta description, canonical URL, OG tags, and `robots` (`index, follow` for public pages; `noindex, nofollow` for authenticated/admin views).
5. Add Playwright verification (`client/tests/seo.spec.ts`), run lint/typecheck/unit/build/inventory checks, commit, and verify.
