import css from '../styles/energy.css' with {type:'text'}
import {usageSheet} from './usage-sheet.js'
import {calendarMonth} from '../logic/cards.mjs'

// All HA content enters the DOM as text. The paths and button keys are local.
const icons={
 home:'M2 10.2 10.6 3a2.2 2.2 0 0 1 2.8 0l8.6 7.2M4.4 8.6v10.1a2 2 0 0 0 2 2h11.2a2 2 0 0 0 2-2V8.6M13.2 8.2 9 13.5h6l-4.2 5',
 charge:'M2 21h14M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M10 7l-3 4h4l-3 4M14 11h1.4a2 2 0 0 1 2 2v3.6a1.9 1.9 0 0 0 3.8 0V8.8M18.5 3.2v3m3-3v3M18 6.2h4v1a2 2 0 0 1-4 0z',
 gas:'M12 21.6a8 8 0 0 1-8-8c0-2.1.8-4.2 2.4-6.2.1 1.2.6 2.3 1.5 3.2C9.8 8.5 11 6 10.5 2c4.3 2.2 6.4 5.6 6.5 8.3.7-.4 1.4-1.1 1.7-1.9 1 1.7 1.3 3.4 1.3 5.2a8 8 0 0 1-8 8Zm0-.2a3.3 3.3 0 0 1-3.3-3.3c0-1.9 1.9-3.1 3.5-5.7 1 2.2 3.1 3.7 3.1 5.7a3.3 3.3 0 0 1-3.3 3.3Z',
 water:'M12 2C9 6.1 4.8 10 4.8 14.3a7.2 7.2 0 0 0 14.4 0C19.2 10 15 6.1 12 2ZM8.3 14.3c0 1.8 1.1 3.2 2.9 3.7',
 close:'M6 6l12 12M18 6 6 18'
}
const svg=key=>'<svg class="energy-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[key]+'"/></svg>'
const order=['home','charge','gas','water']
const detailFormat=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2})
const shortFormat=[0,1,2].map(maximumFractionDigits=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits,useGrouping:false}))
function number(value,short=false){
 if(!Number.isFinite(value))return '—'
 if(value>0&&value<.01)return '<0.01'
 if(!short)return detailFormat.format(value)
 const x=Math.abs(value)
 return shortFormat[x>=10000?0:x>=1000?1:2].format(value)
}
function put(el,value){
 const s=String(value??'')
 if(el.textContent!==s)el.textContent=s
}

