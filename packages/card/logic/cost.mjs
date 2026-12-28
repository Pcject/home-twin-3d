// Tariff & cost calculations per utility account.
const valid = n => Number.isFinite(n) && n >= 0
const number = x => (typeof x === 'string' && x.trim() || typeof x === 'number') && valid(+x) ? +x : null
const monthOf = s => /^(\d{4}-(?:0[1-9]|1[012]))(?:[-\s]|$)/.exec(s)?.[1]
const same = (a, b) => valid(a) && valid(b) && Math.abs(a - b) < 0.00001
const date = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s
const waterRange = (a, b) => date(a) && date(b) && a < b ? a + ' 至 ' + b : null

function pair(volume, amount, billed) {
  if (!valid(volume) || !valid(amount) || (!volume && amount > 0)) return null
  return { volume, amount, rate: volume > 0 ? amount / volume : null, billed }
}

export function meterPrices(key, row, states, month, usage, waterYear) {
  const source = name => states[row[name]]
  const read = name => source(name)?.state
  const attr = name => source(name)?.attributes || {}
  const prices = {}
  const save = (period, volume, amount, billed = false) => {
    const p = pair(number(volume), number(amount), billed)
    if (period && p) prices[period] = p
  }
  if (key === 'water') {
    const a = attr('上期用水量'), b = attr('上期水费')
    const parts = String(read('上期抄表周期') || '').split(/\s*(?:至|~|～)\s*/)
    const range = waterRange(a.period_start, a.period_end) || waterRange(...parts)
    const billMonth = monthOf(a.last_bill_month) || range?.slice(-10, -3)
    const costMonth = monthOf(b.last_bill_month)
    if (range && (!costMonth || costMonth === billMonth)) save(range, usage, read('上期水费'), true)
    const end = range?.slice(-10)
    if (end?.startsWith(month.slice(0, 4))) {
      const year = month.slice(0, 4)
      save(year, waterYear, read('本年累计水费'), true)
      if (prices[year]) prices[year].until = end
    }
    const rate = number(read('当前水价'))
    if (rate > 0) prices[month] = { rate, billed: false }
    return prices
  }
  const gas = key === 'gas', prev = gas ? '上月用气量' : '上月结算电量', cost = gas ? '上月燃气费' : '上月结算电费'
  const latest = monthOf(read(gas ? '最近日用气日期' : '最近日用电日期'))
  if (!latest || latest === month) {
    save(month, usage, read(gas ? '本月预估气费' : '本月预估电费'))
    const rate = gas && number(read('当前气价'))
    if (rate > 0 && !valid(prices[month]?.rate)) prices[month] = { rate, billed: false }
    if (!gas) {
      const tariffs = attr('本月预估电费')
      const peak = number(tariffs.peak_price), valley = number(tariffs.valley_price)
      if (peak > 0 && valley > 0) prices.tariff = { month, peak, valley, flat: number(tariffs.flat_price) }
    }
  }
  if (!gas) {
    const history = attr('最近日用电量').daily_history
    if (Array.isArray(history)) {
      prices.days = {}
      for (const d of history) {
        if (!date(d?.day)) continue
        const { usage: u, peak, valley, flat, tip } = d
        prices.days[d.day] = { usage: number(u), peak: number(peak), valley: number(valley), flat: number(flat), tip: number(tip) }
      }
    }
  }
  for (const id of Object.values(row)) {
    const bills = states[id]?.attributes?.monthly_bills
    if (!Array.isArray(bills)) continue
    for (const bill of bills) {
      const period = gas ? bill?.yrMonth : bill?.month
      if (!period || monthOf(period) !== period || period >= month) continue
      if (!gas && bill.end_date && (!date(bill.end_date) || monthOf(bill.end_date) !== period)) continue
      save(period, gas ? bill.amount : bill.usage, gas ? bill.chrgSum : bill.charge, true)
    }
  }
  const dated = a => monthOf(a.latest_bill_month) || monthOf(a.last_bill_month)
  const period = dated(attr(prev)) || monthOf(read(gas ? '上期账单范围' : '上月结算账期'))
  const feePeriod = dated(attr(cost))
  if (period && period < month && (!feePeriod || period === feePeriod)) save(period, read(prev), read(cost), true)
  return prices
}

const account = key => key.endsWith('_water') ? 'water' : ['water', 'gas', 'charge'].includes(key) ? key : 'home'

