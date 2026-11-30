import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error Native JavaScript module shared with staging deploy workflow.
import { allowCloudflareAnalyticsInHeaders, applyStagingCspFile, CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN } from './apply-staging-csp.mjs';
// @ts-expect-error Native JavaScript module shared with browser policy runner.
import { assertEnforcedPolicy, securityHeaders } from './csp-policy.mjs';

const SAMPLE_ADMIN_HEADERS = [
  '# Enforced on every static response. Web bootstrap scripts are externalized by postbuild.',
  '/*',
  '  X-Robots-Tag: noindex, nofollow',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: no-referrer',
  '  X-Frame-Options: DENY',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
  "  Content-Security-Policy: default-src 'self'; script-src 'self' https://static.line-scdn.net https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self' https:; worker-src 'self' blob:; frame-src 'self' blob: https://challenges.cloudflare.com https://access.line.me; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; script-src-attr 'none'; form-action 'self'",
].join('\n');

describe('staging Cloudflare Web Analytics CSP helper', () => {
  it('adds only static.cloudflareinsights.com to script-src and is idempotent', () => {
    const stagingSource = allowCloudflareAnalyticsInHeaders(SAMPLE_ADMIN_HEADERS);
    const stagingHeaders = securityHeaders(stagingSource);
    expect(() => assertEnforcedPolicy(stagingHeaders, 'web')).not.toThrow();

    const csp = stagingHeaders['content-security-policy'];
    const scriptDirective = csp.split(';').map((part) => part.trim()).find((part) => part.startsWith('script-src '));
    expect(scriptDirective).toBe(
      `script-src 'self' https://static.line-scdn.net https://challenges.cloudflare.com ${CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN}`,
    );

    expect(allowCloudflareAnalyticsInHeaders(stagingSource)).toBe(stagingSource);
  });

  it('updates a built _headers file in place without altering other directives', () => {
    const dir = mkdtempSync(join(tmpdir(), 'staging-csp-'));
    try {
      const target = join(dir, '_headers');
      writeFileSync(target, SAMPLE_ADMIN_HEADERS, 'utf8');
      applyStagingCspFile(target);
      const written = readFileSync(target, 'utf8');
      expect(written).toContain(CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN);
      expect(written).toContain('X-Frame-Options: DENY');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects malformed or unsafe input headers', () => {
    const unsafe = SAMPLE_ADMIN_HEADERS.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
    expect(() => allowCloudflareAnalyticsInHeaders(unsafe)).toThrow();
  });
});
