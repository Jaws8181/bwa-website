// Weekly speed floor for the home page on a phone (Lighthouse, run on GitHub's machines).
//   cd checks && npm ci && npx playwright install chromium && node speed.mjs
// Runs three times and takes the middle score for each category.

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { targetUrl } from './target.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FLOORS = { performance: 90, accessibility: 95, 'best-practices': 95, seo: 95 };
const url = targetUrl() + '/';
const isLive = new URL(url).hostname === 'bwabarrie.ca';
const runs = [];
function lighthouse() {
    return execFileSync(path.join(HERE, 'node_modules/.bin/lighthouse'), [url, '--quiet', '--output=json', '--output-path=stdout',
        '--only-categories=' + Object.keys(FLOORS).join(','), '--chrome-flags=--headless=new --no-sandbox'],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, CHROME_PATH: process.env.CHROME_PATH || chromium.executablePath() } });
}
for (let i = 0; i < 3; i++) {
    let out;
    try { out = lighthouse(); } catch (first) {
        try { out = lighthouse(); } catch (err) {
            console.log('Lighthouse could not run (this is the tool failing, not a slow site): ' + String(err.message).split('\n')[0]);
            if (process.env.GITHUB_ACTIONS) console.log('::error title=Check 19: speed floor::Lighthouse could not run; this is the tool failing, not a slow site');
            process.exit(1);
        }
    }
    const cats = JSON.parse(out).categories;
    runs.push(Object.fromEntries(Object.keys(FLOORS).map((k) => [k, Math.round(cats[k].score * 100)])));
    console.log('run ' + (i + 1) + ': ' + JSON.stringify(runs[i]));
}
let failed = 0;
console.log('\nSpeed check, phone, ' + url);
for (const [k, floor] of Object.entries(FLOORS)) {
    if (k === 'seo' && !isLive) { console.log('  -   ' + k + ' (skipped: preview links are kept out of Google on purpose)'); continue; }
    const mid = runs.map((r) => r[k]).sort((a, b) => a - b)[1];
    const ok = mid >= floor;
    console.log((ok ? '  ok  ' : ' FAIL ') + k + ' ' + mid + ' (floor ' + floor + ')');
    if (!ok) { failed++; if (process.env.GITHUB_ACTIONS) console.log('::error title=Check 19: speed floor::' + k + ' scored ' + mid + ' on a phone; the floor is ' + floor); }
}
process.exit(failed ? 1 : 0);
