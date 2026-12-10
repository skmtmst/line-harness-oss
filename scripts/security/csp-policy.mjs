import assert from 'node:assert/strict';

/** Cloudflare Pagesの順序付きdetachを、見本の専用パスだけに許す。 */
export function securityHeaders(source, pathname = '/') {
  const headers = {};
  const blocks = source.split('\n').filter(line => line && !/^\s|#/.test(line));
  assert.deepEqual(blocks, blocks.length === 1 ? ['/*'] : ['/*', '/customer-booking-preview/*']);
  let applies = false;
  for (const line of source.split('\n')) {
    assert.ok(line.length <= 2000, 'Cloudflare header line limit');
    if (line === '/*') { applies = true; continue; }
    if (line === '/customer-booking-preview/*') { applies = pathname.startsWith('/customer-booking-preview/'); continue; }
    if (!applies) continue;
    const detach = /^\s+! ([\w-]+)\s*$/.exec(line);
    if (detach) { delete headers[detach[1].toLowerCase()]; continue; }
    const match = /^\s+([^:]+):\s*(.+)$/.exec(line);
    if (!match) continue;
    const name = match[1].toLowerCase();
    assert.ok(!headers[name], 'duplicate policy headers intersect unexpectedly');
    headers[name] = match[2];
  }
  assert.ok(headers['content-security-policy']);
  return headers;
}

export function assertPreviewPolicy(headers) {
  const policy = headers['content-security-policy'];
  const directives = new Map(policy.split(';').map(part => { const [key,...values]=part.trim().split(/\s+/);return [key,values]; }));
  for (const key of ['default-src','connect-src','object-src','form-action','base-uri','frame-src','script-src-attr']) assert.deepEqual(directives.get(key), ["'none'"]);
  for (const key of ['frame-ancestors','script-src']) assert.deepEqual(directives.get(key), ["'self'"]);
  assert.equal(headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal(headers['access-control-allow-origin'], '*');
  assert.equal(headers['access-control-allow-credentials'], undefined);
}

export function assertEnforcedPolicy(headers, target) {
  const report = headers['content-security-policy'];
  assert.ok(report, 'enforced CSP required in production build');
  const directives = new Map(report.split(';').map(part => {
    const [name, ...sources] = part.trim().split(/\s+/);
    return [name, sources];
  }));
  const scripts = directives.get('script-src') ?? [];
  for (const dangerous of ["'unsafe-inline'", "'unsafe-eval'", '*', 'https:']) assert.ok(!scripts.includes(dangerous));
  assert.ok(scripts.includes('https://static.line-scdn.net'));
  if (target === 'web') assert.ok(scripts.includes('https://challenges.cloudflare.com'));
  assert.deepEqual(directives.get('script-src-attr'), ["'none'"]);
  assert.ok(directives.get('form-action')?.includes("'self'"));
  assert.ok(directives.get('style-src')?.includes('https://fonts.googleapis.com'));
  assert.ok(directives.get('font-src')?.includes('https://fonts.gstatic.com'));
  assert.ok(directives.get('connect-src')?.includes('https:'));
  assert.ok(!headers['content-security-policy-report-only'], 'policy must be enforced');
  assert.deepEqual(directives.get('worker-src'), ["'self'", 'blob:']);
  assert.ok(directives.get('frame-src')?.includes('blob:'));
  assert.ok(!report.includes('*'), 'name specific hosts');
}
