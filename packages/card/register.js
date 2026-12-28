// The build substitutes the module name and the custom element tag.
const element = 'CARD_ELEMENT'
class HomeTwin extends HTMLElement {
  constructor() {
    super()
    this.attachShadow({ mode: 'open' })
  }
  setConfig(config) {
    if (this.config && this.config.unlock === config.unlock) return
    this.stop()
    this.config = config
    this.start()
  }
  getCardSize() { return 12 }
  set hass(value) {
    this.current = value
    if (this.app) this.app.set(value)
    else this.start()
  }
  connectedCallback() { this.start() }
  disconnectedCallback() { this.stop() }
  stop() {
    this.request?.abort()
    this.request = null
    this.app?.destroy()
    this.app = null
    this.shadowRoot.replaceChildren()
  }
  async start() {
    if (this.request || !this.config || !this.current || !this.isConnected) return
    this.request = new AbortController()
    const { signal } = this.request
    this.shadowRoot.textContent = '正在载入三维家居…'
    try {
      const { load, mount } = await import('./CARD_MODULE')
      if (signal.aborted) return
      const data = await load(this.config.unlock, signal)
      if (!signal.aborted) this.app = mount(this, data, this.current, this.config)
    } catch {
      if (signal.aborted) return
      this.shadowRoot.innerHTML = '载入失败，请核对资源版本和解锁配置。<button>重试</button>'
      this.shadowRoot.querySelector('button').onclick = () => { this.stop(); this.start() }
    }
  }
}
if (!customElements.get(element)) customElements.define(element, HomeTwin)
