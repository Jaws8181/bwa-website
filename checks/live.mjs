#!/usr/bin/env node
// Quick checks for bwabarrie.ca. Plain Node (20 or newer), no packages.
//
//   node checks/live.mjs --dir                      check the files in this folder
//   node checks/live.mjs --url https://bwabarrie.ca  check a live address
//   node checks/live.mjs --url auto --wait 600      CI: the branch's address, wait for the deploy
//   --banned-file <path>   extra banned lines kept outside this repo
//   --external             also test outside links in --dir mode
//
// Exit code 0 = every check passed. 1 = at least one failed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { targetUrl } from './target.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://bwabarrie.ca';
const PHONE = '7053002404';
const EMAIL = 'james@bwabarrie.ca';
const UA = 'site-checks/1.0';

/* ---------- arguments ---------- */
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const value = (name) => { const i = argv.indexOf(name); return i > -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
const URL_MODE = flag('--url');
let BASE = URL_MODE ? (value('--url') || 'auto') : null;
if (BASE === 'auto') BASE = targetUrl();
if (BASE) BASE = BASE.replace(/\/+$/, '');
const WAIT = +(value('--wait') || 0);
const BANNED_FILE = value('--banned-file');
const EXTERNAL = URL_MODE || flag('--external');
const IS_LIVE = !!BASE && new URL(BASE).hostname === 'bwabarrie.ca';
if (!URL_MODE && !flag('--dir')) { console.error('Say --dir or --url <address>. See the top of checks/live.mjs.'); process.exit(2); }

/* ---------- results ---------- */
const results = [];
function check(n, title) { const c = { n, title, fails: [], notes: [], skipped: '' }; results.push(c); return c; }

/* ---------- small helpers ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c',
    middot: '\u00b7', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', times: '\u00d7', rarr: '\u2192', larr: '\u2190', copy: '\u00a9',
    check: '\u2713', minus: '\u2212', bull: '\u2022', trade: '\u2122', reg: '\u00ae', eacute: '\u00e9', deg: '\u00b0', frac12: '\u00bd' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') { const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return code === 160 ? ' ' : String.fromCodePoint(code); }
    return Object.prototype.hasOwnProperty.call(ENT, e) ? ENT[e] : m;
});
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const stripTags = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ');
// What a visitor reads: no scripts, styles or tags.
const visible = (html) => squash(decode(stripTags(html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' '))));
const ldBlocks = (html) => [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
const attrValues = (html, names) => [...html.matchAll(new RegExp('\\b(?:' + names.join('|') + ')="([^"]*)"', 'gi'))].map((m) => decode(m[1]));
// Everything on a page that can carry a price: what's read, plus hidden descriptions, menus and structured data.
const priceText = (html) => squash([visible(html), ...attrValues(html, ['content', 'data-plan', 'value', 'alt', 'title', 'aria-label']), ...ldBlocks(html).map(decode)].join(' \u2016 '));
const plain = (s) => decode(stripTags(s)).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, '');
const num = (s) => +String(s).replace(/,/g, '');
const money = (n) => '$' + n.toLocaleString('en-CA');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const isHtml = (f) => f.endsWith('.html');
const isDemo = (f) => f.startsWith('demo/');
const TEXT_EXT = /\.(html|txt|js|mjs|css|vcf|xml|md|json|toml|svg|yml)$/;
const isText = (f) => TEXT_EXT.test(f) || f === '_headers';

// Cloudflare hides email addresses in the page it sends. Put them back so pages can be compared and read.
function cfDecode(hex) { const k = parseInt(hex.slice(0, 2), 16); let s = ''; for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k); return s; }
function uncloak(html) {
    return html
        .replace(/href="\/cdn-cgi\/l\/email-protection#([0-9a-f]+)"/g, (m, h) => 'href="mailto:' + cfDecode(h) + '"')
        .replace(/<(?:span|a)[^>]*class="__cf_email__"[^>]*data-cfemail="([0-9a-f]+)"[^>]*>[\s\S]*?<\/(?:span|a)>/g, (m, h) => cfDecode(h))
        .replace(/<script data-cfasync="false" src="\/cdn-cgi\/scripts\/[^"]+\/email-decode\.min\.js"><\/script>/g, '');
}

// Cloudflare also puts its own block at the top of robots.txt. Our part is what follows it.
const ownRobots = (txt) => { const i = txt.indexOf('# END Cloudflare Managed Content'); return (i > -1 ? txt.slice(txt.indexOf('\n', i) + 1) : txt).trim() + '\n'; };

/* ---------- which files make up the site ---------- */
function repoFiles() {
    try {
        return execFileSync('git', ['-C', ROOT, 'ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch (err) {
        const out = [];
        (function walk(dir) {
            for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
                if (e.name === '.git' || e.name === 'node_modules') continue;
                const rel = dir ? dir + '/' + e.name : e.name;
                if (e.isDirectory()) walk(rel); else out.push(rel);
            }
        })('');
        return out;
    }
}
const TRACKED = repoFiles();
const NOT_SITE = (f) => f.startsWith('checks/') || f.startsWith('.github/') || f === '.gitignore';
const LICENCE = (f) => /(^|\/)OFL-[^/]*\.txt$/.test(f);     // font licences: legal text, not our words
const NOT_SERVED = (f) => f === '_headers' || f === '_redirects' || path.basename(f).startsWith('.');
const SITE_FILES = TRACKED.filter((f) => !NOT_SITE(f) && fs.existsSync(path.join(ROOT, f)));
const SERVED = SITE_FILES.filter((f) => !NOT_SERVED(f));
const urlPath = (f) => {
    if (!isHtml(f)) return '/' + f;
    if (f === 'index.html') return '/';
    if (f.endsWith('/index.html')) return '/' + f.slice(0, -'index.html'.length);
    return '/' + f.slice(0, -'.html'.length);
};
const disk = new Map(SITE_FILES.map((f) => [f, fs.readFileSync(path.join(ROOT, f))]));

/* ---------- fetching ---------- */
async function fetchOnce(url, opts = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), opts.timeout || 20000);
    try {
        const res = await fetch(url, { redirect: opts.redirect || 'manual', headers: { 'user-agent': UA, 'cache-control': 'no-cache' }, signal: ctl.signal });
        const buf = Buffer.from(await res.arrayBuffer());
        return { status: res.status, headers: Object.fromEntries(res.headers.entries()), buf, url: res.url };
    } finally { clearTimeout(timer); }
}
async function get(url, opts = {}) {
    let last;
    for (let i = 0; i < 3; i++) {
        try { const r = await fetchOnce(url, opts); if (r.status < 500) return r; last = new Error('status ' + r.status); }
        catch (err) { last = err; }
        await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
    return { status: 0, headers: {}, buf: Buffer.alloc(0), url, error: String(last && last.message || last) };
}
async function pool(items, size, fn) {
    const out = new Array(items.length); let next = 0;
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
    return out;
}

// pages: file -> { status, headers, buf, text }   (text has Cloudflare's email cloaking undone)
async function loadAll() {
    const pages = new Map();
    if (!URL_MODE) {
        for (const f of SITE_FILES) { const buf = disk.get(f); pages.set(f, { status: 200, headers: {}, buf, text: isText(f) ? buf.toString('utf8') : '' }); }
        return pages;
    }
    const got = await pool(SERVED, 8, (f) => get(BASE + urlPath(f)));
    SERVED.forEach((f, i) => { const r = got[i]; r.text = isText(f) ? (isHtml(f) ? uncloak(r.buf.toString('utf8')) : r.buf.toString('utf8')) : ''; pages.set(f, r); });
    return pages;
}
function differing(pages) {
    const out = [];
    for (const f of SERVED) {
        const p = pages.get(f), want = disk.get(f);
        if (!p || p.status !== 200) { out.push(f); continue; }
        const same = isHtml(f) ? p.text === want.toString('utf8') : f === 'robots.txt' ? ownRobots(p.text) === ownRobots(want.toString('utf8')) : Buffer.compare(p.buf, want) === 0;
        if (!same) out.push(f);
    }
    return out;
}

/* ---------- the checks ---------- */

function checkVersion(pages, waited) {
    const c = check(20, 'The address serves the same files as this copy of the site');
    if (!URL_MODE) { c.skipped = 'only with --url'; return; }
    const diff = differing(pages);
    if (diff.length) c.fails.push(diff.length + ' file(s) differ from this copy' + (waited ? ' after waiting ' + waited + ' s' : '') + ': ' + diff.slice(0, 8).join(', ') + (diff.length > 8 ? ', ...' : '') + '. Either the deploy has not landed, or the site was rolled back.');
}

function checkLoads(pages) {
    const c = check(1, 'Every page and file loads and shows its own words');
    const files = URL_MODE ? SERVED : SITE_FILES;
    const home = pages.get('index.html');
    const title = (t) => { const m = /<title>([\s\S]*?)<\/title>/i.exec(t || ''); return m ? squash(decode(m[1])) : ''; };
    const homeTitle = title(home && home.text);
    const seen = new Map();
    for (const f of files) {
        const p = pages.get(f);
        if (!p || p.status !== 200) { c.fails.push(urlPath(f) + ' answered ' + (p ? (p.status || p.error) : 'nothing') + (p && p.headers.location ? ' (redirects to ' + p.headers.location + ')' : '')); continue; }
        if (!p.buf.length) { c.fails.push(f + ' is empty'); continue; }
        if (!isHtml(f)) {
            if (URL_MODE && /text\/html/.test(p.headers['content-type'] || '')) c.fails.push(urlPath(f) + ' came back as a web page, not the file');
            continue;
        }
        if (/^google[0-9a-f]+\.html$/.test(f)) continue;
        const t = title(p.text);
        if (!t) { c.fails.push(f + ' has no title'); continue; }
        if (f !== 'index.html' && t === homeTitle) c.fails.push(urlPath(f) + ' shows the home page, not its own page');
        if (!isDemo(f)) { if (seen.has(t)) c.fails.push(f + ' and ' + seen.get(t) + ' have the same title'); seen.set(t, f); }
    }
    for (const want of ['index.html', 'prices.html', 'faq.html', 'privacy.html', 'terms.html', 'llms.txt', 'sitemap.xml', 'robots.txt', 'james-walsh.vcf', 'styles.css', 'script.js', 'demo/index.html', 'demo/order.html', 'demo/owner.html', 'demo/review.html', 'demo/review-link.html'])
        if (!pages.has(want)) c.fails.push(want + ' is missing from the site');
    const demos = files.filter((f) => isDemo(f) && isHtml(f)).length;
    if (demos < 24) c.fails.push('only ' + demos + ' demo pages found; there were 24');
}

async function checkLinks(pages) {
    const c = check(2, 'No broken links, images or page anchors');
    const exists = (p) => {
        try { p = decodeURIComponent(p); } catch (err) { return null; }
        if (p.endsWith('/')) return pages.has((p + 'index.html').slice(1)) ? (p + 'index.html').slice(1) : null;
        const rel = p.slice(1);
        if (pages.has(rel)) return rel;
        if (pages.has(rel + '.html')) return rel + '.html';
        if (pages.has(rel + '/index.html')) return rel + '/index.html';
        return null;
    };
    const ids = new Map();
    const idsOf = (f) => { if (!ids.has(f)) ids.set(f, new Set([...pages.get(f).text.matchAll(/\b(?:id|name)="([^"]+)"/g)].map((m) => m[1]))); return ids.get(f); };
    const outside = new Map();
    for (const [f, p] of pages) {
        if (!(isHtml(f) || f.endsWith('.css')) || !p.text) continue;
        const refs = [];
        if (isHtml(f)) {
            for (const m of p.text.matchAll(/\b(?:href|src|poster)="([^"]*)"/g)) refs.push(m[1]);
            for (const m of p.text.matchAll(/\bsrcset="([^"]*)"/g)) for (const part of m[1].split(',')) refs.push(part.trim().split(/\s+/)[0]);
            for (const m of p.text.matchAll(/<meta[^>]*property="og:(?:image|url)"[^>]*content="([^"]*)"/g)) refs.push(m[1]);
        }
        for (const m of p.text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) refs.push(m[1]);
        for (let ref of refs) {
            ref = decode(ref).trim();
            if (!ref || /^(mailto:|tel:|sms:|data:|javascript:|blob:)/i.test(ref)) continue;
            let u; try { u = new URL(ref, SITE + urlPath(f)); } catch (err) { c.fails.push(f + ': unreadable link "' + ref + '"'); continue; }
            if (u.hostname === 'bwabarrie.ca' || u.hostname === 'www.bwabarrie.ca') {
                if (u.pathname.startsWith('/cdn-cgi/')) continue;
                const target = exists(u.pathname);
                if (!target) { c.fails.push(f + ' links to ' + u.pathname + ', which is not on the site'); continue; }
                if (u.hash && u.hash.length > 1 && isHtml(target) && !idsOf(target).has(decodeURIComponent(u.hash.slice(1)))) c.fails.push(f + ' links to ' + u.pathname + u.hash + ', but that page has no "' + u.hash.slice(1) + '" section');
            } else if (/^https?:$/.test(u.protocol)) {
                if (!outside.has(u.href)) outside.set(u.href, f);
            }
        }
    }
    if (!EXTERNAL) { c.notes.push(outside.size + ' outside links not tested (add --external)'); return; }
    const answers = await pool([...outside.keys()], 4, (href) => get(href, { redirect: 'follow', timeout: 15000 }));
    [...outside.entries()].forEach(([href, f], i) => {
        const r = answers[i];
        if (r.status === 404 || r.status === 410) c.fails.push(f + ' links to ' + href + ', which answered ' + r.status);
        else if (r.status === 0) c.notes.push(href + ' did not answer (' + r.error + '); not counted, it may be a passing network problem');
        else if (r.status >= 400) c.notes.push(href + ' answered ' + r.status + ' (may just block robots)');
    });
}

function checkPrices(pages, PRICES) {
    const c = check(3, 'Prices agree everywhere with the price table');
    const plans = PRICES.plans;
    const setups = plans.map((p) => p.setup), monthlies = plans.map((p) => p.monthly);
    const tableLine = plans.map((p) => money(p.setup) + ' + ' + money(p.monthly) + ' (' + p.name + ')').join(' and ');
    const PAIR = /\$\s?([\d,]+)\s*(?:setup|to set up)\s*(?:\+|and|plus|,\s*from|,)?\s*\$\s?([\d,]+)\s*(?:a month|\/\s?mo(?:nth)?\b|per month)/gi;
    const CARD = /Setup\s*\$\s?([\d,]+)\s*\+\s*Monthly\s*\$\s?([\d,]+)\s*\/\s?mo/gi;
    const singles = [
        [/\$\s?([\d,]+(?:\.\d+)?)\s*(?:setup\b|to set up\b)/gi, setups, 'setup'],
        [/\$\s?([\d,]+(?:\.\d+)?)\s*(?:a month|\/\s?mo\b|\/\s?month|per month)/gi, monthlies, 'a month'],
        [/\$\s?([\d,]+(?:\.\d+)?)\s*(?:an hour|\/\s?hour|\/\s?hr\b|per hour)/gi, [PRICES.hourly], 'an hour'],
        [/\blogo\b[^$.]{0,25}\$\s?([\d,]+)/gi, [PRICES.logo], 'for a logo'],
        [/\$\s?([\d,]+),? one time/gi, [PRICES.logo], 'one time (the logo)'],
        [/\$\s?([\d,]+) difference/gi, [plans[1].setup - plans[0].setup], 'difference in setup between the plans']
    ];
    const scan = (label, text, needPairs) => {
        const found = new Set();
        for (const re of [PAIR, CARD]) for (const m of text.matchAll(re)) {
            const s = num(m[1]), mo = num(m[2]);
            const plan = plans.find((p) => p.setup === s && p.monthly === mo);
            if (plan) { found.add(plan.key); continue; }
            const bySetup = plans.find((p) => p.setup === s);
            c.fails.push(label + ' says "' + squash(m[0]) + '"; ' + (bySetup ? 'the price table says ' + money(bySetup.monthly) + ' a month for ' + bySetup.name : 'the price table has ' + tableLine));
        }
        for (const [re, allowed, what] of singles) for (const m of text.matchAll(re)) {
            if (!allowed.includes(num(m[1]))) c.fails.push(label + ' says "' + squash(m[0]) + '"; the price table says ' + allowed.map(money).join(' or ') + ' ' + what);
        }
        if (needPairs) for (const p of plans) if (!found.has(p.key)) c.fails.push(label + ' does not show ' + p.name + ' at ' + money(p.setup) + ' setup + ' + money(p.monthly) + ' a month');
    };
    const text = (f) => (pages.get(f) && pages.get(f).text) || '';
    const home = text('index.html'), faq = text('faq.html'), prices = text('prices.html');

    scan('index.html', priceText(home), true);
    scan('index.html (plan menu in the contact form)', attrValues((/<select[^>]*id="service"[\s\S]*?<\/select>/.exec(home) || [''])[0], ['value']).join(' \u2016 '), true);
    scan('index.html (plan buttons)', attrValues(home, ['data-plan']).join(' \u2016 '), true);
    scan('index.html (structured data)', ldBlocks(home).map(decode).join(' \u2016 '), true);
    scan('prices.html', priceText(prices), true);
    scan('faq.html', visible(faq), true);
    scan('faq.html (structured data)', ldBlocks(faq).map(decode).join(' \u2016 '), true);
    scan('llms.txt', text('llms.txt'), true);
    scan('terms.html', priceText(text('terms.html')), false);
    scan('privacy.html', priceText(text('privacy.html')), false);
    if (pages.has('README.md')) scan('README.md', text('README.md'), false);

    // the "BWA" row of the comparison table
    const us = visible((/<tr class="us">[\s\S]*?<\/tr>/.exec(prices) || [''])[0]);
    const wantSetups = setups.map(money).join(' or '), wantMonths = monthlies.map(money).join(' or ');
    if (!us.includes(wantSetups) || !us.includes(wantMonths)) c.fails.push('prices.html: the BWA row of the comparison table should say ' + wantSetups + ' and ' + wantMonths + '; it says "' + us + '"');

    // structured data: the offer catalogue's numbers
    for (const block of ldBlocks(home)) {
        let data; try { data = JSON.parse(block); } catch (err) { continue; }
        const offers = (data.hasOfferCatalog && data.hasOfferCatalog.itemListElement) || [];
        for (const p of plans) {
            const o = offers.find((x) => x.name === p.name);
            if (!offers.length) break;
            if (!o) { c.fails.push('index.html (structured data) has no offer named ' + p.name); continue; }
            const spec = (name) => { const s = (o.priceSpecification || []).find((x) => x.name === name); return s ? num(s.price) : NaN; };
            if (spec('Setup') !== p.setup) c.fails.push('index.html (structured data): ' + p.name + ' setup is ' + spec('Setup') + '; the price table says ' + p.setup);
            if (spec('Monthly') !== p.monthly) c.fails.push('index.html (structured data): ' + p.name + ' monthly is ' + spec('Monthly') + '; the price table says ' + p.monthly);
        }
    }

    // the price builder's own numbers
    const js = text('script.js');
    for (const p of plans) {
        const m = new RegExp('\\b' + p.key + ':\\s*\\{[^}]*?setup:\\s*(\\d+),\\s*monthly:\\s*(\\d+)[^}]*\\}').exec(js);
        if (!m) { c.fails.push('script.js: cannot find the price builder\'s numbers for ' + p.name); continue; }
        if (+m[1] !== p.setup || +m[2] !== p.monthly) c.fails.push('script.js: the price builder has ' + p.name + ' at ' + money(+m[1]) + ' + ' + money(+m[2]) + '; the price table says ' + money(p.setup) + ' + ' + money(p.monthly));
        scan('script.js (' + p.name + ' menu text)', m[0], false);
    }
    for (const [name, want] of [['LOGO', PRICES.logo], ['HOURLY', PRICES.hourly], ['MAX_HOURS', PRICES.maxHours]]) {
        const m = new RegExp('\\b' + name + '\\s*=\\s*(\\d+)').exec(js);
        if (!m) c.fails.push('script.js: cannot find ' + name);
        else if (+m[1] !== want) c.fails.push('script.js: ' + name + ' is ' + m[1] + '; the price table says ' + want);
    }
    // what the builder shows before anyone touches it
    const first = plans[0];
    for (const [id, want] of [['bStart', first.setup], ['bMonth', first.monthly], ['bYear', first.setup + first.monthly * 12]]) {
        const m = new RegExp('id="' + id + '"[^>]*>\\s*\\$([\\d,]+)').exec(home);
        if (!m) c.fails.push('index.html: cannot find the price builder\'s "' + id + '" figure');
        else if (num(m[1]) !== want) c.fails.push('index.html: the price builder starts at ' + money(num(m[1])) + ' for "' + id + '"; it should be ' + money(want));
    }
}

function checkFaq(pages) {
    const c = check(5, 'FAQ structured data matches the visible answers; all structured data parses');
    for (const [f, p] of pages) {
        if (!isHtml(f)) continue;
        ldBlocks(p.text).forEach((b, i) => { try { JSON.parse(b); } catch (err) { c.fails.push(f + ': structured data block ' + (i + 1) + ' does not parse (' + err.message + ')'); } });
    }
    const faq = pages.get('faq.html'); if (!faq) return;
    let schema = null;
    for (const b of ldBlocks(faq.text)) { try { const d = JSON.parse(b); if (d['@type'] === 'FAQPage') schema = d; } catch (err) { /* reported above */ } }
    if (!schema) { c.fails.push('faq.html has no FAQPage structured data'); return; }
    const shown = [...faq.text.matchAll(/<button class="faq-q">([\s\S]*?)<svg[\s\S]*?<\/button>\s*<div class="faq-a">([\s\S]*?)<\/div>\s*<\/div>/g)].map((m) => ({ q: m[1], a: m[2] }));
    const items = (faq.text.match(/class="faq-item"/g) || []).length;
    if (shown.length !== items) { c.fails.push('faq.html: found ' + items + ' questions on the page but could read only ' + shown.length + '; the check needs updating for the new markup'); return; }
    const hidden = schema.mainEntity || [];
    if (hidden.length !== shown.length) c.fails.push('faq.html shows ' + shown.length + ' questions; its structured data has ' + hidden.length);
    const byQ = new Map(hidden.map((h) => [plain(h.name), h]));
    if (byQ.size !== hidden.length) c.fails.push('faq.html: the structured data has the same question twice');
    for (const s of shown) {
        const h = byQ.get(plain(s.q));
        if (!h) { c.fails.push('faq.html: "' + squash(decode(stripTags(s.q))) + '" is on the page but not in the structured data'); continue; }
        if (plain(h.acceptedAnswer.text) !== plain(s.a)) c.fails.push('faq.html: the answer to "' + squash(decode(stripTags(s.q))) + '" differs between the page and its structured data');
        byQ.delete(plain(s.q));
    }
    for (const h of byQ.values()) c.fails.push('faq.html: "' + h.name + '" is in the structured data but not on the page');
}

function checkDemos(pages) {
    const c = check(6, 'Demo pages are labelled, kept out of Google and out of the sitemap');
    for (const [f, p] of pages) {
        if (!isHtml(f)) continue;
        const metaNo = /<meta[^>]*name="robots"[^>]*content="[^"]*noindex/i.test(p.text);
        const headNo = /noindex/i.test(p.headers['x-robots-tag'] || '');
        if (isDemo(f)) {
            if (!metaNo) c.fails.push(f + ' has no "noindex" tag');
            if (URL_MODE && !headNo) c.fails.push(urlPath(f) + ' is not sending the keep-out-of-Google header');
            if (!/data-demo="1"/.test(p.text)) c.fails.push(f + ' is not marked as a demo page');
            if (!/\bDemo\b/.test(visible(p.text))) c.fails.push(f + ' does not say "Demo" anywhere a visitor can read');
        } else if (!/^google[0-9a-f]+\.html$/.test(f)) {
            if (metaNo) c.fails.push(f + ' has a "noindex" tag; real pages must stay in Google');
            if (IS_LIVE && headNo) c.fails.push(urlPath(f) + ' is sending the keep-out-of-Google header; real pages must stay in Google');
        }
    }
    const sm = pages.get('sitemap.xml');
    if (sm && /\/demo\b/.test(sm.text)) c.fails.push('sitemap.xml lists a demo page');
    const headers = disk.has('_headers') ? disk.get('_headers').toString('utf8') : '';
    for (const dir of ['/demo/*', '/checks/*']) if (!new RegExp(dir.replace(/[/*]/g, '\\$&') + '\\s*\\n\\s+X-Robots-Tag:\\s*noindex').test(headers)) c.fails.push('_headers has no keep-out-of-Google rule for ' + dir);
}

// The free "ask for a Google review" page. Its note is fixed on purpose: Google bars asking for stars,
// rewards or particular words, and asking only happy customers; the anti-spam law wants the sender
// named and a free way to stop. The page itself must store nothing and load nothing.
const REVIEW_STEER = /\bstars?\b|[★⭐]|\bdiscounts?\b|\bgifts?\b|\bfree\b|\bcoupons?\b|\d\s?%|\bpercent\b|\bprizes?\b|\bdraws?\b|\bcontests?\b|\brewards?\b|\bwin\b|\bentered\b|\bpositive\b|\b(?:good|great|nice|glowing)\s+review|\bmention\b|\btell (?:them|people|everyone)\b|\bsay (?:that|how)\b|\bif you (?:were|are) happy\b|\bhappy with\b/i;
function checkReviewPage(pages) {
    const c = check(22, 'The review-request demo: both buttons carry the exact note, the note stays clean, the page stores and loads nothing');
    const f = 'demo/review.html', p = pages.get(f);
    if (!p || !p.text) { c.fails.push(f + ' is missing'); return; }
    const html = p.text;
    const inner = (id) => { const m = new RegExp('<[a-z]+[^>]*\\bid="' + id + '"[^>]*>([\\s\\S]*?)</(?:p|pre)>').exec(html); return m ? decode(m[1]) : null; };
    const href = (id) => { const m = new RegExp('<a[^>]*\\bid="' + id + '"[^>]*\\bhref="([^"]*)"').exec(html); return m ? decode(m[1]) : null; };
    const note = inner('noteText'), email = inner('emailText'), subject = inner('emailSubject'), sms = href('askText'), mail = href('askEmail');
    if ([note, email, subject, sms, mail].some((x) => x === null)) { c.fails.push(f + ' has lost its note, its email version or one of its two buttons'); return; }
    const un = (s) => { try { return decodeURIComponent(s); } catch (err) { return null; } };
    const smsBody = /^sms:\?&body=([^&]*)$/.exec(sms);
    if (!smsBody) c.fails.push(f + ': the "Ask by text" button is not a plain text-message link with one note in it');
    else if (un(smsBody[1]) !== note) c.fails.push(f + ': the "Ask by text" button does not carry the note shown on the page, word for word');
    const mailParts = /^mailto:\?subject=([^&]*)&body=([^&]*)$/.exec(mail);
    if (!mailParts) c.fails.push(f + ': the "Ask by email" button is not a plain email link with no address filled in');
    else {
        if (un(mailParts[1]) !== subject) c.fails.push(f + ': the "Ask by email" button does not carry the subject shown on the page');
        if ((un(mailParts[2]) || '').replace(/\r\n/g, '\n') !== email) c.fails.push(f + ': the "Ask by email" button does not carry the email shown on the page, word for word');
    }
    const shop = (/<p class="eyebrow">([^<]*)<\/p>/.exec(html) || [])[1];
    const demoLink = SITE + '/demo/review-link';
    for (const [what, text, stop] of [['text', note, "Reply STOP and I won't ask again."], ['email', email, "If you'd rather not get emails like this, just reply and say so."]]) {
        if (!shop || !text.includes(decode(shop))) c.fails.push(f + ': the ' + what + ' note does not name the business');
        if (!text.includes(stop)) c.fails.push(f + ': the ' + what + ' note has lost its "how to stop" line');
        if (!/\bhonest Google review\b/.test(text)) c.fails.push(f + ': the ' + what + ' note must ask for an honest Google review');
        const steer = REVIEW_STEER.exec(text);
        if (steer) c.fails.push(f + ': the ' + what + ' note says "' + steer[0] + '"; it must not mention stars, rewards or what to write');
        const links = text.match(/(?:https?:\/\/|www\.)\S+/gi) || [];
        if (links.length !== 1 || links[0] !== demoLink) c.fails.push(f + ': the ' + what + ' note must carry one link, the demo link ' + demoLink);
        if (what === 'text' && /[^\x20-\x7e]/.test(text)) c.fails.push(f + ': the text note has a character that is not on a plain keyboard');
    }
    if (!pages.has('demo/review-link.html')) c.fails.push('the note links to /demo/review-link, which is not on the site');
    // no "how did we do?" gate, nothing to fill in
    if (/<(?:form|input|select|textarea)\b/i.test(html)) c.fails.push(f + ' has a form or a field; it must only open the owner\'s own messages');
    if (/how did we do|rate (?:us|your)|were you happy|thumbs/i.test(visible(html))) c.fails.push(f + ' reads like a "how did we do?" screen; everyone gets the same ask');
    // one file: nothing loaded from anywhere, nothing kept
    for (const g of [f, 'demo/review-link.html']) {
        const t = pages.has(g) ? pages.get(g).text : '';
        if (/<(?:link\b[^>]*rel="(?:stylesheet|preload|preconnect|dns-prefetch)|script\b[^>]*\bsrc=|img\b|iframe\b|video\b|audio\b|object\b|embed\b)/i.test(t) || /@import|url\(/i.test(t)) c.fails.push(g + ' loads another file; the review page must be one file with nothing fetched');
        if (/localStorage|sessionStorage|document\.cookie|indexedDB|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|new Image/.test(t)) c.fails.push(g + ' has code that could keep or send something; the review page stores and sends nothing');
        for (const m of t.matchAll(/<a[^>]*\bhref="([^"]*)"/g)) {
            const h = decode(m[1]);
            if (/^(?:sms:|mailto:)/.test(h)) { if (g !== f) c.fails.push(g + ' has a message link'); continue; }
            let u; try { u = new URL(h, SITE + urlPath(g)); } catch (err) { continue; }
            if (u.hostname !== 'bwabarrie.ca') c.fails.push(g + ' links to ' + u.hostname + '; a demo page links only within bwabarrie.ca');
        }
    }
    const seen = visible(html);
    for (const line of ['Ask everyone, not just the happy ones.', 'Never offer anything for a review.', 'Never ask for 5 stars.', 'bought from you in the last 2 years', 'This page stores nothing.'])
        if (!seen.includes(line)) c.fails.push(f + ' no longer tells the owner: "' + line + '"');
}

async function checkRedirects(pages) {
    const c = check(7, 'www and http send visitors to https://bwabarrie.ca; security headers are sent');
    if (!URL_MODE) {
        const headers = disk.has('_headers') ? disk.get('_headers').toString('utf8') : '';
        for (const h of ['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy']) if (!new RegExp('^\\s+' + h + ':', 'mi').test(headers)) c.fails.push('_headers does not set ' + h);
        return;
    }
    const home = pages.get('index.html');
    for (const h of ['x-frame-options', 'x-content-type-options', 'referrer-policy', 'permissions-policy']) if (home && !home.headers[h]) c.fails.push('the home page is not sending the ' + h + ' header');
    const probe = await get(BASE + '/checks/prices.json');
    if (probe.status === 200 && !/text\/html/.test(probe.headers['content-type'] || '') && !/noindex/i.test(probe.headers['x-robots-tag'] || '')) c.fails.push('/checks/ files are not sending the keep-out-of-Google header');
    if (!IS_LIVE) { c.notes.push('www and http redirects only tested on bwabarrie.ca'); return; }
    for (const from of ['http://bwabarrie.ca/', 'https://www.bwabarrie.ca/', 'http://www.bwabarrie.ca/']) {
        let url = from, hops = 0, r;
        while (hops++ < 4) { r = await get(url); if (r.status >= 300 && r.status < 400 && r.headers.location) url = new URL(r.headers.location, url).href; else break; }
        if (url !== SITE + '/' || r.status !== 200) c.fails.push(from + ' ends at ' + url + ' (' + r.status + '), not ' + SITE + '/');
    }
}

function checkContacts(pages) {
    const c = check(8, 'Every phone number is (705) 300-2404 and every email is ' + EMAIL);
    for (const [f, p] of pages) {
        if (!p.text || !/\.(html|txt|vcf|md|js|xml)$/.test(f)) continue;
        const placeholders = [...p.text.matchAll(/\bplaceholder="([^"]*)"/g)].map((m) => m[1]).join(' ');
        const text = p.text.replace(/\bplaceholder="[^"]*"/g, '');
        const phones = [];
        for (const m of text.matchAll(/(?<![\d.])\(?(\d{3})\)?[\s.-](\d{3})[\s.-](\d{4})(?!\d)/g)) phones.push([m[1] + m[2] + m[3], m[0], m.index]);
        for (const m of text.matchAll(/(?:tel:|sms:|"telephone":\s*"|TEL[^:\n]*:)\s*\+?1?[\s.-]?\(?(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})/g)) phones.push([m[1] + m[2] + m[3], m[0], m.index]);
        for (const [digits, shown, index] of phones) if (digits !== PHONE) c.fails.push(f + ':' + lineOf(text, index) + ' shows the phone number "' + squash(shown) + '"');
        for (const m of placeholders.matchAll(/\(?(\d{3})\)?[\s.-](\d{3})[\s.-](\d{4})/g)) if (m[2] !== '555') c.fails.push(f + ': the sample phone number "' + m[0] + '" could be a real number; use a 555 one');
        for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g)) {
            if (/\.(png|jpg|svg|webp|woff2?)$/i.test(m[0])) continue;
            if (m[0].toLowerCase() !== EMAIL) c.fails.push(f + ':' + lineOf(text, m.index) + ' shows the email address "' + m[0] + '"');
        }
    }
    const vcf = pages.get('james-walsh.vcf');
    if (vcf && !vcf.text.replace(/\D/g, '').includes(PHONE)) c.fails.push('james-walsh.vcf does not carry the BWA phone number');
    for (const f of ['index.html', 'llms.txt']) { const p = pages.get(f); if (p && !p.text.includes('(705) 300-2404')) c.fails.push(f + ' does not show (705) 300-2404'); if (p && !p.text.includes(EMAIL)) c.fails.push(f + ' does not show ' + EMAIL); }
}

function readRules(file) {
    const rules = [], allow = [];
    fs.readFileSync(file, 'utf8').split('\n').forEach((raw, i) => {
        let body = raw.trim();
        if (!body || body.startsWith('#')) return;
        if (/^allow:\s*/.test(body)) { allow.push(body.replace(/^allow:\s*/, '')); return; }
        let scope = 'all';
        const m = /^(site|pages):\s*/.exec(body);
        if (m) { scope = m[1]; body = body.slice(m[0].length); }
        const [pattern, why] = body.split(/\s+::\s+/);
        rules.push({ re: new RegExp(pattern, 'i'), why: why || '', scope, line: i + 1 });
    });
    return { rules, allow };
}
function checkBanned(pages, n, title, file, secret) {
    const c = check(n, title);
    if (!file) { c.skipped = 'no list given (--banned-file)'; return; }
    let rules, allow; try { ({ rules, allow } = readRules(file)); } catch (err) { c.fails.push('cannot read the list: ' + err.message); return; }
    const lift = (s) => allow.reduce((t, a) => t.split(a).join(' '), s);       // allowed sentences are taken out before looking
    for (const [f, p] of pages) {
        if (!p.text || LICENCE(f)) continue;
        const lines = lift(decode(p.text)).split('\n');
        const flat = isHtml(f) ? lift(priceText(p.text)) : '';
        for (const rule of rules) {
            if (rule.scope === 'site' && isDemo(f)) continue;
            if (rule.scope === 'pages' && !/\.(html|txt|vcf|xml)$/.test(f)) continue;
            let hit = false;
            lines.forEach((line, i) => {
                const m = rule.re.exec(line);
                if (!m) return;
                hit = true;
                c.fails.push(f + ':' + (i + 1) + ' ' + (secret ? 'matches private rule ' + rule.line : 'says "' + m[0] + '" (' + rule.why + ')'));
            });
            if (!hit && flat) { const m = rule.re.exec(flat); if (m) c.fails.push(f + ' ' + (secret ? 'matches private rule ' + rule.line : 'says "' + m[0] + '" across a line break (' + rule.why + ')')); }
        }
    }
}

function checkClaims(pages) {
    const c = check(11, 'No statistics, star ratings or testimonials');
    // Honest figures that are allowed to stay. Each is the exact wording around the number.
    const ALLOWED = [
        'no 15\u201330% delivery-app commission',     // what the big delivery apps publish as their own fees, not a BWA result
        'is 100% secure'                              // the privacy page's standard caution
    ];
    const SIGNS = [
        [/\d+(?:\.\d+)?\s?(?:%|percent)/gi, 'a percentage'],
        [/\b\d+(?:\.\d+)?\s?x (?:more|faster|the)\b/gi, 'a multiplier claim'],
        [/\b\d[\d,]*\+?\s+(?:happy |satisfied |local )?(?:clients|customers|businesses|projects|websites|sites built|reviews)\b/gi, 'a count of clients or work'],
        [/[\u2605\u2b50]|\b(?:5|five)[- ]star\b|\b\d(?:\.\d)?\s?(?:out of|\/)\s?5\b/gi, 'a star rating'],
        [/\btestimonials?\b|\bcase stud(?:y|ies)\b|\btrusted by\b|\baward[- ]winning\b|\bas (?:seen|featured) (?:on|in)\b|\bour clients say\b/gi, 'a testimonial or proof claim']
    ];
    for (const [f, p] of pages) {
        if (isDemo(f) || !(isHtml(f) || f === 'llms.txt') || /^google/.test(f)) continue;
        const text = isHtml(f) ? priceText(p.text) : p.text;
        for (const [re, what] of SIGNS) for (const m of text.matchAll(re)) {
            const around = squash(text.slice(Math.max(0, m.index - 60), m.index + m[0].length + 40));
            if (ALLOWED.some((a) => around.includes(a))) continue;
            c.fails.push(f + ' has ' + what + ': "...' + around + '..." (if it is honest and sourced, add its wording to ALLOWED in checks/live.mjs)');
        }
    }
}

function checkGuarantee(pages) {
    const c = check(16, 'The guarantee and the reply promise say the same thing on every page');
    const t = (f) => { const p = pages.get(f); return p ? (isHtml(f) ? priceText(p.text) : p.text) : ''; };
    const need = (f, re, what) => { if (!re.test(t(f))) c.fails.push(f + ' is missing ' + what); };
    need('index.html', /setup fee back/i, 'the guarantee line ("...or your setup fee back")');
    need('index.html', /refund your setup fee in full/i, 'the guarantee\'s "refund your setup fee in full"');
    need('prices.html', /setup fee back/i, 'the guarantee line');
    need('faq.html', /within 7 days/i, 'the guarantee\'s "within 7 days"');
    need('faq.html', /refund your setup fee in full/i, 'the guarantee\'s "refund your setup fee in full"');
    need('terms.html', /setup fee guarantee/i, 'the "Setup fee guarantee" paragraph');
    need('terms.html', /within 7 days/i, 'the guarantee\'s "within 7 days"');
    need('llms.txt', /within 7 days/i, 'the guarantee\'s "within 7 days"');
    for (const f of ['index.html', 'prices.html', 'faq.html', 'terms.html', 'privacy.html', 'llms.txt']) {
        const text = t(f);
        if (/non-refundable once work has commenced/i.test(text)) c.fails.push(f + ' still has the old line "non-refundable once work has commenced"');
        for (const m of text.matchAll(/within (\d+|a|one|two|three) (business )?days?/gi)) {
            const around = text.slice(Math.max(0, m.index - 220), m.index + 120);
            if (/setup fee|private link|preview/i.test(around) && m[1] !== '7') c.fails.push(f + ' says "' + m[0] + '" near the guarantee; it is 7 days everywhere else');
        }
        for (const m of text.matchAll(/(?:\brepl(?:y|ies)\b|\brespond\b|\bresponse\b|get back to you|be in touch)[^.]{0,40}?within ([^.,;]{3,25})/gi)) {
            if (!/^24 hours\b/i.test(m[1].trim())) c.fails.push(f + ' promises a reply "within ' + m[1].trim() + '"; the promise is within 24 hours');
        }
    }
    need('index.html', /within 24 hours/i, 'the "within 24 hours" reply promise');
}

async function checkAddresses(pages) {
    const c = check(17, 'The sitemap and the pages\' own addresses load without a redirect');
    const listed = [];
    const sm = pages.get('sitemap.xml');
    if (sm) for (const m of sm.text.matchAll(/<loc>([^<]+)<\/loc>/g)) listed.push(['sitemap.xml', m[1].trim()]);
    for (const [f, p] of pages) {
        if (!isHtml(f)) continue;
        const can = /<link[^>]*rel="canonical"[^>]*href="([^"]+)"/.exec(p.text); if (can) listed.push([f + ' (canonical)', can[1]]);
        const og = /<meta[^>]*property="og:url"[^>]*content="([^"]+)"/.exec(p.text); if (og) listed.push([f + ' (og:url)', og[1]]);
    }
    const llms = pages.get('llms.txt');
    if (llms) for (const m of llms.text.matchAll(/https:\/\/bwabarrie\.ca[^\s)]*/g)) listed.push(['llms.txt', m[0].replace(/[.,]$/, '')]);
    for (const [where, href] of listed) {
        let u; try { u = new URL(href); } catch (err) { c.fails.push(where + ': unreadable address ' + href); continue; }
        if (u.hostname !== 'bwabarrie.ca' || u.protocol !== 'https:') { c.fails.push(where + ' lists ' + href + ', which is not on https://bwabarrie.ca'); continue; }
        if (/\.html$/.test(u.pathname) || /\/index$/.test(u.pathname)) { c.fails.push(where + ' lists ' + href + ', which redirects; list ' + href.replace(/(\/index)?\.html$/, '').replace(/\/index$/, '/') + ' instead'); continue; }
    }
    if (URL_MODE) {
        const unique = [...new Set(listed.map((l) => l[1]))].filter((h) => { try { return new URL(h).hostname === 'bwabarrie.ca'; } catch (err) { return false; } });
        const answers = await pool(unique, 4, (h) => get(BASE + new URL(h).pathname));
        unique.forEach((h, i) => { if (answers[i].status !== 200) c.fails.push(h + ' answered ' + answers[i].status + (answers[i].headers.location ? ' (redirects to ' + answers[i].headers.location + ')' : '')); });
    }
}

