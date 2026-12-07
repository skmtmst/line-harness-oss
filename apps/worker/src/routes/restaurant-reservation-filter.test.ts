import { seedRestaurantFixture as seedRestaurantData } from '../test-utils/restaurant-fixture.js';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { createTestD1, type SqliteD1 } from '../test-utils/d1-sqlite.js';

type MockStaff = {
  id: string;
  name: string;
  role: 'owner' | 'admin' | 'staff';
  access_level: 'full' | 'read_only';
  permission_keys: string;
  assigned_line_account_id: string | null;
  can_access_descendant_accounts: number;
  tenant_id?: string | null;
};

const authMocks = vi.hoisted(() => ({
  getPlatformSetting: async () => 'false',
  getStaffByApiKey: vi.fn(async (): Promise<MockStaff | null> => null),
  getStaffByAdminSession: vi.fn(async (): Promise<MockStaff | null> => null),
  lineAccounts: [] as Array<Record<string, unknown>>,
}));

vi.mock('@line-crm/db', async () => {
  const actual = await vi.importActual<typeof import('@line-crm/db')>('@line-crm/db');
  return {
    ...actual,
    getStaffByApiKey: authMocks.getStaffByApiKey,
    getStaffByAdminSession: authMocks.getStaffByAdminSession,
    getLineAccounts: vi.fn(async () => authMocks.lineAccounts),
    getLineAccountScopeEntries: vi.fn(async () => authMocks.lineAccounts),
  };
});

const { authMiddleware } = await import('../middleware/auth.js');
const { restaurantTest } = await import('./restaurant-test.js');
type Env = import('../index.js').Env;

const here = dirname(fileURLToPath(import.meta.url));
let testDb: SqliteD1;
let env: Env['Bindings'];

function app() {
  const instance = new Hono<Env>();
  instance.use('*', authMiddleware);
  instance.route('/', restaurantTest);
  return instance;
}

function request(path: string) {
  return app().request(path, {
    headers: { Authorization: 'Bearer owner-key' },
  }, env);
}

beforeEach(() => {
  authMocks.getStaffByApiKey.mockReset().mockResolvedValue(null);
  authMocks.getStaffByAdminSession.mockReset().mockResolvedValue(null);
  authMocks.lineAccounts = [
    { id: 'account-1', name: '統括', is_active: 1, channel_access_token: 'token-1' },
    { id: 'account-2', name: '店舗A', is_active: 1, channel_access_token: 'token-2' },
    { id: 'account-3', name: '店舗B', is_active: 1, channel_access_token: 'token-3' },
  ];
  testDb = createTestD1({ loginPolicy: 'off' });
  testDb.raw.exec(readFileSync(join(here, '../../../../packages/db/migrations/168_restaurant_test_foundation.sql'), 'utf8'));
  testDb.raw.exec(readFileSync(join(here, '../../../../packages/db/migrations/175_restaurant_terms_agreement.sql'), 'utf8'));
  testDb.raw.prepare(`UPDATE tenants SET feature_packs = '["restaurant"]' WHERE id = '00000000-0000-4000-8000-000000000001'`).run();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    endpoint: 'https://worker.example.test/webhook',
    active: true,
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  env = {
    DB: testDb.db,
    API_KEY: 'owner-key',
    IMAGES: {} as R2Bucket,
    RAW_MAIL: {} as R2Bucket,
    ASSETS: {} as Fetcher,
    RESTAURANT_INTAKE_DOMAIN: 'intake.example.test',
    DEPLOY_ENV: 'test',
    RESTAURANT_TEST_ENABLED: 'true',
    LINE_CHANNEL_SECRET: 'unused',
    LINE_CHANNEL_ACCESS_TOKEN: 'unused',
    LIFF_URL: 'https://example.test',
    LINE_CHANNEL_ID: 'unused',
    LINE_LOGIN_CHANNEL_ID: 'unused',
    LINE_LOGIN_CHANNEL_SECRET: 'unused',
    WORKER_URL: 'https://worker.example.test',
    LINE_CREDENTIAL_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  };
  seedRestaurantData(testDb);
});

describe('予約台帳の名前・電話番号検索フィルタ', () => {
  it('名前と表記ゆれ電話番号で予約一覧と総件数を絞り込み、他店舗の予約を混ぜない', async () => {
    const stores = testDb.raw.prepare('SELECT id, line_account_id FROM rt_stores ORDER BY code').all() as Array<{ id: string; line_account_id: string | null }>;
    const storeA = stores.find((s) => s.line_account_id === 'account-2') ?? stores[0];
    const storeB = stores.find((s) => s.id !== storeA.id) ?? stores[1];
    testDb.raw.prepare('DELETE FROM rt_reservations').run();

    const insert = testDb.raw.prepare(`INSERT INTO rt_reservations
      (id, store_id, source, customer_name, customer_phone, guest_count, starts_at, ends_at, status, sync_direction)
      VALUES (?, ?, 'phone', ?, ?, 2, ?, ?, 'confirmed', 'inbound_only')`);
    insert.run('r-yamada', storeA.id, '山田 太郎', '090-1234-5678', '2026-10-15T09:00:00.000Z', '2026-10-15T11:00:00.000Z');
    insert.run('r-sato', storeA.id, '佐藤 花子', '08098765432', '2026-10-15T10:00:00.000Z', '2026-10-15T12:00:00.000Z');
    insert.run('r-other-store', storeB.id, '山田 次郎', '090-1234-5678', '2026-10-15T09:30:00.000Z', '2026-10-15T11:30:00.000Z');

    const accountParam = encodeURIComponent(storeA.line_account_id ?? 'account-2');

    // 名前（空白なしでも一致）
    const byName = await request(`/api/restaurant-test/snapshot?account_id=${accountParam}&reservationSearch=${encodeURIComponent('山田太郎')}`);
    expect(byName.status).toBe(200);
    const byNameJson = await byName.json() as { data: { reservations: Array<{ id: string }>; reservationTotal: number } };
    expect(byNameJson.data.reservationTotal).toBe(1);
    expect(byNameJson.data.reservations.map((r) => r.id)).toEqual(['r-yamada']);

    // 全角数字・括弧入りの電話番号でハイフン無し保存値に一致
    const byFullWidthPhone = await request(`/api/restaurant-test/snapshot?account_id=${accountParam}&reservationSearch=${encodeURIComponent('０８０（９８７６）５４３２')}`);
    expect(byFullWidthPhone.status).toBe(200);
    const byPhoneJson = await byFullWidthPhone.json() as { data: { reservations: Array<{ id: string }>; reservationTotal: number } };
    expect(byPhoneJson.data.reservationTotal).toBe(1);
    expect(byPhoneJson.data.reservations.map((r) => r.id)).toEqual(['r-sato']);

    // 区切り記号だけの入力で電話番号の空文字一致（全件ヒット）を起こさない
    const byDashes = await request(`/api/restaurant-test/snapshot?account_id=${accountParam}&reservationSearch=${encodeURIComponent('---')}`);
    expect(byDashes.status).toBe(200);
    const byDashesJson = await byDashes.json() as { data: { reservations: Array<{ id: string }>; reservationTotal: number } };
    expect(byDashesJson.data.reservationTotal).toBe(0);
    expect(byDashesJson.data.reservations).toEqual([]);

    // 100文字を超える検索語は400で拒否する
    const tooLong = await request(`/api/restaurant-test/snapshot?account_id=${accountParam}&reservationSearch=${'あ'.repeat(101)}`);
    expect(tooLong.status).toBe(400);
  });
});
