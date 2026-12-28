import {sunPath} from '../scene/sun-path.mjs'

const pad=n=>String(n).padStart(2,'0')
const clock=m=>pad(Math.floor(m/60))+':'+pad(m%60)
const end=24*60-1
const percentage=m=>(m*100/end).toFixed(3)+'%'
export const bearing=az=>['北','东北','东','东南','南','西南','西','西北'][Math.round(az/45)%8]

// The clock is always present when the home location is available. Only an
// explicit seek overrides the live HA sun, weather and automatic night mode.
export function mountSunTimeline(toolbar,change,signal,preview){
 const bar=document.createElement('div')
 bar.className='sun-timeline'
 bar.hidden=true
 bar.setAttribute('role','group')
 bar.setAttribute('aria-label','今日全天日照')
 bar.innerHTML='<div class="sun-actions"><button type="button" class="sun-play" aria-label="播放日照" title="播放日照">'+
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/><path d="M5 4h5v16H5zM14 4h5v16h-5z"/></svg></button>'+
  '<button type="button" class="sun-reset" aria-label="回到当前时间" title="回到当前时间">'+
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+
  '<path d="M3 4v5h5M3.6 8.5A9 9 0 1 1 3.5 15M12 7v5l3.5 2"/></svg></button></div>'+
  '<div class="sun-readout"><b class="sun-clock"></b><small></small></div>'+
  '<div class="sun-track"><input type="range" aria-label="预览日照时间" id="sunTime" min="0" max="'+end+'" step="1">'+
  '<div aria-hidden="true"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:59</span></div></div>'+
  '<div class="sun-angles"><span></span><span></span></div>'
 toolbar.insertBefore(bar,toolbar.querySelector('.tools'))
 if(preview){
  const reset=bar.querySelector('.sun-reset')
  reset.title='回到模拟正午'
  reset.setAttribute('aria-label',reset.title)
 }
 const slider=bar.querySelector('input'),play=bar.querySelector('.sun-play'),time=bar.querySelector('b')
 const status=bar.querySelector('small'),[az,alt]=bar.querySelectorAll('.sun-angles span')
 let path,minute,sun,checked,site,frame=0,previous=0

 function show(m,live=false){
  if(live&&preview)m=path.noon
  minute=m
  const angle=path.at(m),day=angle.elevation>0
  sun=live&&!preview?null:angle
  bar.dataset.mode=live?'auto':day?'day':'night'
  time.textContent=clock(m)
  status.textContent=live?(preview?'模拟':'实时'):day?'晴天预览':'夜间预览'
  az.textContent=day?bearing(angle.azimuth)+' '+Math.round(angle.azimuth)+'°':'日出 '+clock(path.start)
  alt.textContent=day?'高度 '+angle.elevation.toFixed(1)+'°':'日落 '+clock(path.end)
  if(slider.valueAsNumber!==m)slider.value=m
  slider.setAttribute('aria-valuetext',time.textContent+'，'+status.textContent+'，'+az.textContent+'，'+alt.textContent)
 }
 function playing(on){
  play.classList.toggle('playing',on)
  play.title=on?'暂停日照':'播放日照'
  play.setAttribute('aria-label',play.title)
 }
 function pause(){
  if(!frame)return
  cancelAnimationFrame(frame);frame=0
  playing(false)
 }
 function advance(now){
  // One simulated minute per 40 ms. Skip stale frames on a slow GPU.
  const steps=Math.floor((now-previous)/40)
  if(steps>0){
   previous+=steps*40
   show(Math.min(end,minute+steps))
   change()
  }
  if(!path||minute===end)pause()
  else if(frame)frame=requestAnimationFrame(advance)
 }
 bar.querySelector('.sun-reset').addEventListener('click',()=>{
  pause()
  if(path)show(path.now,true)
  change()
 },{signal})
 play.addEventListener('click',()=>{
  if(frame){pause();return}
  if(!path)return
  show(minute===end?0:minute)
  change()
  previous=performance.now()
  playing(true)
  frame=requestAnimationFrame(advance)
 },{signal})
 slider.addEventListener('pointerdown',pause,{signal})
 slider.addEventListener('input',()=>{
  if(!path)return
  pause()
  show(slider.valueAsNumber)
  change()
 },{signal})
 bar.ownerDocument.addEventListener('visibilitychange',()=>{
  if(bar.ownerDocument.hidden)pause()
  else change()
 },{signal})
 signal.addEventListener('abort',pause,{once:true})

 function sync(config){
  const now=Math.floor(Date.now()/60000)
  const changed=site?.latitude!==config?.latitude||site?.longitude!==config?.longitude||site?.time_zone!==config?.time_zone
  if(checked===now&&!changed)return
  checked=now
  site={latitude:config?.latitude,longitude:config?.longitude,time_zone:config?.time_zone}
  const next=sunPath(site)
  if(next&&path?.date===next.date&&!changed){
   path=next
   if(bar.dataset.mode==='auto')show(path.now,true)
   return
  }
  if(!next&&!path)return
  pause()
  path=next
  sun=null
  bar.hidden=!path
  if(!path)return
  slider.title=path.date+' · 日出 '+clock(path.start)+' · 正午 '+clock(path.noon)+' · 日落 '+clock(path.end)
  slider.style.setProperty('--rise',percentage(path.start))
  slider.style.setProperty('--set',percentage(path.end))
  show(path.now,true)
 }
 return {sync,pause,get sun(){return sun},get available(){return !!path}}
}
