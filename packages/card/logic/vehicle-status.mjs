// Generic EV & home charging status resolver.
const invalid = /^(?:unknown|unavailable|offline|null|none|undefined)$/i
const usable = v => v != null && String(v).trim() !== '' && !invalid.test(String(v).trim())
const num = v => usable(v) && Number.isFinite(+v) ? +v : null
const nonnegative = v => num(v) !== null && +v >= 0 ? +v : null
const bool = v => v === 'on' ? true : v === 'off' ? false : null
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const dateTime = /^\d{4}-\d\d-\d\d[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/
const localMs = s => dateTime.test(s) ? Date.parse(s.replace(' ', 'T')) : NaN

const titles = {
  unplugged: '未插枪', plugged: '已插枪', charging: '充电中', waiting: '等待充电',
  complete: '充电完成', fault: '充电异常', paused: '充电暂停', unknown: '充电状态未知',
}
const byCode = ['idle', 'waiting', 'charging', 'complete', 'fault', 'paused']
const sides = ['fl', 'fr', 'rl', 'rr']
const windows = ['主驾车窗', '副驾车窗', '左后车窗', '右后车窗']

function exceeds(report, finish, start, end) {
  if (!report || !finish || !clock.test(start) || !clock.test(end) || start === end) return null
  const base = report.slice(0, 10) + ' ', now = localMs(report)
  let a = localMs(base + start), b = localMs(base + end)
  if (a > b) { if (now >= a) b += 86400000; else a -= 86400000 }
  if (now < a || now >= b) return null
  const over = (localMs(finish) - b) / 60000
  return over > 0 ? Math.ceil(over) : null
}

export const FRESH_FOR = 5 * 60 * 1000

export function vehicleStatus(d, states = {}, now = Date.now()) {
  const fields = Object.fromEntries((d?.sensors || []).map(s => [s.label, states[s.entity]]))
  const read = k => usable(fields[k]?.state) ? String(fields[k].state).trim() : null
  const attrs = k => read(k) !== null ? fields[k].attributes || {} : {}
  const yes = k => bool(read(k)), amount = (k, v) => nonnegative(read(k)) ?? nonnegative(v)
  const diag = attrs('车辆扩展数据'), charge = attrs('正在充电'), port = attrs('充电枪已连接')
  const report = dateTime.test(diag.last_report_time) ? diag.last_report_time : ''
  const stamp = localMs(report)
  const stale = !!states[d?.entity]?.vehicleOffline || ('车辆扩展数据' in fields && !!report &&
    (!Number.isFinite(stamp) || now - stamp >= FRESH_FOR || stamp - now > 120000))
  const tracker = read('车辆位置'), zones = attrs('车辆位置').in_zones, bay = read('车位号')
  const home = tracker === 'home' || (tracker != null && Array.isArray(zones) && zones.includes('zone.home'))
  const atHome = stale || !tracker ? null : home
  const inBay = atHome === false ? false : atHome === null ? null : (!d?.homeBay || !bay ? true : bay === String(d.homeBay))
  const location = atHome === null ? '位置未知' : !atHome ? '离家' : inBay ? '在家 · 已入位' : '在家 · 车位未确认'
  const rawPlug = num(port.raw_value) ?? num(charge.plug_raw)
  const plugBit = yes('充电枪已连接')
  const plugState = rawPlug === 1 || rawPlug === 2 ? true : rawPlug === 0 ? false : null
  const conflict = plugBit != null && plugState != null && plugBit !== plugState
  const plugged = stale || conflict ? null : (plugBit ?? plugState)
  const plugLabel = plugged == null ? '' : !plugged ? '未插枪' : rawPlug === 1 ? '交流充电枪' : rawPlug === 2 ? '直流充电枪' : '已插枪'
  const source = read('充电状态') || charge.charging_status || diag.charging_status
  const code = num(attrs('充电状态').raw_value) ?? num(charge.charging_status_raw)
  const mode = Object.keys(titles).find(k => titles[k] === source) || (source === '未充电' ? 'idle' : byCode[code])
  let phase = mode || (yes('正在充电') === true ? 'charging' : 'idle')
  if (stale || conflict) phase = 'unknown'
  else if (plugged === false && phase !== 'fault') phase = 'unplugged'
  else if (phase === 'idle') phase = plugged ? 'plugged' : 'unknown'
  const charging = phase === 'unknown' ? null : phase === 'charging'
  const acPlug = rawPlug == null || rawPlug === 1
  const garage = inBay === true && plugged === true && acPlug && phase !== 'unknown'
    ? (phase === 'paused' ? 'plugged' : phase) : 'idle'
  const label = stale ? '数据待更新' : titles[phase]
  const startInfo = attrs('预约充电'), plan = attrs('预约充电时段')
  const enabled = yes('预约充电') ?? (num(plan.enabled) === 1)
  const start = startInfo.start_time || plan.start_time, end = startInfo.end_time || plan.end_time
  const depart = startInfo.departure_time || plan.departure_time
  const schedule = enabled && clock.test(start) && clock.test(end) ? start + '–' + end : ''
  const departure = enabled && clock.test(depart) ? depart : ''
  const duration = attrs('剩余充电时间')
  const eta = duration.estimated_finish_time || charge.estimated_finish_time
  const rem = charging ? amount('剩余充电时间', charge.remaining_minutes) : null
  const minutes = rem > 0 ? rem : null
  const finish = charging && minutes && dateTime.test(eta) ? eta.slice(0, 16).replace('T', ' ') : ''
  const overrun = schedule ? exceeds(report, finish, start, end) : null
  const limit = amount('充电限值', charge.charge_limit_pct)
  const tireFlags = Object.fromEntries(sides.map(k => {
    const v = num(attrs('胎压异常')[k])
    return [k, stale || v == null ? null : v !== 0]
  }))
  const tireWarning = stale ? null : Object.values(tireFlags).includes(true) ? true : yes('胎压异常')
  const tail = read('电动后备箱状态')
  const tailOpen = ['开启', '开', 'open', '开启中', '正在开启', '正在关闭', '开启停止', '关闭停止'].includes(tail)
  const doors = stale ? null : tailOpen ? true : yes('车身门盖状态')
  const windowOpen = stale ? null : windows.some(k => num(read(k)) > 0) ? true : yes('车窗未关')
  const warnings = []
  if (phase === 'fault') warnings.push('充电异常')
  if (tireWarning) warnings.push('胎压异常')
  if (doors) warnings.push(tailOpen ? '后备箱未关' : '车门或舱盖未关')
  if (windowOpen) warnings.push('车窗未关')
  return {
    phase, garage, label, plugLabel, plugged, charging, atHome, inBay, location, stale, report,
    expiresAt: Number.isFinite(stamp) ? stamp + FRESH_FOR : null,
    limit: limit > 0 && limit <= 100 ? limit : null,
    power: charging ? amount('充电功率', charge.power_kw) : null,
    voltage: charging ? amount('充电电压', charge.voltage_v) : null,
    current: charging ? amount('充电电流', charge.current_a) : null,
    setCurrent: amount('设定充电电流'),
    speed: charging ? amount('充电速度', charge.charging_speed_kmh) : null,
    minutes, finish, schedule, departure, overrun, warnings, doors, windowOpen, tireFlags, tireWarning,
  }
}
