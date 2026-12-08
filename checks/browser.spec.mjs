// Browser checks for bwabarrie.ca: opens the site the way a customer would, on a phone and a desktop.
// Run:  cd checks && npm ci && npx playwright install chromium && npx playwright test
// The address comes from target.mjs (CHECK_URL overrides it).
//
// Nothing here ever sends the contact form for real. Two separate guards (see beforeEach):
// the page's own fetch is replaced for Web3Forms addresses, and any request that still
// left the page for Web3Forms would be answered here, not by Web3Forms.

import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRICES = JSON.parse(fs.readFileSync(path.join(ROOT, 'checks/prices.json'), 'utf8'));
const money = (n) => '$' + n.toLocaleString('en-CA');

// every page of the site, from the files in this copy
const PAGES = fs.readdirSync(ROOT, { recursive: true })
    .map((f) => String(f).split(path.sep).join('/'))
    .filter((f) => f.endsWith('.html') && !/^(checks|node_modules|\.git|\.github)\//.test(f) && !/^google[0-9a-f]+\.html$/.test(f))
    .map((f) => f === 'index.html' ? '/' : f.endsWith('/index.html') ? '/' + f.slice(0, -'index.html'.length) : '/' + f.slice(0, -'.html'.length))
    .sort();

const SIZES = { phone: { width: 375, height: 812 }, desktop: { width: 1280, height: 800 } };
const NOISE = /\/cdn-cgi\/|cloudflareinsights\.com/;      // Cloudflare's own beacons, not the site

let escaped;       // Web3Forms requests that got past the page (must stay empty)
test.beforeEach(async ({ context }) => {
    escaped = [];
    await context.addInitScript(() => {
        const real = window.fetch.bind(window);
        window.__sent = [];
        window.fetch = (input, init) => {
            const url = typeof input === 'string' ? input : (input && input.url) || String(input);
            if (/web3forms/i.test(url)) {
                window.__sent.push({ url, body: init && typeof init.body === 'string' ? init.body : '' });
                return Promise.resolve(new Response(JSON.stringify({ success: true, message: 'Faked by the site checks. Nothing was sent.' }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
            }
            return real(input, init);
        };
    });
    await context.route(/web3forms\.com/i, (route) => {
        escaped.push(route.request().method() + ' ' + route.request().url());
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'Faked by the site checks. Nothing was sent.' }) });
    });
});
test.afterEach(() => {
    expect(escaped, 'a request to Web3Forms left the page; the checks must never send the real form').toEqual([]);
});

/* ---- checks 12 and 13: every page, both sizes ---- */
for (const [size, viewport] of Object.entries(SIZES)) {
    test.describe(size, () => {
        test.use({ viewport });
        for (const p of PAGES) {
            test(`${p} loads with no errors and no sideways scroll`, async ({ page }) => {
                const problems = [];
                page.on('console', (m) => { if (m.type() === 'error' && !NOISE.test(m.location().url || '')) problems.push('console error: ' + m.text()); });
                page.on('pageerror', (e) => problems.push('script error: ' + e.message));
                page.on('requestfailed', (r) => { if (!NOISE.test(r.url())) problems.push('request failed: ' + r.url() + ' (' + (r.failure() ? r.failure().errorText : '') + ')'); });
                page.on('response', (r) => { if (r.status() >= 400 && !NOISE.test(r.url())) problems.push(r.status() + ' from ' + r.url()); });
                const res = await page.goto(p, { waitUntil: 'load' });
                expect(res.status(), p + ' status').toBe(200);
                await page.waitForTimeout(500);
                await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
                await page.waitForTimeout(300);
                const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
                expect(problems, p + ' at ' + size + ' width').toEqual([]);
                expect(over, p + ' scrolls sideways by ' + over + ' px at ' + size + ' width').toBeLessThanOrEqual(1);
            });
        }
    });
}

