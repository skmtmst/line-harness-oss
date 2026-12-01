import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

  it('runs the staging build step against a replayed past admin worktree using the current workspace script', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'staging-csp-replay-'));
    try {
      const pastAdminRoot = join(sandbox, 'past-admin-source');
      const binDir = join(sandbox, 'bin');
      mkdirSync(join(pastAdminRoot, 'apps/web/out'), { recursive: true });
      mkdirSync(binDir, { recursive: true });
      // Past commit worktree has NO scripts/security/apply-staging-csp.mjs.
      // Fake pnpm emits the static export _headers into the past worktree's apps/web/out.
      writeFileSync(
        join(binDir, 'pnpm'),
        `#!/bin/sh\nmkdir -p apps/web/out\ncat <<'EOF' > apps/web/out/_headers\n${SAMPLE_ADMIN_HEADERS}\nEOF\n`,
        { mode: 0o755 },
      );

      const script = extractStagingAdminBuildScript(pastAdminRoot);
      const result = spawnSync('bash', ['-e', '-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          GITHUB_WORKSPACE: process.cwd(),
        },
      });
      expect(result.status, result.stderr).toBe(0);
      const builtHeaders = readFileSync(join(pastAdminRoot, 'apps/web/out/_headers'), 'utf8');
      expect(builtHeaders).toContain(CLOUDFLARE_INSIGHTS_SCRIPT_ORIGIN);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('warns without failing the deploy when the CSP script is unavailable in the workspace', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'staging-csp-missing-'));
    try {
      const pastAdminRoot = join(sandbox, 'past-admin-source');
      const emptyWorkspace = join(sandbox, 'empty-workspace');
      const binDir = join(sandbox, 'bin');
      mkdirSync(join(pastAdminRoot, 'apps/web/out'), { recursive: true });
      mkdirSync(emptyWorkspace, { recursive: true });
      mkdirSync(binDir, { recursive: true });
      writeFileSync(
        join(binDir, 'pnpm'),
        `#!/bin/sh\nmkdir -p apps/web/out\ncat <<'EOF' > apps/web/out/_headers\n${SAMPLE_ADMIN_HEADERS}\nEOF\n`,
        { mode: 0o755 },
      );

      const script = extractStagingAdminBuildScript(pastAdminRoot);
      const result = spawnSync('bash', ['-e', '-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          GITHUB_WORKSPACE: emptyWorkspace,
        },
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain('::warning::');
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('fails the deploy with an error when the built output is missing _headers', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'staging-csp-no-headers-'));
    try {
      const pastAdminRoot = join(sandbox, 'past-admin-source');
      const binDir = join(sandbox, 'bin');
      mkdirSync(join(pastAdminRoot, 'apps/web/out'), { recursive: true });
      mkdirSync(binDir, { recursive: true });
      // Fake pnpm builds without producing apps/web/out/_headers.
      writeFileSync(join(binDir, 'pnpm'), '#!/bin/sh\nmkdir -p apps/web/out\n', { mode: 0o755 });

      const script = extractStagingAdminBuildScript(pastAdminRoot);
      const result = spawnSync('bash', ['-e', '-c', script], {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          GITHUB_WORKSPACE: process.cwd(),
        },
      });
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('::error::');
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
