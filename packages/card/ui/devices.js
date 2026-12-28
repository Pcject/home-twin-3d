import { category, expectedOff, tone } from '../logic/counts.mjs'
import { wallOff } from '../logic/display.mjs'
import { monthlyMetrics, orderedMetrics, primaryStatus, socketTable } from '../logic/cards.mjs'
import { vehicleStatus } from '../logic/vehicle-status.mjs'
import { glyph, symbol } from './symbols.mjs'
import { zhCN } from '../i18n.mjs'

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => entities[c])
const colors = { 照明: 'lamp', 空调: 'air', 净化: 'clean', 窗帘: 'cover', 影音: 'media', 家电: 'appliance', 散热: 'fan', 晾杆: 'rod' }
const label = value => Object.hasOwn(zhCN.states, value) ? zhCN.states[value] : value

export function color(d, states) {
  const t = tone(d, states)
  if (t === 'alert') return 'fault'
  if (t === 'charge-on') return 'charging'
  if (['heat', 'cool', 'off'].includes(t)) return t
  return colors[category(d)] || 'air'
}

function reading(item) {
  if (!item) return '未连接'
  const unit = item.attributes?.unit_of_measurement
  return Number.isFinite(+item.state) && unit ? Number(item.state) + ' ' + unit : label(item.state)
}

export function status(d, states) {
  const x = states[d.entity], s = x?.state, a = x?.attributes || {}
  if (wallOff(d, x)) return '墙壁开关断电'
  if (expectedOff(d, s)) return '已关机'
  if (!x || ['unknown', 'unavailable', 'offline'].includes(s)) return reading(x)
  const sensor = name => states[d.sensors?.find(r => r.label === name)?.entity]
  const summary = primaryStatus(d, s, name => sensor(name) && reading(sensor(name)), zhCN.weather)
  if (summary) return summary
  const parts = [reading(x)]
  if (d.kind === 'light' && s === 'on' && a.brightness != null) parts.push(Math.round(a.brightness / 2.55) + '%')
  if (d.kind === 'cover' && a.current_position != null) parts.push('开度 ' + a.current_position + '%')
  if (d.kind === 'climate') {
    const unit = a.temperature_unit || '°C'
    if (s !== 'off' && a.temperature != null) parts.push('设定 ' + a.temperature + unit)
    if (a.current_temperature != null) parts.push('室温 ' + a.current_temperature + unit)
  }
  if (d.kind === 'fan' && s === 'on' && a.percentage != null) parts.push(a.percentage + '%')
  if (d.kind === 'media_player' && s !== 'off') parts.push(a.media_title || a.source)
  if (d.role === 'vehicle') {
    const car = vehicleStatus(d, states)
    parts.push(car.location, car.label)
  }
  return parts.filter(Boolean).join(' · ')
}

export function counter({ name, active, total, heat, cool }, filter) {
  const text = name === '窗帘' ? '窗帘已关' : name
  const hue = name === '异常' ? 'fault' : !active ? 'off' : heat && cool ? 'mixed' :
    heat ? 'heat' : cool ? 'cool' : colors[name] || 'air'
  const icon = hue === 'mixed' ? '<i class="mode-pair">' + symbol(name).repeat(2) + '</i>' : symbol(name)
  return `<button data-filter="${escape(name)}" data-tone="${hue}" aria-pressed="${name === filter}" aria-controls="list">
    ${icon}<span><small>${escape(text)}</small><b>${active}<em> / ${total}</em></b></span></button>`
}

function control(c, d, busy, compact) {
  const attrs = `data-key="${escape(d.key)}" data-do="${escape(c.id)}" aria-label="${escape(d.label + ' ' + c.label)}"` +
    (busy && c.id !== 'stop' ? ' disabled' : '')
  const value = c.value == null ? '' : ` data-value="${escape(c.value)}"`
  const name = escape(c.label)
  if (c.kind === 'button') {
    const cls = c.id === 'power' ? (compact ? 'power' : 'floatPower') + (c.value === 'off' ? ' enabled' : '') : 'cmd'
    return `<button class="${cls}" ${attrs}${value}>${compact ? symbol('power') : name}</button>`
  }
  if (c.kind === 'select') {
    const options = c.options.map(o => `<option value="${escape(o.value)}"${o.value === c.value ? ' selected' : ''}>${escape(o.label)}</option>`)
    if (!c.value) options.unshift('<option value="" disabled selected>请选择</option>')
    return `<label>${name}<select ${attrs}>${options.join('')}</select></label>`
  }
  return `<label>${name}<output>${c.value} ${escape(c.unit)}</output>
    <input type="range" ${attrs} min="${c.min}" max="${c.max}" step="${c.step}" value="${c.value}" data-unit="${escape(c.unit)}"></label>`
}

export function row(d, states, actions, busy) {
  const power = actions.find(c => c.id === 'power')
  return `<article data-section="${escape(d.key)}" data-tone="${color(d, states)}"><div class="row">
    <button class="pick" data-pick="${escape(d.key)}"><i>${symbol(glyph(d, states))}</i>
    <div><b>${escape(d.label)}</b><small>${escape(d.room)} · ${escape(status(d, states))}</small></div></button>
    ${power ? control(power, d, busy, true) : ''}</div></article>`
}

export function details(d, states, actions, busy, month, related, preview) {
  const name = escape(d.label), text = escape(status(d, states))
  const power = actions.find(c => c.id === 'power')
  const toggle = power ? control(power, d, busy, false) : ''
  const other = actions.filter(c => c !== power)
  const inputs = other.length ? '<fieldset>' + other.map(c => control(c, d, busy, false)).join('') + '</fieldset>' : ''
  const metrics = monthlyMetrics(d, states, month)
  for (const s of d.sensors || []) {
    if (!s.internal && !s.monthly && !s.action && s.socket == null) metrics.push([s.label, reading(states[s.entity])])
  }
  const attrs = states[d.entity]?.attributes
  if (attrs?.hvac_action) metrics.push(['运行状态', label(attrs.hvac_action)])
  if (attrs?.color_temp_kelvin && !actions.some(c => c.id === 'kelvin')) metrics.push(['色温', attrs.color_temp_kelvin + ' K'])
  const grid = orderedMetrics(d, metrics).map(([k, v]) => `<div><small>${escape(k)}</small><b>${escape(v)}</b></div>`).join('')
  const history = preview ? '' : `<button class="history" data-info="${escape(d.key)}">详情与历史　›</button>`
  const info = !actions.length ? '<p>仅显示状态，当前无可用操作。</p>' : ''
  return {
    panel: `<article class="current" data-section="${escape(d.key)}"><div class="row">
      <button class="pick back" data-act="dismiss" aria-label="返回设备列表"><i>‹</i>
      <div><b>${name}</b><small>${escape(d.room)} · ${text}</small></div></button>${toggle}</div>
      <div class="detail">${inputs}<section class="metrics">${grid}</section>${socketTable(d, states, reading, escape)}
      ${info}${related}${history}</div></article>`,
    bubble: `<div class="cap"><strong>${name}</strong><button data-act="dismiss" aria-label="关闭">${symbol('close')}</button></div>
      <div class="brief"><span>${text}</span>${toggle}</div>${inputs}`,
  }
}
