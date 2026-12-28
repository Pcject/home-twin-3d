// Configurable monthly/daily/yearly utility distribution aggregator.
const defaultLabels = {
  home: '家庭电表', charge: '车位电表', gas: '燃气', water: '用水',
  washer_water: '洗衣机用水',
}
const good = x => Number.isFinite(x) && x >= 0
const pad = n => String(n).padStart(2, '0')
const round = n => Math.round(n * 1e8) / 1e8
const sum = values => round(values.reduce((n, v) => n + v, 0))
const daysIn = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate()
const share = (value, base) => good(value) && base > 0 ? Math.min(100, 100 * value / base) : null

export const waterTonnes = litres => round(litres / 1000)

const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s

function isBill(s) {
  const parts = typeof s === 'string' ? s.split(' 至 ') : []
  return parts.length === 2 && parts[0] < parts[1] && parts.every(validDate)
}

export function dailyName(key, customLabels = {}) {
  const map = { ...defaultLabels, ...customLabels }
  return Object.hasOwn(map, key) ? map[key] : key || ''
}

export function reports(states, previous, prefix = 'sensor.home_twin_usage_') {
  const out = {}
  let count = 0, changed = !previous
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^${escaped}(\\d{4})_(0[1-9]|1[012])$`)
  for (const id in states) {
    if (!id.startsWith(prefix)) continue
    const match = re.exec(id)
    const state = states[id]
    if (!match || !state?.attributes?.stats) continue
    const month = match[1] + '-' + match[2]
    if (state.state !== month || state.attributes.month !== month) continue
    out[month] = state.attributes
    count++
    changed ||= previous?.[month] !== state.attributes
  }
  return changed || count !== Object.keys(previous || {}).length ? out : previous
}

export function rangeOptions(data, granularity, today, water = false) {
  const months = Object.keys(data).sort().filter(m =>
    m <= today.slice(0, 7) && (!water || data[m].stats?.washer_water || data[m].bills?.length)
  )
  if (granularity === 'year') return [...new Set(months.map(m => m.slice(0, 4)))]
  if (granularity === 'month') return months
  return months.flatMap(m => {
    const length = m === today.slice(0, 7) ? +today.slice(8) : daysIn(m)
    return Array.from({ length }, (_, i) => m + '-' + pad(i + 1))
  })
}

export function selectPeriod(options, old, next) {
  if (options.includes(old)) return old
  if (next === 'bill') {
    const match = options.filter(b => old.length === 10
      ? b.slice(0, 10) <= old && old < b.slice(-10)
      : b.slice(-10).startsWith(old))
    return match.at(-1) || options.at(-1) || ''
  }
  if (isBill(old)) {
    const closing = old.slice(-10)
    old = next === 'day' ? new Date(Date.parse(closing) - 86400000).toISOString().slice(0, 10) : closing
  }
  const key = old.slice(0, { year: 4, month: 7, day: 10 }[next])
  return options.includes(key) ? key : options.filter(x => x.startsWith(key)).at(-1) || options.at(-1) || ''
}

function discoverSubKeys(sources, water) {
  const keys = new Set()
  for (const s of sources) {
    for (const k of Object.keys(s.stats || {})) {
      if (['home', 'charge', 'gas', 'water'].includes(k) || k.endsWith('_duration')) continue
      if (water ? k.endsWith('_water') : !k.endsWith('_water')) keys.add(k)
    }
  }
  return [...keys]
}

export function distribution(data, period, water = false, customLabels = {}) {
  const labels = { ...defaultLabels, ...customLabels }
  const day = period.length === 10, year = period.length === 4
  const months = Object.keys(data).filter(m => year ? m.startsWith(period + '-') : m === period.slice(0, 7)).sort()
  const sources = months.map(m => data[m])
  const subKeys = discoverSubKeys(sources, water)

  function item(key) {
    const parts = []
    for (const s of sources) {
      const rec = s.stats?.[key]
      const v = day ? rec?.d?.[+period.slice(-2) - 1] : rec?.v
      if (good(v)) parts.push({ ...rec, v, month: s.month })
    }
    if (!parts.length) return null
    const latest = parts.at(-1), partial = !day && parts.some(r => r.q === 'partial')
    const estimated = parts.some(r => r.est === true), manual = parts.some(r => r.q === 'manual')
    const count = parts.length, details = []
    if (year) details.push(count === 1 ? +latest.month.slice(5) + ' 月' : count + ' 个月')
    if (partial) details.push(year ? '含缺报' : (latest.d || []).filter(good).length + ' 天有记录')
    if (manual) details.push('手录')
    else if (estimated) details.push('估算')
    else if (!day && latest.q === 'bill' && !year) details.push('已结算')
    return {
      key, name: labels[key] || key, value: parts.reduce((n, r) => n + r.v, 0),
      count, estimated, manual, partial, detail: details.join(' · '),
      until: latest.until, months: parts.map(p => p.month),
    }
  }

  const rows = subKeys.map(item).filter(Boolean).sort((a, b) => b.value - a.value)
  const bills = day ? [] : sources.flatMap(s => s.bills || []).filter(b => good(b.value))
  const annual = year ? sources.map(s => s.annual?.water).filter(s => good(s?.v)).at(-1) : null
  return {
    rows, main: water ? null : item('home'), charge: water ? null : item('charge'),
    bills, annual, period, day, year, water, through: sources.at(-1)?.through,
  }
}

function trendLength(period, today) {
  const current = today.slice(0, period.length)
  if (period > current) return 0
  if (period === current) return +today.slice(period.length + 1, period.length + 3)
  return period.length === 4 ? 12 : daysIn(period)
}

export function hasTrend(data, period, key, today) {
  const count = trendLength(period, today)
  if (period.length === 7) return !!data[period]?.stats?.[key]?.d?.some((n, i) => i < count && good(n))
  for (let i = 1; i <= count; i++) if (good(data[period + '-' + pad(i)]?.stats?.[key]?.v)) return true
  return false
}

export function trend(data, period, key, today) {
  const year = period.length === 4
  return Array.from({ length: trendLength(period, today) }, (_, i) => {
    const date = period + '-' + pad(i + 1)
    const rec = data[year ? date : period]?.stats?.[key]
    const v = year ? rec?.v : rec?.d?.[i]
    return { date, label: (i + 1) + (year ? '月' : '日'), value: good(v) ? v : null, partial: year && rec?.q === 'partial' }
  })
}

export function dailyBreakdown(data, month, key, today, customLabels = {}, series = trend(data, month, key, today)) {
  const rec = data[month]?.stats?.[key] || {}
  const unit = key === 'gas' ? 'm³' : key.endsWith('_water') ? '吨' : key.endsWith('_duration') ? '小时' : 'kWh'
  const convert = n => good(n) ? (unit === '吨' ? waterTonnes(n) : n) : null
  const total = convert(rec.v)
  const known = series.filter(p => good(p.value))
  const measured = known.length ? convert(sum(known.map(p => p.value))) : null
  const differs = total !== null && measured !== null && round(total - measured) !== 0
  const byDays = total === null || differs && (measured > total || known.length === series.length)
  const base = byDays ? measured : total
  const points = series.map(point => {
    const value = convert(point.value)
    return { ...point, value, percent: share(value, base) }
  })
  const rest = !byDays && differs ? round(total - measured) : null
  return {
    key, month, unit, name: dailyName(key, customLabels), points, total, measured, base, byDays, differs,
    count: known.length, estimated: rec.est === true, rest, restPercent: share(rest, base),
  }
}

export function waterPeriods(data) {
  const all = Object.values(data).flatMap(s => s.bills || []).filter(b => good(b.value) && isBill(b.period))
  return [...new Set(all.map(b => b.period))].sort()
}

export function allocation(data, period, water = false, customLabels = {}) {
  const view = distribution(data, isBill(period) ? period.slice(-10, -3) : period, water, customLabels)
  if (water) {
    const bill = isBill(period)
    const source = bill ? view.bills.find(b => b.period === period) : null
    const total = bill ? source?.value : view.year ? view.annual?.v : null
    view.bill = bill
    view.main = good(total) ? { value: total, until: bill ? period.slice(-10) : view.annual?.until } : null
    view.rows = view.rows.map(r => ({ ...r, value: waterTonnes(r.value) }))
  }
  const total = view.main?.value
  const recorded = sum(view.rows.map(r => r.value))
  const difference = good(total) ? round(total - recorded) : null
  const excess = good(total) && difference < 0
  const byDevices = !good(total) || excess
  const base = byDevices ? recorded : total
  const rows = view.rows.map(r => ({ ...r, percent: share(r.value, base) })).sort((a, b) => b.value - a.value)
  const remaining = good(difference) ? difference : null
  const unknown = {
    key: 'untracked', name: '未统计设备', value: remaining, percent: share(remaining, base),
    estimated: remaining != null && rows.some(r => r.estimated),
  }
  return { ...view, rows, unknown, recorded, excess, byDevices }
}
