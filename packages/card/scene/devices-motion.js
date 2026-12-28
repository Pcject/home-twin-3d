import * as T from 'three'
import { deviceActivity } from '../logic/counts.mjs'

const v = (...xyz) => new T.Vector3(...xyz)
const active = (d, s) => ['on', 'running'].includes(deviceActivity(d, s))
const sensor = (d, s, label) => s?.[d.sensors?.find(r => r.label === label)?.entity]

function tumbling(d, s) {
  if (deviceActivity(d, s) !== 'running') return false
  const status = s[d.entity]?.state || ''
  if (/^(0|pause[d]?|idle|standby|end|finish|已暂停|暂停中?|待机中?|预约中?|洗涤完成)$/i.test(status)) return false
  if (sensor(d, s, '程序运行')?.state === 'off' || sensor(d, s, '机门警报')?.state === 'on') return false
  if (/^(on|open|opened|开启|打开|已开|开门)$/i.test(sensor(d, s, '机门')?.state)) return false
  return true
}

function panelGeometry() {
  const g = new T.PlaneGeometry(1, 1, 24, 16), uv = g.attributes.uv, colors = []
  const dark = new T.Color(0x18365f), cool = new T.Color(0x74b9d3), color = new T.Color()
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), w = uv.getY(i), ray = u - 0.29 * w
    color.copy(dark).lerp(cool, 0.09 + 0.58 * w + 0.22 * (1 - u))
    const gleam = 0.08 * Math.exp(-(((ray - 0.12) / 0.125) ** 2)) + 0.035 * Math.exp(-(((ray - 0.32) / 0.03) ** 2))
    colors.push(color.r + gleam, color.g + gleam, color.b + gleam)
  }
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return g
}

function drumRing() {
  const g = new T.RingGeometry(0.48, 1, 72, 6), p = g.attributes.position, colors = []
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), r = Math.hypot(x, y), theta = Math.atan2(y, x)
    const fin = Math.pow(0.5 + 0.5 * Math.cos(theta * 3 - r * 2), 12)
    const sheen = 0.19 + 0.13 * Math.sin(theta + r * 4) + 0.68 * fin
    colors.push(0.24 * sheen, 0.56 * sheen, 0.7 * sheen, Math.sin(Math.PI * (r - 0.48) / 0.52) ** 2)
  }
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  return g
}

function breeze(index) {
  const side = index - 1
  const curve = new T.CubicBezierCurve3(
    v(side * 0.081, 0, 0.072),
    v(side * 0.081, 0.105, 0.041),
    v(side * 0.147, 0.208, -0.071),
    v(side * 0.174, 0.322 - 0.037 * Math.abs(side), -0.118)
  )
  const g = new T.TubeGeometry(curve, 18, 0.0125, 8, false), uv = g.attributes.uv, colors = []
  const teal = new T.Color(0x00b7af), mint = new T.Color(0x74fff0), tint = new T.Color()
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i)
    tint.lerpColors(teal, mint, u)
    colors.push(tint.r, tint.g, tint.b, Math.sin(u * Math.PI) ** 0.55)
  }
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  return g
}

