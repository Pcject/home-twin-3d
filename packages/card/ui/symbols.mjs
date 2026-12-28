// All paths use a 24-unit grid. Keep the model, counters and list on the same
// silhouettes. Only the foreground inherits the caller's currentColor.
import {category,deviceActivity} from '../logic/counts.mjs'
const washerBody='M6.5 2.8h11a2.2 2.2 0 0 1 2.2 2.2v14a2.2 2.2 0 0 1-2.2 2.2h-11A2.2 2.2 0 0 1 4.3 19V5a2.2 2.2 0 0 1 2.2-2.2ZM7.5 6h3m5.6 0h.25'
const drum='M17 13.5a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z'
const rail='M2.5 3.8h19'
const blind='M3.1 3.6h17.8v3.6H3.1ZM19.3 7.2v11m-.9 1.6h1.8'
const paths={
 Internet:'M2 9Q12 0 22 9M5 13Q12 6 19 13M9 16Q12 13 15 16M12 20h.1',
 LocalWeather:'M6 20a4 4 0 1 1 0-8 6 6 0 0 1 12-1 4.5 4.5 0 1 1 0 9ZM3 4l1 1m6-4v2M1 9h2',
 FrontLock:'M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2M12 14v3',
 GarageCar:'M3 11l2.6-6a2 2 0 0 1 1.8-1h9.2a2 2 0 0 1 1.8 1l2.6 6M4 10h16a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2ZM4 18v2m16-2v2M5 13l3 1m8 0 3-1m-9 3h4',
 GarageCharger:'M2 21h14M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M10 7l-3 4h4l-3 4M14 11h1.4a2 2 0 0 1 2 2v3.6a1.9 1.9 0 0 0 3.8 0V8.8M18.5 3.2v3m3-3v3M18 6.2h4v1a2 2 0 0 1-4 0z',
 照明:'M8.7 15.5c-.3-2.4-3.2-3.5-3.2-7a6.5 6.5 0 0 1 13 0c0 3.5-2.9 4.6-3.2 7ZM10 9.2l2 2.1 2-2.1M12 11.3v4.2M9 18.3h6m-4.5 2.9h3',
 空调:'M4.8 4.1h14.4a2.6 2.6 0 0 1 2.6 2.6v4a2.6 2.6 0 0 1-2.6 2.6H4.8a2.6 2.6 0 0 1-2.6-2.6v-4a2.6 2.6 0 0 1 2.6-2.6ZM5.5 13v-3h13v3M16.5 7h1.8M7.5 16.3v.6a2.6 2.6 0 0 1-2.6 2.6M12 16.3v4.2m4.5-4.2v.6a2.6 2.6 0 0 0 2.6 2.6',
 净化:'M8 2.8h8a3 3 0 0 1 3 3v12.4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5.8a3 3 0 0 1 3-3ZM5 6.5h14M14 11a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM8.5 17.8V16m3.5 1.8V16m3.5 1.8V16',
 窗帘:rail+'M4 4v16h6l-1.5-6L11 4m9 0v16h-6l1.5-6L13 4',
 CurtainOpen:rail+'M4 4v16h5l-2-7c2.6-2.3 3.5-5 3.5-9M4 13h3m13-9v16h-5l2-7c-2.6-2.3-3.5-5-3.5-9m3.5 9h3',
 CurtainClosed:rail+'M4 4v16h16V4M8 4v12m4-12v16m4-16v12',
 Blind:blind+'M4.5 10.6H16M4.5 14H16M5.5 14v6',
 BlindOpen:blind+'M4.5 10.5H16M5.5 10.5v9.7M15 10.5v9.7',
 BlindClosed:blind+'M4.5 10.5H16M4.5 13.8H16M4.5 17.1H16M4.5 20.4H16',
 影音:'M4.7 4.3h14.6a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1-2.5 2.5H4.7a2.5 2.5 0 0 1-2.5-2.5v-8a2.5 2.5 0 0 1 2.5-2.5ZM7 17.3 5.5 20m11.5-2.7 1.5 2.7',
 Monitor:'M4.7 3.8h14.6a2.3 2.3 0 0 1 2.3 2.3v8.1a2.3 2.3 0 0 1-2.3 2.3H4.7a2.3 2.3 0 0 1-2.3-2.3V6.1a2.3 2.3 0 0 1 2.3-2.3ZM12 16.5v3.7m-4 0h8',
 家电:washerBody+drum,
 Sofa:'M5 10V7.6A2.6 2.6 0 0 1 7.6 5h8.8A2.6 2.6 0 0 1 19 7.6V10M12 5v8.5M5.8 18.5v1.6m12.4-1.6v1.6M4.5 10A2 2 0 0 1 6.5 12v1.6h11V12a2 2 0 0 1 4 0v3.8a2.7 2.7 0 0 1-2.7 2.7H5.2a2.7 2.7 0 0 1-2.7-2.7V12a2 2 0 0 1 2-2Z',
 Washer:washerBody+drum+'M7.4 13.5c3.5-3.7 5.7 3.7 9.2 0',
 Dryer:washerBody+drum+'M10.4 15.1c1.1-1.3-1.1-1.9 0-3.2m3.2 3.2c1.1-1.3-1.1-1.9 0-3.2',
 Fridge:'M7.6 2.5h8.8A2.6 2.6 0 0 1 19 5.1v13.8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5.1a2.6 2.6 0 0 1 2.6-2.6ZM5 10h14M8.5 6v1.2m0 5.8v2.5M7 21v.7m10-.7v.7',
 散热:'M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM10 11C4 6 10 1.5 14.2 2.8c3.8 1.2-1.9 4.2-1.3 7.3M13.9 10.9c7.4-2.7 8.2 4.8 5 7.8-2.9 2.7-2.6-3.7-5.6-5M12 14c-1.4 7.8-8.2 4.8-9.2.5-.9-3.9 4.5-.5 7.1-2.4',
 晾杆:'M9.4 7.3a2.6 2.6 0 1 1 4 2.2C12.4 10.1 12 10.6 12 12l8.9 5a1.3 1.3 0 0 1-.6 2.4H3.7a1.3 1.3 0 0 1-.6-2.4L12 12',
 状态:'M2.4 12h4.3L10 4l4.2 16 3.1-8h4.3',
 异常:'M10.2 4.5a2.1 2.1 0 0 1 3.6 0l7.5 13a2.1 2.1 0 0 1-1.8 3.1h-15a2.1 2.1 0 0 1-1.8-3.1ZM12 9v4.3m0 3.5v.2',
 UPS:'M9 2.5h6M7 5.4h10a1.8 1.8 0 0 1 1.8 1.8v12.3a1.8 1.8 0 0 1-1.8 1.8H7a1.8 1.8 0 0 1-1.8-1.8V7.2A1.8 1.8 0 0 1 7 5.4ZM13 8.9l-4 5h6l-4 4.3',
 PDU:'M4.4 7.5h15.2a2.2 2.2 0 0 1 2.2 2.2v6.5a2.2 2.2 0 0 1-2.2 2.2H4.4a2.2 2.2 0 0 1-2.2-2.2V9.7a2.2 2.2 0 0 1 2.2-2.2ZM12 7.5V4.1M12 8v10M5.7 11.5v2.3m3-2.3v2.3m6.6-2.3v2.3m3-2.3v2.3',
 PC:'M7.2 2.7h9.6A2.2 2.2 0 0 1 19 4.9v14.2a2.2 2.2 0 0 1-2.2 2.2H7.2A2.2 2.2 0 0 1 5 19.1V4.9a2.2 2.2 0 0 1 2.2-2.2ZM8.5 6.4h7m-.4 8.1a3.1 3.1 0 1 1-6.2 0 3.1 3.1 0 1 1 6.2 0Z',
 DeskDock:'M5 6.1h14a2.5 2.5 0 0 1 2.5 2.5v6.8a2.5 2.5 0 0 1-2.5 2.5H5a2.5 2.5 0 0 1-2.5-2.5V8.6A2.5 2.5 0 0 1 5 6.1ZM7 10.2v3.6m5-3.6v3.6m5-3.6v3.6',
 CirculationPump:'M5 9h14a2.4 2.4 0 0 1 2.4 2.4V15H18M6 15H2.6v-3.6A2.4 2.4 0 0 1 5 9ZM9 9V4.3h6V9M17.2 15a5.2 5.2 0 1 1-10.4 0 5.2 5.2 0 1 1 10.4 0ZM11 13l3 2-3 2',
 Speaker:'M4.9 9.2c0-4.2 2.9-6.4 7.1-6.4s7.1 2.2 7.1 6.4v5.6c0 4.2-2.9 6.4-7.1 6.4S4.9 19 4.9 14.8ZM8.6 6.4h6.8M9 12v2m3-3.5v5m3-3.5v2',
 Printer:'M3.8 20V5.5A2.5 2.5 0 0 1 6.3 3h11.4a2.5 2.5 0 0 1 2.5 2.5V20M2.6 21h18.8M4 7.2h16M9.4 7.2v2.9l2.6 2.1 2.6-2.1V7.2M8.2 21v-5.2h7.6V21',
 AMS:'M5 5.8h14a2.8 2.8 0 0 1 2.8 2.8v7.8a2.8 2.8 0 0 1-2.8 2.8H5a2.8 2.8 0 0 1-2.8-2.8V8.6A2.8 2.8 0 0 1 5 5.8ZM6.5 9.6v5.8M10.2 9.6v5.8M13.8 9.6v5.8M17.5 9.6v5.8',
 Scale:'M6.3 3.2h11.4a3.1 3.1 0 0 1 3.1 3.1v11.4a3.1 3.1 0 0 1-3.1 3.1H6.3a3.1 3.1 0 0 1-3.1-3.1V6.3a3.1 3.1 0 0 1 3.1-3.1ZM7.2 8.7a7.5 7.5 0 0 1 9.6 0L14 13H10ZM12 13l1-3',
 power:'M12 2v10M6 5.5a9 9 0 1 0 12 0',
 full:'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4',
 more:'M9 5l7 7-7 7',
 close:'M6 6l12 12M6 18 18 6',
 panel:'M3 4h18v16H3zM14 4v16',
 plan:'M3 4h18v16H3zM14 4v8h7M9 20V10H3',
 perspective:'M2 7l10-5 10 5v10l-10 5-10-5zM2 7l10 5 10-5M12 12v10',
 tour:'M16 3h5v5m0-5-8 8M12 5H4v15h15v-8',
}
const roles = {
  monitor:'Monitor', washer:'Washer', dryer:'Dryer', fridge:'Fridge', vehicle:'GarageCar',
  charger:'GarageCharger', printer:'Printer', pc:'PC', weather:'LocalWeather', lock:'FrontLock',
  internet:'Internet', pdu:'PDU', ups:'UPS', ams:'AMS', scale:'Scale',
}

export function glyph(d, states) {
  if (d.icon) return d.icon
  if (d.kind === 'sofa') return 'Sofa'
  if (d.kind === 'cover' && d.role !== 'airer') {
    const state = deviceActivity(d, states)
    const name = d.role === 'blind' ? 'Blind' : 'Curtain'
    return name + (state === 'closed' ? 'Closed' : 'Open')
  }
  return roles[d.role] || category(d)
}

export function symbol(name, outlined = false) {
 const data = Object.hasOwn(paths, name) ? paths[name] : paths['状态']
 const edge=outlined?'<path stroke="#101926" stroke-width="3.65" stroke-opacity=".92" d="'+data+'"/>':''
 return '<svg viewBox="0 0 24 24" class="symbol" aria-hidden="true" focusable="false" fill="none" stroke-linecap="round" stroke-linejoin="round">'+
  edge+'<path stroke="currentColor" stroke-width="1.85" d="'+data+'"/></svg>'
}