/* ---- check 25: text can be read (contrast, size) and every form field has a name ---- */
// Runs in the page. For each piece of text: its colour over what is really behind it must reach the WCAG AA ratio
// (4.5 to 1, or 3 to 1 for large text), and it must be bigger than 10 px. Skipped: text over a picture or gradient
// (can't be judged this way) and switched-off controls (exempt). Fade-ins are judged at their finished colour.
// Not covered: text drawn by CSS (::before / ::after) and placeholder text. Run WAVE on a page when those change.
function readability() {
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const background = (el) => {
        const layers = [];
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
            const cs = getComputedStyle(n);
            if (cs.backgroundImage !== 'none') return null;
            const c = parse(cs.backgroundColor);
            if (c && c.a > 0) { layers.push(c); if (c.a === 1) break; }
        }
        let base = { r: 255, g: 255, b: 255, a: 1 };
        for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base);
        return base;
    };
    const shown = (el) => {
        if (!el.getClientRects().length) return false;
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.visibility === 'hidden' || cs.display === 'none') return false; }
        return true;
    };
    const say = (el) => '<' + el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).join('.') : '') + '> "' + (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '"';
    const found = [];
    for (const el of document.querySelectorAll('body *')) {
        if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH'].includes(el.tagName.toUpperCase())) continue;
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || !shown(el)) continue;
        if (el.closest('[disabled], [aria-disabled="true"]')) continue;
        const cs = getComputedStyle(el), size = parseFloat(cs.fontSize);
        if (size <= 10) found.push('very small text (' + size + ' px): ' + say(el));
        const bg = background(el), fg0 = parse(cs.color);
        if (!bg || !fg0) continue;
        let op = 1;
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) op *= (Number(getComputedStyle(n).opacity) || 1);
        const big = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
        const r = ratio(over({ ...fg0, a: fg0.a * op }, bg), bg);
        if (r < (big ? 3 : 4.5)) found.push('low contrast (' + r.toFixed(2) + ' to 1, needs ' + (big ? '3' : '4.5') + '): ' + say(el));
    }
    for (const el of document.querySelectorAll('input, select, textarea')) {
        if (['hidden', 'submit', 'button', 'reset', 'image'].includes(el.type)) continue;
        const named = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.closest('label') || (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]'));
        if (!named) found.push('form field with no label: <' + el.tagName.toLowerCase() + ' name="' + el.name + '">');
    }
    return [...new Set(found)];
}
async function settle(page) {      // finish fade-ins and slides so colours are the final ones
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    await page.waitForTimeout(400);
}

for (const [size, viewport] of Object.entries(SIZES)) {
    test.describe(size + ' readability', () => {
        test.use({ viewport });
        for (const p of PAGES) {
            test(`${p} has readable text and labelled form fields`, async ({ page }) => {
                await page.goto(p, { waitUntil: 'load' });
                await settle(page);
                expect(await page.evaluate(readability), p + ' at ' + size + ' width').toEqual([]);
            });
        }
        test('the demo shop stays readable with every quick switch on', async ({ page }) => {
            await page.goto('/demo/order');
            await page.evaluate(() => localStorage.setItem('kit-switches-' + document.body.getAttribute('data-site'), JSON.stringify({ closed: true, sold: ['sourdough'], paused: true, booked: false, notice: '' })));
            for (const p of ['/demo/order#switches', '/demo/', '/demo/prices', '/demo/owner']) {
                await page.goto(p, { waitUntil: 'load' });
                await settle(page);
                expect(await page.evaluate(readability), p + ' with the switches on, at ' + size + ' width').toEqual([]);
            }
            await page.goto('/demo/order');
            await expect(page.locator('[data-item="sourdough"]')).toHaveClass(/soldout/);
        });
    });
}

