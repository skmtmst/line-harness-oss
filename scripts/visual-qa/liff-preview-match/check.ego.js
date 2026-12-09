// ego-browser nodejs 用。冒頭に SPACE_ID / HOST_PAGE / REFERENCE_PAGE / OUTPUT を定義する。
// localhost の設定画面と独立した実部品の入口のみ操作する。実予約URLでは動かさない。
const fs=await import('node:fs/promises');
const assert=(await import('node:assert/strict')).default;
const t=await taskSpace(SPACE_ID),host=t.page(HOST_PAGE),reference=t.page(REFERENCE_PAGE);
assert.match(await host.url(),/^http:\/\/127\.0\.0\.1:4190\/settings\/customer-look/);
assert.match(await reference.url(),/^http:\/\/127\.0\.0\.1:4193\//);
const measureSource=await fs.readFile(MEASURE_SOURCE,'utf8');
const measureFn=measureSource.slice(measureSource.indexOf('function measureBooking'));
await fs.mkdir(OUTPUT,{recursive:true});
await host.cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
await reference.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:788,deviceScaleFactor:1,mobile:true});
const docExpression=p=>p===host?"document.querySelector('iframe').contentDocument":'document';
async function click(p,text){
 const expression=`(()=>{const d=${docExpression(p)};return [...d.querySelectorAll('button')].find(b=>(b.textContent.trim()===${JSON.stringify(text)}||b.getAttribute('aria-label')===${JSON.stringify(text)})&&!b.disabled)})()`;
 await p.waitForFunction(`${expression} != null`);
 await p.evaluate(`${expression}.click()`);
}
async function waitText(p,text){await p.waitForFunction(`(${docExpression(p)}).body.innerText.includes(${JSON.stringify(text)})`)}
async function select(kind,label){
 await host.click('loc=role:tab[name="予約の履歴"]');await host.click('loc=role:tab[name="予約"]');
 await host.click('loc=role:button[name="見本の予約の種類"]');await host.click(`loc=role:button[name="${label}"]`);
 await reference.goto(`http://127.0.0.1:4193/?kind=${kind}`);
 await reference.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:788,deviceScaleFactor:1,mobile:true});
}
const results=[];
async function capture(kind,step){
 for(const p of [host,reference])await p.evaluate(`(async()=>{const d=${docExpression(p)};await d.fonts.ready;d.defaultView.scrollTo(0,0);d.getAnimations().forEach(a=>{try{a.finish()}catch{}});await new Promise(r=>d.defaultView.requestAnimationFrame(r))})()`);
 const a=await host.evaluate(`(${measureFn})(${docExpression(host)})`),b=await reference.evaluate(`(${measureFn})(document)`);
 const diffs=a.flatMap((row,i)=>JSON.stringify(row)===JSON.stringify(b[i])?[]:[{i,preview:row,actual:b[i]}]);
 if(a.length!==b.length)diffs.push({count:[a.length,b.length]});
 await fs.writeFile(`${OUTPUT}/${kind}-${step}-diff.json`,JSON.stringify(diffs,null,2));
 results.push({kind,step,elements:a.length,differences:diffs.length});
 // 390pxの文書をそのまま撮る。枠への縮小だけを撮影中に外す（中のCSSは変更しない）。
 const saved=await host.evaluate(()=>{const f=document.querySelector('iframe'),value=f.getAttribute('style');f.style.cssText+=';position:fixed;left:16px;top:16px;transform:none;z-index:2147483647';return value});
 await host.screenshot({path:`${OUTPUT}/${kind}-${step}-preview.png`,clip:{x:16,y:16,width:390,height:788}});
 await host.evaluate(value=>document.querySelector('iframe').setAttribute('style',value),saved);
 await reference.screenshot({path:`${OUTPUT}/${kind}-${step}-actual.png`,clip:{x:0,y:0,width:390,height:788}});
 console.log(results.at(-1));
 assert.equal(diffs.length,0,`${kind}/${step}: actual CSS/DOM mismatch; see diff.json`);
}
for(const [kind,label] of [['salon','サロン'],['consult','面談']]){
 await select(kind,label);await waitText(host,kind==='salon'?'カット':'個別相談');await waitText(reference,kind==='salon'?'カット':'個別相談');
 await capture(kind,'menu');
 for(const p of [host,reference]){await p.evaluate(`(${docExpression(p)}).querySelector('li button').click()`);await click(p,'担当を選ぶ');await waitText(p,kind==='salon'?'担当スタッフ':'相談担当')}
 await capture(kind,'staff');
 for(const p of [host,reference]){await p.evaluate(`(${docExpression(p)}).querySelector('li button').click()`);await click(p,'日時を選ぶ');await waitText(p,'13:00')}
 await capture(kind,'datetime');
 for(const p of [host,reference]){await click(p,'13:00');await click(p,'内容を確かめる');await waitText(p,'この内容で予約を確定する')}
 await capture(kind,'confirm');
 for(const p of [host,reference]){
  if(kind==='consult')await p.evaluate(`(${docExpression(p)}).querySelector('input[value="in_person"]').click()`);
  await click(p,'この内容で予約を確定する');await waitText(p,'予約が確定しました');
 }
 await capture(kind,'done');
}
await select('restaurant','飲食店');for(const p of [host,reference])await waitText(p,'18:00');await capture('restaurant','pick');
for(const p of [host,reference]){await click(p,'18:00 空きあり');await click(p,'この時刻で進む');await waitText(p,'ご予約の内容')}
await capture('restaurant','confirm');
for(const p of [host,reference]){await click(p,'予約を確定する');await waitText(p,'ご予約を受け付けました')}
await capture('restaurant','done');
await select('event','イベント');for(const p of [host,reference])await waitText(p,'体験イベント');await capture('event','detail');
for(const p of [host,reference]){await p.evaluate(`(${docExpression(p)}).querySelector('.eb-slot-btn').click()`);await waitText(p,'予約内容のご確認')}
await capture('event','confirm');
for(const p of [host,reference]){await click(p,'予約をリクエスト');await waitText(p,'予約が確定しました')}
await capture('event','done');
await fs.writeFile(`${OUTPUT}/measurements.json`,JSON.stringify(results,null,2));
