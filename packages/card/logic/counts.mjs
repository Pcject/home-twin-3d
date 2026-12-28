// Display-only device classification, activity state, tone & sorting.
import { wallOff } from './display.mjs'
import { vehicleStatus } from './vehicle-status.mjs'

export const defaultCategories = Object.freeze(['照明', '空调', '净化', '窗帘', '影音', '家电', '散热', '晾杆', '状态'])
const kindLabels = new Map([
  ['light', '照明'],
  ['climate', '空调'],
  ['fan', '净化'],
  ['media_player', '影音'],
  ['appliance', '家电'],
  ['sofa', '家电'],
  ['relay', '散热'],
])

export function category(d) {
  if (d?.category) return d.category
  if (d?.kind === 'cover') return d.role === 'airer' ? '晾杆' : '窗帘'
  return kindLabels.get(d?.kind) || '状态'
}

const read = (d, states, label) => states?.[d.sensors?.find(s => s.label === label)?.entity]
const unavailable = s => s === 'unavailable' || s === 'offline'

export function expectedOff(d, s) {
  return Boolean(d?.expectedOff) && (unavailable(s) || s === 'off' || s === 'standby' || (d.role === 'scale' && s === 'unknown'))
}

const power = s => s === 'on' || s === 'off' ? s : unavailable(s) ? 'unavailable' : 'unknown'
export const PC_ON_WATTS = 5

function pcActivity(state, unit = 'W') {
  const scale = unit === 'kW' ? 1000 : unit === 'mW' ? 0.001 : unit === 'W' ? 1 : NaN
  const watts = Number(state) * scale
  return Number.isFinite(watts) && watts >= 0 ? (watts > PC_ON_WATTS ? 'on' : 'off') : 'unknown'
}

const hvacModes = new Set(['heat', 'cool', 'auto', 'dry', 'fan_only', 'heat_cool'])
const hvacRunning = new Set(['heating', 'cooling', 'drying', 'fan'])
const washRunning = new Set(['start', 'running', 'working', 'washing', 'drying', '工作中', '洗涤中', '烘干中'])
const printing = new Set(['printing', 'running', 'working', 'in_progress', '打印中', '工作中', '运行中'])

function applianceActivity(d, states, s) {
  if (d.role === 'fridge') return power(s)
  const source = read(d, states, '电源')
  const program = read(d, states, '程序运行')
  if (source?.state === 'off' || s === '已关机' || s === 'off') return 'off'
  if (program?.state === 'on' || washRunning.has(s)) return 'running'
  if (source?.state === 'on' || s === 'on') return 'on'
  if (d.role === 'washer' || d.role === 'dryer') return unavailable(source?.state) ? 'unavailable' : 'off'
  return power(s)
}

export function deviceActivity(d, states) {
  const item = states?.[d?.entity]
  const s = item?.state, a = item?.attributes
  if (d?.role === 'charger' && d.car && vehicleStatus(d.car, states).garage === 'charging') return 'running'
  if (wallOff(d, item)) return 'off'
  if (!item || unavailable(s)) return 'unavailable'
  if (expectedOff(d, s)) return 'off'
  if (typeof s !== 'string' || !s.trim() || s === 'unknown') return 'unknown'
  switch (d?.kind) {
    case 'light':
    case 'fan':
    case 'relay':
      return power(s)
    case 'climate':
      if (s === 'off') return 'off'
      if (!hvacModes.has(s)) return 'unknown'
      return hvacRunning.has(a?.hvac_action) ? 'running' : 'on'
    case 'cover':
      if (category(d) === '晾杆') {
        const p = a?.current_position
        if (p != null && String(p).trim() !== '' && Number.isFinite(+p) && +p >= 0 && +p <= 100) {
          return +p === 0 ? 'off' : s === 'opening' || s === 'closing' ? 'running' : 'on'
        }
        if (s === 'opening' || s === 'closing') return 'running'
        return s === 'open' ? 'on' : s === 'closed' ? 'off' : 'unknown'
      }
      if (s === 'opening' || s === 'closing') return 'running'
      if (s !== 'open' && s !== 'closed') return 'unknown'
      if (s === 'closed' || a?.current_position === 0 || a?.current_position === '0') return 'closed'
      return 'on'
    case 'media_player':
      if (s === 'playing' || s === 'buffering') return 'running'
      if (s === 'idle' || s === 'paused' || s === 'on') return 'on'
      return s === 'standby' ? 'off' : power(s)
    case 'appliance':
      return applianceActivity(d, states, s)
    case 'sofa':
      return s === 'opening' || s === 'closing' ? 'running' : s === 'closed' ? 'off' : s === 'open' ? 'on' : 'unknown'
    case 'status':
      if (d.role === 'pc') return pcActivity(s, a?.unit_of_measurement || 'W')
      if (d.role === 'vehicle' && vehicleStatus(d, states).charging) return 'running'
      if (d.role === 'printer' && printing.has(s.toLowerCase())) return 'running'
      return 'readOnly'
    default:
      return 'readOnly'
  }
}