function waterRate(table, period, record) {
  if (period.length === 7 && record?.v > 0 && Array.isArray(record.d)) {
    let volume = 0, amount = 0
    for (const [i, v] of record.d.entries()) {
      if (!valid(v) || v === 0) continue
      const day = period + '-' + String(i + 1).padStart(2, '0')
      const p = waterRate(table, day)
      if (!valid(p?.rate)) return null
      amount += v * p.rate; volume += v
    }
    if (same(volume, record.v)) return { rate: amount / volume }
  }
  if (table[period]) return table[period]
  for (const [p, price] of Object.entries(table)) {
    if (!p.includes(' 至 ')) continue
    const start = p.slice(0, 10), end = p.slice(-10)
    if (period.length === 10 ? start <= period && period < end : start <= period + '-01' && period < end.slice(0, 7)) return { rate: price.rate }
  }
  const year = table[period.slice(0, 4)]
  if (year?.until && period < year.until.slice(0, period.length)) return { rate: year.rate, annual: true }
  return table[period.slice(0, 7)]
}

export function priceFor(prices, data, key, period) {
  if (key.endsWith('_duration')) return null
  const meter = account(key), table = prices[meter] || {}
  if (meter === 'water') {
    const water = { ...table }
    for (const report of Object.values(data)) {
      const annual = report.annual?.water, year = annual?.until?.slice(0, 4)
      const price = pair(annual?.v, annual?.cost, true)
      if (price && date(annual.until) && (!water[year] || annual.until >= water[year].until)) water[year] = { ...price, until: annual.until }
      for (const b of report.bills || []) {
        const p = pair(b.value, b.cost, true)
        if (p && waterRange(...String(b.period).split(' 至 ')) === b.period) water[b.period] = p
      }
    }
    return waterRate(water, period, data[period]?.stats?.washer_water)
  }
  const monthly = month => {
    const row = data[month]?.stats?.[meter]
    const saved = pair(row?.v, row?.cost, row?.q === 'bill')
    return saved?.billed ? saved : table[month] || saved
  }
  if (period.length !== 4) return monthly(period.slice(0, 7))
  let volume = 0, amount = 0, billed = true
  for (const [month, s] of Object.entries(data)) {
    if (!month.startsWith(period + '-')) continue
    const n = s.stats?.[meter]?.v
    if (!valid(n) || n === 0) continue
    const price = monthly(month)
    if (!valid(price?.rate)) return null
    volume += n; amount += price.rate * n
    billed &&= price.billed && same(n, price.volume)
  }
  return volume ? pair(volume, amount, billed) : null
}

export function costOf(price, value) {
  if (!valid(value)) return null
  if (value === 0) return 0
  return valid(price?.rate) ? value * price.rate : null
}

export function electricDay(prices, data, key, day, value) {
  if (!valid(value) || !['home', 'charge'].includes(key)) return null
  const month = day.slice(0, 7), i = Number(day.slice(-2)) - 1
  const rec = data[month]?.stats?.[key], table = prices[key] || {}
  const live = table.days?.[day]
  const archived = { usage: rec?.d?.[i], peak: rec?.peak?.[i], valley: rec?.valley?.[i] }
  for (const row of [live, archived]) {
    if (!same(row?.usage, value) || !valid(row.peak) || !valid(row.valley)) continue
    const { peak, valley } = row, flat = row.flat ?? 0, tip = row.tip ?? 0
    if (Math.abs(peak + valley + flat + tip - value) > 0.010001) continue
    const t = table.tariff
    const timed = t?.month === month && tip === 0 && (flat === 0 || valid(t.flat))
    const cost = timed ? (value === 0 ? 0 : peak * t.peak + valley * t.valley + flat * (t.flat || 0)) : null
    return { peak, valley, flat, tip, cost }
  }
  return null
}

export function costsByDay(prices, data, view) {
  const { key, month, points, total, measured, base, byDays } = view
  if (key.endsWith('_duration')) return null
  const price = priceFor(prices, data, key, month)
  const meter = account(key) === key
  const value = total ?? measured
  const billed = meter && price?.billed && same(value, price.volume)
  let cost = costOf(price, value)
  const adjusted = meter && byDays && base > 0 && valid(cost) && valid(total) && total !== base
  const bands = ['home', 'charge'].includes(key) ? points.map(p => electricDay(prices, data, key, p.date, p.value)) : null
  const daily = points.map((p, i) => {
    if (!valid(p.value)) return null
    if (valid(bands?.[i]?.cost)) return bands[i].cost
    if (adjusted) return cost * p.value / base
    const dayRate = key.endsWith('_water') ? priceFor(prices, data, key, p.date) : price
    return costOf(dayRate, p.value)
  })
  if (key.endsWith('_water') && same(value, measured)) {
    cost = daily.some((n, i) => n === null && valid(points[i].value)) ? null : daily.reduce((s, n) => s + (n || 0), 0)
  }
  return { price, cost, billed, daily, bands, adjusted, rest: costOf(price, view.rest) }
}
