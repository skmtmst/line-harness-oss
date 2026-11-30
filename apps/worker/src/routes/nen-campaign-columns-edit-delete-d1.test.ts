import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { Hono } from 'hono';
import { beforeEach, describe, expect, test, vi } from 'vitest';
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
let pendingTasks: Promise<unknown>[] = [];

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

async function request(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  role: 'owner' | 'admin' | 'staff' | 'viewer' = 'owner',
) {
  const env = { DB: db } as unknown as Env['Bindings'];
  const actualRole = role === 'viewer' ? 'staff' : role;
  const execCtx = {
    waitUntil(promise: Promise<unknown>) {
      pendingTasks.push(promise);
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  const response = await makeApp(actualRole, role === 'viewer').request(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }, env, execCtx);
  await Promise.all(pendingTasks.splice(0));
  return response;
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

function seedColumnDeliveryFixture() {
  sqlite.prepare(
    `INSERT INTO nen_campaign_settings (campaign_key, label, category, title, body_text, is_enabled, created_at, updated_at)
     VALUES ('column', 'NENコラム', 'column', '見出し', '本文', 1, '2026-01-01', '2026-01-01')`,
  ).run();
  for (const id of ['friend-1', 'friend-2']) {
    sqlite.prepare(
      `INSERT INTO friends (id, line_user_id, display_name, line_account_id, is_following, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, '2026-01-01', '2026-01-01')`,
    ).run(id, `U-${id}`, `友だち ${id}`, ACCOUNT_A);
  }
}

beforeEach(async () => {
  pendingTasks = [];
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
  test('下書きの題名・カテゴリ・抜粋・記事URL・画像URL・公開日を更新でき、監査記録（誰が・何を・どのコラムを）が残る', async () => {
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

    const audit = sqlite.prepare(
      `SELECT tenant_id, line_account_id, actor_principal_id, actor_role, action, target_kind, target_id, result, before_json, after_json
         FROM audit_events WHERE action = 'nen.column.update'`,
    ).all() as Array<Record<string, unknown>>;
    expect(audit).toEqual([{
      tenant_id: TENANT_ID,
      line_account_id: ACCOUNT_A,
      actor_principal_id: 'staff-owner',
      actor_role: 'owner',
      action: 'nen.column.update',
      target_kind: 'nen_column',
      target_id: draft.id,
      result: 'success',
      before_json: null,
      after_json: null,
    }]);
  });

  test('expectedUpdatedAt を省いたり null・空文字で送ったときは 400 で上書きしない', async () => {
    const draft = await createDraft();

    const omitted = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`, {
      title: '更新日時なしの更新',
      articleUrl: 'https://example.com/columns/venison-guide',
    });
    expect(omitted.status).toBe(400);

    const nulled = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`, {
      title: 'null更新日時の更新',
      articleUrl: 'https://example.com/columns/venison-guide',
      expectedUpdatedAt: null,
    });
    expect(nulled.status).toBe(400);

    const blank = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`, {
      title: '空文字更新日時の更新',
      articleUrl: 'https://example.com/columns/venison-guide',
      expectedUpdatedAt: '   ',
    });
    expect(blank.status).toBe(400);

    const row = sqlite.prepare(`SELECT title FROM nen_columns WHERE id = ?`).get(draft.id) as { title: string };
    expect(row.title).toBe('鹿肉の選び方');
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
      expectedUpdatedAt: draft.updatedAt,
    }, 'viewer');
    expect(viewerRes.status).toBe(403);

    const otherAccountRes = await request('PUT', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_B}`, {
      title: '別アカウントが変更',
      articleUrl: 'https://example.com/columns/venison-guide',
      expectedUpdatedAt: draft.updatedAt,
    });
    expect(otherAccountRes.status).toBe(404);
  });
});

