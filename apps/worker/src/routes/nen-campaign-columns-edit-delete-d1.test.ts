import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Hono } from 'hono';
import { beforeEach, describe, expect, test } from 'vitest';
import type { Env } from '../worker-env.js';

function asD1(sqlite: Database.Database): D1Database {
  const wrap = (sql: string, params: unknown[]) => ({
    first: async <T>() => (sqlite.prepare(sql).get(...params) as T | undefined) ?? null,
    all: async <T>() => ({ success: true, results: sqlite.prepare(sql).all(...params) as T[], meta: {} }),
    run: async <T>() => {
      const info = sqlite.prepare(sql).run(...params);
      return { success: true, results: [], meta: { changes: info.changes } } as T;
    },
    raw: async () => [],
  });
  return {
    prepare: (sql: string) => {
      const bound = (params: unknown[]): D1PreparedStatement => ({
        bind: (...next: unknown[]) => bound(next),
        ...wrap(sql, params),
      } as unknown as D1PreparedStatement);
      return bound([]);
    },
    async batch<T>(statements: D1PreparedStatement[]) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const statement of statements) results.push(await statement.run());
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
      return results as T;
    },
  } as unknown as D1Database;
}

const TENANT_ID = '00000000-0000-4000-8000-000000000001';
const ACCOUNT_A = 'account-a';
const ACCOUNT_B = 'account-b';

let sqlite: Database.Database;
let db: D1Database;
let nenCampaigns: Awaited<typeof import('./nen-campaigns.js')>['nenCampaigns'];

function makeApp(role: 'owner' | 'admin' | 'staff' = 'owner', readOnly = false) {
  const instance = new Hono<Env>();
  instance.use('*', async (c, next) => {
    c.set('staff', {
      id: `staff-${role}${readOnly ? '-ro' : ''}`,
      name: `staff-${role}${readOnly ? '-ro' : ''}`,
      role,
      readOnly,
      tenantId: TENANT_ID,
      permissionKeys: role === 'staff' ? [] : undefined,
    });
    return next();
  });
  instance.route('/', nenCampaigns);
  return instance;
}

function request(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  role: 'owner' | 'admin' | 'staff' | 'viewer' = 'owner',
) {
  const env = { DB: db } as unknown as Env['Bindings'];
  const actualRole = role === 'viewer' ? 'staff' : role;
  return makeApp(actualRole, role === 'viewer').request(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }, env);
}

async function createDraft(title = '鹿肉の選び方', slug = 'venison-guide') {
  const res = await request('POST', `/api/nen-campaigns/columns?lineAccountId=${ACCOUNT_A}`, {
    title,
    category: '食事',
    excerpt: '最初の抜粋',
    articleUrl: `https://example.com/columns/${slug}`,
  });
  expect(res.status).toBe(201);
  const json = await res.json() as { data: { id: string } };
  const row = sqlite.prepare(`SELECT * FROM nen_columns WHERE id = ?`).get(json.data.id) as Record<string, unknown>;
  return { id: json.data.id, updatedAt: String(row.updated_at) };
}

beforeEach(async () => {
  sqlite = new Database(':memory:');
  sqlite.exec(readFileSync(join(import.meta.dirname, '..', '..', '..', '..', 'packages', 'db', 'bootstrap.sql'), 'utf8'));
  sqlite.pragma('foreign_keys = OFF');
  for (const id of [ACCOUNT_A, ACCOUNT_B]) {
    sqlite.prepare(
      `INSERT INTO line_accounts (id, channel_id, name, channel_access_token, channel_secret, tenant_id)
       VALUES (?, ?, ?, 'token', 'secret', ?)`,
    ).run(id, `channel-${id}`, id, TENANT_ID);
  }
  db = asD1(sqlite);
  ({ nenCampaigns } = await import('./nen-campaigns.js'));
});

