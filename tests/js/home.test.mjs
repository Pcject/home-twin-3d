import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { ambient } from '../../packages/card/logic/presence.mjs'
import { calendarMonth, previousMonth } from '../../packages/card/logic/cards.mjs'
import { allocation, dailyBreakdown, reports } from '../../packages/card/logic/distribution.mjs'
import { meterRows } from '../../packages/card/logic/meters.mjs'
import { sunPath } from '../../packages/card/scene/sun-path.mjs'
import { sunVector } from '../../packages/card/scene/solar.js'
import { vehicleStatus } from '../../packages/card/logic/vehicle-status.mjs'
import { categoryCounts } from '../../packages/card/logic/counts.mjs'

const read = name => JSON.parse(readFileSync(new URL('../../demo/' + name + '.json', import.meta.url)))
const { devices } = read('config/devices')
const states = read('mock_states')

test('the sample shows three active lights and prefers a room probe over the AC', () => {
  const { list, alerts } = categoryCounts(devices, states)
  assert.equal(alerts, 0)
  assert.equal(list.find(row => row.name === '照明').active, 3)
  assert.equal(ambient(devices, states).get('客餐厅').value, 25.2)
  const offline = { ...states, 'sensor.demo_temperature': { state: 'unavailable' } }
  assert.equal(ambient(devices, offline).get('客餐厅').value, 25.5)
})

test('the home time zone decides the meter month and solar day', () => {
  const at = new Date('2025-12-31T23:30:00Z')
  const zone = 'Etc/GMT-8'
  assert.equal(calendarMonth(at, zone), '2026-01')
  assert.equal(previousMonth('2026-01'), '2025-12')
  const path = sunPath({ latitude: 35, longitude: 120, time_zone: zone }, at)
  assert.equal(path.date, '2026-01-01')
  assert.ok(path.start < path.noon && path.noon < path.end)
  assert.ok(path.at(0).elevation < 0 && path.at(path.noon).elevation > 0)
  assert.ok(sunVector(105, 0, 15).x > .999)
})

test('meter units and missing daily readings stay distinct', () => {
  const row = meterRows({ water: { 上期用水量: 'sensor.demo_water' } }, {
    states: { 'sensor.demo_water': { state: '4200', attributes: { unit_of_measurement: 'L' } } },
  })[0]
  assert.equal(row.value, 4.2)
  const month = '2025-04', stats = { home: { v: 12, d: [5, null, 7] }, ac: { v: 4, d: [1.5, null, 2.5] } }
  const archive = reports({ 'sensor.demo_2025_04': { state: month, attributes: { month, stats } } }, null, 'sensor.demo_')
  assert.equal(allocation(archive, month).unknown.value, 8)
  assert.equal(dailyBreakdown(archive, month, 'ac', '2025-05-01').points[1].value, null)
})

test('a charger cable needs positive home and plug readings', () => {
  const fields = ['车辆位置', '充电枪已连接', '正在充电']
  const car = { sensors: fields.map((label, i) => ({ label, entity: 'sensor.demo_' + i })) }
  function garage(...values) {
    return vehicleStatus(car, Object.fromEntries(values.map((state, i) => [car.sensors[i].entity, { state }]))).garage
  }
  assert.equal(garage('home','on','on'), 'charging')
  assert.equal(garage('home','on','off'), 'plugged')
  assert.equal(garage('home','off','off'), 'idle')
  assert.equal(garage('not_home','on','on'), 'idle')
})