function checkRobots(pages) {
    const c = check(21, 'robots.txt lets Google and the AI answer tools in');
    const p = pages.get('robots.txt'); if (!p) { c.fails.push('robots.txt is missing'); return; }
    const groups = []; let cur = null, lastWasAgent = false;
    for (const raw of p.text.split('\n')) {
        const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
        const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line); if (!m) continue;
        const key = m[1].toLowerCase(), val = m[2].trim();
        if (key === 'user-agent') { if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(val.toLowerCase()); lastWasAgent = true; }
        else { lastWasAgent = false; if (cur && (key === 'allow' || key === 'disallow')) cur.rules.push([key, val]); }
    }
    const blocked = (bot) => {
        const mine = groups.filter((g) => g.agents.includes(bot.toLowerCase()));
        const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
        const rules = use.flatMap((g) => g.rules);
        return rules.some(([k, v]) => k === 'disallow' && v === '/') && !rules.some(([k, v]) => k === 'allow' && v === '/');
    };
    // The site promises that Google and AI tools can read and quote a business. These are the ones that look things up for a person.
    for (const bot of ['Googlebot', 'Bingbot', 'DuckDuckBot', 'Applebot', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Perplexity-User', 'Claude-SearchBot', 'Claude-User'])
        if (blocked(bot)) c.fails.push('robots.txt tells ' + bot + ' to stay out');
    if (!/^Sitemap:\s*https:\/\/bwabarrie\.ca\/sitemap\.xml\s*$/mi.test(p.text)) c.fails.push('robots.txt does not point to the sitemap');
    const training = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'Applebot-Extended', 'meta-externalagent', 'Bytespider', 'Amazonbot'].filter(blocked);
    if (training.length) c.notes.push('AI training crawlers told to stay out (a Cloudflare setting, not this repo): ' + training.join(', '));
}

