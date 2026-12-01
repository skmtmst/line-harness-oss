'use client'
import {useRef,type CSSProperties,type PointerEvent} from 'react'
import {Cigarette,CigaretteOff,Footprints} from 'lucide-react'
import {floorBoxCorners,floorBoxInside,floorBoxesOverlap,restaurantChairPositions,type RestaurantFloor,type ReservationBoardResource} from '@line-crm/shared'
import styles from './restaurant-floor-map.module.css'
type Box={x:number;y:number;width:number;height:number}
const CAPTION_FONT_SIZE=12
const LABEL_LINE_HEIGHT=18
const LABEL_PAD_X=4
const STROKE_INSET=1
const FIXTURE_GAP=Math.round(CAPTION_FONT_SIZE/2)
const MIN_TWO_LINE_WIDTH=CAPTION_FONT_SIZE*3+LABEL_PAD_X*2
const MIN_TWO_LINE_HEIGHT=LABEL_LINE_HEIGHT*2+STROKE_INSET*2
const TWO_LINE_INK_HALF=LABEL_LINE_HEIGHT-(LABEL_LINE_HEIGHT-CAPTION_FONT_SIZE)/2
const SINGLE_LINE_INK_HALF=CAPTION_FONT_SIZE/2+STROKE_INSET

function axisOffsets(center:number,min:number,max:number,step:number):number[] {
 if(min>max)return []
 const clamped=Math.min(max,Math.max(min,center))
 const out=[clamped]
 for(let delta=step;clamped-delta>=min||clamped+delta<=max;delta+=step){
  if(clamped-delta>=min)out.push(clamped-delta)
  if(clamped+delta<=max)out.push(clamped+delta)
 }
 return out
}

/** 卓名が隣の卓や椅子に重なるときだけ省略する。卓自体は動かさない。 */
export function floorTableCaptionFits(floor:RestaurantFloor,table:RestaurantFloor['tables'][number]):boolean {
 const angle=table.rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle)
 const centerX=table.width/2,centerY=table.height+24
 const rotatedX=centerX+(centerX-table.width/2)*c-(centerY-table.height/2)*s
 const rotatedY=table.height/2+(centerX-table.width/2)*s+(centerY-table.height/2)*c
 const caption={x:table.x+rotatedX-table.width/2,y:table.y+rotatedY-9,width:table.width,height:18,rotation:table.rotation}
 return !floor.tables.some(other=>other.id!==table.id&&other.visibleOnMap!==false&&floorBoxesOverlap(caption,{x:other.x-12,y:other.y-12,width:other.width+24,height:other.height+24,rotation:other.rotation}))
}

