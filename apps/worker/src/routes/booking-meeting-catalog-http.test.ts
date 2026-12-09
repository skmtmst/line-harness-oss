import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTestD1, type SqliteD1 } from '../test-utils/d1-sqlite.js';
import type { Env } from '../worker-env.js';
vi.mock('../services/account-access.js', () => ({ canAccessAllLineAccounts: vi.fn(async () => true) }));
const { default: booking } = await import('./booking.js');
const { styles } = await import('./styles.js');
let database: SqliteD1;
let app: Hono<Env>;
beforeEach(() => {
  database = createTestD1();
  database.raw.exec(`
    INSERT INTO line_accounts(id,channel_id,name,channel_access_token,channel_secret,liff_id)
      VALUES('a','channel','QA','token','secret','liff-a');
    INSERT INTO menus(id,line_account_id,name,duration_minutes,base_price)
      VALUES('m','a','QA',30,0);
  `);
  app = new Hono<Env>();
  app.use('*', async (c, next) => { c.set('staff', { id: 'owner', name: 'QA', role: 'owner', readOnly: false }); await next(); });
  app.route('/', styles);
  app.route('/', booking);
});
afterEach(() => database.raw.close());

test.each(['customer_choice', 'online', 'in_person'])('保存した会い方 %s が管理画面の編集用一覧とLIFFメニューにも返る', async (mode) => {
  const saved = await app.request('/api/dashboard/style/menus/m?account_id=a', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedVersion: 1, meetingMode: mode }),
  }, { DB: database.db });
  expect(saved.status).toBe(200);
  expect(database.raw.prepare('SELECT meeting_mode FROM menus WHERE id=?').get('m')).toEqual({ meeting_mode: mode });
  const adminResponse = await app.request('/api/booking/admin/menus?account_id=a', {}, { DB: database.db });
  expect(adminResponse.status).toBe(200);
  const adminBody = await adminResponse.json() as { menus: Array<{ id: string; meeting_mode: string }> };
  expect(adminBody.menus).toContainEqual(expect.objectContaining({ id: 'm', meeting_mode: mode }));
  const response = await app.request('/api/liff/booking/menus?liffId=liff-a', {}, { DB: database.db });
  expect(response.status).toBe(200);
  const body = await response.json() as { menus: Array<{ id: string; meeting_mode: string }> };
  expect(body.menus).toContainEqual(expect.objectContaining({ id: 'm', meeting_mode: mode }));
});
