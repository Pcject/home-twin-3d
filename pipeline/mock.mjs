import { mount } from '../packages/card/card.js'
import { decode } from '../packages/card/asset.js'

const input = document.getElementById('payload')
const data = await decode(Uint8Array.from(atob(input.textContent), c => c.charCodeAt(0)))
input.remove()
document.title = data.home.title + ' · 本地模拟'
const host = document.querySelector('home-twin-preview')
host.attachShadow({ mode: 'open' })
const hass = {
  states: data.mock,
  connected: true,
  config: { latitude: 35, longitude: 120, time_zone: 'Etc/GMT-8' },
  async callService(domain, service, { entity_id: id, ...fields }) {
    const before = this.states[id]
    let state = before.state
    const attributes = { ...before.attributes }
    if (service === 'turn_on') state = domain === 'climate' ? attributes.hvac_modes.find(m => m !== 'off') : 'on'
    if (service === 'turn_off') state = 'off'
    if (fields.brightness_pct != null) attributes.brightness = Math.round(fields.brightness_pct * 2.55)
    for (const key of ['color_temp_kelvin','effect','fan_mode','temperature','percentage','volume_level','source','preset_mode']) {
      if (key in fields) attributes[key] = fields[key]
    }
    if (fields.hvac_mode) state = fields.hvac_mode
    if (domain === 'climate') attributes.hvac_action = ({ cool:'cooling', heat:'heating', off:'off', dry:'drying' })[state] || 'fan'
    if (domain === 'cover') {
      const position = fields.position ?? ({ open_cover:100, close_cover:0, stop_cover:attributes.current_position })[service]
      attributes.current_position = position
      state = position ? 'open' : 'closed'
    }
    this.states[id] = { ...before, state, attributes }
    app.set(this)
  },
}
const app = mount(host, data, hass, { preview: true })
