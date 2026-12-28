/** Optional detached EV parking bay & charger with a clean procedural EV sedan.
 * Supports swapping in a custom GLB car scene via config.garage.customCarGlb.
 */
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const v = (...a) => new T.Vector3(...a)

function buildProceduralCar(paintHex = '#254844') {
  const car = new T.Group()
  const paint = new T.MeshPhysicalMaterial({
    color: new T.Color(paintHex),
    metalness: 0.62,
    roughness: 0.22,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  })
  const glass = new T.MeshPhysicalMaterial({
    color: 0x16202a,
    metalness: 0.1,
    roughness: 0.08,
    transmission: 0.35,
    transparent: true,
    opacity: 0.88,
  })
  const trim = new T.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.65, metalness: 0.25 })
  const tireMat = new T.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.86, metalness: 0.05 })
  const rimMat = new T.MeshStandardMaterial({ color: 0xc9d1da, roughness: 0.28, metalness: 0.85 })
  const headMat = new T.MeshStandardMaterial({ color: 0xeef5ff, emissive: 0xdbeafe, emissiveIntensity: 0.3, roughness: 0.2 })
  const tailMat = new T.MeshStandardMaterial({ color: 0xc22525, emissive: 0xef4444, emissiveIntensity: 0.25, roughness: 0.25 })

  const lower = new T.Mesh(new RoundedBoxGeometry(1.9, 0.56, 4.72, 4, 0.14), paint)
  lower.position.set(0, 0.52, 0)
  lower.castShadow = lower.receiveShadow = true
  car.add(lower)

  const cabin = new T.Mesh(new RoundedBoxGeometry(1.58, 0.52, 2.38, 4, 0.18), glass)
  cabin.position.set(0, 1.0, 0.15)
  cabin.castShadow = true
  car.add(cabin)

  const roof = new T.Mesh(new RoundedBoxGeometry(1.42, 0.08, 1.85, 3, 0.03), paint)
  roof.position.set(0, 1.24, 0.16)
  car.add(roof)

  const skirt = new T.Mesh(new RoundedBoxGeometry(1.94, 0.12, 4.76, 2, 0.04), trim)
  skirt.position.set(0, 0.26, 0)
  car.add(skirt)

  const head = new T.Mesh(new T.BoxGeometry(1.56, 0.08, 0.06), headMat)
  head.position.set(0, 0.64, -2.35)
  car.add(head)

  const tail = new T.Mesh(new T.BoxGeometry(1.62, 0.08, 0.06), tailMat)
  tail.position.set(0, 0.68, 2.35)
  car.add(tail)

  // Four side window panes that can lower smoothly.
  const panes = new Map()
  const paneGeo = new T.BoxGeometry(0.03, 0.34, 0.88)
  for (const [key, x, z] of [
    ['fl', -0.79, -0.35], ['fr', 0.79, -0.35],
    ['rl', -0.79, 0.62], ['rr', 0.79, 0.62],
  ]) {
    const pane = new T.Mesh(paneGeo, glass.clone())
    pane.position.set(x, 0.98, z)
    pane.userData.baseY = 0.98
    car.add(pane)
    panes.set(key, pane)
  }

  // Four wheels + tire pressure alert rings.
  const tireRings = new Map()
  const wheelGeo = new T.CylinderGeometry(0.34, 0.34, 0.25, 24)
  wheelGeo.rotateZ(Math.PI / 2)
  const rimGeo = new T.CylinderGeometry(0.22, 0.22, 0.26, 16)
  rimGeo.rotateZ(Math.PI / 2)
  const alertGeo = new T.TorusGeometry(0.36, 0.028, 10, 28)
  alertGeo.rotateY(Math.PI / 2)
  for (const [key, x, z] of [
    ['fl', -0.92, -1.45], ['fr', 0.92, -1.45],
    ['rl', -0.92, 1.45], ['rr', 0.92, 1.45],
  ]) {
    const tire = new T.Mesh(wheelGeo, tireMat)
    tire.position.set(x, 0.34, z)
    tire.castShadow = true
    const rim = new T.Mesh(rimGeo, rimMat)
    rim.position.set(x, 0.34, z)
    const ringMat = new T.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false })
    const ring = new T.Mesh(alertGeo, ringMat)
    ring.position.set(x + Math.sign(x) * 0.14, 0.34, z)
    ring.visible = false
    car.add(tire, rim, ring)
    tireRings.set(key, ring)
  }

  // Trunk alert outline.
  const trunkOutline = new T.LineSegments(
    new T.EdgesGeometry(new T.BoxGeometry(1.52, 0.34, 0.62)),
    new T.LineBasicMaterial({ color: 0xf59e0b, toneMapped: false })
  )
  trunkOutline.position.set(0, 0.72, 2.02)
  trunkOutline.visible = false
  car.add(trunkOutline)

  return { car, panes, tireRings, trunkOutline, headMat, tailMat }
}

const statusColors = {
  idle: 0x9aa4b2,
  plugged: 0x3b82f6,
  waiting: 0x3b82f6,
  charging: 0x10b981,
  complete: 0x6ee7b7,
  fault: 0xf59e0b,
}

