// Room ambient temperatures & household member presence.
const available = s => s != null && !['', 'unknown', 'unavailable', 'offline', 'none', 'null'].includes(String(s).trim().toLowerCase())

export const presence = s => !available(s) ? '未知' : s === 'home' ? '在家' : '离家'

export function ambient(devices, states) {
  const rooms = new Map()
  for (const d of devices) {
    if (!['climate', 'fan', 'status'].includes(d.kind)) continue
    const a = rooms.get(d.room) || { air: [], dedicated: [] }
    rooms.set(d.room, a)
    const fields = d.kind === 'climate'
      ? [{ label: '室温', entity: d.entity, ac: true }]
      : (d.sensors || []).filter(s => s.label === '温度' || s.label === '室温').map(s => ({ ...s, ac: false }))
    for (const { entity, ac } of fields) {
      const x = states[entity]
      if (!available(x?.state)) continue
      const raw = ac ? x.attributes?.current_temperature : x.state
      if (!available(raw) || !Number.isFinite(+raw)) continue
      const unit = (ac ? x.attributes?.temperature_unit : x.attributes?.unit_of_measurement) || '°C'
      const n = unit === '°F' ? (+raw - 32) / 1.8 : +raw
      if (!['°C', '°F', '℃'].includes(unit) || n < -40 || n > 65) continue
      a[ac ? 'air' : 'dedicated'].push({ key: d.key, n })
    }
  }
  for (const [room, r] of rooms) {
    const use = r.dedicated.length ? r.dedicated : r.air
    if (!use.length) { rooms.delete(room); continue }
    r.value = +(use.reduce((sum, x) => sum + x.n, 0) / use.length).toFixed(1)
    r.targets = use.map(x => x.key)
    r.source = r.dedicated.length ? '传感器实测' : use.length > 1 ? '多台空调均值' : '空调实测'
  }
  return rooms
}

export function member(person, states, connected = true) {
  const x = states[person.entity], source = person.tracker ? states[person.tracker] : null
  const state = presence(connected ? (available(x?.state) ? x.state : source?.state) : null)
  const a = source?.attributes || {}
  const when = t => Number(t) > 0 && Number(t) < 1e11 ? Number(t) * 1000 : null
  const picture = x?.attributes?.entity_picture
  const reason = String(a.reason || '').split(/[：:（(]/)[0].trim()
  return {
    state,
    home: when(a.last_home),
    away: when(a.last_away),
    reason: connected && /^[\u4e00-\u9fff A-Za-z-]{2,20}$/.test(reason) ? reason : '',
    image: typeof picture === 'string' && /^\/(?:api\/image\/serve|local)\/[a-zA-Z0-9_.%/-]+$/.test(picture) ? picture : '',
  }
}
