# bwabarrie.ca: Barrie Workflow Automation website

The public site for Barrie Workflow Automation (BWA), a Barrie, Ontario web business.

## How it runs
- **Live at https://bwabarrie.ca**, hosted on **Cloudflare Pages** (project `bwa-website`, also at bwa-website.pages.dev). HTTPS is forced by Cloudflare.
- The domain is registered at GoDaddy, with DNS on Cloudflare. www.bwabarrie.ca redirects to bwabarrie.ca.
- Plain HTML, CSS and JavaScript. There's no build step.
- **Deploy:** a push to `main` goes live on bwabarrie.ca. A push to any other branch gets a preview link at `<branch>.bwa-website.pages.dev`. The automatic checks run on every push (see Checks below). Undo is a rollback in Cloudflare Pages.
- `_headers` sets the security headers and keeps `/demo/` and `/checks/` out of search results.

## Files
- `index.html`: home page (services, AI-ready, pricing, how it works, what we build, contact)
- `prices.html`: price guide (BWA plans + typical Barrie prices)
- `faq.html`: FAQ (its JSON-LD schema must match the visible answers)
- `privacy.html`, `terms.html`
- `styles.css`, `script.js`
- `sitemap.xml`, `robots.txt`, `llms.txt`
- `james-walsh.vcf`: contact card behind the QR code
- `assets/`: logo, favicons, social image
- `assets/fonts/`: Inter and Fraunces, stored on the site (no Google Fonts request). Both are free under the SIL Open Font License; the licence files sit beside them.

## Contact form
`script.js` posts to **Web3Forms** (free plan, 250 submissions a month) with the access key for the BWA contact form. The key is meant to be public. If a send fails, the button shows the email and phone instead.

## Prices (Nov 2026)
Website $500 setup + $100/mo. Website + Booking or Ordering $750 setup + $150/mo. Month to month, no HST charged (not registered). If prices change, update `index.html` (pricing section, price builder labels, form options, JSON-LD), `script.js` (the price builder's `PLANS`, `LOGO` and `HOURLY`), `prices.html`, `faq.html`, `llms.txt` and `checks/prices.json` together. The checks fail if any of them disagree.

## Look and demos (premium refresh, Dec 2026)
- Serif headlines (Fraunces), Inter for body text, gold as an accent only. The refresh styles are the last block of `styles.css`.
- The phone in the hero is drawn in HTML and CSS (no image). It shows **Tall Pine Bakehouse**, a made-up shop, always labelled "Demo".
- Showroom ("Miss a call. Keep the job."): the missed-call text on the BWA line is real; the reply bubble is labelled as an example.
- "How AI finds a business" is an illustrated example. Its words are in the page; `script.js` only animates them.
- Rules: no made-up stats, reviews or case studies, and no real business names without written permission.

## Demo shops (`/demo/`)
Everything in `demo/` is generated. Don't edit it by hand: it's built by the starter kit in the private BWA folder
(`starter-kit/`), from the four `tall-pine-*.json` files. To change a demo, edit its JSON file (or the kit) and run:

    python3 starter-kit/build.py --demos bwa-website/demo

The demo businesses are made up and labelled "Demo" on every page. They carry `noindex` (meta tag and `_headers`),
stay out of `sitemap.xml`, and `llms.txt` says they aren't real. The before/after slider on the home page is drawn in
HTML and CSS (`.ba` in `styles.css`, the slider code at the end of `script.js`).

## Checks (`checks/`, Dec 2026)
Automatic checks run by GitHub Actions (`.github/workflows/checks.yml`) on every push, every night and once a week.
Everything in this repo is public and is served by the site, so nothing private goes in `checks/`.

- **Quick tier**, plain Node, nothing to install:

      node checks/live.mjs --dir                        # the files in this folder
      node checks/live.mjs --url https://bwabarrie.ca   # the live site

  Pages load, links, prices against `checks/prices.json`, FAQ structured data, demo pages kept out of Google,
  redirects and headers, phone and email, banned lines (`checks/banned.txt`), no statistics or testimonials,
  the guarantee wording, sitemap addresses, and no stray files or keys. `--banned-file <path>` adds a list kept outside this repo.
- **Browser tier** (`checks/browser.spec.mjs`, Playwright): console errors, sideways scroll on a phone, the price builder's
  totals, the contact form (the send is faked, nothing reaches Web3Forms), the demo shop's ordering and the owner's screen.
- **Speed** (`checks/speed.mjs`, Lighthouse): weekly floor for the home page on a phone.

A change is ready to go live only when its branch's run is green.

GitHub switches off the nightly schedule after 60 days with no pushes to this repo, without saying so. If the
Actions tab shows no run in the last two days, re-enable the workflow there.