export function createGarage(customCarScene = null, options = {}, motion = true) {
  const group = new T.Group()
  group.name = 'GarageBay'
  const carKey = options.carKey || 'GarageCar'
  const chargerKey = options.chargerKey || 'GarageCharger'

  // Bay floor slab + lane markings.
  const slab = new T.Mesh(
    new T.BoxGeometry(2.68, 0.08, 5.5),
    new T.MeshStandardMaterial({ color: 0xcfd4db, roughness: 0.88, metalness: 0.04 })
  )
  slab.position.set(0, -0.04, 0)
  slab.receiveShadow = true
  group.add(slab)

  const borderMat = new T.MeshBasicMaterial({ color: 0xf5f7fa, transparent: true, opacity: 0.85 })
  for (const x of [-1.24, 1.24]) {
    const line = new T.Mesh(new T.PlaneGeometry(0.07, 5.18), borderMat)
    line.rotation.x = -Math.PI / 2
    line.position.set(x, 0.004, 0)
    group.add(line)
  }

  let car, panes = new Map(), tireRings = new Map(), trunkOutline = null, headMat = null, tailMat = null
  if (customCarScene) {
    car = customCarScene
  } else {
    const built = buildProceduralCar(options.paintColor || '#254844')
    car = built.car
    panes = built.panes
    tireRings = built.tireRings
    trunkOutline = built.trunkOutline
    headMat = built.headMat
    tailMat = built.tailMat
  }
  car.name = carKey
  group.add(car)

  // Wallbox / pedestal charger on rear-left of bay.
  const charger = new T.Group()
  charger.name = chargerKey
  const chargerPos = v(-1.12, 0, 2.25)
  const post = new T.Mesh(
    new RoundedBoxGeometry(0.24, 1.32, 0.16, 3, 0.03),
    new T.MeshStandardMaterial({ color: 0x262c36, roughness: 0.42, metalness: 0.35 })
  )
  post.position.set(chargerPos.x, 0.66, chargerPos.z)
  post.castShadow = true
  charger.add(post)

  const ledMat = new T.MeshStandardMaterial({
    color: statusColors.idle, emissive: statusColors.idle, emissiveIntensity: 0.9, roughness: 0.25,
  })
  const led = new T.Mesh(new T.BoxGeometry(0.16, 0.06, 0.18), ledMat)
  led.position.set(chargerPos.x, 1.24, chargerPos.z)
  charger.add(led)

  const cableCurve = new T.CatmullRomCurve3([
    v(chargerPos.x + 0.1, 0.95, chargerPos.z - 0.04),
    v(chargerPos.x + 0.18, 0.32, chargerPos.z - 0.26),
    v(-0.98, 0.42, 1.85),
    v(-0.95, 0.78, 1.56),
  ])
  const cableMat = new T.MeshStandardMaterial({
    color: 0x1e242c, emissive: 0x10b981, emissiveIntensity: 0, roughness: 0.5,
  })
  const cable = new T.Mesh(new T.TubeGeometry(cableCurve, 28, 0.018, 8, false), cableMat)
  cable.visible = false
  charger.add(cable)

  // Glowing pulse bead along cable when actively charging.
  const pulseMat = new T.MeshBasicMaterial({ color: 0x34d399, toneMapped: false })
  const pulse = new T.Mesh(new T.SphereGeometry(0.036, 12, 12), pulseMat)
  pulse.visible = false
  charger.add(pulse)
  group.add(charger)

  let state = { garage: 'idle', night: false, windows: {}, tireFlags: {}, trunk: false }

  function update(patch = {}) {
    const next = { ...state, ...patch }
    const changed =
      next.garage !== state.garage ||
      next.night !== state.night ||
      next.trunk !== state.trunk ||
      JSON.stringify(next.windows) !== JSON.stringify(state.windows) ||
      JSON.stringify(next.tireFlags) !== JSON.stringify(state.tireFlags)
    if (!changed) return false
    state = next

    const col = statusColors[state.garage] ?? statusColors.idle
    ledMat.color.setHex(col)
    ledMat.emissive.setHex(col)
    ledMat.emissiveIntensity = state.garage === 'idle' ? 0.35 : 1.4

    const connected = state.garage !== 'idle' && car.visible
    cable.visible = connected
    cableMat.emissive.setHex(col)
    cableMat.emissiveIntensity = state.garage === 'charging' ? 0.55 : connected ? 0.18 : 0
    pulse.visible = connected && state.garage === 'charging'

    if (headMat) headMat.emissiveIntensity = state.night ? 0.9 : 0.25
    if (tailMat) tailMat.emissiveIntensity = state.night ? 0.85 : 0.25
    if (trunkOutline) trunkOutline.visible = Boolean(state.trunk)
    for (const [k, pane] of panes) {
      const pct = Number.isFinite(state.windows?.[k]) ? T.MathUtils.clamp(state.windows[k] / 100, 0, 1) : 0
      pane.position.y = pane.userData.baseY - pct * 0.26
    }
    for (const [k, ring] of tireRings) ring.visible = Boolean(state.tireFlags?.[k])
    return true
  }

  function animate(now) {
    if (!motion || !car.visible) return false
    if (state.garage === 'charging' && pulse.visible) {
      const t = (now * 0.00055) % 1
      cableCurve.getPointAt(t, pulse.position)
      ledMat.emissiveIntensity = 1.2 + 0.5 * Math.sin(now * 0.004)
      return true
    }
    if (state.garage === 'waiting') {
      ledMat.emissiveIntensity = 0.55 + 0.45 * Math.sin(now * 0.0022)
      return true
    }
    return false
  }

  function dispose() {
    group.traverse(o => {
      if (o.isMesh || o.isLineSegments) {
        o.geometry?.dispose()
        if (Array.isArray(o.material)) o.material.forEach(m => m.dispose())
        else o.material?.dispose()
      }
    })
  }

  return {
    group,
    car,
    charger,
    chargerPoint: [chargerPos.x, 1.15, chargerPos.z],
    update,
    animate,
    dispose,
  }
}
