// Config-driven allowlist service dispatcher.
// Device records come strictly from the bundled config; UI passes only (actionId, scalarValue).
const modes = { off: '关闭', auto: '自动', heat: '制热', cool: '制冷', heat_cool: '冷暖自动', dry: '除湿', fan_only: '送风' }
const speeds = { auto: '自动', low: '低风', medium: '中风', high: '高风', quiet: '静音', turbo: '强风' }
const colorModes = new Set(['brightness', 'color_temp', 'hs', 'rgb', 'rgbw', 'rgbww', 'xy', 'white'])
const finite = Number.isFinite
const known = s => typeof s === 'string' && s.trim() === s && s.length > 0 &&
  !/^(unknown|unavailable|offline|none|null)$/i.test(s)

function read(states, entity, domain) {
  if (
    !states || typeof entity !== 'string' ||
    (domain && !entity.startsWith(domain + '.')) ||
    !/^[a-z_]+\.[a-z0-9_]+$/.test(entity) || entity.endsWith('.all') ||
    !Object.hasOwn(states, entity)
  ) return null
  const s = states[entity]
  if (s && known(s.state) && (s.entity_id === undefined || s.entity_id === entity)) return s
  return null
}

function choices(list, labels = {}) {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter(known))].map(value => ({
    value,
    label: Object.hasOwn(labels, value) ? labels[value] : value,
  }))
}

