import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { VisitStampSettings } from '@line-crm/shared';
import { createMileageRule, processPendingMileageEvents, saveMileageEarningRuleDraft, publishMileageEarningRule } from '@line-crm/db';
import { createTestD1, type SqliteD1 } from '../test-utils/d1-sqlite.js';
import { grantStamps, processVisitStampQueue, saveStampCard } from '../services/visit-stamps.js';
import type { Env } from '../worker-env.js';
vi.mock('../services/account-access.js', async (original) => ({
  ...await original<typeof import('../services/account-access.js')>(),
  canAccessAllLineAccounts: vi.fn(async (_db, _staff, ids: string[]) => ids.every(id => id === 'a')),
}));
const { default: booking } = await import('./booking.js');
const tenant='00000000-0000-4000-8000-000000000001';
const settings: VisitStampSettings = {mode:'visit',amountUnit:1000,maxPerVisit:10,firstVisitBonus:0,expiryMonths:null,timezone:'Asia/Tokyo',multipliers:[],rankMultipliers:[],rewards:[{id:'goal',name:'QA-409',stamps:10}]};
let f:SqliteD1;
let app:Hono<Env>;
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('external access forbidden'); }));
  f=createTestD1();
  f.raw.exec(`INSERT INTO line_accounts(id,channel_id,name,channel_access_token,channel_secret,tenant_id) VALUES ('a','ch-a','QA-409','fake','fake','${tenant}');
    INSERT INTO account_styles(line_account_id,style,selected_at,updated_at) VALUES ('a','salon','2026-12-09','2026-12-09');
    INSERT INTO friends(id,line_user_id,line_account_id) VALUES ('f','U-test','a');
    INSERT INTO staff(id,line_account_id,name,display_name) VALUES ('s','a','QA-409','QA-409');
    INSERT INTO menus(id,line_account_id,name,duration_minutes,base_price) VALUES ('m','a','QA-409',60,0);
    INSERT INTO bookings(id,line_account_id,friend_id,staff_id,menu_id,starts_at,ends_at,block_ends_at,status,price_at_booking,requested_at)
    VALUES ('b','a','f','s','m','2999-01-12T10:00:00Z','2999-01-12T11:00:00Z','2999-01-12T11:00:00Z','confirmed',0,'2026-12-09T00:00:00Z');`);
  app=new Hono<Env>();
  app.use('*',async(c,next)=>{c.set('staff',{id:'owner',name:'QA-409',role:'owner',readOnly:false});await next();});
  app.route('/',booking);
});
afterEach(()=>{f.raw.close();vi.unstubAllGlobals();});
const card = (active=true, overrides:Partial<VisitStampSettings>={}) => saveStampCard(f.db,tenant,{name:'QA-409',active,settings:{...settings,...overrides},accountIds:['a'],expectedVersion:0});
function request(path:string, method:string, body?:unknown) {
  return app.request(`${path}?account_id=a`,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})},{DB:f.db} as Env['Bindings']);
}
const complete=()=>request('/api/booking/admin/requests/b','PATCH',{action:'complete'});
const undo=()=>request('/api/booking/admin/bookings/b/visit','DELETE');
const balance=()=>Number((f.raw.prepare('SELECT COALESCE(SUM(delta),0) n FROM visit_stamp_entries').get() as {n:number}).n);
test('完了APIで即時に1つ付き、cronを重ねても増えない',async()=>{
  await card();const version=(f.raw.prepare("SELECT lock_version v FROM bookings WHERE id='b'").get() as {v:number}).v;expect((await complete()).status).toBe(200);expect(balance()).toBe(1);
  expect(f.raw.prepare("SELECT lock_version v FROM bookings WHERE id='b'").get()).toEqual({v:version+1});
  await processVisitStampQueue({DB:f.db} as Env['Bindings']);await processVisitStampQueue({DB:f.db} as Env['Bindings']);
  expect(balance()).toBe(1);
  expect(f.raw.prepare("SELECT COUNT(*) n FROM visit_stamp_entries WHERE kind='visit' AND visit_key='booking:b'").get()).toEqual({n:1});
});
test('来店ボタンからの完了も同じ仕組みで1つだけ付く',async()=>{
  await card();expect((await request('/api/booking/admin/bookings/b/visit','POST',{kind:'visited'})).status).toBe(200);expect(balance()).toBe(1);
});
test('完了→戻す→完了を繰り返しても自動分は1つ、手動分は取り消さない',async()=>{
  const c=await card();
  await grantStamps(f.db,{cardId:c.id,friendId:'f',accountId:'a',count:3,kind:'manual',reason:'QA-409 手押し',actorId:null,requestId:'manual-409',visitKey:'booking:b'});
  for(let i=0;i<3;i++){
    expect((await complete()).status).toBe(200);expect(balance()).toBe(4);
    expect((await undo()).status).toBe(200);expect(balance()).toBe(3);
  }
  expect((await complete()).status).toBe(200);await processVisitStampQueue({DB:f.db} as Env['Bindings']);expect(balance()).toBe(4);
  expect(f.raw.prepare("SELECT COUNT(*) n FROM visit_stamp_entries WHERE kind='visit'").get()).toEqual({n:1});
  expect(f.raw.prepare("SELECT COUNT(*) n FROM visit_stamp_entries r JOIN visit_stamp_entries e ON e.id=r.original_id WHERE e.kind='manual'").get()).toEqual({n:0});
});
for(const state of ['missing','inactive'] as const)test(`${state}のカードは何も付けずに成功する`,async()=>{
  if(state==='inactive')await card(false);
  expect((await complete()).status).toBe(200);expect(balance()).toBe(0);
  await processVisitStampQueue({DB:f.db} as Env['Bindings']);expect(balance()).toBe(0);
  expect((await undo()).status).toBe(200);expect(balance()).toBe(0);
});
test('店で来店スタンプを停止していると、カードがあっても付けない',async()=>{
  await card();f.raw.exec("INSERT INTO account_settings(line_account_id,key,value) VALUES ('a','feature.visit_stamps','false')");
  expect((await complete()).status).toBe(200);expect(balance()).toBe(0);
  expect((await undo()).status).toBe(200);expect(balance()).toBe(0);
});
test('同じ予約を同時に完了しても自動分は1つ',async()=>{
  await card();const results=await Promise.all([complete(),complete()]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);expect(balance()).toBe(1);
});
test('サロンの自動分は金額カード・初回ボーナス・倍率があっても決定どおり1つ',async()=>{
  await card(true,{mode:'amount',firstVisitBonus:5,multipliers:[{multiplier:2}]});
  expect((await complete()).status).toBe(200);expect(balance()).toBe(1);
});
test('カードを停止してから完了を戻しても、自動分だけ取り消せる',async()=>{
  const c=await card();await complete();expect(balance()).toBe(1);
  f.raw.prepare('UPDATE visit_stamp_cards SET active=0 WHERE id=?').run(c.id);
  expect((await undo()).status).toBe(200);expect(balance()).toBe(0);
});
test('マイルの決まりがなければ付けず、新しいルールも作らない',async()=>{
  await card();const before=f.raw.prepare('SELECT COUNT(*) n FROM mileage_rules').get();
  await complete();await processPendingMileageEvents(f.db,{limit:10});
  expect(f.raw.prepare('SELECT COUNT(*) n FROM mileage_ledger').get()).toEqual({n:0});
  expect(f.raw.prepare('SELECT COUNT(*) n FROM mileage_rules').get()).toEqual(before);
});
test('既存の予約完了マイルルールだけを使い、再完了でも二重に付けない',async()=>{
  await card();const rule=await createMileageRule(f.db,{name:'QA-409 来店',eventType:'booking_completed',source:'booking',amount:7,lineAccountId:'a',initialStatus:'available'});
  await saveMileageEarningRuleDraft(f.db,{ruleId:rule.id,lineAccountId:'a',expectedVersion:null,draft:{name:'QA-409 来店',eventType:'booking_completed',source:'booking',amount:7,initialStatus:'available',validFrom:null,validUntil:null,expiresAfterDays:null,cancellationEventTypes:[],targetConditions:null,sortOrder:0,notification:{enabled:false,messageTemplate:''}}});
  await publishMileageEarningRule(f.db,{ruleId:rule.id,lineAccountId:'a',expectedVersion:1,idempotencyKey:'qa409-rule'});
  await complete();await processPendingMileageEvents(f.db,{limit:10});
  expect(f.raw.prepare('SELECT COALESCE(SUM(amount),0) n FROM mileage_ledger').get()).toEqual({n:7});
  await undo();await complete();await processPendingMileageEvents(f.db,{limit:10});
  expect(f.raw.prepare('SELECT COALESCE(SUM(amount),0) n FROM mileage_ledger').get()).toEqual({n:7});
});

