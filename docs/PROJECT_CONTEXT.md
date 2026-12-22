# Sombreros Operations Hub — Project Context

## Business Profile
- **Name:** Sombreros, Mexican Products & Kitchen
- **Address:** 1151 homer street, Vancouver, BC V6B 2Y1
- **Phone:** (604) 879-3089
- **Hours:**
  - Sun–Thu: 12:00 PM – 8:00 PM
  - Fri: 11:30 AM – 8:00 PM
  - Sat: 11:00 AM – 8:00 PM
- **Social:** Facebook (`SombrerosVan`) | Instagram (`@sombrerosvan`)

## Brand Identity
- **Primary Color:** Coral Red (`#FF5A5F`)
- **Secondary Color:** Deep Navy (`#0B1B32`)
- **Accents:** Neon Teal, Electric Yellow, Lime Green
- **Tagline:** "Bringing Mexico to you!"

## Menu & Retail Reference
- **Meals:** Verde Enchiladas ($18.99), Chilaquiles ($18.99), Tamales ($7.99; +$1.99 side), 4x Tacos ($18.99), 2x Tacos ($9.99; +$1.99 side)
- **Retail Salsas:** Verde Cruda ($8.99), Sombreros Roja Picosa ($8.99), Salsa Roja ($8.99), Sombreros Verde Classica ($8.99)

## Repository Architecture (GitHub Front-End)
- **Owner Account:** `sombrerosvan@gmail.com`
- **Files in this folder (safe to commit to GitHub):**
  - `index.html` — Main HTML shell, views, modals, and cache-busting `?v=` links
  - `styles.css` — Theme variables, light/dark modes, responsive layout
  - `manifest.json` — PWA manifest (`start_url: "./"`)
  - `js_core.js` — Auth, device pairing (`setupKey` + 12-hr `sessionToken`), `fetch()` POST interceptor, state & checklists
  - `js_ops.js` — Roster/PINs, Auphan POS sync, cloud sync, notifications, cash-out operations
  - `js_modules.js` — Expiration control, audit vault/WAL, catering quotes, batch cash-out, store stock count
- **Private Backend (kept separately in `C:\Projects\sombreros-private-backend` — NEVER commit to GitHub):**
  - Google Sheets + Google Apps Script Web App (`/exec`) under `sombrerosvan@gmail.com`

## Guardrails for Antigravity / AI Agents
1. Never commit Apps Script `Code.js`, real staff PINs, setup keys, or API keys to GitHub.
2. Whenever editing CSS or JS, bump the `?v=` query strings in `index.html` consistently across `manifest.json`, `styles.css`, `js_core.js`, `js_ops.js`, and `js_modules.js`.
3. Verify DOM IDs and global function names across `index.html` and all three `js_*.js` files before saving.
4. Before making major edits to `index.html`, save a timestamped backup snapshot into the gitignored `backups/` folder so previous versions are always locally recoverable between GitHub Desktop commits.
