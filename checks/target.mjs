// Which address the checks should look at.
// main -> the live site. Any other branch -> that branch's Cloudflare preview link.
// CHECK_URL overrides both.
import { pathToFileURL } from 'node:url';

export function targetUrl(env = process.env) {
    if (env.CHECK_URL) return env.CHECK_URL.replace(/\/+$/, '');
    const branch = env.GITHUB_REF_NAME || 'main';
    if (branch === 'main') return 'https://bwabarrie.ca';
    const slug = branch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28).replace(/-+$/, '');
    return 'https://' + slug + '.bwa-website.pages.dev';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(targetUrl());
