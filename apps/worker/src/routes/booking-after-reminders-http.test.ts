import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createTestD1, type SqliteD1 } from '../test-utils/d1-sqlite.js';
import type { Env } from '../worker-env.js';
import { processDueReminders } from '../features/booking/booking-reminders.js';

vi.mock('../services/account-access.js', () => ({ canAccessAllLineAccounts: vi.fn(async () => true) }));
const { default: booking } = await import('./booking.js');
let db: SqliteD1;
const waits: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => { waits.push(p); }, passThroughOnException() {} } as ExecutionContext;
beforeEach(() => {
  db = createTestD1();
  db.raw.exec(`
    INSERT INTO line_accounts (id,channel_id,name,channel_access_token,channel_secret) VALUES ('a','ch','QA-1209','token','secret');
    INSERT INTO friends (id,line_user_id,line_account_id,display_name) VALUES ('f','U-test','a','QA-1209');
    INSERT INTO menus (id,line_account_id,name,duration_minutes,base_price) VALUES ('m','a','QA-1209',60,0);
    INSERT INTO staff (id,line_account_id,name,display_name) VALUES ('s','a','QA-1209','QA-1209');
    INSERT INTO bookings (id,line_account_id,friend_id,menu_id,staff_id,starts_at,ends_at,block_ends_at,status,price_at_booking,requested_at)
      VALUES ('b','a','f','m','s','2999-01-12T10:00:00Z','2999-01-12T11:00:00Z','2999-01-12T11:00:00Z','confirmed',0,'2026-12-09T00:00:00Z');
    INSERT INTO booking_reminders (id,booking_id,kind,scheduled_at,status) VALUES
      ('r1','b','day_before','2026-12-09T00:00:00Z','pending'),
      ('r2','b','hours_before','2026-12-09T01:00:00Z','failed'),
      ('sent','b','day_before','2026-12-08T00:00:00Z','sent');
  `);
});
afterEach(async () => { await Promise.allSettled(waits.splice(0)); db.raw.close(); });
function app() {
  const a = new Hono<Env>();
  a.use('*', async (c,next) => { c.set('staff',{id:'owner',name:'店長',role:'owner',readOnly:false}); await next(); });
  a.route('/',booking); return a;
}
for (const [path, body] of [
  ['/api/booking/admin/requests/b', {action:'complete'}],
  ['/api/booking/admin/requests/b', {action:'cancel'}],
  ['/api/booking/admin/bookings/b/visit', {kind:'visited'}],
  ['/api/booking/admin/bookings/b/visit', {kind:'no_show'}],
] as const) {
  test(`${JSON.stringify(body)} closes pending/failed reminders and preserves sent history`, async () => {
    const res = await app().request(`${path}?account_id=a`,{method:path.endsWith('/visit')?'POST':'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}, {DB:db.db} as Env['Bindings'],ctx);
    expect(res.status).toBe(200);
    expect(db.raw.prepare('SELECT id,status FROM booking_reminders ORDER BY id').all()).toEqual([
      {id:'r1',status:'cancelled'},{id:'r2',status:'cancelled'},{id:'sent',status:'sent'},
    ]);
    const sender = vi.fn(async () => {});
    await processDueReminders(db.db,{now:new Date('2026-12-10T00:00:00Z'),sender});
    expect(sender).not.toHaveBeenCalled();
  });
}
test('cron cleans up old terminal reservations without sending', async () => {
  db.raw.exec("UPDATE bookings SET status='completed'");
  const sender = vi.fn(async () => {});
  await processDueReminders(db.db,{now:new Date('2026-12-10T00:00:00Z'),sender});
  expect(db.raw.prepare("SELECT COUNT(*) n FROM booking_reminders WHERE status IN ('pending','failed')").get()).toEqual({n:0});
  expect(sender).not.toHaveBeenCalled();
});

test('undoing a visit restores only future reminders closed by that visit', async () => {
  db.raw.exec("UPDATE booking_reminders SET scheduled_at='2999-01-10T10:00:00Z',last_error='original' WHERE status IN ('pending','failed')");
  const a=app(); const env={DB:db.db} as Env['Bindings'];
  const marked = await a.request('/api/booking/admin/bookings/b/visit?account_id=a', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'visited'})},env,ctx);
  expect(marked.status).toBe(200);
  const undone = await a.request('/api/booking/admin/bookings/b/visit?account_id=a',{method:'DELETE'},env,ctx);
  expect(undone.status).toBe(200);
  expect(db.raw.prepare("SELECT id,status,last_error FROM booking_reminders WHERE id IN ('r1','r2') ORDER BY id").all()).toEqual([
    {id:'r1',status:'pending',last_error:'original'}, {id:'r2',status:'failed',last_error:'original'},
  ]);
});

test('detail completion followed by undo restores future legacy reminder states and errors', async () => {
  db.raw.exec("UPDATE booking_reminders SET scheduled_at='2999-01-10T10:00:00Z',last_error='original' WHERE status IN ('pending','failed')");
  const a=app(), env={DB:db.db} as Env['Bindings'];
  expect((await a.request('/api/booking/admin/requests/b?account_id=a',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'complete'})},env,ctx)).status).toBe(200);
  expect((await a.request('/api/booking/admin/bookings/b/visit?account_id=a',{method:'DELETE'},env,ctx)).status).toBe(200);
  expect(db.raw.prepare("SELECT id,status,last_error FROM booking_reminders WHERE id IN ('r1','r2') ORDER BY id").all()).toEqual([
    {id:'r1',status:'pending',last_error:'original'},{id:'r2',status:'failed',last_error:'original'},
  ]);
});