/** 細い窓や壁のラベルが帯本体・近くの卓と重ならない位置を返す。置ける場所が無ければ null（title に残す）。 */
export function fixtureLabelPosition(floor:Pick<RestaurantFloor,'width'|'height'|'tables'|'fixtures'>,fixture:RestaurantFloor['fixtures'][number],labelText='窓'):{x:number;y:number}|null {
 const labelW=Math.max(LABEL_LINE_HEIGHT,labelText.length*CAPTION_FONT_SIZE+LABEL_PAD_X*2)
 const labelH=LABEL_LINE_HEIGHT
 const halfW=labelW/2,halfH=labelH/2
 const cx=fixture.x+fixture.width/2,cy=fixture.y+fixture.height/2
 const clampX=(v:number)=>Math.min(floor.width-halfW,Math.max(halfW,v))
 const clampY=(v:number)=>Math.min(floor.height-halfH,Math.max(halfH,v))
 const visibleTables=floor.tables.filter(t=>t.visibleOnMap!==false)
 const otherFixtures=floor.fixtures.filter(other=>other.id!==fixture.id)
 const fits=(x:number,y:number,allowOwn:boolean)=>{
  const box={x:x-halfW,y:y-halfH,width:labelW,height:labelH,rotation:0}
  if(!floorBoxInside(box,floor.width,floor.height))return false
  if(!allowOwn&&floorBoxesOverlap(box,{...fixture,rotation:0}))return false
  if(visibleTables.some(t=>floorBoxesOverlap(box,t)))return false
  if(otherFixtures.some(other=>floorBoxesOverlap(box,{...other,rotation:0})))return false
  return true
 }
 if(fixture.width>=labelW&&fixture.height>=labelH){
  const x=clampX(cx),y=clampY(cy)
  if(fits(x,y,true))return {x,y}
 }
 if(fixture.height<labelH&&fixture.width>=fixture.height){
  const inwardBelow=cy<=floor.height/2
  const inwardY=inwardBelow?fixture.y+fixture.height+FIXTURE_GAP+halfH:fixture.y-FIXTURE_GAP-halfH
  const outwardY=inwardBelow?fixture.y-FIXTURE_GAP-halfH:fixture.y+fixture.height+FIXTURE_GAP+halfH
  const xs=axisOffsets(cx,Math.max(halfW,fixture.x+halfW),Math.min(floor.width-halfW,fixture.x+fixture.width-halfW),labelW)
  for(const y of [inwardY,outwardY])for(const x of xs)if(fits(x,y,false))return {x,y}
  for(const x of [fixture.x-FIXTURE_GAP-halfW,fixture.x+fixture.width+FIXTURE_GAP+halfW])if(fits(x,clampY(cy),false))return {x,y:clampY(cy)}
  return null
 }
 if(fixture.width<labelW&&fixture.height>fixture.width){
  const inwardRight=cx<=floor.width/2
  const inwardX=inwardRight?fixture.x+fixture.width+FIXTURE_GAP+halfW:fixture.x-FIXTURE_GAP-halfW
  const outwardX=inwardRight?fixture.x-FIXTURE_GAP-halfW:fixture.x+fixture.width+FIXTURE_GAP+halfW
  const ys=axisOffsets(cy,Math.max(halfH,fixture.y+halfH),Math.min(floor.height-halfH,fixture.y+fixture.height-halfH),labelH)
  for(const x of [inwardX,outwardX])for(const y of ys)if(fits(x,y,false))return {x,y}
  for(const y of [fixture.y-FIXTURE_GAP-halfH,fixture.y+fixture.height+FIXTURE_GAP+halfH])if(fits(clampX(cx),y,false))return {x:clampX(cx),y}
  return null
 }
 for(const [x,y] of [[clampX(cx),fixture.y+fixture.height+FIXTURE_GAP+halfH],[clampX(cx),fixture.y-FIXTURE_GAP-halfH],[fixture.x+fixture.width+FIXTURE_GAP+halfW,clampY(cy)],[fixture.x-FIXTURE_GAP-halfW,clampY(cy)]])if(fits(x,y,false))return {x,y}
 return null
}

/** 座席表の卓の中に文字を収める枠を計算する。狭い卓や小さい円卓では1行にして全文を aria-label・title に残す。 */
export function floorTableTextLayout(table:Pick<RestaurantFloor['tables'][number],'width'|'height'|'shape'>):{x:number;width:number;labelY:number;capacityY:number|null} {
 if(table.shape==='circle'){
  const diameter=Math.min(table.width,table.height),radius=Math.max(1,diameter/2-STROKE_INSET)
  const twoLineChord=radius>TWO_LINE_INK_HALF?Math.floor(2*Math.sqrt(radius*radius-TWO_LINE_INK_HALF*TWO_LINE_INK_HALF)):0
  if(diameter>=MIN_TWO_LINE_HEIGHT&&twoLineChord>=MIN_TWO_LINE_WIDTH)return {x:(table.width-twoLineChord)/2,width:twoLineChord,labelY:table.height/2-LABEL_LINE_HEIGHT,capacityY:table.height/2}
  const singleLineChord=radius>SINGLE_LINE_INK_HALF?Math.max(LABEL_LINE_HEIGHT,Math.floor(2*Math.sqrt(radius*radius-SINGLE_LINE_INK_HALF*SINGLE_LINE_INK_HALF))):Math.max(LABEL_LINE_HEIGHT,Math.floor(diameter))
  const width=Math.min(table.width,singleLineChord)
  return {x:(table.width-width)/2,width,labelY:table.height/2-LABEL_LINE_HEIGHT/2,capacityY:null}
 }
 if(table.width>=MIN_TWO_LINE_WIDTH&&table.height>=MIN_TWO_LINE_HEIGHT)return {x:0,width:table.width,labelY:table.height/2-LABEL_LINE_HEIGHT,capacityY:table.height/2}
 return {x:0,width:table.width,labelY:table.height/2-LABEL_LINE_HEIGHT/2,capacityY:null}
}