/* ---- check 4: the price builder ---- */
test.describe('price builder', () => {
    test.use({ viewport: SIZES.desktop });
    test('totals are right in every combination', async ({ page }) => {
        test.setTimeout(120000);
        await page.goto('/');
        await page.locator('#builder').scrollIntoViewIfNeeded();
        const set = async (input, on) => { if ((await input.isChecked()) !== on) await page.locator('label.opt', { has: input }).click(); await expect(input).toBeChecked({ checked: on }); };
        let combos = 0;
        for (const plan of PRICES.plans) {
            await set(page.locator(`input[name="bPlan"][value="${plan.key}"]`), true);
            for (const logo of [false, true]) {
                await set(page.locator('#bLogo'), logo);
                for (const custom of [false, true]) {
                    await set(page.locator('#bCustom'), custom);
                    for (let hours = 0; hours <= PRICES.maxHours; hours++) {
                        const start = plan.setup + (logo ? PRICES.logo : 0);
                        const year = start + hours * PRICES.hourly + plan.monthly * 12;
                        const label = `${plan.name}${logo ? ' + logo' : ''}${custom ? ' + custom tool' : ''}, ${hours} h`;
                        await expect(page.locator('#bHr'), label).toHaveText(hours + ' h');
                        await expect(page.locator('#bStart'), label + ': to get started').toHaveText(money(start));
                        await expect(page.locator('#bMonth'), label + ': each month').toHaveText(money(plan.monthly));
                        await expect(page.locator('#bYear'), label + ': first year').toHaveText(money(year));
                        const lines = await page.locator('#bLines').textContent();
                        expect(lines.includes('quoted'), label + ': custom tool line').toBe(custom);
                        if (hours) expect(lines, label + ': extra changes line').toContain(money(hours * PRICES.hourly));
                        combos++;
                        if (hours < PRICES.maxHours) await page.locator('#bHrPlus').click();
                    }
                    await page.locator('#bHrPlus').click();                      // one past the top: must stay at the top
                    await expect(page.locator('#bHr')).toHaveText(PRICES.maxHours + ' h');
                    for (let i = 0; i < PRICES.maxHours; i++) await page.locator('#bHrMinus').click();
                    await expect(page.locator('#bHr')).toHaveText('0 h');
                }
            }
        }
        expect(combos).toBe(PRICES.plans.length * 2 * 2 * (PRICES.maxHours + 1));
    });

});

test.describe('price builder on a phone', () => {
    test.use({ viewport: SIZES.phone });
    test('starts closed and opens from its button', async ({ page }) => {
        await page.goto('/');
        await page.locator('#builderToggle').scrollIntoViewIfNeeded();
        await expect(page.locator('#builderPanel')).toBeHidden();
        await page.locator('#builderToggle').click();
        await expect(page.locator('#builderPanel')).toBeVisible();
        await expect(page.locator('#bStart')).toHaveText(money(PRICES.plans[0].setup));
    });
});

/* ---- check 14: the contact form (the send is faked) ---- */
test.describe('contact form', () => {
    test.use({ viewport: SIZES.desktop });
    test('has its fields, plan menu, spam trap and privacy line, and shows "Message sent"', async ({ page }) => {
        await page.goto('/');
        const form = page.locator('#contactForm');
        await form.scrollIntoViewIfNeeded();
        for (const id of ['name', 'email', 'phone', 'company', 'service', 'message']) await expect(form.locator('#' + id), 'field ' + id).toHaveCount(1);
        await expect(form.locator('input[name="botcheck"]'), 'spam trap').toHaveCount(1);
        await expect(form.locator('input[name="botcheck"]'), 'spam trap must be hidden').toBeHidden();
        await expect(form.locator('.form-note')).toContainText('We only use your details to reply to you');
        const options = await form.locator('#service option').evaluateAll((els) => els.map((o) => o.value).filter(Boolean));
        const want = PRICES.plans.map((p) => `${p.name} (${money(p.setup)} setup + ${money(p.monthly)}/mo)`);
        expect(options, 'plan menu').toEqual([...want, 'Not Sure']);

        await form.locator('#name').fill('Site Check');
        await form.locator('#email').fill('check@example.com');
        await form.locator('#phone').fill('(705) 555-0100');
        await form.locator('#company').fill('Automatic site check (ignore)');
        await form.locator('#service').selectOption(want[0]);
        await form.locator('#message').fill('Automatic check of the contact form. Nothing is sent.');
        await form.locator('#submitBtn').click();
        await expect(page.locator('#successMsg')).toBeVisible();
        await expect(page.locator('#successMsg')).toContainText('Message sent');

        const sent = await page.evaluate(() => window.__sent);
        expect(sent.length, 'the form should try to send exactly once').toBe(1);
        expect(sent[0].url).toContain('api.web3forms.com/submit');
        const body = JSON.parse(sent[0].body);
        expect(body.subject).toBe('New BWA enquiry: Automatic site check (ignore)');
        expect(body.access_key, 'the form needs its Web3Forms key').toBeTruthy();
    });
});