export function mountEnergy(viewport,{onOpen,inspect,getStates,timeZone,config}={}){
 const doc=viewport.ownerDocument
 const root=doc.createElement('div')
 root.className='energy-layer'
 root.hidden=true
 const style=doc.createElement('style')
 style.textContent=css
 root.innerHTML='<div class="energy-rail" role="group" aria-label="能源用量">'+
  order.map(key=>'<button type="button" data-energy="'+key+'" aria-expanded="false" aria-controls="energy-detail" hidden>'+
   '<span>'+svg(key)+'<em></em></span><b></b><small></small></button>').join('')+
  '</div><section id="energy-detail" role="region" aria-labelledby="energy-title" hidden>'+
  '<div class="energy-head"><strong id="energy-title"></strong><button type="button" aria-label="关闭能源详情">'+svg('close')+'</button></div>'+
  '<div class="energy-readings" tabindex="0"><div class="energy-period"></div>'+
  '<div class="energy-amount"><b></b><span></span></div>'+
  '<div class="usage-links"><button type="button" class="usage-link" hidden><span></span><svg viewBox="0 0 20 20"><path d="m7 4 6 6-6 6"/></svg></button>'+
  '<button type="button" class="usage-link daily-link"><span>日分布</span><svg viewBox="0 0 20 20"><path d="m7 4 6 6-6 6"/></svg></button></div>'+
  '<dl></dl><p></p></div></section>'
 root.prepend(style)
 viewport.append(root)
 const rail=root.querySelector('.energy-rail'),panel=root.querySelector('#energy-detail')
 const buttons=new Map([...rail.children].map(b=>[b.dataset.energy,b]))
 const get=s=>panel.querySelector(s)
 const head=get('strong'),period=get('.energy-period'),total=get('b'),unit=get('span')
 const list=get('dl'),note=get('p'),body=get('.energy-readings'),cancel=get('button')
 const link=get('.usage-link'),dayLink=get('.daily-link'),usage=usageSheet(viewport.closest('main'),getStates,inspect,timeZone,config)
 link.addEventListener('click',()=>usage.open(active))
 dayLink.addEventListener('click',()=>{
  const row=rows.get(active)
  const key=active==='water'?Object.keys(config.subDeviceLabels||{}).find(k=>k.endsWith('_water')):active
  usage.open(key,row?.usageMonth||calendarMonth(Date.now(),timeZone),active==='water'?config.meters.water[key]:row?.entity)
 })
 let rows=new Map(),active='',dead=false
 const events=new AbortController(),opts={signal:events.signal}
 const bindings=new WeakMap()
 function bind(el,id,series,month){
  const previous=bindings.get(el)
  if(previous&&previous.id===id&&previous.series===series&&previous.month===month)return
  bindings.set(el,{id,series,month})
  el.tabIndex=id?0:-1
  el.toggleAttribute('data-daily',!!(id&&series))
  el.setAttribute('role',id?'button':'group')
  const open=()=>series?usage.open(series,month||calendarMonth(Date.now(),timeZone),id):inspect?.(id)
  el.onclick=id?ev=>{if(ev.isTrusted)open()}:null
  el.onkeydown=id?ev=>{if(ev.isTrusted&&['Enter',' '].includes(ev.key)){ev.preventDefault();open()}}:null
 }
 function render(row){
  bind(total.parentNode,row.entity,row.key==='water'?'':row.key,row.usageMonth)
  panel.dataset.energy=row.key
  put(head,row.label);put(period,row.period);period.hidden=!row.period
  put(total,number(row.value));put(unit,row.unit)
  link.hidden=!['home','water'].includes(row.key)
  put(link.firstElementChild,row.key==='water'?'用水分布':'用电分布')
  const waterKey=Object.keys(config.subDeviceLabels||{}).find(k=>k.endsWith('_water'))
  dayLink.hidden=row.key==='water'&&!waterKey
  put(dayLink.firstElementChild,row.key==='water'?config.subDeviceLabels?.[waterKey]+'日分布':'日分布')
  const details=row.details||[]
  // Keep the scroll position and focus during live updates, including charging.
  while(list.children.length>details.length)list.lastElementChild.remove()
  details.forEach(([name,value],i)=>{
   let item=list.children[i]
   if(!item){
    item=doc.createElement('div')
    item.append(doc.createElement('dt'),doc.createElement('dd'))
    list.append(item)
   }
   bind(item,row.links?.[name],row.daily?.[name],row.dailyMonths?.[name])
   put(item.firstElementChild,name);put(item.lastElementChild,value??'—')
  })
  put(note,row.note);note.hidden=!row.note
 }
 function close(restore=false){
  if(!active)return
  const last=buttons.get(active)
  active='';panel.hidden=true
  last.setAttribute('aria-expanded','false')
  if(restore)last.focus({preventScroll:true})
 }
 function open(key){
  if(dead||!rows.has(key)||!buttons.has(key))return
  const changed=key!==active
  if(changed){
   close()
   onOpen?.(key)
   active=key
   const button=buttons.get(key)
   button.setAttribute('aria-expanded','true')
   // Scroll only the rail on short screens, never the dashboard.
   const y=button.offsetTop-rail.scrollTop
   if(y<0)rail.scrollTop+=y
   else if(y+button.offsetHeight>rail.clientHeight)rail.scrollTop+=y+button.offsetHeight-rail.clientHeight
  }
  render(rows.get(key))
  panel.hidden=false
  if(changed)body.scrollTop=0
 }
 function update(data){
  if(dead)return
  rows=new Map((data||[]).map(row=>[row.key,row]))
  usage.setPrices(rows)
  if(active&&!rows.has(active))close()
  root.hidden=!order.some(key=>rows.has(key))
  for(const [key,b] of buttons){
   const row=rows.get(key)
   b.hidden=!row
   if(key==='charge')b.dataset.tone=row?.tone||'off'
   if(!row)continue
   const value=number(row.value,true)
   put(b.querySelector('b'),value)
   b.classList.toggle('long-value',value.length>6)
   b.classList.toggle('no-reading',!Number.isFinite(row.value))
   const month=String(row.period||'').match(/(\d{1,2})\s*月/)
   const badge=row.badge??(key==='water'?'上期':month?+month[1]+'月':'本月')
   put(b.querySelector('em'),badge)
   put(b.querySelector('small'),row.unit)
   const desc=[row.label,row.session,key==='water'||!row.period||row.badge?badge:'',row.period,Number.isFinite(row.value)?number(row.value)+' '+row.unit:'暂无读数'].filter(Boolean).join('，')
   if(b.title!==desc){b.title=desc;b.setAttribute('aria-label',desc)}
   if(key===active)render(row)
  }
 }
 rail.addEventListener('click',ev=>{
  const key=ev.target.closest('button')?.dataset.energy
  if(!key)return
  if(active===key)close()
  else{
   open(key)
   if(ev.detail===0)cancel.focus({preventScroll:true})
  }
 },opts)
 cancel.addEventListener('click',()=>close(true),opts)
 const outside=ev=>{if(active&&!usage.active()&&!ev.composedPath().includes(root))close()}
 const capture={capture:true,signal:events.signal}
 doc.addEventListener('pointerdown',outside,capture)
 // A tap on the 3D charger opens the panel from the scene's pointerup.
 // The associated browser click must not immediately close it again.
 doc.addEventListener('click',ev=>{if(ev.detail===0)outside(ev)},capture)
 doc.addEventListener('keydown',ev=>{
  if(!active||usage.active()||ev.key!=='Escape'||ev.isComposing||ev.defaultPrevented)return
  ev.preventDefault()
  close(ev.composedPath().includes(panel))
 },capture)
 function destroy(){dead=true;events.abort();usage.destroy();rows.clear();root.remove()}
 return {update,open,close,destroy,refreshUsage:usage.update,daily:usage.open,usageActive:usage.active}
}