// Generic appliance & screen animations driven by device kind / role / GLB part hints.
export function createDeviceMotion({ model, devices, byKey, motion = true }) {
  const group = new T.Group()
  group.name = 'HA appliance details'
  const watchers = [], ticks = new Set(), restore = []

  function detail(name, geometry, color, center) {
    const mat = new T.MeshBasicMaterial({
      color, vertexColors: !!geometry.attributes.color,
      transparent: true, depthWrite: false, toneMapped: false, side: T.DoubleSide,
    })
    const mesh = new T.Mesh(geometry, mat)
    mesh.name = name
    mesh.raycast = () => {}
    mesh.visible = false
    mesh.position.copy(center)
    group.add(mesh)
    return mesh
  }

  function watch(read, apply) {
    let value
    watchers.push(s => {
      const next = read(s)
      if (next === value) return false
      apply(next, value === undefined)
      value = next
      return true
    })
  }

  function drive(d, read, draw, stop, reset) {
    let start = 0, elapsed = 0
    const tick = now => { elapsed = now - start; draw(elapsed * 0.001) }
    tick.bounds = d.box.clone().expandByScalar(0.2)
    watch(read, on => {
      if (!on) { ticks.delete(tick); stop(); return }
      start = performance.now() - elapsed
      draw(elapsed * 0.001)
      if (motion) ticks.add(tick)
    })
    restore.push(stop)
    if (reset) restore.push(reset)
  }

  function tween(duration, paint) {
    let start = 0
    function tick(now) {
      const t = T.MathUtils.clamp((now - start) / duration, 0, 1)
      paint(t * t * (3 - 2 * t))
      if (t === 1) ticks.delete(tick)
    }
    return immediate => {
      if (!motion || immediate) { ticks.delete(tick); paint(1); return }
      start = performance.now()
      ticks.add(tick)
    }
  }

  function attachPurifier(d) {
    const origin = d.box.getCenter(v())
    origin.y = d.box.max.y + 0.012
    const streams = [0, 1, 2].map(i => detail(d.key + '.air.' + i, breeze(i), 0xffffff, origin))
    drive(d, s => active(d, s), t => {
      for (let i = 0; i < streams.length; i++) {
        const air = streams[i], phase = motion ? (t * 0.48 + [0.29, 0.56, 0.77][i]) % 1 : 0.44
        air.visible = true
        air.position.y = origin.y + phase * 0.13
        air.position.z = origin.z + (0.5 - phase) * 0.065
        air.material.opacity = 0.94 * Math.sin(Math.PI * phase) ** 0.7
      }
    }, () => {
      for (const air of streams) air.visible = false
    })
  }

  function attachScreen(d) {
    const screen = d.parts.find(p => /display|screen|lcd/i.test(p.name)) || d.parts[0]
    if (!screen) return
    const layer = detail(d.key + '.panel', panelGeometry(), 0xffffff, screen.center)
    const thinX = screen.size.x < screen.size.z
    if (thinX) {
      layer.rotation.y = -Math.PI / 2
      layer.scale.set(Math.max(0.1, screen.size.z - 0.02), Math.max(0.1, screen.size.y - 0.02), 1)
      layer.position.x = screen.box.min.x - 0.002
    } else {
      layer.scale.set(Math.max(0.1, screen.size.x - 0.02), Math.max(0.1, screen.size.y - 0.02), 1)
      layer.position.z = screen.box.max.z + 0.002
    }
    let from = 0, to = 0, amount = 0
    const fade = tween(320, t => {
      amount = T.MathUtils.lerp(from, to, t)
      layer.visible = amount > 0
      layer.material.opacity = 0.84 * amount
    })
    watch(s => deviceActivity(d, s), (state, initial) => {
      const target = Number(state === 'on' || state === 'running')
      const immediate = initial || ['unknown', 'unavailable'].includes(state)
      if (target === to && !immediate) return
      from = amount
      to = target
      fade(immediate || to === from)
    })
  }

  function attachLaundry(d) {
    const door = d.parts.find(p => /porthole|drum/i.test(p.name)) || d.parts[0]
    if (!door) return
    const ring = detail(d.key + '.drum', drumRing(), 0xffffff, door.center)
    const size = Math.min(door.size.y, Math.max(door.size.x, door.size.z)) * 0.38
    ring.scale.setScalar(Math.max(0.08, size))
    const frontZ = door.size.x >= door.size.z
    if (frontZ) {
      ring.position.z = door.box.max.z + 0.003
    } else {
      ring.position.x = door.box.max.x + 0.003
      ring.quaternion.setFromAxisAngle(v(0, 1, 0), Math.PI / 2)
    }
    const rest = ring.quaternion.clone(), normal = v(0, 0, 1)
    drive(d, s => tumbling(d, s), t => {
      ring.visible = true
      const angle = d.role === 'dryer' ? t * 1.74 : 5.8 * Math.sin(t * 0.44)
      ring.quaternion.setFromAxisAngle(normal, angle).premultiply(rest)
    }, () => { ring.visible = false })
  }

  for (const { key } of devices) {
    const d = byKey.get(key)
    if (!d || d.box.isEmpty()) continue
    const before = watchers.length
    if (d.kind === 'fan') attachPurifier(d)
    else if (d.kind === 'media_player' || d.role === 'tv' || d.role === 'monitor') attachScreen(d)
    else if (d.role === 'washer' || d.role === 'dryer') attachLaundry(d)
    if (watchers.length !== before) {
      d.motionManaged = true
      restore.push(() => { delete d.motionManaged })
    }
  }
  if (group.children.length) model.add(group)

  function update(states) {
    let dirty = false
    for (const check of watchers) if (check(states)) dirty = true
    return dirty
  }

  const projection = new T.Matrix4(), frustum = new T.Frustum()
  function animate(now, camera) {
    if (!ticks.size) return false
    if (camera) {
      camera.updateMatrixWorld()
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    }
    let again = false
    for (const tick of ticks) {
      if (camera && tick.bounds && !frustum.intersectsBox(tick.bounds)) continue
      tick(now)
      if (ticks.has(tick)) again = true
    }
    return again
  }

  function dispose() {
    ticks.clear()
    watchers.length = 0
    for (const reset of restore) reset()
    restore.length = 0
    group.removeFromParent()
    for (const mesh of group.children) {
      mesh.material.dispose()
      mesh.geometry.dispose()
    }
    group.clear()
  }

  return { update, animate, dispose }
}