/* ---- check 15: a customer's path through the demo shop ---- */
test.describe('demo shop', () => {
    test.use({ viewport: SIZES.desktop });
    test('Demos button, a pretend order, the owner\'s screen', async ({ page }) => {
        await page.goto('/');
        await page.locator('.nav__links a', { hasText: 'Demos' }).click();
        await expect(page).toHaveURL(/\/demo\/$/);
        await expect(page.locator('body')).toHaveAttribute('data-demo', '1');
        await expect(page.locator('body')).toContainText('Demo');

        await page.goto('/demo/order');
        const item = page.locator('.list--order [data-item]').first();
        const name = await item.getAttribute('data-name');
        const price = +(await item.getAttribute('data-price'));
        await item.locator('.qty__plus').click();
        await item.locator('.qty__plus').click();
        await expect(page.locator('#place')).toBeDisabled();                  // no pickup time yet
        await page.locator('#slots .chip').first().click();
        await expect(page.locator('#basketLine')).toContainText('2 items');
        await page.locator('#place').click();
        await expect(page.locator('#done')).toBeVisible();
        await expect(page.locator('#doneLine')).toContainText('2 × ' + name);
        await expect(page.locator('#doneLine')).toContainText('Total ' + (Number.isInteger(price * 2) ? '$' + price * 2 : '$' + (price * 2).toFixed(2)));
        await expect(page.locator('#done')).toContainText('nothing was ordered or charged');

        await page.locator('#done a', { hasText: 'owner' }).click();
        await expect(page).toHaveURL(/\/demo\/owner/);
        const mine = page.locator('[data-col="new"] .ticket.is-mine');
        await expect(mine).toHaveCount(1);
        await expect(mine).toContainText('2 × ' + name);
        const waiting = +(await page.locator('#statNew').innerText());
        expect(waiting).toBeGreaterThanOrEqual(1);
        await mine.locator('button[data-order]').click();                      // mark it ready
        await expect(page.locator('[data-col="ready"] .ticket.is-mine')).toHaveCount(1);
        await expect(page.locator('#statNew')).toHaveText(String(waiting - 1));
        await page.locator('#resetDemo').click();
        await expect(page.locator('.ticket.is-mine')).toHaveCount(0);
    });

    test('the owner\'s quick switches flip the shop', async ({ page }) => {
        await page.goto('/demo/order');
        const flip = (kind) => page.locator('#switches label', { has: page.locator(`input[data-switch="${kind}"]`) }).click();
        await expect(page.locator('#feature')).toBeVisible();
        await flip('paused');
        await expect(page.locator('#paused')).toBeVisible();
        await expect(page.locator('#feature')).toBeHidden();
        await flip('paused');
        await expect(page.locator('#feature')).toBeVisible();
        await flip('sold');
        await expect(page.locator('[data-item="sourdough"]')).toHaveClass(/soldout/);
        await flip('sold');
        await expect(page.locator('[data-item="sourdough"]')).not.toHaveClass(/soldout/);
        await flip('closed');
        await expect(page.locator('#notice')).toBeVisible();
        await expect(page.locator('#notice')).toContainText('Closed today');
        await flip('closed');
        await expect(page.locator('#notice')).toBeHidden();
    });
});