describe('PUT /api/nen-campaigns/columns/:id — 下書きコラムの編集', () => {
  test('下書きの題名・カテゴリ・抜粋・記事URL・画像URL・公開日を更新でき、auditLogが残る', async () => {
    const draft = await createDraft();
    const res = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`, {
      title: '鹿肉と馬肉の選び方',
      category: 'からだのこと',
      excerpt: '更新した抜粋',
      articleUrl: 'https://example.com/columns/venison-and-horse',
      imageUrl: 'https://cdn.example.com/venison.jpg',
      publishedAt: '2026-10-01T10:00:00+09:00',
      expectedUpdatedAt: draft.updatedAt,
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; data: { id: string; title: string; slug: string; category: string } };
    expect(body.success).toBe(true);
    expect(body.data).toMatchObject({
      id: draft.id,
      title: '鹿肉と馬肉の選び方',
      slug: 'venison-and-horse',
      category: 'からだのこと',
    });

    const row = sqlite.prepare(`SELECT * FROM nen_columns WHERE id = ?`).get(draft.id) as Record<string, unknown>;
    expect(row).toMatchObject({
      title: '鹿肉と馬肉の選び方',
      slug: 'venison-and-horse',
      category: 'からだのこと',
      excerpt: '更新した抜粋',
      article_url: 'https://example.com/columns/venison-and-horse',
      image_url: 'https://cdn.example.com/venison.jpg',
      published_at: '2026-10-01T01:00:00.000Z',
      delivery_status: 'draft',
    });
  });

  test('expectedUpdatedAt が古いときは 409 version_conflict で上書きしない', async () => {
    const draft = await createDraft();
    const res = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`, {
      title: '古い更新',
      articleUrl: 'https://example.com/columns/venison-guide',
      expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, code: 'version_conflict' });
    const row = sqlite.prepare(`SELECT title FROM nen_columns WHERE id = ?`).get(draft.id) as { title: string };
    expect(row.title).toBe('鹿肉の選び方');
  });

  test('別コラムと重複するURL（slug）は 409 column_already_exists で拒否する', async () => {
    const first = await createDraft('1本目', 'first-slug');
    await createDraft('2本目', 'second-slug');
    const res = await request('PUT', `/api/nen-campaigns/columns/${first.id}?lineAccountId=${ACCOUNT_A}`, {
      title: '1本目改',
      articleUrl: 'https://example.com/columns/second-slug',
      expectedUpdatedAt: first.updatedAt,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, code: 'column_already_exists' });
  });

  test('予約済み・送信済みコラムは 409 column_not_draft で編集できない', async () => {
    const draft = await createDraft();
    sqlite.prepare(`UPDATE nen_columns SET delivery_status = 'scheduled' WHERE id = ?`).run(draft.id);
    const res = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`, {
      title: '予約後に変更',
      articleUrl: 'https://example.com/columns/venison-guide',
      expectedUpdatedAt: draft.updatedAt,
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ success: false, code: 'column_not_draft' });
  });

  test('閲覧のみ（viewer）は 403、別アカウントは 404 で拒否する', async () => {
    const draft = await createDraft();
    const viewerRes = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`, {
      title: '閲覧のみが変更',
      articleUrl: 'https://example.com/columns/venison-guide',
    }, 'viewer');
    expect(viewerRes.status).toBe(403);

    const otherAccountRes = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_B}`, {
      title: '別アカウントが変更',
      articleUrl: 'https://example.com/columns/venison-guide',
    });
    expect(otherAccountRes.status).toBe(404);
  });
});

describe('DELETE /api/nen-campaigns/columns/:id — 下書きコラムの削除', () => {
  test('未配信の下書きコラムを削除でき、行が無くなる', async () => {
    const draft = await createDraft();
    const res = await request('DELETE', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { id: draft.id } });
    const row = sqlite.prepare(`SELECT * FROM nen_columns WHERE id = ?`).get(draft.id);
    expect(row).toBeUndefined();
  });

  test('予約済み・送信済みコラム、または配信履歴・既読記録のあるコラムは 409 column_not_draft で削除しない', async () => {
    const scheduled = await createDraft('予約コラム', 'scheduled-col');
    sqlite.prepare(`UPDATE nen_columns SET delivery_status = 'scheduled' WHERE id = ?`).run(scheduled.id);
    const resScheduled = await request('DELETE', `/api/nen-campaigns/columns/${scheduled.id}?lineAccountId=${ACCOUNT_A}`);
    expect(resScheduled.status).toBe(409);
    expect(await resScheduled.json()).toMatchObject({ success: false, code: 'column_not_draft' });
    expect(sqlite.prepare(`SELECT id FROM nen_columns WHERE id = ?`).get(scheduled.id)).toBeDefined();

    const withJob = await createDraft('履歴つき下書き', 'job-col');
    sqlite.prepare(
      `INSERT INTO nen_delivery_jobs (id, campaign_key, friend_id, line_account_id, source_key, payload, scheduled_at, status, created_at, updated_at)
       VALUES ('job-1', 'column', 'friend-1', ?, ?, '{}', '2026-09-01T00:00:00.000Z', 'sent', '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')`,
    ).run(ACCOUNT_A, `column:${withJob.id}`);
    const resWithJob = await request('DELETE', `/api/nen-campaigns/columns/${withJob.id}?lineAccountId=${ACCOUNT_A}`);
    expect(resWithJob.status).toBe(409);
    expect(await resWithJob.json()).toMatchObject({ success: false, code: 'column_not_draft' });
    expect(sqlite.prepare(`SELECT id FROM nen_columns WHERE id = ?`).get(withJob.id)).toBeDefined();

    const withRead = await createDraft('既読つき下書き', 'read-col');
    sqlite.prepare(
      `INSERT INTO nen_column_read_events (id, line_account_id, column_id, friend_id, event_kind, idempotency_key, occurred_at, created_at)
       VALUES ('read-1', ?, ?, 'friend-1', 'opened', 'idem-1', '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z')`,
    ).run(ACCOUNT_A, withRead.id);
    const resWithRead = await request('DELETE', `/api/nen-campaigns/columns/${withRead.id}?lineAccountId=${ACCOUNT_A}`);
    expect(resWithRead.status).toBe(409);
    expect(await resWithRead.json()).toMatchObject({ success: false, code: 'column_not_draft' });
    expect(sqlite.prepare(`SELECT id FROM nen_columns WHERE id = ?`).get(withRead.id)).toBeDefined();
  });

  test('閲覧のみ（viewer）は 403、別アカウントは 404 で削除しない', async () => {
    const draft = await createDraft();
    const viewerRes = await request('DELETE', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`, undefined, 'viewer');
    expect(viewerRes.status).toBe(403);

    const otherRes = await request('DELETE', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_B}`);
    expect(otherRes.status).toBe(404);
    expect(sqlite.prepare(`SELECT id FROM nen_columns WHERE id = ?`).get(draft.id)).toBeDefined();
  });
});
