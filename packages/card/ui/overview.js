import {patch} from './patch.mjs'
import {ambient,member} from '../logic/presence.mjs'
export function overviewLayer(viewport,main,escape,choose){
 const rail=document.createElement('div'),tags=document.createElement('div'),sheet=document.createElement('dialog')
 rail.className='home-rail';rail.setAttribute('role','group');rail.setAttribute('aria-label','家庭状态')
 tags.className='temperatures';sheet.className='reading-sheet';sheet.setAttribute('aria-labelledby','reading-title')
 viewport.append(tags,rail);main.append(sheet)
 let data,projection,active=null,areas=new Map(),members=[]
 const face=(person,m)=>'<span>'+escape(person.name[0].toUpperCase())+
  (m.image?'<img alt="" src="'+escape(m.image)+'">':'')+'</span>'
 for(const el of [rail,sheet])el.addEventListener('error',e=>{if(e.target.tagName==='IMG')e.target.hidden=true},true)
 function show(){
  if(active==null)return
  const person=data.people[active],m=members[active]
  if(!person){sheet.close();return}
  const time=t=>new Date(t).toLocaleString('zh-CN',{timeZone:data.zone,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  const events=[[m.home,'最近回家'],[m.away,'最近离家']].filter(([t])=>t).sort((a,b)=>b[0]-a[0])
  patch(sheet,'<header><div class="member">'+face(person,m)+'<h2 id="reading-title">'+escape(person.name)+'</h2></div><button aria-label="关闭">×</button></header>'+
   '<p><strong>'+m.state+'</strong>'+(m.reason?'　'+escape(m.reason):'')+'</p>'+
   events.map(([t,title])=>'<div class="arrival">'+title+'<b>'+escape(time(t))+'</b></div>').join('')+
   (/^\/(?![\/\\])/.test(person.historyPath)?'<a href="'+escape(person.historyPath)+'">查看在离家记录　›</a>':''))
  if(!sheet.open)sheet.showModal()
 }
 sheet.onclose=()=>{active=null}
 sheet.onclick=ev=>{
  const {left,right,top,bottom}=sheet.getBoundingClientRect()
  if(ev.target.closest('button,a,[data-field]')||ev.target===sheet&&(ev.clientX<left||ev.clientX>right||ev.clientY<top||ev.clientY>bottom)){
   active=null;sheet.close()
  }
 }
 function place(project){
  if(project)projection=project
  if(!projection||tags.hidden||!tags.children.length)return
  for(const [name,x,y,w,h] of projection()){
   const b=tags.querySelector('[data-ambient="'+CSS.escape(name)+'"]')
   if(!b)continue
   b.hidden=x<0||x>w||y<0||y>h
   const pos='translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0) translate(-50%,-50%)'
   if(b.style.transform!==pos)b.style.transform=pos
  }
 }
 function render(next){
  data=next
  const {people,st,connected,room,filter,selected,devices,all}=next
  areas=connected?ambient(devices,st):new Map()
  members=people.map(p=>member(p,st,connected))
  const avatars=people.map((p,i)=>{
   const m=members[i],title=escape(p.name)+' · '+m.state
   return '<button data-person="'+i+'" title="'+title+'" aria-label="'+title+'" data-presence="'+m.state+'">'+face(p,m)+'</button>'
  }).join('')
  rail.hidden=!!selected||!people.length
  patch(rail,avatars)
  tags.hidden=!!selected||filter!=='全部'
  const visible=[...areas].filter(([name])=>room===all||room===name)
  patch(tags,visible.map(([name,r])=>'<button data-ambient="'+escape(name)+'" aria-label="'+escape(name)+'室温 '+r.value+' 摄氏度" title="'+escape(r.source)+'"><span>'+r.value+'°</span></button>').join(''))
  place();show()
  return tags.hidden?[]:visible.map(([name])=>name)
 }
 function related(d){
  const a=areas.get(d.room)
  if(!a?.targets.includes(d.key))return ''
  const others=a.targets.filter(k=>k!==d.key).map(k=>data.devices.find(x=>x.key===k))
  return others.map(x=>'<button class="history" data-pick="'+escape(x.key)+'">'+escape(x.label.split(' · ')[0])+'　›</button>').join('')
 }
 tags.onclick=ev=>{
  const area=ev.target.closest('button')?.dataset.ambient
  const key=areas.get(area)?.targets[0]
  if(key)choose(key,true)
 }
 rail.onclick=ev=>{
  const b=ev.target.closest('button')
  if(!b)return
  if(b.hasAttribute('data-person')){active=+b.dataset.person;show()}
 }
 return {render,place,related,opened:()=>sheet.open}
}
