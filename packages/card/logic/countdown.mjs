import { deviceActivity } from './counts.mjs'
import { vehicleStatus } from './vehicle-status.mjs'

const read = (d, states, label) => states[d.sensors?.find(r => r.label === label)?.entity]

function duration(item) {
  const value = String(item?.state ?? '').trim(), unit = item?.attributes?.unit_of_measurement
  if (!['s', 'min', 'h'].includes(unit) || !/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(+value) || +value <= 0) return ''
  return value + ' ' + unit
}

export function countdown(d, states = {}, now) {
  if (d?.role === 'charger' && d.car) {
    const v = vehicleStatus(d.car, states, now)
    if (v.garage !== 'charging' || !v.minutes) return ''
    const left = read(d.car, states, '剩余充电时间')
    if (+left?.state > 0) return duration(left)
    return duration({ state: read(d.car, states, '正在充电')?.attributes?.remaining_minutes, attributes: { unit_of_measurement: 'min' } })
  }
  if (!['washer', 'dryer', 'printer'].includes(d?.role) || deviceActivity(d, states) !== 'running') return ''
  const sensor = label => read(d, states, label)
  if (d.role === 'printer') {
    if (sensor('打印警报')?.state === 'on') return ''
  } else {
    if (!/^(start|running|working|washing|drying|工作中|洗涤中|烘干中|on|1)$/i.test(states[d.entity]?.state || '')) return ''
    for (const label of ['电源', '程序运行']) {
      const flag = sensor(label)
      if (flag && flag.state !== 'on') return ''
    }
    if (sensor('机门警报')?.state === 'on' || /^(on|open|opened|开启|打开|已开|开门)$/i.test(sensor('机门')?.state)) return ''
  }
  return duration(sensor('剩余时间'))
}
