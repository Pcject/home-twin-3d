import { waterTonnes } from './distribution.mjs'

const rolePriority = {
  lock: ['最近开门', '锂电池', '干电池', '电池', '最近门铃', '充电状态'],
  pdu: ['本月用电'],
  ups: ['电量', '预计续航', '负载', '输入电压'],
  tv: ['输入源', '当前应用', '本月用电', '本月开机'],
  ams: ['独立湿度', '独立温度', '湿度', '温度'],
  printer: ['打印进度', '剩余时间', '当前层', '预计结束'],
  fridge: ['冷藏室', '冷冻室', '运行模式'],
  washer: ['剩余时间', '洗涤阶段', '本月用电', '本月用水', '机门'],
  dryer: ['剩余时间', '程序进度', '本月用电', '本月烘干', '烘干时长'],
  weather: ['室外温度', '湿度', '降水量', '风速'],
  charger: ['本月用电', '本月预估电费', '本月峰电', '本月谷电', '最近日用电日期'],
  pc: ['CPU使用率', '内存使用率', '会话状态', '当前音量', '实时功率', '本月用电', '最后活跃'],
}

export function calendarMonth(at = Date.now(), timeZone) {
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' })
  const parts = Object.fromEntries(fmt.formatToParts(at).map(p => [p.type, p.value]))
  return parts.year + '-' + parts.month
}

export function previousMonth(month, timeZone) {
  const m = month || calendarMonth(Date.now(), timeZone)
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(Date.UTC(y, mo - 2, 15))
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0')
}

export function archiveId(month, prefix = 'sensor.home_twin_usage_') {
  return prefix + month.replace('-', '_')
}

export function monthlyValue(kind, item, month) {
  const n = item?.state, a = item?.attributes
  if (!month || a?.month !== month || !['number', 'string'].includes(typeof n) || !String(n).trim() || !Number.isFinite(+n) || +n < 0) return ''
  const water = kind.endsWith('_water'), hours = kind.endsWith('_duration')
  const unit = water ? 'L' : hours ? 'h' : 'kWh'
  if (a.unit_of_measurement && a.unit_of_measurement !== unit) return ''
  if (water) return waterTonnes(+n) + ' 吨'
  const value = hours ? +Number(n).toFixed(2) : Number(n).toFixed(2)
  return (a.estimated === true ? '≈' : '') + value + ' ' + (hours ? '小时' : unit)
}

export function monthlyMetrics(d, states, month) {
  const rows = []
  if (d.role === 'charger') {
    const meter = states[d.entity], n = meter?.state, u = meter?.attributes?.unit_of_measurement
    const valid = (!u || u === 'kWh') && ['number', 'string'].includes(typeof n) && String(n).trim() && Number.isFinite(+n) && +n >= 0
    rows.push(['本月用电', valid ? Number(n).toFixed(2) + ' kWh' : '暂无上报', -4])
  }
  for (const [i, r] of (d.sensors || []).entries()) {
    if (!r.monthly) continue
    const value = monthlyValue(r.monthly, states[r.entity], month)
    if (value) rows.push([r.label, value, i])
  }
  return rows
}

export function orderedMetrics(d, details) {
  const names = rolePriority[d.role] || []
  const rank = ([label]) => {
    const i = names.indexOf(label)
    return i < 0 ? 100 : i
  }
  return details.slice().sort((a, b) => rank(a) - rank(b))
}

export function primaryStatus(d, s, get, weatherNames = {}) {
  const active = s === 'on'
  switch (d.role) {
    case 'internet':
      return active ? '外网正常' + (get('在线设备') ? ' · ' + get('在线设备') + ' 台在线' : '') : '外网断开'
    case 'weather':
      return [weatherNames[s] || s, get('室外温度')].filter(Boolean).join(' · ')
    case 'printer':
      if (['printing', 'running', 'working', 'in_progress', '打印中'].includes(String(s).toLowerCase())) {
        return ['打印中', get('打印进度'), get('剩余时间') && '剩余 ' + get('剩余时间')].filter(Boolean).join(' · ')
      }
      break
    case 'ups':
      return [s === 'Online' ? '在线' : s, get('电量') && '电量 ' + get('电量'), get('负载') && '负载 ' + get('负载')].filter(Boolean).join(' · ')
  }
  if (d.kind === 'relay') return [active ? '散热中' : '已关闭', get('柜内温度')].filter(Boolean).join(' · ')
}

export function readingLabel(d) {
  const byRole = {
    pc: '插座功率', lock: '门锁状态', tv: '电视本机', pdu: '总功率',
    vehicle: '车辆电量', charger: '本月用电', printer: '打印状态',
    internet: '外网连接', scale: '测量记录', weather: '天气预报',
  }
  const byKind = { climate: '空调', fan: '净化器', light: '灯具', cover: '开合', media_player: '播放器', relay: '风扇状态' }
  return byRole[d.role] || byKind[d.kind] || '设备'
}

export function socketTable(d, st, format, escape, mode = 'all') {
  const sockets = new Map()
  ;(d.sensors || []).forEach((s, index) => {
    if (s.socket == null) return
    const row = sockets.get(s.socket) || { label: s.label }
    row[s.field] = { index, item: st[s.entity] }
    sockets.set(s.socket, row)
  })
  if (!sockets.size) return ''
  const entries = [...sockets.entries()].sort((a, b) => a[0] - b[0])
  const filtered = mode === 'active'
    ? entries.filter(([, r]) => Number(r.power?.item?.state) > 0)
    : entries
  if (!filtered.length) return ''
  return '<div class="sockets">' + filtered.map(([, r]) =>
    '<div><span>' + escape(r.label) + '</span><b>' +
    escape(r.power ? format(r.power.item) : '—') + '</b><small>' +
    escape(r.month ? format(r.month.item) : '—') + '</small></div>'
  ).join('') + '</div>'
}
