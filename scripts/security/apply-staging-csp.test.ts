import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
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

function extractStagingAdminBuildScript(adminRoot: string): string {
  const workflow = readFileSync(
    resolve(process.cwd(), '.github/workflows/deploy-cloudflare-staging.yml'),
    'utf8',
  );
  const step = workflow
    .split('- name: Build Admin Panel for staging')[1]
    .split('\n        env:')[0];
  return step
    .split('run: |\n')[1]
    .replace(/\$\{\{\s*steps\.admin_source\.outputs\.root\s*\}\}/g, adminRoot);
}

function linkCspScriptsInto(rootDir: string) {
  mkdirSync(join(rootDir, 'scripts'), { recursive: true });
  symlinkSync(resolve(process.cwd(), 'scripts', 'security'), join(rootDir, 'scripts', 'security'));
}

describe('staging Cloudflare Web Analytics CSP helper', () => {
  it('adds only static.cloudflareinsights.com to script-src and is idempotent', () => {
    const stagingSource = allowCloudflareAnalyticsInHeaders(SAMPLE_ADMIN_HEADERS);
    const stagingHeaders = securityHeaders(stagingSource);
    expect(() => assertEnforcedPolicy(stagingHeaders, 'web')).not.toThrow();

    const csp: string = stagingHeaders['content-security-policy'];
    const scriptDirective = csp.split(';').map((part) => part.trim()).find((part) => part.startsWith('script-src '));
    expect(scriptDirective).toBe(
      `script-src 'self' https://static.line-scdn.net https://challenges.cloudflare.com ${CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN}`,
    );

    expect(allowCloudflareAnalyticsInHeaders(stagingSource)).toBe(stagingSource);
  });

  it('updates _headers when given the built output directory path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'staging-csp-'));
    try {
      const target = join(dir, '_headers');
      writeFileSync(target, SAMPLE_ADMIN_HEADERS, 'utf8');
      applyStagingCspFile(dir);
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

  it('applies staging CSP when both _headers and the script exist in the built revision', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'staging-csp-ok-'));
    try {
      const adminRoot = join(sandbox, 'admin-source');
      const binDir = join(sandbox, 'bin');
      mkdirSync(join(adminRoot, 'apps/web/out'), { recursive: true });
      mkdirSync(binDir, { recursive: true });
      linkCspScriptsInto(adminRoot);
      writeFileSync(
        join(binDir, 'pnpm'),
        `#!/bin/sh\nmkdir -p apps/web/out\ncat <<'EOF' > apps/web/out/_headers\n${SAMPLE_ADMIN_HEADERS}\nEOF\n`,
        { mode: 0o755 },
      );

      const script = extractStagingAdminBuildScript(adminRoot);
      const result = spawnSync('bash', ['-e', '-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          GITHUB_WORKSPACE: process.cwd(),
        },
      });
      expect(result.status, result.stderr).toBe(0);
      const builtHeaders = readFileSync(join(adminRoot, 'apps/web/out/_headers'), 'utf8');
      expect(builtHeaders).toContain(CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('stops the deploy with an error when the CSP script is missing from the built revision', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'staging-csp-missing-script-'));
    try {
      const adminRoot = join(sandbox, 'admin-source');
      const binDir = join(sandbox, 'bin');
      mkdirSync(join(adminRoot, 'apps/web/out'), { recursive: true });
      mkdirSync(binDir, { recursive: true });
      // Even if GITHUB_WORKSPACE has the script, a revision missing scripts/security/apply-staging-csp.mjs must fail.
      writeFileSync(
        join(binDir, 'pnpm'),
        `#!/bin/sh\nmkdir -p apps/web/out\ncat <<'EOF' > apps/web/out/_headers\n${SAMPLE_ADMIN_HEADERS}\nEOF\n`,
        { mode: 0o755 },
      );

      const script = extractStagingAdminBuildScript(adminRoot);
      const result = spawnSync('bash', ['-e', '-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          GITHUB_WORKSPACE: process.cwd(),
        },
      });
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('::error::検証用CSPスクリプトが見つからないため配備を停止しました');
      expect(result.stdout).not.toContain('::warning::');
      const builtHeaders = readFileSync(join(adminRoot, 'apps/web/out/_headers'), 'utf8');
      expect(builtHeaders).not.toContain(CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('stops the deploy with an error when the built output is missing _headers', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'staging-csp-no-headers-'));
    try {
      const adminRoot = join(sandbox, 'admin-source');
      const binDir = join(sandbox, 'bin');
      mkdirSync(join(adminRoot, 'apps/web/out'), { recursive: true });
      mkdirSync(binDir, { recursive: true });
      linkCspScriptsInto(adminRoot);
      // Fake pnpm builds without producing apps/web/out/_headers.
      writeFileSync(join(binDir, 'pnpm'), '#!/bin/sh\nmkdir -p apps/web/out\n', { mode: 0o755 });

      const script = extractStagingAdminBuildScript(adminRoot);
      const result = spawnSync('bash', ['-e', '-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          GITHUB_WORKSPACE: process.cwd(),
        },
      });
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('::error::ビルド出力に _headers が無いため配備を停止しました');
      expect(result.stdout).not.toContain('::warning::');
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
