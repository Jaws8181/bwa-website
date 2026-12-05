# bwabarrie.ca: Barrie Workflow Automation website

The public site for Barrie Workflow Automation (BWA), a Barrie, Ontario web business.

## How it runs
- **Live at https://bwabarrie.ca**, hosted on **Cloudflare Pages** (project `bwa-website`, also at bwa-website.pages.dev). HTTPS is forced by Cloudflare.
- Domains are registered at GoDaddy, with DNS on Cloudflare. barriewebautomation.com is the old domain and should redirect to bwabarrie.ca.
- Plain HTML, CSS and JavaScript. There's no build step.
- **Deploy:** commit and push to `main` in GitHub Desktop. After a push, check that bwabarrie.ca shows the change.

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
`script.js` posts to **Web3Forms** (free plan, 250 submissions a month) with the access key for the "Barrie Web Automation" form. The key is meant to be public. If a send fails, the button shows the email and phone instead.

## Prices (Nov 2026)
Website $500 setup + $100/mo. Website + Booking or Ordering $750 setup + $150/mo. Month to month, no HST charged (not registered). If prices change, update `index.html` (pricing section, price builder labels, form options, JSON-LD), `script.js` (the price builder's `PLANS`, `LOGO` and `HOURLY`), `prices.html`, `faq.html` and `llms.txt` together.

`netlify.toml` is left over from an earlier host and isn't used.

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