function counted(d, activity) {
  if (d?.kind === 'cover' && category(d) === '窗帘') return activity === 'closed'
  return activity === 'on' || activity === 'running'
}

export function isActive(d, states) {
  return counted(d, deviceActivity(d, states))
}

export function chargerTone(d, states) {
  const g = d?.car ? vehicleStatus(d.car, states).garage : 'idle'
  return g === 'charging' ? 'charge-on' : g === 'complete' ? 'charge-done' : g === 'fault' ? 'alert' : ['plugged', 'waiting'].includes(g) ? 'charge-wait' : 'off'
}

export function tone(d, states) {
  if (d?.role === 'charger') return chargerTone(d, states)
  if (d?.role === 'vehicle') {
    const v = vehicleStatus(d, states)
    if (v.warnings?.length) return 'alert'
    return v.charging ? 'charge-on' : 'off'
  }
  const act = deviceActivity(d, states)
  if (act === 'unavailable' || act === 'unknown') return 'alert'
  if (d?.kind === 'light') return act === 'on' ? 'light-on' : 'off'
  if (d?.kind === 'climate') {
    if (act === 'off') return 'off'
    const mode = states?.[d.entity]?.attributes?.hvac_action || states?.[d.entity]?.state
    return /^(heat|heating)$/.test(mode) ? 'heat' : /^(cool|cooling)$/.test(mode) ? 'cool' : 'on'
  }
  if (counted(d, act)) return act === 'running' ? 'run' : 'on'
  return 'off'
}

export function categoryCounts(devices, states, orderedCategories = defaultCategories) {
  const map = new Map()
  for (const name of orderedCategories) {
    if (name === '状态') continue
    map.set(name, { name, active: 0, total: 0, heat: false, cool: false })
  }
  let alerts = 0
  for (const d of devices) {
    const cat = category(d)
    const t = tone(d, states)
    if (t === 'alert') alerts++
    const row = map.get(cat)
    if (!row) continue
    row.total++
    if (isActive(d, states)) {
      row.active++
      if (d.kind === 'climate') {
        if (t === 'heat') row.heat = true
        if (t === 'cool') row.cool = true
      }
    }
  }
  const list = [...map.values()].filter(r => r.total > 0)
  return { list, alerts }
}

export function sortDevices(devices, states, orderedCategories = defaultCategories) {
  const catRank = name => {
    const i = orderedCategories.indexOf(name)
    return i < 0 ? 99 : i
  }
  const rank = d => {
    const act = deviceActivity(d, states)
    if (act === 'running') return 0
    if (counted(d, act)) return 1
    if (act === 'off' || act === 'closed') return 2
    if (act === 'unavailable' || act === 'unknown' || tone(d, states) === 'alert') return 3
    return 4
  }
  return devices.slice().sort((a, b) =>
    rank(a) - rank(b) ||
    catRank(category(a)) - catRank(category(b)) ||
    a.room.localeCompare(b.room, 'zh-CN') ||
    a.label.localeCompare(b.label, 'zh-CN')
  )
}
