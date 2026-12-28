// Display-only state watchers, solar attenuation, and bubble placement.
export function watchEntities(ids) {
  const keys = [...new Set(ids.filter(Boolean))]
  const previous = new Array(keys.length)
  let connected
  return (states, online = true) => {
    let changed = connected !== online
    connected = online
    for (let i = 0; i < keys.length; i++) {
      const value = states[keys[i]]
      if (previous[i] === value) continue
      previous[i] = value
      changed = true
    }
    return changed
  }
}

const deviceIds = d => [d.entity, d.onButton, ...(d.sensors || []).map(r => r.entity)]

export function watchDevices(devices, people = [], archive = '') {
  return watchEntities([
    ...devices.flatMap(deviceIds),
    ...people.flatMap(p => [p.entity, p.tracker]),
    archive,
  ])
}

export function watchMeters(meters, car) {
  const ids = ['home', 'charge', 'gas', 'water'].flatMap(key => Object.values(meters?.[key] || {}))
  return watchEntities(car ? ids.concat(deviceIds(car)) : ids)
}

export const sunId = 'sun.sun'
let zone, clock
export function automaticNight(hass, date = new Date()) {
  const sun = hass?.states?.[sunId]?.state
  if (sun === 'below_horizon' || sun === 'above_horizon') return sun === 'below_horizon'
  let hour = date.getHours()
  try {
    const timeZone = hass?.config?.time_zone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    if (timeZone !== zone) {
      clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' })
      zone = timeZone
    }
    hour = Number(clock.format(date))
  } catch {}
  return hour < 6 || hour >= 18
}

const direct = {
  sunny: 1, windy: 0.85, partlycloudy: 0.65, 'windy-variant': 0.53,
  cloudy: 0.08, fog: 0, rainy: 0, pouring: 0, lightning: 0, 'lightning-rainy': 0,
  snowy: 0, 'snowy-rainy': 0, hail: 0, 'clear-night': 0,
}

export function solarReading(states, localId, cloudId) {
  const sun = states?.[sunId]
  if (sun?.state !== 'above_horizon') return null
  const { azimuth, elevation } = sun.attributes || {}
  if (
    !Number.isFinite(azimuth) || azimuth < 0 || azimuth > 360 ||
    !Number.isFinite(elevation) || elevation <= 0 || elevation > 90
  ) return null
  const local = localId ? states[localId] : null
  const met = cloudId ? states[cloudId] : null
  const condition = Object.hasOwn(direct, local?.state) ? local.state : met?.state
  const cloud = local?.attributes?.cloud_coverage ??
    (met && !['unknown', 'unavailable'].includes(met.state) ? met.attributes?.cloud_coverage : null)
  const cover = Number.isFinite(cloud) && cloud >= 0 && cloud <= 100 ? cloud / 100 : null
  const transmission = Object.hasOwn(direct, condition) ? direct[condition] : (cover == null ? 0.65 : 1)
  const strength = transmission * (cover == null ? 1 : 1 - 0.94 * cover ** 3)
  return { azimuth, elevation, strength }
}

export function wallOff(d, item) {
  return Boolean(d?.wallOffWhenUnavailable) && ['unavailable', 'offline'].includes(item?.state)
}

export function displayedStates(devices, states, connected = true) {
  const result = Object.create(null)
  for (const d of devices) {
    const x = states[d.entity]
    result[d.entity] = wallOff(d, x) ? { state: 'off', attributes: {} } :
      (d.role === 'vehicle' && !connected ? { ...x, vehicleOffline: true } : x)
    for (const r of d.sensors || []) {
      result[r.entity] = states[r.entity]
    }
  }
  return result
}

export function bubblePosition(x, y, w, h, bw, bh, top = 8, previous = 0) {
  const limit = (n, a, b) => Math.min(Math.max(n, a), Math.max(a, b))
  const pad = 10, space = w < 360 ? 21 : 28
  const gap = bw + pad + space
  const keep = previous === 1 ? w - x : previous === -1 ? x : 0
  const outward = x <= w / 2 ? -1 : 1
  const best = Math.min(w - x, x) >= gap ? outward : -outward
  let side = previous && keep >= bw + pad + 20 ? previous : best
  let left = side === 1 ? x + space : x - bw - space, up = y - bh * 0.47
  if (Math.max(w - x, x) < gap && Math.max(w - x, x) < bw + pad + 20) {
    side = 0
    left = x - bw / 2
    up = y - top > h - y ? y - space - bh : y + space
  }
  left = limit(left, pad, w - bw - pad)
  up = limit(up, top, h - bh - pad)
  const dx = limit(x, left, left + bw) - x, dy = limit(y, up, up + bh) - y
  return { left, up, length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx), side }
}
