// Sync card dark/light UI mode with Home Assistant theme or OS preference.
function paletteMode(host, infer, theme) {
  const doc = host.ownerDocument, style = getComputedStyle(host), global = getComputedStyle(doc.documentElement)
  const props = ['card-background-color', 'primary-background-color', 'ha-card-background']
  if (infer) props.push('primary-text-color')
  const colors = props.map(key => {
    const name = '--' + key, value = style.getPropertyValue(name).trim()
    return { key, value, local: value !== global.getPropertyValue(name).trim() }
  })
  const order = colors.filter(c => c.local)
  if (infer) order.push(...colors.filter(c => theme?.[c.key]), ...colors)
  let ctx
  for (const { key, value } of order) {
    if (!value || /\b(?:light-dark|currentcolor|canvas|canvastext|inherit|initial|unset|revert)\b/i.test(value) || !CSS.supports('color', value)) continue
    if (!ctx) {
      const canvas = doc.createElement('canvas')
      canvas.width = canvas.height = 1
      ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
    }
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = value
    ctx.fillRect(0, 0, 1, 1)
    let pixel
    try { pixel = ctx.getImageData(0, 0, 1, 1).data } catch { return }
    const [r, g, b, a] = pixel
    if (a < 90) continue
    const bright = 0.2126 * r + 0.7152 * g + 0.0722 * b > 130
    return key === 'primary-text-color' ? bright : !bright
  }
}

export function watchTheme(host, main, signal) {
  const system = matchMedia('(prefers-color-scheme: dark)')
  let current, last
  function refresh() {
    const { themes, selectedTheme } = current || {}
    const name = themes?.theme || selectedTheme?.theme, theme = themes?.themes?.[name]
    const mode = typeof themes?.darkMode === 'boolean' ? themes.darkMode : selectedTheme?.dark
    const infer = typeof mode !== 'boolean' || !!(theme && name !== 'default' && !theme.modes)
    const dark = paletteMode(host, infer, theme) ?? (typeof mode === 'boolean' ? mode : system.matches)
    main.classList.toggle('dark-ui', dark)
  }
  const observer = new MutationObserver(refresh)
  const options = { attributes: true, attributeFilter: ['style', 'class'] }
  for (let el = host; el; el = el.parentElement || el.getRootNode().host) observer.observe(el, options)
  signal.addEventListener('abort', () => observer.disconnect(), { once: true })
  system.addEventListener('change', refresh, { signal })
  return hass => {
    current = hass
    const { themes, selectedTheme } = hass || {}
    const next = [themes, themes?.theme, themes?.darkMode, selectedTheme?.theme, selectedTheme?.dark]
    if (last && next.every((value, i) => value === last[i])) return
    last = next
    refresh()
  }
}
