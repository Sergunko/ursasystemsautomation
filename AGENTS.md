# Agent notes

## Project
- Static, dependency-free HTML/CSS/JS training site. No build step, no package installs.
- Deployed on Cloudflare from `main`: a push is a release. Free for individual learners; see `LICENSE`.

## Verify before every push
```
node --test tests/lab.test.mjs tests/arch.test.mjs
python -B tests/verify_site.py
python -B tests/runtime_qa.py
```

## Invariants
- Bump `CACHE` in `sw.js` whenever any precached or cached file changes.
- `sw.js` precache lists must point to files that exist.
- Adding or removing a page: keep `sitemap.xml` (currently 18 URLs), `guides/index.html`, `llms.txt`,
  `llms-full.txt`, `changelog/index.html` and the README counts in sync, plus the lists in `tests/`.
- Every canonical page needs a canonical link, OG/Twitter tags, JSON-LD, manifest and apple-touch-icon.
- Do not hand-edit generated files.
- Stay vendor-neutral: no manufacturer, employer or product-brand names in page copy. Use generic terms.
- No affiliate codes or promo content; this repo and site are public.
- Keep calculation and simulation logic in pure functions, separate from DOM code, and unit-tested.
- Do not weaken, skip or delete tests.
- `_headers`: keep the security headers and `no-store` on `sw.js`. The CSP allows inline scripts and
  `static.cloudflareinsights.com`; scripts from any other external origin are blocked.
- Safety content is a training reference only, never a substitute for site procedures.

Report every coding turn with files touched, I/O touched, verification run, unverified areas.