for(const style of ['consult','standard','ec','lesson','restaurant',null]) test(`style ${style}: no salon completion stamp or salon mileage event`,async()=>{
  await card();
  if(style)f.raw.prepare("UPDATE account_styles SET style=? WHERE line_account_id='a'").run(style);
  else f.raw.exec("DELETE FROM account_styles WHERE line_account_id='a'");
  expect((await complete()).status).toBe(200);expect(balance()).toBe(0);
  expect(f.raw.prepare("SELECT COUNT(*) n FROM engagement_events WHERE event_type='booking_completed' AND json_extract(metadata,'$.bookingType')='salon'").get()).toEqual({n:0});
  await processPendingMileageEvents(f.db,{limit:10});expect(f.raw.prepare('SELECT COUNT(*) n FROM mileage_ledger').get()).toEqual({n:0});
});

test('面談の明示された既存マイルルールは、面談の属性で適用しスタンプは付けない',async()=>{
  f.raw.exec("UPDATE account_styles SET style='consult' WHERE line_account_id='a'");
  const rule=await createMileageRule(f.db,{name:'QA-409 面談完了',eventType:'booking_completed',source:'booking',amount:7,lineAccountId:'a',initialStatus:'available'});
  await saveMileageEarningRuleDraft(f.db,{ruleId:rule.id,lineAccountId:'a',expectedVersion:null,draft:{name:'QA-409 面談完了',eventType:'booking_completed',source:'booking',amount:7,initialStatus:'available',validFrom:null,validUntil:null,expiresAfterDays:null,cancellationEventTypes:[],targetConditions:null,sortOrder:0,notification:{enabled:false,messageTemplate:''}}});
  await publishMileageEarningRule(f.db,{ruleId:rule.id,lineAccountId:'a',expectedVersion:1,idempotencyKey:'qa409-consult-rule'});
  expect((await complete()).status).toBe(200);expect(balance()).toBe(0);
  await processPendingMileageEvents(f.db,{limit:10});expect(f.raw.prepare('SELECT COALESCE(SUM(amount),0) n FROM mileage_ledger').get()).toEqual({n:7});
  expect(f.raw.prepare("SELECT json_extract(metadata,'$.bookingType') kind FROM engagement_events WHERE event_type='booking_completed'").get()).toEqual({kind:'consult'});
});
