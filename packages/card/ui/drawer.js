// A phone uses the same list and controls as the desktop. Only the split
// between scene and list moves, so a drag never replaces an active control.
export function mountDrawer(main,{onMobile}={}){
 const body=main.querySelector('.body'),panel=main.querySelector('#panel')
 const heading=main.querySelector('#heading'),list=main.querySelector('#list')
 const handle=main.ownerDocument.createElement('button')
 handle.type='button'
 handle.className='drawer-handle'
 handle.setAttribute('aria-label','设备列表，拖动调整高度，点按收起或展开')
 handle.setAttribute('aria-controls','panel')
 handle.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown Home End')
 panel.insertBefore(handle,heading)
 const events=new AbortController(),opts={signal:events.signal}
 const clamp=(y,lo,hi)=>Math.max(lo,Math.min(hi,y))
 let mobile=false,initialized=false,width=0,height=0,frame=0,drag=null,moved=false
 let low=0,mid=0,high=0,mode='default',fraction=.5
 const target=()=>mode==='default'?mid:mode==='open'?low:mode==='closed'?high:
  Math.round(low+fraction*(high-low))
 function draw(y){
  body.style.setProperty('--drawer-height',Math.round(y)+'px')
 }
 function settle(next,animate=true){
  mode=next
  const closed=mobile&&mode==='closed'
  main.classList.toggle('drawer-collapsed',closed)
  main.classList.toggle('drawer-animate',mobile&&animate)
  handle.setAttribute('aria-expanded',String(!closed))
  heading.inert=list.inert=closed
  if(mobile)draw(target())
  else body.style.removeProperty('--drawer-height')
 }
 function finish(cancel=false){
  if(!drag)return
  const d=drag
  drag=null
  cancelAnimationFrame(frame);frame=0
  main.classList.remove('drawer-dragging')
  if(handle.hasPointerCapture(d.id))handle.releasePointerCapture(d.id)
  if(cancel){settle(mode,false);return}
  // Keep the sheet still until the touch click lands on its handle.
  moved=d.moved
  if(!moved)return
  const y=d.current
  // Snap near a detent. A slow release anywhere else keeps the exact split.
  if(high-y<=48)settle('closed')
  else if(y-low<=18)settle('open')
  else if(Math.abs(y-mid)<=18)settle('default')
  else{
   fraction=(y-low)/(high-low)
   settle('custom',false)
  }
 }
 function measure(){
  const w=body.clientWidth,h=body.clientHeight
  if(!w||!h||initialized&&w===width&&h===height)return
  finish(true)
  width=w;height=h
  const phone=w<=600,changed=!initialized||mobile!==phone
  initialized=true;mobile=phone
  low=Math.max(0,Math.min(254,h-178))
  high=Math.max(low,h-44)
  mid=clamp(w,low+Math.min(40,(high-low)/2),Math.max(low,h-138))
  main.classList.toggle('drawer-mobile',mobile)
  settle(mode,false)
  if(changed)onMobile?.(mobile)
 }
 handle.addEventListener('pointerdown',e=>{
  if(!mobile||drag||e.isPrimary===false||e.button!==0)return
  const start=main.querySelector('.view').getBoundingClientRect().height
  try{handle.setPointerCapture(e.pointerId)}catch{return}
  drag={id:e.pointerId,y:e.clientY,start,current:start,moved:false}
  main.classList.remove('drawer-animate')
  main.classList.add('drawer-dragging')
  draw(start)
  e.stopPropagation()
 },opts)
 function move(e){
  if(e.pointerId!==drag?.id)return
  const dy=e.clientY-drag.y
  if(!drag.moved&&Math.abs(dy)<4)return
  drag.moved=true
  drag.current=clamp(drag.start+dy,low,high)
  main.classList.remove('drawer-collapsed')
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(drag)draw(drag.current)})
 }
 handle.addEventListener('pointermove',move,opts)
 handle.addEventListener('pointerup',e=>{
  if(e.pointerId===drag?.id){move(e);finish()}
 },opts)
 for(const type of ['pointercancel','lostpointercapture'])
  handle.addEventListener(type,e=>{if(e.pointerId===drag?.id)finish(true)},opts)
 window.addEventListener('blur',()=>finish(true),opts)
 handle.addEventListener('click',e=>{
  e.stopPropagation()
  if(mobile&&!drag&&(!e.detail||!moved))settle(mode==='closed'?'default':'closed')
 },opts)
 handle.addEventListener('keydown',e=>{
  if(drag&&e.key==='Escape'){e.preventDefault();finish(true);return}
  if(!mobile||drag)return
  const keys={ArrowUp:target()>mid?'default':'open',ArrowDown:target()<mid?'default':'closed',
   Home:'closed',End:'open'}
  if(Object.hasOwn(keys,e.key)){e.preventDefault();settle(keys[e.key])}
 },opts)
 const observer=new ResizeObserver(measure)
 observer.observe(body);measure()
 return {
  get mobile(){return mobile},
  reveal(){if(mobile&&!drag&&mode==='closed')settle('default')},
  destroy(){
   observer.disconnect();events.abort();finish(true)
   mobile=false;settle('default',false)
   main.classList.remove('drawer-mobile')
   handle.remove()
  }
 }
}
