import {allocation,dailyBreakdown,dailyName,hasTrend,rangeOptions,reports,selectPeriod,trend,waterPeriods,waterTonnes} from '../logic/distribution.mjs'
import {costOf,costsByDay,electricDay,priceFor} from '../logic/cost.mjs'
import styles from '../styles/usage-sheet.css' with {type:'text'}

const cn=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2,minimumFractionDigits:2})
const fine=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4,minimumFractionDigits:2})
const tons=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:6})
const percent=n=>n==null?'—':n>0&&n<.005?'<0.01%':n.toFixed(2)+'%'
const fmtDate=s=>s.slice(0,4)+' 年'+(s.length>4?' '+Number(s.slice(5,7))+' 月':'')+(s.length>7?' '+Number(s.slice(8,10))+' 日':'')
const fmt=n=>n>0&&n<.0001?'<0.0001':(n<2?fine:cn).format(n)
const readable=s=>s?.replace(/^\d{4}-(\d\d)-(\d\d).*$/,'$1/$2')
const money=n=>!Number.isFinite(n)?'—':n>0&&n<.01?'<¥0.01':'¥'+cn.format(n)

export function usageSheet(main,getStates,inspect,timeZone,{archivePrefix,subDeviceLabels:labels}){
 const clock=new Intl.DateTimeFormat('sv-SE',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'})
 const doc=main.ownerDocument,dialog=doc.createElement('dialog')
 dialog.className='usage-sheet';dialog.setAttribute('aria-labelledby','usage-title')
 dialog.innerHTML='<style></style><header><h2 id="usage-title"></h2><button class="ud-close" type="button" aria-label="关闭用量分布"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6"/></svg></button></header>'+
  '<nav aria-label="统计周期"><div class="ud-periods"><button data-scale="bill" hidden>账期</button><button data-scale="day">日</button><button data-scale="month">月</button><button data-scale="year">年</button></div>'+
  '<button class="ud-history" type="button" hidden>实体历史</button>'+
  '<div class="ud-date"><button type="button" aria-label="上一期" data-shift="-1">‹</button><select aria-label="选择日期"></select><button type="button" aria-label="下一期" data-shift="1">›</button></div></nav>'+
  '<section class="ud-scroll" aria-live="polite"></section>'
 const q=s=>dialog.querySelector(s),content=q('.ud-scroll'),selector=q('select')
 q('style').textContent=styles
 main.append(dialog)
 let scale='month',water=false,period='',today='',data={},options=[],expanded=''
 let daily='',historyId='',startMonth='',prices={}
 function node(parent,tag,cls,text){
  const el=doc.createElement(tag)
  if(cls)el.className=cls
  if(text!=null)el.textContent=text
  parent.append(el)
  return el
 }
 function fee(card,cost,billed,price,unit,adjusted=false,tariff=null){
  const line=node(card,'div','ud-cost-total')
  node(line,'span','',billed?'账单金额':'预计花费')
  node(line,'b','',money(cost))
  const basis=price?.annual?'年度均价':period.length===4?'年度均价':period.includes(' 至 ')?'账期均价':
   unit==='吨'?'参考水价':'月均价'
  const note=tariff?'峰 '+fine.format(tariff.peak)+' · 谷 '+fine.format(tariff.valley)+' 元/kWh，分时计费。':
   adjusted?'按日值占比分摊总表费用。':
   Number.isFinite(price?.rate)?'按'+basis+' '+fine.format(price.rate)+' 元/'+unit+' 估算分项。':
   cost===0?'':'暂无同期费用依据。'
  if(note)node(card,'small','ud-rate',note)
 }
 function showBands(card,days,expected){
  const known=days.filter(Boolean)
  if(!known.length||known.length!==expected)return
  const bands=node(card,'div','ud-band-total')
  const sum=field=>cn.format(known.reduce((n,d)=>n+d[field],0))
  node(bands,'span','ud-peak','峰电 '+sum('peak'))
  node(bands,'span','ud-valley','谷电 '+sum('valley'))
  node(bands,'small','','kWh')
 }
 function breakdown(li,points,entry){
  const grid=node(li,'section','ud-grid')
  const available=points.filter(p=>p.value!=null)
  const peak=available.reduce((best,p)=>p.value>best.value?p:best)
  const unit=water?' 吨':' kWh',num=water?n=>tons.format(waterTonnes(n)):fmt
  const dailyView=period.length===7?dailyBreakdown(data,period,entry.key,today,labels,points):null
  const summary=peak.value>0?'最高 '+peak.label+' · '+(entry.estimated?'≈ ':'')+num(peak.value)+unit:'已记录用量为 0'+unit
  node(grid,'small','',summary+(available.length<points.length?'　— 无读数':''))
  const costs=dailyView&&costsByDay(prices,data,dailyView)
  for(const [i,point] of points.entries()){
   const valid=point.value!=null
   const btn=node(grid,valid?'button':'span','ud-point')
   const value=valid?num(point.value):'—'
   node(btn,'small','',point.label+(point.partial?'*':''))
   node(btn,'b','',value)
   const ratio=dailyView?.points[i]?.percent
   if(dailyView)node(btn,'small','ud-grid-share',percent(ratio))
   const cost=costs?costs.daily[i]:costOf(priceFor(prices,data,entry.key,point.date),water&&valid?waterTonnes(point.value):point.value)
   if(valid)node(btn,'small','ud-grid-fee',money(cost))
   if(valid){
    btn.type='button';btn.dataset.period=point.date
    btn.setAttribute('aria-label',fmtDate(point.date)+'，'+entry.name+' '+value+unit+(ratio!=null?'，占比 '+percent(ratio):'')+'，预计花费 '+money(cost))
    btn.style.setProperty('--level',(point.value/(peak.value||1)*100)+'%')
   }
  }
  if(dailyView?.differs)node(grid,'small','',dailyView.byDays?'占比按已记录日值合计计算。':'占比按月用量计算，部分日期缺报。')
  if(points.some(p=>p.partial))node(grid,'small','','* 只含有读数的日期')
 }
 function drawDaily(top){
  const view=dailyBreakdown(data,period,daily,today,labels)
  const costs=costsByDay(prices,data,view)
  const {count,unit,total,measured,estimated,points,byDays,base}=view
  const quantity=n=>n==null?'—':(estimated?'≈ ':'')+
   (unit==='kWh'?(n>0&&n<.0001?'<0.0001':fine.format(n)):tons.format(n))
  const card=node(content,'section','ud-total')
  const cap=node(card,'div','ud-cap')
  node(cap,'span','',total===null&&count?'已记录合计':daily.endsWith('_duration')?'当月时长':'当月用量')
  node(cap,'small','',count+' / '+points.length+' 天有记录')
  const value=node(card,'div','ud-value')
  node(value,'strong','',quantity(total??measured))
  node(value,'span','',unit)
  const bands=costs?.bands
  const timed=bands?.filter(d=>d?.cost!=null).length||0
  if(bands)showBands(card,bands,count)
  if(costs&&(total!==null||count))fee(card,costs.cost,costs.billed,costs.price,unit,costs.adjusted,timed?prices[daily].tariff:null)
  if(!count){
   const message='该月暂无每日记录。'
   node(content,'p','ud-empty',message+(options.length>1?'可切换月份查看已有记录。':''))
   return
  }
  const notes=[]
  if(view.differs&&byDays&&quantity(measured)!==quantity(total))notes.push('日值合计 '+quantity(measured)+' '+unit+'，与月报有差异。')
  if(!base)notes.push('合计为零，不计算占比。')
  else if(byDays)notes.push('按有记录的日值合计计算占比。')
  if(count<points.length)notes.push('— 表示未上报。')
  if(timed&&timed<count)notes.push('缺少分时明细的日期按月均价估算。')
  if(bands?.some(d=>d?.flat||d?.tip))notes.push('用量还包括尖、平时段。')
  if(daily==='gas')notes.push('按燃气公司上报日期统计。')
  
  if(estimated)notes.push('≈ 为小时平均功率估算。')
  if(notes.length)node(content,'p','ud-basis',notes.join(''))
  const heading=node(content,'div','ud-caption')
  node(heading,'h3','','日期')
  if(bands){
   node(heading,'small','ud-peak','峰电')
   node(heading,'small','ud-valley','谷电')
  }
  const quantityTitle=node(heading,'small','ud-amount',daily.endsWith('_duration')?'时长':'用量')
  node(quantityTitle,'span','','（'+unit+'）')
  if(bands)node(heading,'small','ud-fee','预计花费')
  node(heading,'small','',byDays?'日值占比':'月内占比')
  if(costs&&!bands)node(heading,'small','ud-fee','预计花费')
  const list=node(content,'ol','ud-list ud-calendar')
  function line(label,weekday,n,ratio,cost,band){
   const row=node(list,'li','ud-row'+(n==null?' ud-missing':''))
   const date=node(row,'span','ud-name',label)
   if(weekday)node(date,'small','',weekday)
   if(bands){
    node(row,'span','ud-peak',band?cn.format(band.peak):'—')
    node(row,'span','ud-valley',band?cn.format(band.valley):'—')
   }
   node(row,'b','ud-amount',quantity(n))
   if(bands)node(row,'b','ud-fee',money(cost))
   node(row,'b','ud-pct',percent(ratio))
   if(costs&&!bands)node(row,'b','ud-fee',money(cost))
   if(ratio>0)row.style.setProperty('--share',Math.min(100,ratio)+'%')
  }
  for(let i=points.length-1;i>=0;i--){
   const p=points[i]
   const weekday='周'+'日一二三四五六'[new Date(p.date+'T00:00:00Z').getUTCDay()]
   line(p.label,p.date===today?'今天':weekday,p.value,p.percent,costs?.daily[i],bands?.[i])
  }
  if(view.rest>0)line('未分日','',view.rest,view.restPercent,costs?.rest)
  content.scrollTop=top
 }
 function draw(reset=true){
  if(reset)expanded=''
  const top=reset?0:content.scrollTop
  for(const b of dialog.querySelectorAll('[data-scale]'))b.setAttribute('aria-pressed',String(b.dataset.scale===scale))
  selector.value=period
  for(const b of dialog.querySelectorAll('[data-shift]'))b.disabled=!options[selector.selectedIndex+Number(b.dataset.shift)]
  content.replaceChildren()
  if(!period){node(content,'p','ud-empty','尚未收到用量记录');return}
  if(daily){drawDaily(top);return}
  const {main:home,rows,charge,bills,year,day,through,unknown,recorded,byDevices,excess,bill}=allocation(data,period,water,labels)
  const band=day&&!water&&home?electricDay(prices,data,'home',period,home.value):null
  const price=band?.cost!=null&&home.value>0?{rate:band.cost/home.value}:priceFor(prices,data,water?'water':'home',period)
  const card=node(content,'section','ud-total')
  const primary=home||(!home&&rows.length?{value:recorded}:null)
  const name=home?(water?(bill?'账期用水':'年度阶梯累计'):'家庭电表'):(water?'已记录设备用水':'已记录设备用电')
  const amount=water?n=>tons.format(n):fmt
  const cap=node(card,'div','ud-cap')
  node(cap,'span','',name)
  if(primary){
   const until=primary.until
   const meta=[]
   if(year&&primary.count)meta.push(primary.count+' 个月有记录')
   if(until&&!day&&!bill&&(year||period.startsWith(today.slice(0,period.length))))meta.push('截至 '+readable(until))
   if(primary.partial)meta.push('部分数据')
   node(cap,'small','',meta.join(' · '))
  }
  const total=node(card,'div','ud-value')
  node(total,'strong','',primary?(water?tons.format(primary.value):cn.format(primary.value)):'—')
  node(total,'span','',water?'吨':'kWh')
  if(!primary)node(card,'small','','该周期暂无'+name+'读数')
  else{
   const settled=home&&!day&&price?.billed&&Math.abs(price.volume-primary.value)<.00001&&(!price.until||price.until===home.until)
   if(band)showBands(card,[band],1)
   fee(card,costOf(price,primary.value),settled,price,water?'吨':'kWh',false,band?.cost!=null?prices.home.tariff:null)
  }
  if(charge){
   const extra=node(card,'div','ud-companion')
   node(extra,'span','','车位独立电表'+(year?' · '+charge.count+' 个月':''))
   const own=priceFor(prices,data,'charge',period)
   const timed=day?electricDay(prices,data,'charge',period,charge.value):null
   node(extra,'b','',cn.format(charge.value)+' kWh · '+money(timed?.cost??costOf(own,charge.value)))
  }
  if(byDevices){
   const reason=excess?'设备用量超过同期总表，差额暂无法计算。':water?'本期没有同期水表读数。':'本期暂无家庭电表读数。'
   node(content,'p','ud-basis',reason+(recorded>0?'占比仅按已记录设备计算。':''))
  }
  const heading=node(content,'div','ud-caption')
  node(heading,'h3','',water?'设备用水':'设备用电')
  node(heading,'small','',water?'用量（吨）':'用量（kWh）')
  node(heading,'small','',byDevices?'设备内占比':'全屋占比')
  node(heading,'small','ud-fee','预计花费')
  const list=node(content,'ol','ud-list')
  for(const entry of [...rows,unknown]){
   const remainder=entry.key==='untracked'
   const li=node(list,'li',remainder?'ud-other':'')
   const canOpen=!day&&!bill&&!remainder&&hasTrend(data,period,entry.key,today)
   const target=canOpen?node(li,'button','ud-expand'):li
   if(canOpen){
    target.type='button';target.dataset.breakdown=entry.key
    target.setAttribute('aria-expanded',String(expanded===entry.key))
   }
   const line=node(target,'div','ud-row')
   const label=node(line,'span','ud-name')
   node(label,'span','',entry.name)
   if(canOpen)node(label,'i','ud-caret')
   node(line,'b','',entry.value==null?'—':(entry.estimated?'≈ ':'')+amount(entry.value))
   node(line,'b','ud-pct',percent(entry.percent))
   node(line,'b','ud-fee',money(costOf(price,entry.value)))
   const hint=[]
   if(entry.detail)hint.push(entry.detail)
   if(entry.latest!=null)hint.push('最新累计 '+(entry.estimated?'≈ ':'')+amount(entry.latest)+(water?' 吨':' kWh'))
   if(hint.length)node(target,'small','ud-hint',hint.join(' · '))
   const bar=node(target,'div','ud-track')
   bar.setAttribute('aria-hidden','true')
   if(entry.percent>0)node(bar,'i',entry.estimated?'ud-est':'').style.width=Math.min(entry.percent,100)+'%'
   if(canOpen&&expanded===entry.key)breakdown(li,trend(data,period,entry.key,today),entry)
  }
  if(!rows.length&&!home)node(content,'p','ud-empty','这段时间没有可用的设备读数')
  if(water&&!bill&&bills.length){
   node(content,'h3','ud-bill-title','水务抄表')
   for(const b of bills){
    const line=node(content,'div','ud-bill')
    node(line,'span','',b.period)
    const amount=costOf(priceFor(prices,data,'water',b.period),b.value)
    node(line,'b','',tons.format(b.value)+' 吨 · '+money(amount))
   }
  }
  const notes=[]
  if(!byDevices)notes.push('未统计设备为总表用量扣除同期已记录设备后的差额。')
  if(water){
   if(!bill&&!year)notes.push('切换至账期可查看水表总量和设备占比。')
  }
  else{
   if(charge)notes.push('车位独立计量。')
   if(rows.some(r=>r.estimated))notes.push('≈ 为估算值。')
  }
  if(year&&!water)notes.push('按各设备有记录的月份汇总，缺失月份不补零。')
  if(!year&&through&&period.startsWith(today.slice(0,period.length)))notes.push('设备记录更新至 '+through+'。')
  node(content,'p','ud-note',notes.join(''))
  content.scrollTop=top
 }
 function setScale(next,reset=true){
  const dates=water?waterPeriods(data):[]
  const toggle=q('[data-scale="bill"]')
  toggle.hidden=!dates.length
  if(next==='bill'&&!dates.length)next='month'
  scale=next
  const nextOptions=daily?[...new Set([startMonth,today.slice(0,7),...Object.keys(data).filter(m=>data[m].stats[daily])])].filter(m=>m&&m<=today.slice(0,7)).sort():
   next==='bill'?dates:rangeOptions(data,next,today,water)
  period=selectPeriod(nextOptions,period,next)
  if(options.length!==nextOptions.length||nextOptions.some((s,i)=>options[i]!==s)){
   options=nextOptions
   const choices=doc.createDocumentFragment()
   for(const s of options)node(choices,'option','',scale==='bill'?s:fmtDate(s)).value=s
   selector.replaceChildren(choices)
  }
  selector.disabled=!period
  draw(reset)
 }
 function update(force=false){
  if(!force&&!dialog.open)return
  const stamp=clock.format(new Date()),fresh=reports(getStates(),data,archivePrefix)
  if(!force&&stamp===today&&fresh===data)return
  today=stamp;data=fresh
  setScale(scale,force)
 }
 function setPrices(rows){
  const next=Object.fromEntries([...rows].map(([key,row])=>[key,row.prices||{}]))
  if(dialog.open&&JSON.stringify(next)===JSON.stringify(prices))return
  prices=next
  if(dialog.open)draw(false)
 }
 dialog.addEventListener('click',e=>{
  e.stopPropagation()
  const button=e.target.closest('button')
  if(button?.classList.contains('ud-history')&&historyId){dialog.close();inspect?.(historyId);return}
  if(e.target===dialog||button?.classList.contains('ud-close'))dialog.close()
  if(button?.dataset.scale)setScale(button.dataset.scale)
  if(button?.dataset.breakdown){
   const id=button.dataset.breakdown,top=button.getBoundingClientRect().top
   expanded=expanded===id?'':id
   draw(false)
   const active=q('[data-breakdown="'+CSS.escape(id)+'"]')
   active.focus({preventScroll:true})
   const box=content.getBoundingClientRect()
   content.scrollTop+=active.getBoundingClientRect().top-(expanded?Math.min(top,box.top+28):top)
  }
  if(button?.dataset.period){
   period=button.dataset.period
   setScale(period.length===7?'month':'day')
   selector.focus({preventScroll:true})
  }
  if(button?.dataset.shift){
   const value=options[selector.selectedIndex+Number(button.dataset.shift)]
   if(value){period=value;draw()}
  }
 })
 selector.addEventListener('change',()=>{period=selector.value;draw()})
 function open(key,month='',entity=''){
  daily=month&&dailyName(key,labels)?key:''
  startMonth=period=daily?month:''
  historyId=daily?entity:''
  water=key==='water';scale=water?'bill':'month'
  dialog.dataset.kind=key.endsWith('_water')?'water':key
  dialog.classList.toggle('ud-daily',!!daily)
  dialog.classList.toggle('ud-priced',!daily.endsWith('_duration'))
  dialog.classList.toggle('ud-intervals',daily==='home'||daily==='charge')
  q('.ud-history').hidden=!historyId
  q('.ud-periods').hidden=!!daily
  q('h2').textContent=daily?dailyName(key,labels)+' · 日分布':water?'用水分布':'用电分布'
  update(true)
  if(!dialog.open)dialog.showModal()
 }
 return {open,update,setPrices,active:()=>dialog.open,destroy(){dialog.close();dialog.remove()}}
}
