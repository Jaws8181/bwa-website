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

/* ---- check 23: the free review page, the way an owner uses it on a phone ---- */
test.describe('review page demo', () => {
    test.use({ viewport: SIZES.phone, permissions: ['clipboard-read', 'clipboard-write'] });
    test('both buttons carry the note, Copy works, nothing is stored or fetched', async ({ page, baseURL }) => {
        const home = new URL(baseURL).origin;
        const elsewhere = [];
        page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== home && !NOISE.test(r.url())) elsewhere.push(r.url()); });
        await page.goto('/demo/review');
        await expect(page.locator('body')).toHaveAttribute('data-demo', '1');
        await expect(page.locator('.demobar')).toContainText('Demo');

        const note = await page.locator('#noteText').textContent();
        expect(note).toContain('Tall Pine Bakehouse');
        expect(note).toContain('an honest Google review');
        expect(note).toContain("Reply STOP and I won't ask again.");
        expect(note).not.toMatch(/\bstars?\b|discount|gift|\bfree\b|\bmention\b/i);
        // the made-up link follows the page, so on a preview address it never points at a page that isn't there
        const link = (note.match(/https?:\/\/\S+/g) || []);
        expect(link).toEqual([home + '/demo/review-link']);

        const sms = await page.locator('#askText').getAttribute('href');
        expect(sms.startsWith('sms:?&body=')).toBe(true);
        expect(decodeURIComponent(sms.slice('sms:?&body='.length))).toBe(note);
        const mail = await page.locator('#askEmail').getAttribute('href');
        const parts = /^mailto:\?subject=([^&]*)&body=([^&]*)$/.exec(mail);
        expect(parts, 'the email button has no address filled in').not.toBeNull();
        expect(decodeURIComponent(parts[1])).toBe(await page.locator('#emailSubject').textContent());
        expect(decodeURIComponent(parts[2]).replace(/\r\n/g, '\n')).toBe(await page.locator('#emailText').textContent());

        await page.locator('#copyNote').click();
        await expect(page.locator('#copied')).toContainText('Copied');
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(note);

        await expect(page.locator('form, input, select, textarea')).toHaveCount(0);       // no "how did we do?" gate
        expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
        expect(elsewhere, 'the page asked another site for something').toEqual([]);

        await page.goto(new URL(link[0]).pathname);                                         // where the customer would land
        await expect(page.locator('h1')).toContainText('where your customer would land');
        await expect(page.locator('.demobar')).toContainText('Demo');
        await page.locator('a', { hasText: 'Back to the review page' }).click();
        await expect(page).toHaveURL(/\/demo\/review(\.html)?$/);
    });
});