function checkHygiene() {
    const c = check(18, 'Only site files are in the repo; nothing private, no keys');
    if (URL_MODE) { c.skipped = 'only with --dir'; return; }
    const BAD_NAMES = [/(^|\/)\.DS_Store$/, /(^|\/)CORTANA\.md$/i, /(^|\/)\.env(\..*)?$/, /\.(pem|p8|p12|key|keystore)$/i, /(^|\/)client_secret/i, /(^|\/)node_modules\//, /(^|\/)netlify\.toml$/, /(^|\/)CHECKS\.md$/i, /banned-private/i];
    const KEYS = [/ghp_[A-Za-z0-9]{30,}/, /github_pat_[A-Za-z0-9_]{20,}/, /\bsk-[A-Za-z0-9_-]{20,}/, /\bAKIA[0-9A-Z]{16}\b/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bxox[bapr]-[A-Za-z0-9-]{10,}/, /\bre_[A-Za-z0-9]{20,}/, /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./];
    for (const f of TRACKED) {
        if (BAD_NAMES.some((re) => re.test(f))) { c.fails.push(f + ' should not be in the website repo'); continue; }
        if (!isText(f) || !fs.existsSync(path.join(ROOT, f))) continue;
        const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
        for (const re of KEYS) { const m = re.exec(text); if (m) c.fails.push(f + ':' + lineOf(text, m.index) + ' looks like it holds a key or token'); }
    }
}

/* ---------- run ---------- */
const PRICES = JSON.parse(fs.readFileSync(path.join(ROOT, 'checks/prices.json'), 'utf8'));
const started = Date.now();
let pages = await loadAll();
let waited = 0;
if (URL_MODE && WAIT) {
    while (differing(pages).length && (Date.now() - started) / 1000 < WAIT) {
        process.stderr.write('  waiting for ' + BASE + ' to serve this version (' + differing(pages).length + ' files differ)\n');
        await new Promise((r) => setTimeout(r, 15000));
        pages = await loadAll();
    }
    waited = Math.round((Date.now() - started) / 1000);
}

checkVersion(pages, waited);
checkLoads(pages);
await checkLinks(pages);
checkPrices(pages, PRICES);
checkFaq(pages);
checkDemos(pages);
checkReviewPage(pages);
await checkRedirects(pages);
checkContacts(pages);
checkBanned(pages, 9, 'No banned lines (public list)', path.join(ROOT, 'checks/banned.txt'), false);
checkBanned(pages, 10, 'No banned lines (private list)', BANNED_FILE, true);
checkClaims(pages);
checkGuarantee(pages);
await checkAddresses(pages);
checkHygiene();
checkRobots(pages);

/* ---------- report ---------- */
results.sort((a, b) => a.n - b.n);
for (const r of results) r.fails = [...new Set(r.fails)];
const failed = results.filter((r) => r.fails.length);
const esc = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
console.log('\nbwabarrie.ca quick checks: ' + (URL_MODE ? BASE : 'the files in ' + ROOT) + '\n');
for (const r of results) {
    const mark = r.skipped ? '  -  ' : r.fails.length ? ' FAIL' : '  ok ';
    console.log(mark + ' ' + String(r.n).padStart(2) + '  ' + r.title + (r.skipped ? '  (skipped: ' + r.skipped + ')' : ''));
    for (const f of r.fails) console.log('           ' + f);
    for (const note of r.notes) console.log('           note: ' + note);
}
console.log('\n' + (failed.length ? failed.length + ' check(s) failed.' : 'All checks passed.') + '\n');
if (process.env.GITHUB_ACTIONS) {
    for (const r of failed) for (const f of r.fails.slice(0, 6)) console.log('::error title=' + esc('Check ' + r.n + ': ' + r.title) + '::' + esc(f));
    if (process.env.GITHUB_STEP_SUMMARY) {
        const md = ['### Quick checks: ' + (URL_MODE ? BASE : 'repo files'), '', '| | # | Check |', '|---|---|---|',
            ...results.map((r) => '| ' + (r.skipped ? 'skipped' : r.fails.length ? '❌' : '✅') + ' | ' + r.n + ' | ' + r.title + (r.fails.length ? '<br>' + r.fails.slice(0, 10).map((f) => '`' + f.replace(/\|/g, '\\|').replace(/`/g, "'") + '`').join('<br>') : '') + ' |'), ''];
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n') + '\n');
    }
}
process.exit(failed.length ? 1 : 0);
