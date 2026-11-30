// Staging-only CSP adjustment for Cloudflare Web Analytics.
// Production (`apps/web/public/_headers`) is kept untouched; this script only
// appends Cloudflare's cookieless beacon script origin to the built staging
// `_headers` file right before uploading `apps/web/out` to Cloudflare Pages.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertEnforcedPolicy, securityHeaders } from './csp-policy.mjs';

export const CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN = 'https://static.cloudflareinsights.com';

export function allowCloudflareAnalyticsInHeaders(source) {
  const headers = securityHeaders(source);
  assertEnforcedPolicy(headers, 'web');

  let updated = false;
  const output = source.split('\n').map((line) => {
    const match = /^(\s+Content-Security-Policy:\s*)(.+)$/i.exec(line);
    if (!match) return line;
    updated = true;
    const directives = match[2].split(';').map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return '';
      const tokens = trimmed.split(/\s+/);
      if (tokens[0] !== 'script-src') return trimmed;
      if (tokens.includes(CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN)) return trimmed;
      return [...tokens, CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN].join(' ');
    }).filter(Boolean);
    return `${match[1]}${directives.join('; ')}`;
  }).join('\n');

  assert.ok(updated, 'Content-Security-Policy header line not found');
  const nextHeaders = securityHeaders(output);
  assertEnforcedPolicy(nextHeaders, 'web');
  return output;
}

export function applyStagingCspFile(filePath) {
  const source = readFileSync(filePath, 'utf8');
  const next = allowCloudflareAnalyticsInHeaders(source);
  writeFileSync(filePath, next, 'utf8');
  return next;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = resolve(process.argv[2] ?? 'apps/web/out/_headers');
  applyStagingCspFile(target);
  console.log(`Updated staging CSP in ${target}`);
}
