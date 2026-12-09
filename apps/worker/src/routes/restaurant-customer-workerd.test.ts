import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Miniflare } from 'miniflare';
import { redirectWorker } from '../test-utils/workerd-redirect.js';

let worker: Miniflare;
beforeAll(async () => {
  worker = await redirectWorker(`
    import { restaurantCustomerBooking } from './routes/restaurant-customer-booking.ts';
    export default { fetch(request, env, ctx) {
      return restaurantCustomerBooking.fetch(request, { ...env, DEPLOY_ENV:'test', RESTAURANT_TEST_ENABLED:'true' }, ctx);
    } };
  `, { d1: true, destinationScript: `
    let stolen = 0;
    export default { async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === '/seen') return Response.json({ stolen });
      if (url.hostname !== 'api.line.me') { stolen++; return Response.json({ sub:'Ufixture',aud:'login',exp:9999999999 }); }
      if (url.pathname !== '/oauth2/v2.1/verify' || request.method !== 'POST') return new Response(null,{status:400});
      const form = new URLSearchParams(await request.text());
      if(form.get('client_id') !== 'login') return new Response(null,{status:400});
      const token = form.get('id_token');
      if(token === 'redirect') return new Response(null,{status:302,headers:{Location:'https://other.test/stolen'}});
      if(token === 'invalid') return new Response(null,{status:400});
      return Response.json({ sub:token === 'unknown'?'Uother':'Ufixture',aud:token === 'wrong-aud'?'other-login':'login',exp:token === 'expired'?1:9999999999 });
    } }
  ` });
  const db = await worker.getD1Database('DB');
  const sql = readFileSync(resolve(process.cwd(), '../../packages/db/bootstrap.sql'), 'utf8')
    .split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');
  const statements = sql.split('\n').reduce<string[]>((out, line) => {
    const last = out.length - 1;
    out[last] = out[last] ? `${out[last]}\n${line}` : line;
    if (line.trimEnd().endsWith(';')) out.push('');
    return out;
  }, ['']).map(s => s.trim()).filter(Boolean);
  for(let i=0;i<statements.length;i+=50) await db.batch(statements.slice(i,i+50).map(s=>db.prepare(s)));
  await db.batch([
    db.prepare(`UPDATE tenants SET feature_packs='["restaurant"]'`),
    db.prepare(`INSERT INTO line_accounts(id,channel_id,name,channel_access_token,channel_secret,login_channel_id,liff_id) VALUES('account','channel','QA-1209-店','','','login','liff')`),
    db.prepare(`INSERT INTO users(id,display_name) VALUES('user','QA-1209-本人')`),
    db.prepare(`INSERT INTO friends(id,line_user_id,line_account_id,display_name,user_id) VALUES('friend','Ufixture','account','QA-1209-本人','user')`),
    db.prepare(`INSERT INTO rt_organizations(id,account_id,name) VALUES('org','account','QA-1209-店')`),
    db.prepare(`INSERT INTO rt_stores(id,organization_id,name,code,line_account_id) VALUES('store','org','QA-1209-店','store','account')`),
    db.prepare(`INSERT INTO rt_reservation_links(store_id,token) VALUES('store','entry')`),
    db.prepare(`INSERT INTO rt_menu_items(id,store_id,name,kind,price,status,duration_minutes) VALUES('course','store','QA-1209-コース','course',3000,'active',90)`),
  ]);
},120_000);
afterAll(async()=>{await worker?.dispose()});
const paths=['/api/liff/restaurant/link/entry','/api/liff/restaurant/courses?storeId=store','/api/liff/restaurant/menu?storeId=store'];
function get(path:string,token:string|null='good') {
  return worker.dispatchFetch('https://caller.test'+path+(path.includes('?')?'&':'?')+'liffId=liff', {headers:token?{Authorization:`Bearer ${token}`}:{}});
}
it('実workerdとD1で本人確認後に入口・コース・メニューを返す',async()=>{
  for(const path of paths){const r=await get(path);expect(r.status).toBe(200);expect(await r.json()).toMatchObject({success:true});}
});
it.each([null,'invalid','expired','wrong-aud','redirect'])('不正な本人確認 %s は拒否し、検証先の転送を追わない',async token=>{
  for(const path of paths)expect((await get(path,token)).status).toBe(401);
  expect(await (await (await worker.getWorker('destination')).fetch('https://fixture.test/seen')).json()).toEqual({stolen:0});
});
it('別のLINE利用者は友だち境界で拒否する',async()=>{expect((await get(paths[0],'unknown')).status).toBe(403)});
