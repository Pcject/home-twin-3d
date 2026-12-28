import * as T from 'three'
import { gcm } from '@noble/ciphers/aes.js'

// First-person indoor tour with smooth ortho -> perspective flight animation
// and optional 360° panorama crossfade comparison. Works in model-only mode
// when stations omit panorama image files.
export function openTour(viewport, scene, tourConfig, unlock, room, returnFocus, hitPoint, onPhoto) {
  const stations = (tourConfig?.stations || []).map(s => ({
    ...s,
    name: s.label || s.name || s.id,
    position: s.position || s.pos,
    rotation: s.rotation || [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    yaw: Number.isFinite(s.yaw) ? s.yaw : 0,
  }))
  if (!stations.some(r => r.area === room)) return
  const preferred = tourConfig?.preferred || {}
  const doors = new Set(tourConfig?.doors || [])

  const layer = document.createElement('section')
  layer.className = 'tour'
  layer.tabIndex = 0
  layer.setAttribute('aria-label', '室内漫游，双击移动，方向键环视，加减键缩放')
  layer.innerHTML =
    '<header><button data-close>‹ 户型</button><select aria-label="房间"></select>' +
    '<select aria-label="机位"></select><button data-compare></button></header>' +
    '<output role="status"></output>' +
    '<footer><button aria-label="上一机位">‹</button><span></span><button aria-label="下一机位">›</button></footer>'

  const [area, pick] = layer.querySelectorAll('select')
  const message = layer.querySelector('output')
  const compare = layer.querySelector('[data-compare]')
  const [prev, next] = layer.querySelectorAll('footer button')

  const byArea = new Map()
  for (const r of stations) {
    if (!byArea.has(r.area)) byArea.set(r.area, [])
    byArea.get(r.area).push(r)
  }

  let group = []
  const eye = new T.PerspectiveCamera(68, 1, 0.025, 100), world = new T.Scene()
  const mesh = new T.Mesh(new T.SphereGeometry(5, 96, 64).scale(-1, 1, 1), new T.MeshBasicMaterial({ toneMapped: false }))
  world.add(mesh)

  let index = 0, yaw = 0, pitch = 0, fov = 70, controller, closed = false, model = true
  const point = ([x, y, z]) => new T.Vector3(x, z, -y)
  const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches
  const smooth = t => T.MathUtils.smoothstep(t, 0, 1)
  const flight = new T.PerspectiveCamera(68, 1, 0.025, 100)
  const photo = eye.clone()
  const initialWidth = Math.max(1, viewport.clientWidth), initialHeight = Math.max(1, viewport.clientHeight)
  const up = new T.Vector3(0, 1, 0), backward = new T.Vector3(), inside = new T.Vector3()
  const startAngles = new T.Euler(0, 0, 0, 'YXZ'), endAngles = startAngles.clone()
  const lerp = T.MathUtils.lerp
  let plan, last = performance.now(), arrived = false, leaving = false, from = 0, progress = 0, walk
  let mix = 0, fadeStart = 0, fadeFrom = 0, fadeTo = 0
  let station, upgradeTimer, disposeTimer, old = null, changeAt = 0

  const surface = mesh.material
  surface.transparent = true
  surface.depthTest = false
  surface.depthWrite = false

  function fade(to) {
    fadeFrom = mix; fadeTo = to; fadeStart = performance.now()
    paint()
  }
  function begin(camera) { plan = camera.clone() }

  function fly(camera, w, h, dx, dy, inset) {
    const t = smooth(progress), approach = smooth(progress / 0.66)
    const rejoin = leaving ? (from === 1 ? 1 : smooth(1 - progress / from)) : 0
    flight.quaternion.copy(plan.quaternion).slerp(camera.quaternion, rejoin)
    backward.set(0, 0, 1).applyQuaternion(flight.quaternion)
    flight.position.lerpVectors(plan.position, camera.position, rejoin).addScaledVector(backward, -32)
    flight.position.lerp(eye.position, approach)

    const zoom = lerp(plan.zoom, camera.zoom, rejoin)
    const tangent = Math.tan(eye.fov * Math.PI / 360)
    const initial = h / (initialHeight * zoom), final = 1.3 * tangent
    const distance = Math.sqrt(1.3 * initial / tangent) * (1 - t) / (t + 0.0004)
    const span = initial * (final / initial) ** t
    flight.near = Math.max(0.025, distance - 24)
    flight.far = distance + 640
    flight.fov = 2 * Math.atan(span / (distance + 1.3)) * 180 / Math.PI

    startAngles.setFromQuaternion(flight.quaternion)
    endAngles.setFromQuaternion(eye.quaternion)
    const turn = endAngles.y - startAngles.y
    startAngles.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * smooth((progress - 0.09) / 0.84)
    backward.set(0, 0, 1).applyEuler(startAngles).lerp(up, approach * approach).normalize()
    flight.position.addScaledVector(backward, distance)
    const tilt = smooth((progress - 0.32) / 0.68)
    startAngles.x = lerp(startAngles.x, endAngles.x, tilt)
    startAngles.z = lerp(startAngles.z, endAngles.z, tilt)
    flight.quaternion.setFromEuler(startAngles)
    const offset = c => c.view?.enabled ? c.view.offsetY : 0
    flight.setViewOffset(w, h, dx / 2, dy / 2 + inset * lerp(offset(plan), offset(camera), rejoin), w, h)
  }

  function draw(renderer, home, w, h, camera, cut, request) {
    if (closed) return
    if (!plan) begin(camera)
    const now = performance.now()
    const dt = Math.min(64, Math.max(0, now - last))
    last = now
    progress = !motion ? 1 : leaving ? Math.max(0, progress - dt / 760) : Math.min(1, progress + dt / 940)
    if (leaving && progress <= 0) { close(); return }
    if (progress < 1 || leaving) request()
    const inset = 1 - smooth(progress / 0.82)
    const dx = Math.max(0, w - initialWidth) * inset, dy = Math.max(0, h - initialHeight) * inset
    viewport.style.clipPath = inset ? `inset(0 ${dx}px ${dy}px 0)` : ''
    const t = motion ? smooth((now - fadeStart) / 320) : 1
    mix = T.MathUtils.lerp(fadeFrom, fadeTo, t)
    if (t < 1) request()
    const opacity = mix * smooth((progress - 0.57) / 0.43)
    const c = Math.cos(yaw), s = Math.sin(yaw), p = Math.sin(pitch), q = Math.cos(pitch)
    if (opacity < 1) {
      const [right, down, front] = station.rotation.map(point)
      eye.fov = fov
      eye.position.copy(point(station.position))
      eye.up.copy(down).negate()
      eye.lookAt(front.multiplyScalar(c * q).addScaledVector(right, s * q).addScaledVector(down, -p).add(eye.position))
      if (walk) {
        const k = smooth((now - walk.start) / 360)
        if (k < 1) {
          eye.position.lerpVectors(walk.position, eye.position, k)
          eye.quaternion.slerp(walk.orientation, 1 - k)
          request()
        } else walk = null
      }
      if (progress < 1) fly(camera, w, h, dx, dy, inset)
      else {
        flight.position.copy(eye.position); flight.quaternion.copy(eye.quaternion)
        flight.near = 0.025; flight.far = 640; flight.fov = fov
        flight.aspect = w / h; flight.clearViewOffset()
      }
      flight.updateMatrixWorld()
      cut(flight.position.y < 2.2 ? inside : backward, flight)
      renderer.render(home, flight)
    }
    if (progress === 1 && !arrived) { arrived = true; layer.dataset.ready = 'true' }
    if (opacity <= 0) { releaseOld(); return }
    photo.aspect = w / h; photo.fov = fov; photo.updateProjectionMatrix()
    photo.lookAt(-c * q, p, -s * q)
    const clear = renderer.autoClear
    try {
      if (opacity < 1) renderer.autoClear = false
      if (old) {
        const k = motion ? smooth((now - changeAt) / 300) : 1
        if (k < 1) { old.material.opacity = opacity; surface.opacity = k * opacity; request() }
        else { releaseOld(); surface.opacity = opacity }
      } else surface.opacity = opacity
      renderer.render(world, photo)
    } finally { renderer.autoClear = clear }
  }

  const view = { begin, draw }
  function paint() {
    if (closed) return
    pitch = T.MathUtils.clamp(pitch, -1.49, 1.49)
    fov = T.MathUtils.clamp(fov, 25, 94)
    scene.panorama(view)
  }
  function releaseOld() {
    if (!old) return
    world.remove(old); old.material.map?.dispose(); old.material.dispose(); old = null
  }
  function install(texture, previousYaw = yaw) {
    releaseOld()
    if (surface.map && motion && mix > 0.98) {
      old = new T.Mesh(mesh.geometry, surface.clone())
      old.rotation.y = previousYaw - yaw; old.renderOrder = -1; world.add(old); changeAt = performance.now()
    } else surface.map?.dispose()
    surface.map = texture; surface.needsUpdate = true; paint()
  }
  function close() {
    if (closed) return
    closed = true; controller?.abort(); clearTimeout(upgradeTimer); clearTimeout(disposeTimer)
    releaseOld(); surface.map?.dispose(); surface.map = null
    mesh.geometry.dispose(); surface.dispose()
    viewport.style.clipPath = ''; viewport.classList.remove('touring'); layer.remove()
    scene.panorama(null)
    if (panel) panel.inert = priorInert
    returnFocus?.focus({ preventScroll: true })
  }
  function leave() {
    if (leaving || closed) return
    if (!motion || progress < 0.02) { close(); return }
    controller?.abort(); clearTimeout(upgradeTimer)
    last = performance.now(); leaving = true; from = progress; layer.classList.add('leaving'); paint()
    disposeTimer = setTimeout(close, 2200)
  }
  function hasPhoto(r) { return Boolean(r?.preview || r?.file) }
  function syncMode() {
    layer.dataset.model = String(model)
    const photoAvailable = hasPhoto(station)
    compare.hidden = !photoAvailable
    layer.querySelector('footer span').textContent = model ? '三维模型' : '360° 实拍'
    compare.textContent = model ? '切到实拍' : '同角度模型'
  }
  function toggle(flag) {
    if (!flag) onPhoto?.()
    model = flag; syncMode()
    fade(model ? 0 : 1)
  }

  async function image(r, preview, signal) {
    const file = preview ? r.preview : r.file
    if (!file) throw Error('missing panorama')
    const res = await fetch(new URL(file, import.meta.url), { signal, mode: 'same-origin' })
    if (!res.ok) throw Error('fetch')
    let bytes = new Uint8Array(await res.arrayBuffer())
    signal.throwIfAborted()
    if (unlock && file.endsWith('.bin')) {
      const key = Uint8Array.from(atob(unlock.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
      const aad = new TextEncoder().encode('home-twin/panorama/' + r.id + (preview ? '/preview' : ''))
      try { bytes = gcm(key, bytes.subarray(0, 12), aad).decrypt(bytes.subarray(12)) } finally { key.fill(0) }
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })), im = new Image()
    try { im.src = url; await im.decode() } finally { URL.revokeObjectURL(url) }
    signal.throwIfAborted()
    const texture = new T.Texture(im)
    texture.colorSpace = T.SRGBColorSpace; texture.needsUpdate = true
    if (!preview) { texture.generateMipmaps = false; texture.minFilter = T.LinearFilter }
    return texture
  }

  function align(r, dir) {
    station = r
    if (dir) {
      const [right, , front] = r.rotation.map(point)
      yaw = Math.atan2(dir.dot(right), dir.dot(front))
      return
    }
    yaw = r.yaw * Math.PI / 180; pitch = r.pitch ?? -0.08; fov = viewport.clientWidth < viewport.clientHeight ? 90 : 68
  }

  function canWalk(a, b) {
    if (a.area === b.area) return true
    if (!doors.size) return true
    return doors.has(a.id + '-' + b.id) || doors.has(b.id + '-' + a.id)
  }

  function step(e) {
    if (!station || compare.disabled || leaving) return
    const rect = layer.getBoundingClientRect()
    const scale = Math.tan(fov * Math.PI / 360)
    const x = (2 * (e.clientX - rect.left) - rect.width) * scale / rect.height
    const y = (rect.height - 2 * (e.clientY - rect.top)) * scale / rect.height
    const a = yaw + Math.atan2(x, Math.max(0.01, Math.cos(pitch) - y * Math.sin(pitch)))
    const [right, , front] = station.rotation.map(point)
    const dir = front.multiplyScalar(Math.cos(a)).addScaledVector(right, Math.sin(a))
    dir.y = 0; dir.normalize()
    let best = -Infinity, target
    for (const r of stations) {
      if (r === station || !canWalk(station, r)) continue
      const d = point(r.position).sub(point(station.position)); d.y = 0
      const distance = d.length()
      if (distance < 0.22) continue
      const score = d.normalize().dot(dir) - 0.1 * distance
      if (score > best) { best = score; target = r }
    }
    if (target) enter(target.area, target.id, dir)
  }

  async function load(i, dir, showPhoto = !model) {
    if (leaving || closed) return
    controller?.abort(); clearTimeout(upgradeTimer)
    index = (i + group.length) % group.length; pick.selectedIndex = index
    const r = group[index]
    message.textContent = ''; message.onclick = null
    if (!showPhoto || !hasPhoto(r)) {
      model = true
      mix = fadeFrom = fadeTo = 0
      releaseOld()
      walk = motion && arrived && station !== r && dir
        ? { position: flight.position.clone(), orientation: flight.quaternion.clone(), start: performance.now() } : null
      if (station !== r) { surface.map?.dispose(); surface.map = null; delete layer.dataset.quality }
      align(r, dir); syncMode(); compare.disabled = false; paint()
      return
    }
    controller = new AbortController()
    const { signal } = controller
    compare.disabled = true; layer.dataset.quality = 'loading'
    const timer = setTimeout(() => { if (!signal.aborted) message.textContent = '正在载入实景…' }, 1050)
    try {
      let preview = !!r.preview, texture
      try { texture = await image(r, preview, signal) } catch (err) {
        if (!preview || signal.aborted) throw err
        preview = false; texture = await image(r, false, signal)
      }
      if (signal.aborted) { texture.dispose(); return }
      const previousYaw = yaw
      if (!model) align(r, dir)
      install(texture, previousYaw); toggle(false)
      message.textContent = ''; compare.disabled = false
      layer.dataset.quality = preview ? 'preview' : 'full'
      if (preview && r.file) {
        upgradeTimer = setTimeout(async () => {
          try {
            const full = await image(r, false, signal)
            if (signal.aborted) { full.dispose(); return }
            install(full); layer.dataset.quality = 'full'
          } catch { if (!signal.aborted) layer.dataset.quality = 'preview' }
        }, 460)
      }
    } catch {
      if (!signal.aborted) {
        compare.disabled = !model
        message.textContent = '加载失败，点此重试'
        message.onclick = () => load(index, dir, true)
      }
    } finally { clearTimeout(timer) }
  }

  function enter(name, id = preferred[name], dir) {
    area.value = name; group = byArea.get(name)
    pick.replaceChildren()
    for (const [i, r] of group.entries()) pick.add(new Option((i + 1) + ' · ' + r.name, r.id))
    load(Math.max(0, group.findIndex(r => r.id === id)), dir)
  }

  for (const name of byArea.keys()) area.add(new Option(name, name))
  area.onchange = () => enter(area.value)
  pick.onchange = () => load(pick.selectedIndex)
  prev.onclick = () => load(index - 1)
  next.onclick = () => load(index + 1)
  compare.onclick = () => model && !surface.map ? load(index, undefined, true) : toggle(!model)
  layer.querySelector('[data-close]').onclick = leave

  const fingers = new Map()
  let press, lastTap
  const dist = () => { const [a, b] = fingers.values(); return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }
  layer.onpointerdown = e => {
    if (e.target !== layer || e.button !== 0) { lastTap = null; return }
    press = fingers.size ? null : { x: e.clientX, y: e.clientY, t: performance.now() }
    if (!press) lastTap = null
    fingers.set(e.pointerId, e); layer.setPointerCapture(e.pointerId)
  }
  layer.onpointermove = e => {
    const old = fingers.get(e.pointerId)
    if (!old) return
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) press = lastTap = null
    const span = fingers.size === 2 ? dist() : 0
    fingers.set(e.pointerId, e)
    if (fingers.size === 2) fov *= span / Math.max(1, dist())
    else {
      const scale = fov * Math.PI / 180 / layer.clientHeight
      yaw -= (e.clientX - old.clientX) * scale; pitch += (e.clientY - old.clientY) * scale
    }
    paint()
  }
  layer.onlostpointercapture = layer.onpointercancel = e => { if (fingers.delete(e.pointerId)) press = lastTap = null }
  layer.onpointerup = e => {
    if (!fingers.delete(e.pointerId) || !press) return
    const now = performance.now(), p = press; press = null
    if (now - p.t > 380 || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) { lastTap = null; return }
    if (lastTap && now - lastTap.t < 380 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 20) {
      lastTap = null; step(e)
    } else lastTap = { ...p, t: now }
  }
  layer.onwheel = e => { e.preventDefault(); fov += e.deltaY * 0.05; paint() }
  layer.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); leave(); return }
    if (e.target === pick || e.target === area) return
    const move = {
      ArrowLeft: () => yaw -= 0.12, ArrowRight: () => yaw += 0.12,
      ArrowUp: () => pitch += 0.12, ArrowDown: () => pitch -= 0.12,
      '+': () => fov -= 6, '-': () => fov += 6,
    }
    if (Object.hasOwn(move, e.key)) { e.preventDefault(); move[e.key](); paint() }
  }

  const panel = viewport.parentElement.querySelector('#panel'), priorInert = panel?.inert
  if (panel) panel.inert = true
  viewport.classList.add('touring'); viewport.append(layer); layer.focus({ preventScroll: true })

  let nearest, best = Infinity
  if (Number.isFinite(hitPoint?.x) && Number.isFinite(hitPoint?.z)) {
    for (const r of byArea.get(room) ?? []) {
      const d = (r.position[0] - hitPoint.x) ** 2 + (r.position[1] + hitPoint.z) ** 2
      if (d < best) { best = d; nearest = r.id }
    }
  }
  enter(room, nearest)
  return close
}