/** 表示の縮尺だけを変える。保存する座標・寸法は変えない。 */
export function floorTableViewBox(floor:RestaurantFloor):string {
 const points=floor.tables.flatMap(floorBoxCorners)
 if(!points.length)return `0 0 ${floor.width} ${floor.height}`
 const left=Math.max(0,Math.min(...points.map(p=>p.x))-24),top=Math.max(0,Math.min(...points.map(p=>p.y))-24)
 const width=Math.min(floor.width,Math.max(160,Math.max(...points.map(p=>p.x))+24-left))
 const height=Math.min(floor.height,Math.max(120,Math.max(...points.map(p=>p.y))+24-top))
 return `${Math.min(left,floor.width-width)} ${Math.min(top,floor.height-height)} ${width} ${height}`
}
/** 店の保存した寸法で描き、図面の編集と予約盤の読み取りで共用する。 */
export default function RestaurantFloorMap({floor,labels,onSelect,onChange,onFloorChange,onPan,canEdit=false,drawing=false,viewport,id,invalid,style,selectedId,penTableStyle=false,'aria-describedby':describedBy}:{floor:RestaurantFloor;labels:ReservationBoardResource[];onSelect:(id:string)=>void;onChange?:(tables:RestaurantFloor['tables'])=>void;onFloorChange?:(floor:RestaurantFloor)=>void;onPan?:(dx:number,dy:number)=>void;canEdit?:boolean;drawing?:boolean;viewport?:string;id?:string;invalid?:boolean;style?:CSSProperties;selectedId?:string;penTableStyle?:boolean;'aria-describedby'?:string}) {
 const svg=useRef<SVGSVGElement>(null),drag=useRef<{id:string;fixture:boolean;x:number;y:number;ox:number;oy:number}|null>(null),pan=useRef<{x:number;y:number;scale:number}|null>(null)
 const point=(e:{clientX:number;clientY:number})=>{const matrix=svg.current!.getScreenCTM()!;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());return {x:Math.round(p.x/10)*10,y:Math.round(p.y/10)*10}}
 const move=(id:string,fixture:boolean,x:number,y:number)=>{
  const fixtureItem=fixture?floor.fixtures.find(t=>t.id===id)??(id==='map-entrance'?entrance:undefined):undefined
  const moving=fixtureItem??(!fixture?floor.tables.find(t=>t.id===id):undefined);if(!moving)return
  const next={...moving,x:Math.min(floor.width-moving.width,Math.max(0,x)),y:Math.min(floor.height-moving.height,Math.max(0,y))}
  if(!floorBoxInside(next,floor.width,floor.height)||(!fixture&&floor.tables.some(t=>t.id!==id&&floorBoxesOverlap(next,t))))return
  if(fixture&&fixtureItem)onFloorChange?.({...floor,fixtures:floor.fixtures.some(t=>t.id===id)?floor.fixtures.map(t=>t.id===id?{...t,x:next.x,y:next.y}:t):[...floor.fixtures,{...fixtureItem,x:next.x,y:next.y}]})
  else onChange?.(floor.tables.map(t=>t.id===id?{...t,x:next.x,y:next.y}:t))
 }
 const start=(e:PointerEvent<SVGGElement>,id:string,fixture:boolean,t:Box)=>{if(!canEdit||drawing)return;e.stopPropagation();const p=point(e);drag.current={id,fixture,...p,ox:t.x,oy:t.y};e.currentTarget.setPointerCapture(e.pointerId)}
 const groups=[...new Set(floor.tables.map(t=>t.joinGroup).filter(Boolean))]
 const view=(viewport??`0 0 ${floor.width} ${floor.height}`).split(' ').map(Number)
 const entrance=floor.fixtures.find(f=>f.kind==='entrance')??{id:'map-entrance',kind:'entrance' as const,x:16,y:16,width:84,height:32}
 return <svg id={id} style={style} aria-invalid={invalid||undefined} aria-describedby={describedBy} tabIndex={canEdit?0:undefined} ref={svg} className={`${styles.map} ${penTableStyle?styles.penMode:''}`} viewBox={viewport??`0 0 ${floor.width} ${floor.height}`} role="group" aria-label={`${floor.name}の座席表`}
 onClick={e=>{if(canEdit&&drawing&&onFloorChange){const p=point(e);if(p.x>=0&&p.y>=0&&p.x<=floor.width&&p.y<=floor.height)onFloorChange({...floor,outline:[...floor.outline,p]})}}}
 onPointerDown={e=>{if(!onPan||e.target!==e.currentTarget)return;const box=e.currentTarget.getBoundingClientRect();pan.current={x:e.clientX,y:e.clientY,scale:view[2]/box.width};e.currentTarget.setPointerCapture(e.pointerId)}}
 onPointerMove={e=>{const panning=pan.current;if(panning){onPan?.((e.clientX-panning.x)*panning.scale,(e.clientY-panning.y)*panning.scale);panning.x=e.clientX;panning.y=e.clientY;return}const d=drag.current;if(!d)return;const p=point(e);move(d.id,d.fixture,d.ox+p.x-d.x,d.oy+p.y-d.y)}} onPointerUp={()=>{drag.current=null;pan.current=null}} onPointerCancel={()=>{drag.current=null;pan.current=null}}>
 {!penTableStyle?(floor.outline.length>2?<polygon className={styles.outline} points={floor.outline.map(p=>`${p.x},${p.y}`).join(' ')}/>:<rect className={styles.outline} x="1" y="1" width={floor.width-2} height={floor.height-2}/>):null}
 {drawing?<polyline className={styles.outline} points={floor.outline.map(p=>`${p.x},${p.y}`).join(' ')}/>:null}
 {/* 外周に接する細い窓・壁でも文字を切らず、帯や卓に重ねない。置けないときは title に残す。 */}
 {(penTableStyle&&!floor.fixtures.some(f=>f.kind==='entrance')?[...floor.fixtures,entrance]:floor.fixtures).map(f=>{const fixtureLabel=f.kind==='entrance'&&penTableStyle?'⋮⋮ 入口':({wall:'壁',entrance:'入口',kitchen:'厨房',toilet:'トイレ',window:'窓'}[f.kind]);const pos=fixtureLabelPosition(floor,f,fixtureLabel);return <g key={f.id} className={penTableStyle&&f.kind==='entrance'?styles.entrance:undefined} role={canEdit?'button':undefined} tabIndex={canEdit?0:undefined} aria-label={f.kind==='entrance'?'入口を移動':fixtureLabel} onClick={()=>{if(!drawing)onSelect('fixture:'+f.id)}} onPointerDown={e=>start(e,f.id,true,f)} onKeyDown={e=>{if(canEdit&&e.key.startsWith('Arrow')){e.preventDefault();move(f.id,true,f.x+(e.key==='ArrowLeft'?-10:e.key==='ArrowRight'?10:0),f.y+(e.key==='ArrowUp'?-10:e.key==='ArrowDown'?10:0))}}}><rect className={styles.fixture} x={f.x} y={f.y} width={f.width} height={f.height} rx={f.kind==='entrance'?6:0}/><title>{fixtureLabel}</title>{pos?<text x={pos.x} y={pos.y}>{fixtureLabel}</text>:null}</g>})}
 {groups.flatMap(group=>{const ts=floor.tables.filter(t=>t.joinGroup===group);return ts.slice(1).map(t=><line key={group+'-'+t.id} className={styles.join} x1={ts[0].x+ts[0].width/2} y1={ts[0].y+ts[0].height/2} x2={t.x+t.width/2} y2={t.y+t.height/2}/>)})}
 {penTableStyle?floor.tables.filter(t=>t.visibleOnMap!==false&&selectedId===t.id).map(t=><rect key={`selection-${t.id}`} className={styles.selection} transform={`translate(${t.x} ${t.y}) rotate(${t.rotation} ${t.width/2} ${t.height/2})`} x={-17} y={-18} width={t.width+34} height={t.height+32} rx={7}/>):null}
 {floor.tables.filter(t=>t.visibleOnMap!==false).map(t=>{const r=labels.find(l=>l.id===t.id);const screenSize=Math.min(t.width,t.height)*604/Math.max(1,view[2]);const showChairs=!penTableStyle||screenSize>=36;const showCapacity=!penTableStyle||screenSize>=42;const showMarks=!penTableStyle||screenSize>=54;const showCaption=(!penTableStyle||screenSize>=38||selectedId===t.id)&&(!penTableStyle||floorTableCaptionFits(floor,t));const chairs=penTableStyle&&showChairs?restaurantChairPositions({capacity:t.maxCapacity??r?.capacity??0,shape:t.seatType==='counter'?'counter':t.shape,orientation:t.width<t.height?'vertical':'horizontal',arrangement:t.chairArrangement,side:t.chairSide}):[];const labelText=r?.label??t.id;const capacityText=r?`${r.capacity}人卓${r.active===false?'・停止中':''}`:'—';const textLayout=penTableStyle?null:floorTableTextLayout(t);const fullTableLabel=r?`${labelText}・${capacityText}`:labelText;const tableAriaLabel=penTableStyle?`${labelText}${r?.active===false?' 停止中':''}`:fullTableLabel;const compactTitle=textLayout&&textLayout.capacityY===null?fullTableLabel:labelText;return <g key={t.id} className={`${r?.active===false?styles.stopped:styles.table} ${penTableStyle?styles.penTable:''} ${selectedId===t.id?styles.selectedTable:''}`} transform={`translate(${t.x} ${t.y}) rotate(${t.rotation} ${t.width/2} ${t.height/2})`} role="button" tabIndex={0} aria-label={tableAriaLabel} onClick={()=>{if(!drawing)onSelect(t.id)}} onPointerDown={e=>start(e,t.id,false,t)} onKeyDown={e=>{
 if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(t.id)}
 if(canEdit&&e.key.startsWith('Arrow')){e.preventDefault();move(t.id,false,t.x+(e.key==='ArrowLeft'?-10:e.key==='ArrowRight'?10:0),t.y+(e.key==='ArrowUp'?-10:e.key==='ArrowDown'?10:0))}
 }}>
 {chairs.map((chair,index)=>{if(chair.angle!==undefined){const radians=chair.angle*Math.PI/180;const radius=Math.min(t.width,t.height)/2+8;const cx=t.width/2+Math.cos(radians)*radius;const cy=t.height/2+Math.sin(radians)*radius;const chairWidth=20*(chair.scale??1)*Math.min(1,radius/38);return <rect key={index} className={styles.chair} x={cx-chairWidth/2} y={cy-3} width={chairWidth} height={6} rx="3" transform={`rotate(${chair.angle+90} ${cx} ${cy})`}/>};const horizontal=chair.side==='top'||chair.side==='bottom';const x=horizontal?chair.offset*t.width-10:chair.side==='left'?-10:t.width+4;const y=horizontal?chair.side==='top'?-10:t.height+4:chair.offset*t.height-10;return <rect key={index} className={styles.chair} x={x} y={y} width={horizontal?20:6} height={horizontal?6:20} rx="3"/>})}
 {t.shape==='circle'?<circle cx={t.width/2} cy={t.height/2} r={Math.min(t.width,t.height)/2}/>:<rect width={t.width} height={t.height} rx={penTableStyle?10:t.shape==='counter'?t.height/2:8}/>}
 <title>{penTableStyle?labelText:fullTableLabel}</title>
 {penTableStyle?<>
  {showCapacity?<text x={t.width/2} y={showMarks?t.height/2-8:t.height/2}>{r?`${t.minCapacity??1}〜${t.maxCapacity??r.capacity}名`:'—'}</text>:null}
  {showMarks?<g transform={`translate(${t.width/2-21.5} ${t.height/2+2})`} className={styles.seatMarks}>
   <rect className={t.smokingPolicy==='smoking'?styles.seatMarkBox:styles.seatMarkBoxProhibited} x={0.5} y={0.5} width={19} height={19} rx={2}/>
   {t.smokingPolicy==='smoking'?<Cigarette x={2.5} y={2.5} width={15} height={15} stroke="#9fa5aa"/>:<CigaretteOff x={2.5} y={2.5} width={15} height={15} stroke="#9fa5aa"/>}
   {t.smokingPolicy!=='smoking'?<line className={styles.seatMarkSlash} x1={1} y1={19} x2={19} y2={1}/>:null}
   <rect className={t.shoesAllowed===false?styles.seatMarkBoxProhibited:styles.seatMarkBox} x={23.5} y={0.5} width={19} height={19} rx={2}/>
   <Footprints x={25.5} y={2.5} width={15} height={15} stroke="#9fa5aa"/>
   {t.shoesAllowed===false?<line className={styles.seatMarkSlash} x1={24} y1={19} x2={42} y2={1}/>:null}
  </g>:null}
  {showCaption?<foreignObject x={0} y={t.height+15} width={t.width} height={LABEL_LINE_HEIGHT}><div className={`${styles.tableLabel} ${styles.tableCaption}`} title={labelText}>{labelText}</div></foreignObject>:null}
 </>:textLayout?<>
  <foreignObject x={textLayout.x} y={textLayout.labelY} width={textLayout.width} height={LABEL_LINE_HEIGHT}><div className={styles.tableLabel} title={compactTitle}>{labelText}</div></foreignObject>
  {textLayout.capacityY!==null?<foreignObject x={textLayout.x} y={textLayout.capacityY} width={textLayout.width} height={LABEL_LINE_HEIGHT}><div className={styles.tableLabel} title={capacityText}>{capacityText}</div></foreignObject>:null}
 </>:null}
 </g>})}</svg>
}
