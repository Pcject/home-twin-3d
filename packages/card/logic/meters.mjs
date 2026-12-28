import { calendarMonth, monthlyValue, previousMonth } from './cards.mjs'
import { meterPrices } from './cost.mjs'
import { waterTonnes } from './distribution.mjs'

const sources = [
  ['home', '家庭电表', '本月用电量', 'kWh'],
  ['charge', '车位充电桩', '本月用电量', 'kWh'],
  ['gas', '燃气', '本月累计用气', 'm³'],
  ['water', '用水', '上期用水量', '吨'],
]
const missing = new Set(['', 'none', 'null', 'unknown', 'unavailable', 'offline'])
const monthOf = value => /^(\d{4}-(?:0[1-9]|1[012]))(?:[-\s]|$)/.exec(value)?.[1]
const monthLabel = month => month.slice(0, 4) + '年' + Number(month.slice(5)) + '月'

function number(s) {
  if (!['number', 'string'].includes(typeof s) || String(s).trim() === '' || !Number.isFinite(Number(s))) return null
  return Number(s)
}

export function meterRows(meters, hass, connected = true, at = new Date(), subLabels = {}) {
  const states = hass?.states || {}
  const tz = hass?.config?.time_zone
  const month = calendarMonth(at, tz), previous = previousMonth(month, tz)
  return sources.filter(([key]) => meters?.[key] && Object.keys(meters[key]).length > 0).map(([key, label, field, unit]) => {
    const row = meters[key] || {}
    const read = name => {
      const value = states[row[name]]?.state
      if (value == null || missing.has(String(value).trim().toLowerCase())) return null
      return String(value).trim()
    }
    const details = [], links = {}, daily = {}, dailyMonths = {}
    const amount = (source, suffix, raw = read(source)) => {
      const n = number(raw)
      if (n === null || suffix !== '吨') return n
      const u = states[row[source]]?.attributes?.unit_of_measurement
      if (['L', 'l', '升'].includes(u)) return waterTonnes(n)
      return !u || ['m³', 'm3', '吨', 't'].includes(u) ? n : null
    }
    const add = (title, source, suffix = '') => {
      const raw = read(source)
      if (raw === null) return
      links[title] = row[source]
      if (!suffix) { details.push([title, raw]); return }
      const n = amount(source, suffix, raw)
      if (n !== null) details.push([title, (suffix === '元' ? n.toFixed(2) : n) + ' ' + suffix])
    }
    const value = connected ? amount(field, unit) : null
    let period = key === 'water' ? (read('上期抄表周期') || '') : monthLabel(month)
    let waterYear = null

    if (key === 'home' || key === 'charge') {
      add('本月预估电费', '本月预估电费', '元')
      add('本月峰电', '本月峰电', 'kWh')
      add('本月谷电', '本月谷电', 'kWh')
      add('上月结算电量', '上月结算电量', 'kWh')
      add('上月结算电费', '上月结算电费', '元')
      add('本年累计用电', '本年累计用电', 'kWh')
      add('账户余额', '账户余额', '元')
      add('最近日用电量', '最近日用电量', 'kWh')
      if (row['上月结算电量']) { daily['上月结算电量'] = key; dailyMonths['上月结算电量'] = previous }
    } else if (key === 'gas') {
      add('本月预估气费', '本月预估气费', '元')
      add('上月用气量', '上月用气量', 'm³')
      add('上月燃气费', '上月燃气费', '元')
      add('当前气价', '当前气价', '元/m³')
      add('账户余额', '账户余额', '元')
      if (row['上月用气量']) { daily['上月用气量'] = 'gas'; dailyMonths['上月用气量'] = previous }
    } else if (key === 'water') {
      waterYear = amount('本年累计用水', '吨')
      add('上期水费', '上期水费', '元')
      add('本年累计用水', '本年累计用水', '吨')
      add('本年累计水费', '本年累计水费', '元')
      add('当前水价', '当前水价', '元/吨')
    }

    for (const [subKey, entityId] of Object.entries(row)) {
      if (!subLabels[subKey]) continue
      const formatted = monthlyValue(subKey, states[entityId], month)
      if (!formatted) continue
      const title = '本月·' + subLabels[subKey]
      details.push([title, formatted])
      links[title] = entityId
      daily[title] = subKey
      dailyMonths[title] = month
    }

    const latestDay = read(key === 'gas' ? '最近日用气日期' : '最近日用电日期')
    const usageMonth = monthOf(latestDay) || month
    const prices = meterPrices(key, row, states, month, value, waterYear)
    return {
      key, label, unit, value, period, details, links, daily, dailyMonths,
      entity: row[field], usageMonth, prices,
      note: !connected ? '与 Home Assistant 连接已断开。' : '',
    }
  })
}
