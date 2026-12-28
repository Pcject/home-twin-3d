import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, run } from '../../packages/card/logic/services.mjs'

const lamp = { kind: 'light', entity: 'light.demo', controls: { enabled: true } }
function mock() {
  const calls = []
  return {
    calls, callService: (...args) => calls.push(args),
    states: {
      'light.demo': { state: 'on', attributes: {
        brightness: 153, supported_color_modes: ['brightness'], effect_list: ['reading', 'night'],
      } },
      'switch.demo': { state: 'on' },
    },
  }
}

test('missing or disabled permissions leave the card read-only', async () => {
  const hass = mock()
  for (const permission of [undefined, {}, { enabled: false }]) {
    const device = { ...lamp, controls: permission }
    assert.deepEqual(controls(device, hass.states), [])
    await assert.rejects(run(hass, device, 'power', 'off'))
  }
  assert.deepEqual(hass.calls, [])
})

test('reject stale buttons, out-of-range, fractional and unlisted inputs', async () => {
  const hass = mock()
  for (const [action, value] of [['power','on'], ['brightness','101'], ['brightness','5.5'],
                                  ['brightness',''], ['effect','other'], ['turn_on','on']]) {
    await assert.rejects(run(hass, lamp, action, value))
  }
  hass.states[lamp.entity].state = 'off'
  await assert.rejects(run(hass, lamp, 'power', 'off'))
  assert.deepEqual(hass.calls, [])
})

test('valid service requests use only the configured device and numeric values', async () => {
  const hass = mock()
  await run(hass, lamp, 'power', 'off')
  await run(hass, lamp, 'brightness', '40')
  await run(hass, lamp, 'effect', 'night')
  assert.deepEqual(hass.calls, [
    ['light','turn_off',{ entity_id: 'light.demo' }],
    ['light','turn_on',{ brightness_pct: 40, entity_id: 'light.demo' }],
    ['light','turn_on',{ effect: 'night', entity_id: 'light.demo' }],
  ])
})

test('preset data cannot redirect the target', async () => {
  const hass = mock()
  const preset = { id: 'off', label: '关', entity: 'switch.demo', domain: 'switch', service: 'turn_off',
    data: { entity_id: 'switch.all' } }
  const device = { ...lamp, controls: { enabled: true, presets: [preset] } }
  await run(hass, device, 'preset:off')
  assert.deepEqual(hass.calls, [['switch', 'turn_off', { entity_id: 'switch.demo' }]])
})

test('revalidate availability at dispatch time', async () => {
  const hass = mock()
  assert.equal(controls(lamp, hass.states).length, 3)
  hass.states[lamp.entity].state = 'unavailable'
  await assert.rejects(run(hass, lamp, 'power', 'off'))
  hass.states[lamp.entity].state = 'on'
  hass.connected = false
  await assert.rejects(run(hass, lamp, 'power', 'off'))
  assert.deepEqual(hass.calls, [])
})