function plans(d, states) {
  if (d?.controls?.enabled !== true || d.kind === 'status' && !d.controls?.presets?.length) return []
  const entity = d.entity
  const domain = entity.split('.')[0]
  const current = read(states, entity, domain)
  if (!current) return []
  const { state, attributes: a = {} } = current
  if (!a || typeof a !== 'object') return []
  const features = a.supported_features
  const has = bit => Number.isInteger(features) && features >= 0 && features <= 0x7fffffff && !!(features & bit)
  const actions = []

  function add(control, service, payload = () => ({}), to = entity) {
    actions.push({ control, domain: to.split('.')[0], service, payload, entity: to })
  }
  function power(on, confirm, to = entity, service = on ? 'turn_off' : 'turn_on') {
    add({
      id: 'power', kind: 'button', label: on ? '关闭' : '开启', value: on ? 'off' : 'on',
      ...(confirm && on ? { confirm } : {}),
    }, service, undefined, to)
  }
  function range(id, label, min, max, step, unit, value, service, field, convert = x => x, to = entity) {
    if (![min, max, step, value].every(finite) || min >= max || step <= 0 || step > max - min || value < min || value > max) return
    add({ id, label, kind: 'range', min, max, step, unit, value }, service, v => ({ [field]: convert(v) }), to)
  }
  function select(id, label, options, value, service, field, convert = x => x, to = entity) {
    if (!options.length) return
    add({ id, label, kind: 'select', options, value: options.some(x => x.value === value) ? value : '' }, service, v => ({ [field]: convert(v) }), to)
  }

  const on = state === 'on'
  const off = state === 'off'
  const confirmOff = d.controls?.confirmPowerOff

  switch (d.kind) {
    case 'light':
    case 'relay': {
      if (!on && !off) break
      power(on, confirmOff)
      const supported = Array.isArray(a.supported_color_modes) ? a.supported_color_modes.filter(m => colorModes.has(m)) : []
      const hasBrightness = supported.length > 0 && supported.some(m => m !== 'onoff')
      if (hasBrightness) {
        const pct = finite(a.brightness) ? Math.round(a.brightness * 100 / 255) : 50
        const label = d.kind === 'relay' ? '风速' : '亮度'
        range('brightness', label, 1, 100, 1, '%', Math.max(1, Math.min(100, pct)), 'turn_on', 'brightness_pct')
      }
      if (supported.includes('color_temp')) {
        const lo = finite(a.min_color_temp_kelvin) ? a.min_color_temp_kelvin : 2700
        const hi = finite(a.max_color_temp_kelvin) ? a.max_color_temp_kelvin : 6500
        const val = finite(a.color_temp_kelvin) ? Math.max(lo, Math.min(hi, a.color_temp_kelvin)) : Math.round((lo + hi) / 2)
        range('kelvin', '色温', lo, hi, 50, 'K', val, 'turn_on', 'color_temp_kelvin')
      }
      if (Array.isArray(a.effect_list) && a.effect_list.length) {
        select('effect', '灯效', choices(a.effect_list), on ? a.effect : '', 'turn_on', 'effect')
      }
      break
    }
    case 'climate': {
      const hvacModes = choices((a.hvac_modes || []).filter(m => m !== 'off'), modes)
      power(!off, confirmOff, entity, off ? 'turn_on' : 'turn_off')
      if (hvacModes.length) select('mode', '模式', hvacModes, off ? '' : state, 'set_hvac_mode', 'hvac_mode')
      if (has(1) && finite(a.min_temp) && finite(a.max_temp)) {
        const step = finite(a.target_temp_step) && a.target_temp_step > 0 ? a.target_temp_step : 1
        const val = finite(a.temperature) ? Math.max(a.min_temp, Math.min(a.max_temp, a.temperature)) : a.min_temp
        range('temp', '温度', a.min_temp, a.max_temp, step, a.temperature_unit || '°C', val, 'set_temperature', 'temperature')
      }
      if (has(8) && Array.isArray(a.fan_modes)) {
        select('fan', '风速', choices(a.fan_modes, speeds), off ? '' : a.fan_mode, 'set_fan_mode', 'fan_mode')
      }
      break
    }
    case 'fan': {
      if (!on && !off) break
      power(on, confirmOff)
      if (has(1)) {
        const step = finite(a.percentage_step) && a.percentage_step > 0 ? a.percentage_step : 1
        const pct = finite(a.percentage) ? a.percentage : 0
        range('speed', '风速', 0, 100, step, '%', Math.max(0, Math.min(100, pct)), 'set_percentage', 'percentage')
      }
      if (has(8) && Array.isArray(a.preset_modes)) {
        select('preset', '模式', choices(a.preset_modes), on ? a.preset_mode : '', 'set_preset_mode', 'preset_mode')
      }
      break
    }
    case 'cover':
    case 'sofa': {
      const moving = state === 'opening' || state === 'closing'
      if (d.kind === 'sofa') {
        if (moving) add({ id: 'stop', kind: 'button', label: '停止' }, 'stop_cover')
        else {
          if (state !== 'open') add({ id: 'open', kind: 'button', label: '展开' }, 'open_cover')
          if (state !== 'closed') add({ id: 'close', kind: 'button', label: '收起' }, 'close_cover')
        }
        break
      }
      const isAirer = d.role === 'airer'
      if (has(1)) add({ id: 'open', kind: 'button', label: isAirer ? '上升' : '打开' }, 'open_cover')
      if (has(8)) add({ id: 'stop', kind: 'button', label: '停止' }, 'stop_cover')
      if (has(2)) add({ id: 'close', kind: 'button', label: isAirer ? '下降' : '关闭' }, 'close_cover')
      if (has(4) && finite(a.current_position)) {
        range('position', isAirer ? '高度' : '开度', 0, 100, 1, '%', Math.max(0, Math.min(100, a.current_position)), 'set_cover_position', 'position')
      }
      break
    }
    case 'media_player': {
      const powered = !['off', 'standby'].includes(state)
      if (powered && has(256)) power(true, confirmOff)
      else if (!powered && has(128)) power(false)
      else if (!powered && d.onButton && read(states, d.onButton, 'button')) {
        add({ id: 'power', kind: 'button', label: '开启', value: 'on' }, 'press', undefined, d.onButton)
      }
      if (powered && has(4) && finite(a.volume_level)) {
        range('volume', '音量', 0, 100, 1, '%', Math.round(a.volume_level * 100), 'volume_set', 'volume_level', v => v / 100)
      }
      if (powered && has(2048) && Array.isArray(a.source_list) && a.source_list.length) {
        select('source', '输入源', choices(a.source_list), a.source, 'select_source', 'source')
      }
      break
    }
    case 'appliance': {
      const powerSensor = (d.sensors || []).find(s => s.action === 'power' && s.entity?.startsWith('switch.'))
      const sw = powerSensor ? read(states, powerSensor.entity, 'switch') : null
      const idleList = d.controls?.idleStates || ['idle', 'standby', 'end', 'off', '待机中', '已关机']
      if (sw && (sw.state === 'off' || idleList.includes(state))) {
        power(sw.state === 'on', confirmOff, powerSensor.entity)
      }
      break
    }
  }

  for (const preset of d.controls?.presets || []) {
    if (!read(states, preset.entity, preset.domain)) continue
    add({
      id: 'preset:' + preset.id,
      kind: 'button',
      label: preset.label,
      ...(d.controls?.confirmActions?.[preset.id] ? { confirm: d.controls.confirmActions[preset.id] } : {}),
    }, preset.service, () => ({ ...(preset.data || {}) }), preset.entity)
  }

  return actions
}

export function controls(d, states) {
  return plans(d, states).map(p => p.control)
}

export async function run(hass, d, actionId, value) {
  if (!hass?.callService || hass.connected === false || hass.connection?.connected === false) throw Error('Home Assistant 未连接')
  const plan = plans(d, hass.states || {}).find(p => p.control.id === actionId)
  if (!plan) throw Error('当前状态不支持此操作')
  const c = plan.control
  if (c.kind === 'button' && c.value !== value) throw Error('设备状态已变化')
  if (c.kind === 'select' && !c.options.some(option => option.value === value)) throw Error('选项无效')
  if (c.kind === 'range') {
    if (!['number', 'string'].includes(typeof value) || !String(value).trim()) throw Error('数值无效')
    value = Number(value)
    const steps = (value - c.min) / c.step
    if (!finite(value) || value < c.min || value > c.max || Math.abs(steps - Math.round(steps)) > 1e-6) {
      throw Error('数值超出设备范围')
    }
  }
  const data = { ...plan.payload(value), entity_id: plan.entity }
  await hass.callService(plan.domain, plan.service, data)
}