describe('DELETE /api/nen-campaigns/columns/:id — 下書きコラムの削除と配信との競合', () => {
  test('未配信の下書きコラムを削除でき、行が無くなり監査記録（誰が・何を・どのコラムを）が残る', async () => {
    const draft = await createDraft();
    const res = await request('DELETE', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { id: draft.id } });
    const row = sqlite.prepare(`SELECT * FROM nen_columns WHERE id = ?`).get(draft.id);
    expect(row).toBeUndefined();

    const audit = sqlite.prepare(
      `SELECT tenant_id, line_account_id, actor_principal_id, actor_role, action, target_kind, target_id, result, before_json, after_json
         FROM audit_events WHERE action = 'nen.column.delete'`,
    ).all() as Array<Record<string, unknown>>;
    expect(audit).toEqual([{
      tenant_id: TENANT_ID,
      line_account_id: ACCOUNT_A,
      actor_principal_id: 'staff-owner',
      actor_role: 'owner',
      action: 'nen.column.delete',
      target_kind: 'nen_column',
      target_id: draft.id,
      result: 'success',
      before_json: null,
      after_json: null,
    }]);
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

  test('確認情報を省いた配信予約の直前に削除が割り込んだ場合、削除だけ通り配信の仕事は1件も作られない', async () => {
    seedColumnDeliveryFixture();
    const draft = await createDraft('競合テスト下書き', 'race-unconfirmed');
    const originalBatch = db.batch.bind(db);
    let deleteStatus = 0;
    const spy = vi.spyOn(db, 'batch').mockImplementation(async (statements) => {
      if (!deleteStatus) {
        const delRes = await request('DELETE', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`);
        deleteStatus = delRes.status;
      }
      return originalBatch(statements);
    });
    try {
      const deliverRes = await request('POST', `/api/nen-campaigns/columns/${draft.id}/deliver`, {
        accountId: ACCOUNT_A,
      });
      expect(deleteStatus).toBe(200);
      expect(deliverRes.status).toBe(404);
      expect(await deliverRes.json()).toMatchObject({ success: false, code: 'column_not_found' });
      expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM nen_delivery_jobs`).get()).toEqual({ n: 0 });
      expect(sqlite.prepare(`SELECT id FROM nen_columns WHERE id = ?`).get(draft.id)).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  test('確認情報つき配信予約の直前に削除が割り込んだ場合、削除だけ通り配信の仕事は1件も作られない', async () => {
    seedColumnDeliveryFixture();
    const draft = await createDraft('競合テスト確認つき', 'race-confirmed');
    const previewRes = await request('GET', `/api/nen-campaigns/columns/${draft.id}/send-preview?lineAccountId=${ACCOUNT_A}`);
    expect(previewRes.status).toBe(200);
    const preview = await previewRes.json() as { data: { recipientCount: number; confirmationToken: string } };
    const originalBatch = db.batch.bind(db);
    let deleteStatus = 0;
    const spy = vi.spyOn(db, 'batch').mockImplementation(async (statements) => {
      if (!deleteStatus) {
        const delRes = await request('DELETE', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`);
        deleteStatus = delRes.status;
      }
      return originalBatch(statements);
    });
    try {
      const deliverRes = await request('POST', `/api/nen-campaigns/columns/${draft.id}/deliver`, {
        accountId: ACCOUNT_A,
        recipientCount: preview.data.recipientCount,
        confirmationToken: preview.data.confirmationToken,
      });
      expect(deleteStatus).toBe(200);
      expect(deliverRes.status).toBe(409);
      expect(await deliverRes.json()).toMatchObject({ success: false, code: 'COLUMN_CONFIRMATION_CHANGED' });
      expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM nen_delivery_jobs`).get()).toEqual({ n: 0 });
      expect(sqlite.prepare(`SELECT id FROM nen_columns WHERE id = ?`).get(draft.id)).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });

  test('配信予約が先に確定したあとの削除は 409 で拒否され、仕事もコラムも残る', async () => {
    seedColumnDeliveryFixture();
    const draft = await createDraft('先に予約された下書き', 'deliver-first');
    const deliverRes = await request('POST', `/api/nen-campaigns/columns/${draft.id}/deliver`, {
      accountId: ACCOUNT_A,
    });
    expect(deliverRes.status).toBe(200);
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM nen_delivery_jobs`).get()).toEqual({ n: 2 });

    const delRes = await request('DELETE', `/api/nen-campaigns/columns/${draft.id}?lineAccountId=${ACCOUNT_A}`);
    expect(delRes.status).toBe(409);
    expect(await delRes.json()).toMatchObject({ success: false, code: 'column_not_draft' });
    expect(sqlite.prepare(`SELECT id, delivery_status FROM nen_columns WHERE id = ?`).get(draft.id)).toEqual({
      id: draft.id,
      delivery_status: 'queued',
    });
    expect(sqlite.prepare(`SELECT COUNT(*) AS n FROM nen_delivery_jobs`).get()).toEqual({ n: 2 });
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
