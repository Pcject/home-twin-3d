import { meterRows } from './logic/meters.mjs'
import css from './styles/style.css' with {type:'text'}
import overviewCSS from './styles/overview.css' with {type:'text'}
import sunCSS from './styles/sun-timeline.css' with {type:'text'}
import { mountHome } from './scene/scene.js'
import { openTour } from './scene/tour.js'
import { mountDrawer } from './ui/drawer.js'
import { mountSunTimeline } from './ui/sun-timeline.js'
import { overviewLayer } from './ui/overview.js'
import { mountEnergy } from './ui/energy.js'
import { watchTheme } from './ui/theme.mjs'
import { patch } from './ui/patch.mjs'
import { glyph, symbol } from './ui/symbols.mjs'
import { color, counter, escape, details, row, status } from './ui/devices.js'
import { controls, run } from './logic/services.mjs'
import { category, categoryCounts, defaultCategories, sortDevices, tone } from './logic/counts.mjs'
import { automaticNight, bubblePosition, displayedStates, solarReading, watchDevices, watchMeters } from './logic/display.mjs'
import { calendarMonth } from './logic/cards.mjs'
import { countdown } from './logic/countdown.mjs'

const options = (values, title) => values.map((v, i) =>
  `<option value="${escape(v)}">${escape(i === 0 ? title : v)}</option>`).join('')

export function mount(host, data, initial, { unlock, preview = false } = {}) {
  const { home, devices: registry, tour, solarSite, energy, glb } = data
  const { features = {}, people = [], allRoomLabel: all = '全屋' } = home
  const rooms = [...new Set([all, ...home.rooms])]
  const devices = registry.devices
  const byKey = new Map(devices.map(d => [d.key, d]))
  const categories = [...new Set([...(registry.categories || defaultCategories), ...devices.map(category)])]
  const garage = home.garage
  const inScene = d => !d.standalone || (garage?.enabled && [garage.carKey || 'GarageCar', garage.chargerKey || 'GarageCharger'].includes(d.key))
  const car = devices.find(d => d.role === 'vehicle')
  for (const d of devices) if (d.role === 'charger') d.car = car
  const stations = features.tour === false ? [] : tour.stations || []
  const root = host.shadowRoot, $ = selector => root.querySelector(selector)
  const events = new AbortController(), { signal } = events
  const pending = new Set()
  let hass = initial, room = all, filter = '全部', current, previous, scene, closeTour, point, timer, frame
  let plan = true, side = 0
  const connected = () => hass.connected !== false && hass.connection?.connected !== false
  const actions = d => connected() ? controls(d, hass.states) : []
  const changes = watchDevices(devices, people), meterChanges = watchMeters(energy.meters, car)
  root.innerHTML = `<style>${css + overviewCSS + sunCSS}</style>
    <main aria-label="${escape(home.title)}"><div class="body">
    <section class="view">
      <div id="scene" tabindex="0" role="group" data-view="plan" aria-keyshortcuts="Home V" aria-label="三维住宅，Home 复位，V 切换视角，双击房间漫游"></div>
      <div id="loading" role="status">正在绘制房间…</div>
      <div id="stats"><div id="summary" role="group" aria-label="设备分类统计"></div>
        <button data-act="more" aria-controls="summary" aria-label="更多设备类别" hidden>${symbol('more')}</button></div>
      <button data-act="full" aria-label="全屏" aria-pressed="false">${symbol('full')}</button>
      <div class="toolbar"><div class="tools"><button data-act="expand" aria-label="收起设备列表" aria-expanded="true" aria-controls="panel">${symbol('panel')}</button></div></div>
      <div id="leader" hidden></div><section id="bubble" aria-label="设备控制" hidden></section>
      <div class="view-actions" hidden><button data-act="view">${symbol('perspective')}立体</button>
        <button data-act="tour" hidden>${symbol('tour')}漫游</button></div>
    </section>
    <aside id="panel" aria-label="设备列表">
      <section id="heading"><select id="rooms" aria-label="切换房间">${options(rooms, '全部房间')}</select>
      <select id="kinds" aria-label="筛选设备"></select><span id="total"></span></section>
      <div id="list"></div>
    </aside></div>
    <div id="live" role="status"></div><div id="message" role="status"></div></main>`
  const main = $('main'), viewport = $('.view'), el = $('#scene'), list = $('#list'), panel = $('#panel')
  const summary = $('#summary'), bubble = $('#bubble'), leader = $('#leader'), more = $('[data-act=more]')
  const syncTheme = watchTheme(host, main, signal)
  const drawer = mountDrawer(main, { onMobile(mobile) { if (mobile) expand(true) } })
  const overview = features.overview === false ? null : overviewLayer(viewport, main, escape, choose)
  const timeline = features.sunTimeline === false ? null : mountSunTimeline($('.toolbar'), sky, signal, preview)
  const meters = features.energyRail !== false && energy.meters ? mountEnergy(viewport, {
    getStates: () => hass.states, inspect, config: energy, timeZone: hass.config?.time_zone,
  }) : null
  function inspect(entityId) {
    if (preview) { notify('本地模拟没有实体历史'); return }
    host.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId } }))
  }
  function notify(text) {
    clearTimeout(timer)
    $('#message').textContent = text
    timer = setTimeout(() => { $('#message').textContent = '' }, 2800)
  }
  function sky() {
    timeline?.sync(hass.config)
    const sun = timeline?.sun || solarReading(hass.states, solarSite.weatherEntity, solarSite.cloudEntity)
    const night = timeline?.sun ? sun.elevation <= 0 : automaticNight(hass)
    main.classList.toggle('night', night)
    scene?.night(night, sun, !!timeline?.available)
  }
  function locate(p) {
    point = p
    bubble.hidden = leader.hidden = !current || !p
    if (bubble.hidden) return
    const w = viewport.clientWidth, h = viewport.clientHeight
    bubble.style.width = Math.min(268, Math.max(156, w * .44)) + 'px'
    bubble.style.maxHeight = Math.max(90, h - 156) + 'px'
    const pos = bubblePosition(p.x, p.y, w, h - 64, bubble.offsetWidth, bubble.offsetHeight, 76, side)
    side = pos.side
    bubble.style.transform = `translate3d(${pos.left}px,${pos.up}px,0)`
    leader.style.transform = `translate3d(${p.x}px,${p.y}px,0) rotate(${pos.angle}rad) scaleX(${pos.length})`
  }
  function fitStats() {
    more.hidden = true
    more.hidden = summary.scrollWidth <= summary.clientWidth + 1
    $('#stats').classList.toggle('back', summary.scrollLeft + summary.clientWidth >= summary.scrollWidth - 1)
  }
  function render() {
    const st = hass.states, online = connected()
    const rows = devices.filter(d => room === all || d.room === room)
    const { list: totals, alerts } = categoryCounts(rows, st, categories)
    const filters = ['全部', ...categories.filter(k => rows.some(d => category(d) === k))]
    if (alerts) {
      totals.push({ name: '异常', active: alerts, total: rows.length })
      filters.push('异常')
    }
    if (!filters.includes(filter)) filter = '全部'
    const visible = rows.filter(d => filter === '全部' || category(d) === filter || (filter === '异常' && tone(d, st) === 'alert'))
    $('#live').textContent = online ? '' : '连接中断，显示上次状态'
    main.classList.toggle('disconnected', !online)
    $('#rooms').value = room
    $('#rooms').classList.toggle('filtered', room !== all)
    patch($('#kinds'), options(filters, '全部类别'))
    $('#kinds').value = filter
    $('#kinds').classList.toggle('filtered', filter !== '全部')
    $('#total').textContent = (preview ? '模拟 · ' : '') + visible.length + ' 项'
    const clear = room === all ? '' : `<button class="scope" data-act="home">${escape(room)} ${symbol('close')}</button>`
    summary.dataset.scope = room === all ? '全屋' : room
    patch(summary, clear + totals.map(t => counter(t, filter)).join(''))
    $('#stats').hidden = !summary.children.length
    fitStats()
    $('[data-act=tour]').hidden = !stations.some(r => room === all || r.area === room)
    const temperatures = overview?.render({ zone: hass.config?.time_zone, people, st, connected: online,
      room, all, filter, selected: current?.key, devices })
    const pins = []
    for (const d of visible) {
      if (!inScene(d)) continue
      const left = online ? countdown(d, st) : ''
      if (!left && room === all && filter === '全部') continue
      pins.push({ key: d.key, tone: color(d, st), glyph: glyph(d, st), text: status(d, st), countdown: left })
    }
    scene?.markers(pins, temperatures)
    panel.classList.toggle('single', !!current)
    panel.setAttribute('aria-label', current ? '设备详情' : '设备列表')
    if (current) {
      const result = details(current, st, actions(current), pending.has(current.key), calendarMonth(Date.now(), hass.config?.time_zone),
        overview?.related(current) || '', preview)
      bubble.dataset.key = current.key
      patch(bubble, result.bubble)
      patch(list, result.panel)
    } else {
      patch(list, sortDevices(visible, st, categories).map(d => row(d, st, actions(d), pending.has(d.key))).join('') ||
        '<p class="empty">当前筛选下无设备</p>')
    }
    locate(point)
  }
  function update(force = false) {
    syncTheme(hass)
    sky()
    if (meters && (meterChanges(hass.states, connected()) || force)) {
      meters.update(meterRows(energy.meters, hass, connected(), new Date(), energy.subDeviceLabels))
    }
    meters?.refreshUsage()
    if (!changes(hass.states, connected()) && !force) return
    scene?.update(displayedStates(devices, hass.states, connected()))
    render()
  }
  function select(nextRoom, nextFilter = '全部', device) {
    room = nextRoom
    filter = nextFilter
    current = device
    side = 0
    point = scene?.focus(room, device?.key, plan)
    render()
    list.scrollTop = 0
    summary.scrollLeft = 0
  }
  function choose(key) {
    if (current?.key === key) { dismiss(); return }
    const d = byKey.get(key)
    if (!current) previous = { room, filter, scroll: list.scrollTop }
    drawer.reveal()
    expand(true)
    select(d.room, '全部', d)
  }
  function dismiss() {
    if (!current) return
    select(previous.room, previous.filter)
    list.scrollTop = previous.scroll
  }
  function expand(open) {
    panel.hidden = !open
    main.classList.toggle('wide', !open)
    $('[data-act=expand]').setAttribute('aria-expanded', String(open))
    $('[data-act=expand]').setAttribute('aria-label', open ? '收起设备列表' : '展开设备列表')
  }
  function orient(top) {
    plan = top
    el.dataset.view = plan ? 'plan' : 'perspective'
    $('[data-act=view]').innerHTML = plan ? symbol('perspective') + '立体' : symbol('plan') + '俯视'
    scene?.focus(room, current?.key, plan)
  }
  function enter(area, hitPoint) {
    if (!stations.some(s => s.area === area)) return
    closeTour = openTour(viewport, scene, tour, unlock, area, el, hitPoint, timeline?.pause)
  }
  function pick(key, name, toggle, walk, hitPoint) {
    if (key) { choose(key); return }
    if (walk && stations.some(s => s.area === name)) { enter(name, hitPoint); return }
    if (toggle && !current && room === all && filter === '全部') { orient(!plan); return }
    select(name || all)
  }
  async function command(target) {
    const { key, do: id } = target.dataset
    const d = byKey.get(key)
    if (!connected() || !d || target.disabled || (pending.has(key) && id !== 'stop')) return
    const action = actions(d).find(c => c.id === id)
    if (!action) return
    const value = action.kind === 'button' ? target.dataset.value : target.value
    if (action.confirm && !window.confirm(d.label + '\n' + action.confirm)) return
    pending.add(key)
    render()
    try {
      await run(hass, d, id, value)
      if (!signal.aborted) notify(d.label + (preview ? ' · 已模拟操作' : ' · 已发送指令'))
    } catch {
      if (!signal.aborted) notify(d.label + ' · 未能执行，请核对连接和权限')
    } finally {
      pending.delete(key)
      if (!signal.aborted) render()
    }
  }
  main.addEventListener('click', ev => {
    const b = ev.target.closest('button')
    if (!b) return
    const { pick: key, info, act, filter: kind } = b.dataset
    if (act === 'home') select(all)
    else if (act === 'view') orient(!plan)
    else if (act === 'dismiss') dismiss()
    else if (act === 'tour') enter(room === all ? stations[0].area : room)
    else if (act === 'expand') expand(panel.hidden)
    else if (act === 'more') summary.scrollBy({ left: $('#stats').classList.contains('back') ? -summary.scrollWidth : summary.clientWidth * .8, behavior: 'smooth' })
    else if (act === 'full') {
      const full = main.classList.toggle('immersive')
      b.setAttribute('aria-pressed', String(full))
      b.setAttribute('aria-label', full ? '退出全屏' : '全屏')
    } else if (kind) { drawer.reveal(); select(room, filter === kind ? '全部' : kind) }
    else if (key) choose(key)
    else if (info) inspect(byKey.get(info).entity)
    else if (b.dataset.do && ev.isTrusted) command(b)
  }, { signal })
  main.addEventListener('input', ({ target }) => {
    if (!target.matches('input[data-do]')) return
    target.dataset.editing = ''
    target.parentNode.querySelector('output').textContent = target.value + ' ' + target.dataset.unit
  }, { signal })
  main.addEventListener('change', ev => {
    const t = ev.target
    if (t.id === 'rooms') select(t.value)
    else if (t.id === 'kinds') select(room, t.value)
    else if (t.dataset.do && ev.isTrusted) { delete t.dataset.editing; command(t) }
  }, { signal })
  main.addEventListener('keydown', ev => {
    if (ev.defaultPrevented || ev.target.closest('.tour,dialog')) return
    if (ev.key === 'Escape') {
      if (current) dismiss()
      else if (main.classList.contains('immersive')) $('[data-act=full]').click()
    }
    if (ev.target !== el) return
    if (ev.key === 'Home') { ev.preventDefault(); orient(true); select(all) }
    if (ev.key.toLowerCase() === 'v') orient(!plan)
  }, { signal })
  summary.addEventListener('scroll', () => {
    $('#stats').classList.toggle('back', summary.scrollLeft + summary.clientWidth >= summary.scrollWidth - 1)
  }, { signal })
  const observer = new ResizeObserver(fitStats)
  observer.observe(viewport)
  update(true)
  mountHome(el, glb, devices.filter(inScene), pick, { ...home, tour, solar: solarSite }).then(mounted => {
    if (signal.aborted) { mounted.destroy(); return }
    scene = mounted
    scene.track((p, project) => { locate(p); overview?.place(project) })
    update(true)
    scene.focus(room, current?.key, plan)
    $('#loading').hidden = true
    $('.view-actions').hidden = false
  }).catch(error => {
    if (signal.aborted) return
    console.error(error)
    $('#loading').textContent = '模型绘制失败，请检查 WebGL 和模型文件。仍可使用设备列表。'
  })
  const tick = setInterval(() => update(true), 60000)
  return {
    set(next) {
      hass = next
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update() })
    },
    destroy() {
      events.abort()
      cancelAnimationFrame(frame)
      clearInterval(tick)
      clearTimeout(timer)
      closeTour?.()
      drawer.destroy()
      meters?.destroy()
      observer.disconnect()
      scene?.destroy()
    },
  }
}
