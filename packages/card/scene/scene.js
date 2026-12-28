/** Config-driven Three.js scene for Home Twin 3D.
 * Metres, Y up, plan north -Z (see solar.north bearing).
 * Picking reports (deviceKey, roomName, outsideDoubleOrToggle, enterTour, hitPoint).
 * This renderer never dispatches commands to Home Assistant.
 */
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { tourCeiling, ceilingBounce } from './tour-ceiling.js'
import { solarShadows, sunVector } from './solar.js'
import { createOverviewDetail } from './detail.js'
import { createCoverMotion } from './covers.js'
import { createDeviceMotion } from './devices-motion.js'
import { createGarage } from './garage.js'
import { finishInterior, lightingBytes } from './interior.js'
import { symbol } from '../ui/symbols.mjs'
import { isActive } from '../logic/counts.mjs'
import { vehicleStatus } from '../logic/vehicle-status.mjs'

const v = (...args) => new T.Vector3(...args)
const dirs = { N: v(0, 0, -1), E: v(1, 0, 0), W: v(-1, 0, 0), S: v(0, 0, 1) }
const clamp = T.MathUtils.clamp

function makeLayout(config) {
  const { fixtures = [], areas = {}, priorityAreas = [], aliases = {} } = config || {}
  if (!areas || typeof areas !== 'object' || !Object.keys(areas).length) {
    throw new TypeError('缺少模型空间配置 (areas)')
  }
  const prioritySet = new Set(priorityAreas)
  const roi = {}, zones = []
  for (const [name, row] of Object.entries(areas)) {
    const [x0, x1, y0, y1, , , extension] = row
    const box = new T.Box3(v(x0, -0.36, -y1), v(x1, 2.75, -y0))
    zones.push({ name, x0, x1, y0, y1 })
    if (Array.isArray(extension) && extension.length === 4) {
      const [x, X, y, Y] = extension
      box.union(new T.Box3(v(x, -0.36, -Y), v(X, 2.75, -y)))
      zones.push({ name, x0: x, x1: X, y0: y, y1: Y })
    }
    roi[name] = { box }
  }
  zones.sort((a, b) => Number(prioritySet.has(b.name)) - Number(prioritySet.has(a.name)))
  const fixtureByTag = new Map(fixtures.map(row => [row[0], row]))
  return { areas, roi, zones, fixtureByTag, prioritySet, aliases }
}

function roomPicker(parts, { zones, prioritySet }) {
  const zoneAt = ({ x, z }) => zones.find(r => x >= r.x0 && x <= r.x1 && -z >= r.y0 && -z <= r.y1)?.name
  const shadowNames = new Set(parts.filter(p => p.name.endsWith('_shadow')).map(p => p.name.slice(0, -7)))
  const floors = parts.filter(p => shadowNames.has(p.name)).map(({ center, box }) => ({ name: zoneAt(center), box }))
  return point => {
    if (!point) return null
    const zone = zoneAt(point)
    if (zone && prioritySet.has(zone)) return zone
    const { x, z } = point
    const floor = floors.find(({ box: { min, max } }) => x >= min.x && x <= max.x && z >= min.z && z <= max.z)
    return floor?.name ?? zone ?? null
  }
}

function fixtureParts(name) {
  if (name.startsWith('Light_')) return [name.split('_')[1]]
  const match = /^CeilingSpot_([A-Za-z0-9]+)/.exec(name)
  if (match) return [match[1]]
  return null
}

function lampColor(d) {
  if (d.fixtureColor) return new T.Color(d.fixtureColor).getHex()
  if (d.fixtureKind === 'strip') return 0xffd296
  return 0xffd6a1
}

function lampState(l, attr) {
  const rgb = attr.rgb_color
  l.tint.set(lampColor(l))
  if (Array.isArray(rgb) && rgb.length >= 3 && rgb.slice(0, 3).every(Number.isFinite)) {
    const max = Math.max(...rgb.slice(0, 3), 1)
    l.tint.setRGB(rgb[0] / max, rgb[1] / max, rgb[2] / max, T.SRGBColorSpace)
  } else {
    const k = Number(attr.color_temp_kelvin) || (attr.color_temp ? 1e6 / Number(attr.color_temp) : 0)
    if (k > 0) {
      l.tint.set(0xffa248)
        .lerp(new T.Color(0xfff6e9), clamp((k - 1800) / 4000, 0, 1))
        .lerp(new T.Color(0xcadfff), clamp((k - 5800) / 3000, 0, 1))
    }
  }
  l.brightness = Number.isFinite(attr.brightness) ? clamp(attr.brightness / 255, 0, 1) : 1
}

const maxEmitters = 40
function lightingShader(model, lampList, areas, interior) {
  const emitterArray = () => Array.from({ length: maxEmitters }, () => new T.Vector4())
  const lamps = {
    lampCentre: { value: emitterArray() },
    lampSpan: { value: emitterArray() },
    lampTint: { value: emitterArray() },
    lampZone: { value: emitterArray() },
    lampCount: { value: 0 },
  }
  const fallbackArea = Object.values(areas)[0] || [-5, 5, -5, 5]
  function lightZone(l) {
    if (Array.isArray(l.fixtureZone) && l.fixtureZone.length === 4) return l.fixtureZone
    const [x0, x1, y0, y1] = areas[l.area] || fallbackArea
    return [x0, -y1, x1, -y0]
  }
  function findEmitters() {
    model.updateMatrixWorld()
    for (const l of lampList) {
      l.emitters = []
      if (l.fixtureKind === 'strip') {
        for (const node of l.mesh) {
          const b = new T.Box3().setFromObject(node), p = b.getCenter(v()), d = b.getSize(v())
          const axis = d.x >= d.z && d.x >= d.y ? 'x' : d.y >= d.z ? 'y' : 'z'
          if (d[axis] < 0.23) continue
          const half = v()
          half[axis] = d[axis] * 0.5
          if (axis !== 'y') p.y -= 0.035
          l.emitters.push({ p, half })
        }
      }
      if (!l.emitters.length) l.emitters.push({ p: l.p, half: v() })
      if (l.fixtureKind !== 'strip' && l.mesh.length > 1) {
        const sources = []
        for (const node of l.mesh) {
          const p = new T.Box3().setFromObject(node).getCenter(v())
          if (p.y > 2.1 && !sources.some(q => p.distanceTo(q) < 0.8)) sources.push(p)
        }
        if (sources.length > 1) l.emitters = sources.map(p => ({ p: p.add(v(0, -0.1, 0)), half: v() }))
      }
    }
  }
  let gain = 1.22, inside = false
  function lightUpdateUniforms() {
    let i = 0
    for (const l of lampList) {
      if (!l.mix || !l.visible) continue
      const strip = l.fixtureKind === 'strip', close = l.fixtureKind === 'low'
      const reach = strip ? 3.4 : close ? 1.9 : 5.1
      const glow = strip ? 0.42 : close ? 0.22 : 0.14
      const strength = gain * l.power * l.brightness * l.mix / Math.pow(l.emitters.length, 0.69) * (strip ? 0.78 : close ? 0.84 : 1)
      for (const { p, half } of l.emitters) {
        if (i >= maxEmitters) break
        lamps.lampCentre.value[i].set(p.x, p.y, p.z, strength)
        lamps.lampSpan.value[i].set(half.x, half.y, half.z, glow)
        lamps.lampTint.value[i].set(l.tint.r, l.tint.g, l.tint.b, 1 / (reach * reach))
        const [x0, z0, x1, z1] = lightZone(l)
        lamps.lampZone.value[i].set(
          Math.max(x0, p.x - half.x - reach), Math.max(z0, p.z - half.z - reach),
          Math.min(x1, p.x + half.x + reach), Math.min(z1, p.z + half.z + reach)
        )
        i++
      }
    }
    lamps.lampCount.value = i
  }
  const indirect = /* glsl */`
varying vec3 homeWorld;
uniform int lampCount;
uniform vec4 lampCentre[${maxEmitters}], lampSpan[${maxEmitters}], lampTint[${maxEmitters}], lampZone[${maxEmitters}];
vec3 lampIrradiance(vec3 normalWorld){
 vec3 flux=vec3(0.);
 for(int i=0;i<lampCount;i++){
  vec4 zone=lampZone[i];
  vec2 borders=min(homeWorld.xz-zone.xy,zone.zw-homeWorld.xz);
  if(min(borders.x,borders.y)<=0.)continue;
  vec4 centre=lampCentre[i],span=lampSpan[i],tint=lampTint[i];
  vec3 offset=centre.xyz-homeWorld;
  vec3 toSource=offset-clamp(offset,-span.xyz,span.xyz);
  float r2=dot(toSource,toSource);
  float fade=max(0.,1.-r2*tint.w);
  float facing=max(0.,dot(normalWorld,toSource)*inversesqrt(r2+.0004));
  float wrap=mix(facing,1.,span.w);
  float attenuation=fade*(1.+.5*fade)/(r2+.19);
  float clipRoom=smoothstep(0.,.085,min(borders.x,borders.y));
  flux+=tint.rgb*(centre.w*wrap*attenuation*clipRoom);
 }
 ${ceilingBounce}
 return flux;
}`
  function zoneLighting(material) {
    if (!material?.isMeshStandardMaterial || material.userData.roomLight) return
    material.userData.roomLight = true
    material.customProgramCacheKey = () => material.name === 'Walls | Pale ivory' ? 'room-wall' : 'room'
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, lamps)
      shader.vertexShader = 'varying vec3 homeWorld;\n' +
        shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nhomeWorld=(modelMatrix*vec4(transformed,1.)).xyz;')
      shader.fragmentShader = indirect + '\n' + shader.fragmentShader.replace('#include <lights_fragment_end>', `
        #if defined( RE_IndirectDiffuse )
         if(lampCount>0)irradiance+=lampIrradiance(inverseTransformDirection(normal,viewMatrix));
        #endif
        #include <lights_fragment_end>`)
      interior.lighting(material, shader)
    }
  }
  findEmitters()
  for (const l of lampList) {
    for (const e of l.emitters) {
      const [x, z, X, Z] = lightZone(l)
      e.diameter = 2 * Math.max(0.08, Math.min(0.55, e.p.x - x, X - e.p.x, e.p.z - z, Z - e.p.z))
    }
  }
  return {
    zoneLighting,
    lightUpdateUniforms,
    indoor(value) { if (inside !== value) { inside = value; lightUpdateUniforms() } },
    night(enabled) { gain = enabled ? 1.65 : 1.22; lightUpdateUniforms() },
  }
}

function bloomTexture() {
  const n = 96, b = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2
      const alpha = Math.max(0, 1 - r) ** 2.5
      b.set([255, 255, 255, Math.round(255 * alpha)], (x + n * y) * 4)
    }
  }
  const map = new T.DataTexture(b, n, n)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

const meterInset = w => w <= 510 ? 55 : w <= 1040 ? 84 : 96
const working = /^(?:on|start|started|starting|run|running|working|in[ _-]?progress|playing|printing|washing|rinsing|spinning|drying|draining|heating|busy|active|启动中?|开始|工作中?|运行中?|洗涤中?|清洗中?|漂洗中?|烘干中?|干衣中?|脱水中?|排水中?|加热中?|洗烘中?|打印中?)$/i

function placeClocks(clocks, placed, temperatures, width, height, inset) {
  const occupied = placed.map(r => [r.x - 15, r.y - 15, r.x + 15, r.y + 15])
  for (const [, x, y] of temperatures) if (x >= 0 && x <= width && y >= 0 && y <= height) occupied.push([x - 23, y - 23, x + 23, y + 23])
  occupied.push([0, 0, width <= 600 ? 136 : 150, width <= 600 ? 88 : width <= 1040 ? 108 : 119])
  const left = meterInset(width) + 3
  for (const r of clocks) {
    const w = r.clockWidth
    let best = Infinity
    for (const reverse of [false, true]) {
      const offset = reverse ? w - 16 : 16
      const start = clamp(r.px - offset, left, width - w - 4)
      const ys = [clamp(r.py, inset, height - inset)]
      for (const [x, y, X, Y] of occupied) if (start < X + 4 && start + w > x - 4) ys.push(y - 19, Y + 19)
      for (const y of ys) {
        if (y < inset || y > height - inset) continue
        const x = start + offset
        let score = (x - r.px) ** 2 + (y - r.py) ** 2
        for (const [u, t, U, T] of occupied) if (start < U + 4 && start + w > u - 4 && y < T + 19 && y > t - 19) score += 1e6
        if (score >= best) continue
        best = score
        Object.assign(r, { x, y, left: start, reverse })
      }
    }
    occupied.push([r.left, r.y - 15, r.left + w, r.y + 15])
  }
}

function placeMarkers(marks, selection, camera, width, height, temperatures) {
  const placed = [], clocks = [], point = v()
  camera.updateMatrixWorld()
  const selected = selection.userData.device
  selection.visible = !!(selected?.visible && selected.present)
  if (selection.visible) selection.position.copy(selected.point)
  const gap = width <= 600 ? 36 : 39, pad = gap / 2 + 1
  const inset = Math.min(Math.max(0, height * 0.5 - 24), width <= 510 ? 72 : width <= 1040 ? 80 : 87)
  for (const mark of marks) {
    const r = mark.userData, d = r.device
    mark.visible = !!(mark.info && d.visible && d.present)
    if (!mark.visible) continue
    const aboveScreen = (d.role === 'tv' || d.role === 'monitor') && d.on && camera.matrixWorld.elements[8] < -0.01
    point.copy(d.point)
    if (aboveScreen) point.y = d.box.max.y
    point.project(camera)
    const x = (point.x + 1) * width / 2, y = (1 - point.y) * height / 2 - (aboveScreen ? 15 : 0)
    if (x < 0 || x > width || y < 0 || y > height || Math.abs(point.z) > 1) { mark.visible = false; continue }
    r.x = r.px = x; r.y = r.py = y; r.depth = point.z
    if (r.clockWidth) clocks.push(r)
    else placed.push(r)
  }
  for (let k = 0; k < 18; k++) {
    let changed = false
    for (let i = 0; i < placed.length; i++) {
      const a = placed[i]
      for (let j = 0; j < i; j++) {
        const b = placed[j], dx = a.x - b.x, dy = a.y - b.y, r2 = dx * dx + dy * dy
        if (r2 >= (gap - 0.2) ** 2) continue
        const dist = Math.sqrt(r2)
        const tx = dist < 0.05 ? gap * 0.5 : dx * (gap - dist) / dist * 0.505
        const ty = dist < 0.05 ? 0 : dy * (gap - dist) / dist * 0.505
        a.x += tx; a.y += ty; b.x -= tx; b.y -= ty
        changed = true
      }
    }
    for (const r of placed) {
      const x = clamp(r.x, meterInset(width) + pad, width - pad), y = clamp(r.y, inset, height - inset)
      if (r.x !== x || r.y !== y) changed = true
      r.x = x; r.y = y
    }
    if (!changed) break
  }
  if (clocks.length) {
    placeClocks(clocks, placed, temperatures, width, height, inset)
    placed.push(...clocks)
  }
  for (const r of placed) {
    if (selected === r.device) selection.position.set(2 * r.x / width - 1, 1 - 2 * r.y / height, r.depth).unproject(camera)
  }
}

function pickedMarker(marks, selection, x, y, radius) {
  let nearest = null, best = radius * radius
  for (const m of marks) {
    if (m === selection || !m.visible || !m.userData.device?.present || !m.userData.device.visible) continue
    const point = m.userData
    const dx = point.clockWidth ? clamp(x, point.left + 12, point.left + point.clockWidth - 12) - x : point.x - x
    const distance = dx * dx + (point.y - y) ** 2
    if (distance < best) { nearest = point.device; best = distance }
  }
  return nearest
}

function bakeFixedObjects(model, parts) {
  const batches = new Map(), removed = new Set()
  for (const part of parts) {
    const { obj, device, tags, name, ceiling } = part
    const g = obj.geometry
    if (
      device || tags || ceiling || obj.material.transparent || obj.parent !== model || obj.children.length ||
      obj.isSkinnedMesh || obj.morphTargetInfluences || !g.index || !g.attributes.normal ||
      Object.keys(g.attributes).some(k => !['position', 'normal', 'uv', 'indoorUV'].includes(k)) ||
      obj.matrix.determinant() <= 0 || name.startsWith('HVAC_')
    ) continue
    const key = [obj.material.id, !!g.attributes.uv, !!g.attributes.indoorUV, obj.castShadow, part.cut?.x, part.cut?.z, part.backdrop].join(',')
    let rows = batches.get(key)
    if (!rows) batches.set(key, rows = [])
    rows.push(part)
  }
  const vec = v(), nm = new T.Matrix3()
  for (const rows of batches.values()) {
    if (rows.length < 3) continue
    const n = rows.reduce((acc, p) => acc + p.obj.geometry.attributes.position.count, 0)
    const ni = rows.reduce((acc, p) => acc + p.obj.geometry.index.count, 0)
    const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3)
    const attrs = rows[0].obj.geometry.attributes
    const uv = attrs.uv && new Float32Array(n * 2)
    const indoor = attrs.indoorUV && new Uint16Array(n * 2)
    const index = n > 65534 ? new Uint32Array(ni) : new Uint16Array(ni)
    const ranges = []
    let vertex = 0, face = 0
    for (const p of rows) {
      const { matrix, geometry: g } = p.obj, { position, normal } = g.attributes
      ranges.push({ box: p.box.clone().expandByScalar(0.00001), start: face, count: g.index.count })
      if (uv) uv.set(g.attributes.uv.array, vertex * 2)
      if (indoor) indoor.set(g.attributes.indoorUV.array, vertex * 2)
      nm.getNormalMatrix(matrix)
      for (let j = 0; j < g.index.count; j++) index[face++] = vertex + g.index.getX(j)
      for (let j = 0; j < position.count; j++, vertex++) {
        vec.fromBufferAttribute(position, j).applyMatrix4(matrix).toArray(positions, vertex * 3)
        vec.fromBufferAttribute(normal, j).applyNormalMatrix(nm).toArray(normals, vertex * 3)
      }
      if (p !== rows[0]) removed.add(p)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(positions, 3))
    g.setAttribute('normal', new T.BufferAttribute(normals, 3))
    if (uv) g.setAttribute('uv', new T.BufferAttribute(uv, 2))
    if (indoor) g.setAttribute('indoorUV', new T.BufferAttribute(indoor, 2))
    g.setIndex(new T.BufferAttribute(index, 1))
    rows[0].pickRanges = ranges
    const { obj } = rows[0]
    obj.geometry = g; obj.position.set(0, 0, 0); obj.scale.set(1, 1, 1); obj.quaternion.identity()
    obj.updateMatrix()
  }
  const kept = parts.filter(p => !removed.has(p))
  for (const p of removed) model.remove(p.obj)
  return kept
}

function prepareModel(model, devices, layout, motion, interior, garageRoom) {
  const { fixtureByTag, areas } = layout
  const rawParts = [], byName = new Map(), byKey = new Map(), byTag = new Map(), lamps = [], surrounds = []
  const materials = new Set(), geometries = new Set(), textures = new Set()
  if (interior.map) textures.add(interior.map)
  for (const source of devices) {
    const d = {
      ...source, parts: [], mesh: [], box: new T.Box3(), point: v(),
      visible: false, on: false, present: false, offline: false, signature: null,
      materials: new Map(), pickMesh: [],
    }
    byKey.set(d.key, d)
    for (const n of d.nodes || []) byName.set(n, d)
    if (d.kind === 'light') {
      d.tag = d.tag || d.nodes?.[0]?.match(/^Light_([^_]+)/)?.[1] || d.key
      const row = fixtureByTag.get(d.tag) || [d.tag, d.label, layout.aliases[d.room] || d.room, 0, 0, 2.5, 6, {}]
      const [, , area, x, y, z, power, opts = {}] = row
      d.fixtureKind = opts.kind || (z < 2.0 ? 'low' : 'overhead')
      d.fixtureColor = opts.color || null
      d.fixtureZone = opts.zone || null
      Object.assign(d, { area: area || d.room, p: v(x, z - 0.12, -y), power: power || 6, tint: new T.Color(), brightness: 1 })
      d.tint.set(lampColor(d))
      byTag.set(d.tag, d)
      lamps.push(d)
      d.overhead = d.fixtureKind === 'overhead' && !opts.decor
    } else {
      d.overhead = d.kind === 'climate'
    }
  }
  model.updateMatrixWorld(true)
  model.traverse(obj => {
    if (obj.isLight) obj.visible = false
    if (!obj.isMesh) return
    const name = obj.userData.name || obj.name, tags = fixtureParts(name)
    const d = byName.get(name)
    const box = new T.Box3().setFromObject(obj), size = box.getSize(v()), center = box.getCenter(v())
    const original = obj.material
    materials.add(original)
    for (const item of Object.values(original)) if (item?.isTexture) textures.add(item)
    const cut = /^Cut_([NWES])/.exec(name)
    const p = {
      obj, name, tags, box, size, center, device: d, cut: cut ? dirs[cut[1]] : null,
      backdrop: /_shadow$|^(Photo stage|Studio ground|Shadow plane)(\.|$)/i.test(name) || box.max.y < -0.05,
      ceiling: /^(Soffit_|Downlight)/.test(name), allowed: true,
    }
    rawParts.push(p)
    if (d) {
      if (d.kind !== 'climate' || /_(Outlet$|Louver|Supply_(Liner|Blade))/.test(name)) {
        let mat = d.materials.get(original)
        if (!mat) {
          mat = original.clone()
          if (d.kind === 'light' && d.overhead) mat.defines = { ...mat.defines, TOUR_DIFFUSER: 1 }
          d.materials.set(original, mat)
          materials.add(mat)
        }
        obj.material = mat
      }
      d.parts.push(p); d.mesh.push(obj); d.pickMesh.push(obj); d.box.union(box)
      if (d.kind === 'cover') { p.position = obj.position.clone(); p.scale = obj.scale.clone() }
    } else if (tags) {
      const sources = tags.map(t => byTag.get(t)).filter(Boolean)
      for (const lamp of sources) { lamp.pickMesh.push(obj); lamp.box.union(box) }
      if (sources.length && name.startsWith('CeilingSpot_')) {
        const mat = original.clone()
        mat.defines = { ...mat.defines, TOUR_HOUSING: 1 }
        materials.add(mat); obj.material = mat
        surrounds.push({ sources, mat })
      }
    }
    obj.castShadow = !tags && !original.transparent && size.length() > 0.18 && !/^HVAC_|^Drying_/.test(name)
    obj.receiveShadow = true
    obj.matrixAutoUpdate = false
  })

  const roomAt = roomPicker(rawParts, layout)
  const slabs = rawParts.filter(p => p.name.endsWith('_shadow')).map(p => p.box)
  const covers = createCoverMotion(motion)
  const deviceMotion = createDeviceMotion({ model, devices, byKey, parts: rawParts, motion })
  const parts = bakeFixedObjects(model, rawParts)
  for (const p of parts) geometries.add(p.obj.geometry)
  for (const d of byKey.values()) {
    if (!d.box.isEmpty()) {
      d.box.getCenter(d.point)
      d.originalCenter = d.point.clone()
      d.originalSize = d.box.getSize(v())
      d.originalTop = d.box.max.y
      d.originalBottom = d.box.min.y
    }
    if (d.kind === 'light' && d.parts.length > 1) d.point.copy(d.parts[0].center)
  }

  const shader = lightingShader(model, lamps, areas, interior)
  for (const mat of materials) shader.zoneLighting(mat)
  const fades = new Map(), warmWhite = new T.Color(0xfff4e1)

  function paintOutput(d) {
    if (d.kind === 'light') {
      const strip = d.fixtureKind === 'strip'
      for (const mat of d.materials.values()) {
        mat.color.set(d.offline ? 0x80858b : strip ? 0x827e75 : 0xc1c4c1)
        mat.color.lerp(warmWhite, d.mix)
        if (mat.emissive) {
          mat.emissive.copy(d.tint)
          mat.emissiveIntensity = d.mix * (0.63 + d.brightness * (strip ? 4.55 : 3.05))
        }
      }
    } else {
      for (const [original, mat] of d.materials) {
        mat.color.copy(original.color).lerp(d.tint, 0.45 * d.mix)
        if (mat.emissive) { mat.emissive.copy(d.tint); mat.emissiveIntensity = 0.32 * d.mix }
      }
    }
  }
  function paintSurrounds() {
    for (const { sources, mat } of surrounds) {
      let level = 0
      for (const lamp of sources) {
        const intensity = lamp.mix * (0.5 + lamp.brightness * 2.05)
        if (intensity > level) { level = intensity; mat.emissive.copy(lamp.tint) }
      }
      mat.emissiveIntensity = level
    }
  }
  function animateOutputs(now, selected) {
    if (!fades.size) return false
    let hide = false
    for (const [d, { start, from, to, duration }] of fades) {
      const t = clamp((now - start) / duration, 0, 1)
      d.mix = T.MathUtils.lerp(from, to, t * t * (3 - 2 * t))
      paintOutput(d)
      if (t === 1) {
        fades.delete(d)
        if (d.overhead && !to) hide = true
      }
    }
    paintSurrounds()
    if (hide) filter(selected)
    else shader.lightUpdateUniforms()
    return fades.size > 0
  }
  function paint(d, item, states) {
    const previous = d.present && !d.offline, wasOn = d.on
    const state = String(item?.state ?? '').trim().toLowerCase(), a = item?.attributes || {}
    d.present = !!item
    d.offline = !item || ['', 'unknown', 'unavailable', 'offline'].includes(state)
    const mode = d.kind === 'climate' && state !== 'off' ? String(a.hvac_action || state).toLowerCase() : state
    const active = !d.offline && !['off', 'standby', 'idle', 'paused', 'pause', 'closed', 'none', 'unknown', 'unavailable', ''].includes(mode)
    d.on = d.kind === 'light' ? state === 'on' : active
    if (d.kind === 'cover') covers.update(d, a, state)
    if (d.kind === 'light' || d.kind === 'climate') {
      if (d.kind === 'light') {
        if (d.on || !previous) lampState(d, a)
      } else if (d.on || !previous) {
        const hot = /^(heat|heating)$/.test(mode), cold = /^(cool|cooling)$/.test(mode)
        d.action = hot ? 'heating' : cold ? 'cooling' : 'vent'
        d.tint = new T.Color(hot ? 0xff5752 : cold ? 0x1e95ff : 0x39cacc)
      }
      if (!motion || !previous || d.offline) {
        d.mix = Number(d.on); fades.delete(d)
      } else if (wasOn !== d.on) {
        fades.set(d, { start: performance.now(), from: d.mix, to: Number(d.on), duration: d.kind === 'light' ? 300 : 260 })
      }
      paintOutput(d)
    } else {
      if (['pc', 'tv', 'monitor'].includes(d.role)) d.on = isActive(d, states)
      else if (d.kind === 'appliance' || d.kind === 'status') d.on = !d.offline && working.test(state)
      const accent = d.kind === 'media_player' ? 0x639bcc : 0x33c9a6
      for (const [original, mat] of d.materials) {
        if (d.motionManaged || !mat.emissive) continue
        mat.color.copy(original.color); mat.emissive.copy(original.emissive)
        mat.emissiveIntensity = original.emissiveIntensity
        if (d.kind === 'cover') continue
        if (d.on) {
          mat.emissive.set(accent)
          mat.emissiveIntensity = d.kind === 'media_player' ? 0.42 : d.kind === 'fan' ? 0.27 : 0.2
        } else if (d.kind !== 'status') mat.emissiveIntensity = 0
      }
    }
  }
  function update(states) {
    let dirty = false
    for (const d of byKey.values()) {
      const item = states?.[d.entity], a = item?.attributes || {}
      const sig = [
        Boolean(item), item?.state, a.current_position, a.current_tilt_position,
        a.brightness, a.rgb_color, a.color_temp_kelvin, a.color_temp, a.hvac_action, a.unit_of_measurement,
      ].join('|')
      if (sig === d.signature) continue
      d.signature = sig
      paint(d, item, states)
      dirty = true
      if (d.overhead) d.powered = isActive(d, states)
    }
    if (dirty) paintSurrounds()
    return deviceMotion.update(states) || dirty
  }
  function filter(selected) {
    const shown = d => d?.present && (!d.overhead || d.powered || d.mix > 0 || d.revealed || d === selected)
    for (const d of byKey.values()) d.visible = Boolean(garageRoom && d.room === garageRoom && d.present)
    for (const p of parts) {
      const d = p.device
      let ok = !p.ceiling
      if (ok && p.tags) ok = p.tags.some(t => shown(byTag.get(t)))
      if (ok && p.name.startsWith('HVAC_')) ok = d?.kind === 'climate' && shown(d)
      p.allowed = !!ok
      if (ok && d) d.visible = true
    }
    shader.lightUpdateUniforms()
  }
  function cut(direction) {
    const inside = direction.lengthSq() === 0
    shader.indoor(inside)
    let changed = false
    for (const p of parts) {
      const indoorFixture = inside && (p.device?.overhead || p.tags?.some(t => byTag.has(t)))
      const visible = inside
        ? (!!indoorFixture || p.allowed)
        : p.allowed && (!p.cut || !!p.device || p.cut.dot(direction) < 0.125)
      if (visible !== p.obj.visible) {
        if (p.obj.castShadow) changed = true
        p.obj.visible = visible
      }
    }
    return changed
  }
  function dispose() {
    covers.dispose(); deviceMotion.dispose()
    for (const m of materials) m.dispose()
    for (const g of geometries) g.dispose()
    for (const t of textures) { t.dispose(); t.source?.data?.close?.() }
  }
  function night(enabled) { interior.night(enabled); shader.night(enabled) }
  return { parts, byKey, byTag, update, filter, cut, dispose, night, roomAt, slabs, zoneLighting: shader.zoneLighting, animateOutputs, covers, deviceMotion }
}

const YAW = 3, POLAR = 4, LOG_ZOOM = 5, OFFSET = 6
const minPolar = 0.0001, maxPolar = Math.PI / 2 - 0.035
const minZoom = Math.log(0.024), maxZoom = Math.log(5)
const planYaw = 0
const baseDirection = v(5.5, 14, 9.5).normalize()
const homeYaw = Math.atan2(baseDirection.x, baseDirection.z)
const homePolar = Math.acos(baseDirection.y)

function direction(p) {
  const sin = Math.sin(p[POLAR])
  return v(Math.sin(p[YAW]) * sin, Math.cos(p[POLAR]), Math.cos(p[YAW]) * sin)
}
function translateScreen(p, x, y) {
  const yaw = p[YAW], tilt = p[POLAR], c = Math.cos(yaw), s = Math.sin(yaw)
  p[0] += c * x - s * Math.cos(tilt) * y
  p[1] += Math.sin(tilt) * y
  p[2] -= s * x + c * Math.cos(tilt) * y
}
function panZoom(p, width, height, x, y, nx, ny, logDelta) {
  const unit = 2 / (height * Math.exp(p[LOG_ZOOM]))
  p[LOG_ZOOM] = clamp(p[LOG_ZOOM] + logDelta, minZoom, maxZoom)
  const nextUnit = 2 / (height * Math.exp(p[LOG_ZOOM]))
  const mid = height * (0.5 - p[OFFSET])
  translateScreen(p, (x - width / 2) * unit - (nx - width / 2) * nextUnit, (mid - y) * unit - (mid - ny) * nextUnit)
}

function cameraRig(camera, motion, request) {
  const pose = new Float64Array([0, 0, 0, homeYaw, homePolar, 0, 0.025])
  const goal = pose.slice(), speed = new Float64Array(7), inertia = new Float64Array(7)
  let width = 0, height = 0, last = 0, rate = 15, active = false, manual = false, lastMove = 0, releaseWindow = 70, resized = false
  let overview = false, bottomInset = 0

  function standard() {
    if (!overview || manual) return false
    const scale = height * Math.exp(pose[LOG_ZOOM])
    return !active || pose.every((x, i) => Math.abs(goal[i] - x) * (i < 3 ? scale : Math.max(width, height)) < 1)
  }
  const stop = () => { if (!standard()) overview = false; active = false; speed.fill(0); goal.set(pose); inertia.fill(0) }
  function animate(k) {
    if (!motion) { pose.set(goal); stop() }
    else { if (!active) last = performance.now(); active = true; rate = k }
    request()
  }
  function apply() {
    const center = v(pose[0], pose[1], pose[2])
    camera.position.copy(center).addScaledVector(direction(pose), 32)
    camera.zoom = Math.exp(pose[LOG_ZOOM])
    if (pose[OFFSET] > 0.00001) camera.setViewOffset(width, height, 0, height * pose[OFFSET], width, height)
    else camera.clearViewOffset()
    camera.lookAt(center); camera.updateProjectionMatrix(); camera.updateMatrixWorld()
  }
  function advance() {
    if (active) {
      const now = performance.now()
      const dt = clamp((now - last) / 1000, 0, resized ? 1 / 30 : 0.064), decay = Math.exp(-rate * dt)
      resized = false; last = now; active = false
      for (let i = 0; i < 7; i++) {
        const x = pose[i] - goal[i], b = speed[i] + rate * x
        const delta = (x + b * dt) * decay
        speed[i] = (speed[i] - rate * b * dt) * decay
        const eps = i < 3 ? 0.20 / (height * Math.exp(pose[LOG_ZOOM])) : 0.10 / Math.max(width, height)
        if (Math.abs(delta) + Math.abs(speed[i]) / rate < eps) { pose[i] = goal[i]; speed[i] = 0 }
        else { pose[i] = goal[i] + delta; active = true }
      }
      pose[POLAR] = clamp(pose[POLAR], minPolar, maxPolar)
      pose[LOG_ZOOM] = clamp(pose[LOG_ZOOM], minZoom, maxZoom)
      if (active) request()
    }
    apply()
    return active
  }
  function frame(box, point, whole, orient = null, snap = false) {
    const center = box.getCenter(v())
    if (point && !whole) center.lerp(point, 0.10)
    goal.set([center.x, center.y, center.z])
    if (orient !== null) {
      const yaw = orient ? planYaw : homeYaw, d = yaw - pose[YAW]
      goal[YAW] = pose[YAW] + Math.atan2(Math.sin(d), Math.cos(d))
      goal[POLAR] = orient ? minPolar : homePolar
    }
    const preview = camera.clone()
    preview.position.copy(center).addScaledVector(direction(goal), 32)
    preview.lookAt(center); preview.updateMatrixWorld()
    const b = box.clone().applyMatrix4(preview.matrixWorldInverse)
    const ex = Math.max(0.5, 2 * Math.max(Math.abs(b.min.x), Math.abs(b.max.x)))
    const ey = Math.max(0.5, 2 * Math.max(Math.abs(b.min.y), Math.abs(b.max.y)))
    const top = Math.abs(goal[POLAR] - minPolar) < 1e-6
    const above = width <= 510 ? (whole ? 74 : 55) : width <= 1040 ? 74 : 81
    const below = bottomInset || above, inset = (above + below) / 2
    const usable = Math.max(0.42, 1 - 2 * inset / height)
    const left = meterInset(width), right = point ? 0 : width <= 510 ? 55 : 76
    const free = Math.max(1, width - left - right)
    const zoom = whole
      ? Math.min(1.94 * free / (height * ex), 2 * Math.min(0.91, usable / (top ? 1 : 0.91)) / ey)
      : Math.min(1.73 * free / (height * ex), Math.min(1.46, 2 * usable) / ey)
    goal[LOG_ZOOM] = clamp(Math.log(zoom), minZoom, maxZoom)
    const unit = 1 / (height * Math.exp(goal[LOG_ZOOM]))
    translateScreen(goal, (right - left) * unit, (above - below) * unit)
    goal[OFFSET] = whole && !top ? 0.012 : 0
    manual = false
    overview = whole && (top || Math.abs(goal[POLAR] - homePolar) < 1e-6) &&
      Math.cos(goal[YAW] - (top ? planYaw : homeYaw)) > 1 - 1e-9
    if (snap) { pose.set(goal); stop(); apply(); request(); return }
    const distance = Math.abs(goal[LOG_ZOOM] - pose[LOG_ZOOM])
    animate(distance > 0.8 ? 13 : 16)
  }
  function resize(w, h, reframe, bottom = 0) {
    if (w === width && h === height && bottom === bottomInset) return
    bottomInset = bottom
    const first = !height
    if (!first) {
      const factor = Math.log(height / h)
      for (const p of [pose, goal]) p[LOG_ZOOM] = clamp(p[LOG_ZOOM] + factor, minZoom, maxZoom)
    }
    width = w; height = h
    camera.right = w / h; camera.left = -camera.right
    if (!manual) { resized = !first; reframe(first) }
    request()
  }
  function begin() { if (manual) stop(); lastMove = performance.now(); releaseWindow = 70 }
  function move(before, after, mode) {
    if (active) stop()
    manual = true
    const old = pose.slice(), now = performance.now(), ms = now - lastMove
    const dx = after.x - before.x, dy = after.y - before.y
    if (mode === 'rotate') {
      const radians = 3.65 / Math.max(420, Math.min(1180, height))
      pose[YAW] -= dx * radians
      pose[POLAR] = clamp(pose[POLAR] - dy * radians, minPolar, maxPolar)
    } else {
      const logScale = mode === 'zoom' ? -dy * 0.008 : mode === 'pinch'
        ? Math.log(Math.max(12, after.distance) / Math.max(12, before.distance)) : 0
      panZoom(pose, width, height, before.x, before.y, mode === 'zoom' ? before.x : after.x, mode === 'zoom' ? before.y : after.y, logScale)
    }
    releaseWindow = clamp(ms * 1.1, 70, 110)
    const dt = clamp(ms, 6, 100) / 1000
    for (let i = 0; i < 7; i++) {
      const value = (pose[i] - old[i]) / dt
      inertia[i] = ms > 100 ? 0 : T.MathUtils.lerp(inertia[i], value, 1 - Math.exp(-dt * 60))
    }
    lastMove = now; goal.set(pose); request()
  }
  function end(glide) {
    request()
    if (!motion || !glide || performance.now() - lastMove > releaseWindow) return
    for (let i = 0; i < 5; i++) {
      const limit = i < 3 ? Math.exp(-pose[LOG_ZOOM]) * 2.5 : 2.5
      speed[i] = clamp(inertia[i], -limit, limit)
      goal[i] = pose[i] + speed[i] * 0.072
    }
    goal[POLAR] = clamp(goal[POLAR], minPolar, maxPolar)
    animate(23)
  }
  function wheel(point, delta) {
    if (!manual) stop()
    manual = true
    panZoom(goal, width, height, point.x, point.y, point.x, point.y, delta)
    animate(26)
  }
  return { resize, frame, advance, begin, move, end, wheel, stop, standard }
}

function sceneGestures(el, canvas, rig, onTap, signal) {
  const contacts = new Map(), opts = { signal, passive: false }
  let pressed = null, dragged = false, multiple = false, invalid = false, mode = 'rotate', previous, outside = null
  const forget = () => { outside = null }
  const radius = type => type === 'touch' ? 14 : type === 'pen' ? 8 : 5
  const near = (e, time) => outside && outside.type === e.pointerType && time - outside.time <= 360 &&
    Math.hypot(e.clientX - outside.x, e.clientY - outside.y) <= radius(e.pointerType)
  function current() {
    const first = contacts.values().next().value
    if (contacts.size < 2) return first
    const [a, b] = contacts.values()
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
  }
  function local(e, r = canvas.getBoundingClientRect()) {
    return {
      x: (e.clientX - r.left) * el.clientWidth / Math.max(r.width, 1),
      y: (e.clientY - r.top) * el.clientHeight / Math.max(r.height, 1),
    }
  }
  function cancel() {
    forget(); invalid = true; pressed = null
    const ids = Array.from(contacts.keys())
    contacts.clear()
    if (ids.length) rig.end(false)
    for (const id of ids) if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id)
  }
  function finish(e, aborted) {
    if (!contacts.has(e.pointerId) || e.type === 'lostpointercapture' && e.target !== el) return
    if (aborted) { invalid = true; forget() }
    const point = local(e)
    contacts.delete(e.pointerId)
    if (contacts.size) { previous = current(); return }
    const tap = !invalid && !multiple && !dragged && pressed && pressed.button === 0 &&
      Math.hypot(point.x - pressed.x, point.y - pressed.y) <= pressed.threshold &&
      performance.now() - pressed.time < 600
    const glide = dragged && !multiple && !invalid && mode !== 'zoom'
    pressed = null
    rig.end(glide)
    const time = performance.now(), double = !!near(e, time)
    const consumed = double && outside.toggled, prior = outside?.target
    forget()
    if (!tap || consumed) return
    const toggled = rig.standard()
    const target = onTap(point, e.pointerType, double, prior)
    if (target && !double) outside = { type: e.pointerType, x: e.clientX, y: e.clientY, time, target, toggled: target === true && toggled }
  }
  function otherControl(e) {
    if (e.composedPath().includes(el)) return
    forget()
    if (contacts.size && e.pointerType === 'touch') invalid = true
  }
  for (const name of ['pointerdown', 'click']) window.addEventListener(name, otherControl, { capture: true, signal })
  for (const name of ['keydown', 'wheel']) window.addEventListener(name, forget, { capture: true, passive: true, signal })
  el.addEventListener('pointerdown', e => {
    if (contacts.size || e.button !== 0 || !near(e, performance.now())) forget()
    if (e.button > 2 || contacts.has(e.pointerId)) return
    if (contacts.size === 0) {
      invalid = e.isPrimary === false; dragged = false; multiple = false
      const threshold = e.pointerType === 'touch' ? 6 : 3
      pressed = { ...local(e), button: e.button, threshold, time: performance.now() }
      mode = e.button === 1 ? 'zoom' : e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey ? 'pan' : 'rotate'
      rig.begin()
    } else multiple = true
    contacts.set(e.pointerId, local(e))
    previous = current()
    try { el.setPointerCapture?.(e.pointerId) } catch { invalid = true }
    if (e.cancelable) e.preventDefault()
  }, opts)
  el.addEventListener('pointermove', e => {
    if (!contacts.has(e.pointerId)) return
    const rect = canvas.getBoundingClientRect(), next = local(e, rect)
    contacts.set(e.pointerId, next)
    if (contacts.size > 2) return
    if (!dragged && !multiple && pressed) {
      const outsidePt = p => Math.hypot(p.x - pressed.x, p.y - pressed.y) > pressed.threshold
      if (!outsidePt(next) && !e.getCoalescedEvents?.().some(sample => outsidePt(local(sample, rect)))) return
      dragged = true; forget()
    }
    const point = current()
    rig.move(previous, point, contacts.size === 2 ? 'pinch' : mode)
    previous = point
    if (e.cancelable) e.preventDefault()
  }, opts)
  el.addEventListener('pointerup', e => finish(e, false), opts)
  for (const name of ['pointercancel', 'lostpointercapture']) el.addEventListener(name, e => finish(e, true), opts)
  el.addEventListener('wheel', e => {
    forget()
    if (e.cancelable) e.preventDefault()
    if (contacts.size) { invalid = true; return }
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
    rig.wheel(local(e), clamp(-e.deltaY * unit * (e.ctrlKey ? 0.006 : 0.00145), -0.38, 0.38))
  }, opts)
  el.addEventListener('contextmenu', e => { invalid = true; forget(); e.preventDefault() }, opts)
  window.addEventListener('blur', cancel, { signal })
  return { cancel, forget }
}

function renderScale(width, height, maxDimension) {
  const dpr = Math.max(1, window.devicePixelRatio || 1)
  return Math.min(Math.max(2, dpr * 1.15), maxDimension / Math.max(width, height))
}

function intersectPart(part, ray, hits, entry) {
  const { obj, pickRanges } = part
  if (!pickRanges) return ray.intersectObject(obj, false, hits)[0]
  const geometry = obj.geometry, { start, count } = geometry.drawRange
  try {
    for (const r of pickRanges) {
      if (!ray.ray.intersectBox(r.box, entry)) continue
      if (entry.distanceToSquared(ray.ray.origin) > ray.far * ray.far && !r.box.containsPoint(ray.ray.origin)) continue
      geometry.setDrawRange(r.start, r.count)
      ray.intersectObject(obj, false, hits)
    }
    return hits[0]
  } finally { geometry.setDrawRange(start, count) }
}

function hitSurface(home, ray, garageRoom) {
  const hits = [], entry = v()
  let device = null, distance = Infinity, point = null
  for (const d of home.byKey.values()) {
    if (!d.present || !d.visible || (garageRoom && d.room === garageRoom) || !ray.ray.intersectsBox(d.box)) continue
    hits.length = 0
    const hit = ray.intersectObjects(d.pickMesh.filter(o => o.visible), false, hits)[0]
    if (hit && hit.distance < distance) { distance = hit.distance; device = d; point = hit.point }
  }
  const far = ray.far
  if (device) ray.far = distance - 0.002
  try {
    for (const p of home.parts) {
      const o = p.obj
      if (p.backdrop || !o.visible || o.material.transparent && o.material.opacity < 0.6 || device?.pickMesh.includes(o)) continue
      hits.length = 0
      const hit = intersectPart(p, ray, hits, entry)
      if (hit && hit.point.y >= -0.05) { device = null; point = hit.point; ray.far = hit.distance }
    }
    return { device, point }
  } finally { ray.far = far }
}

function makeAirflow(el, d, motion) {
  const outlet = d.parts.find(p => /_(Outlet|Supply_Liner)$/i.test(p.name)) || d.parts[0]
  const intake = d.parts.find(p => /_(Return|Return_Liner)$/i.test(p.name))
  if (!outlet || !document.createElementNS) return null
  const flow = document.createElement('div')
  flow.className = 'airflow'; flow.hidden = true; flow.dataset.key = d.key
  flow.setAttribute('aria-hidden', 'true')
  flow.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;width:60px;height:52px;transform-origin:0 0;contain:layout style'
  const vector = (tag, attrs) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, val] of Object.entries(attrs)) element.setAttribute(k, val)
    return element
  }
  const svg = vector('svg', { viewBox: '0 0 60 52', width: 60, height: 52 })
  const pulses = [], duration = 2100
  for (let wave = 0; wave < (motion ? 2 : 1); wave++) {
    const row = vector('g', { fill: 'currentColor', opacity: 0.82 })
    for (const side of [-1, 0, 1]) row.append(vector('rect', { x: 26 + side * 15, y: (side ? 0 : 7) + (motion ? 0 : 18), width: 8, height: 8, rx: 2.6 }))
    svg.append(row)
    if (motion) {
      const anim = row.animate?.([
        { transform: 'translateY(0)', opacity: 0 },
        { transform: 'translateY(9px)', opacity: 0.89, offset: 0.25 },
        { transform: 'translateY(18px)', opacity: 0.69, offset: 0.5 },
        { transform: 'translateY(36px)', opacity: 0 },
      ], { duration, iterations: Infinity, delay: -wave * duration / 2, easing: 'linear' })
      if (anim) { anim.pause(); pulses.push(anim) }
    }
  }
  flow.append(svg); el.append(flow)
  const origin = outlet.center, front = intake ? (Math.sign(origin.z - intake.center.z) || 1) : 1
  const ahead = origin.clone().add(v(0, -0.14, front * 0.36))
  const base = v(), tip = v()
  let sine = 0, cosine = 1, scale = 1, tx = 0, ty = 0
  function distance(x, y) {
    if (flow.hidden || !d.present || !d.visible || !d.on) return Infinity
    const u = ((x - tx) * cosine - (y - ty) * sine) / scale
    const w = ((x - tx) * sine + (y - ty) * cosine) / scale
    const lane = clamp(Math.round((u - 30) / 15), -1, 1)
    const start = lane ? 4 : 11
    return Math.hypot(u - 30 - 15 * lane, w - clamp(w, start, start + 36)) * scale
  }
  function show(enabled) {
    if (flow.hidden === !enabled) return
    flow.hidden = !enabled
    for (const pulse of pulses) {
      if (enabled) { pulse.currentTime = performance.now() % duration; pulse.play() }
      else pulse.pause()
    }
  }
  function stopIfIdle() { if (d.on && d.visible && d.present) return false; show(false); return true }
  function update(camera, width, height, dark) {
    if (stopIfIdle()) return
    base.copy(origin).project(camera)
    if (Math.abs(base.x) > 1.05 || Math.abs(base.y) > 1.05 || Math.abs(base.z) > 1) { show(false); return }
    tip.copy(ahead).project(camera).sub(base)
    const dx = tip.x * width / 2, dy = -tip.y * height / 2, depth = Math.hypot(dx, dy)
    if (depth < 1) { show(false); return }
    sine = dx / depth; cosine = dy / depth
    scale = clamp(depth / 52, 0.4, 0.54)
    tx = (1 + base.x) * width / 2 - 30 * cosine * scale
    ty = (1 - base.y) * height / 2 + 30 * sine * scale
    flow.style.transform = 'matrix(' + [cosine * scale, -sine * scale, sine * scale, cosine * scale, tx, ty].map(n => n.toFixed(4)).join(',') + ')'
    flow.dataset.mode = d.action
    flow.style.color = d.action === 'heating' ? (dark ? '#ff8782' : '#cd3733') : d.action === 'cooling' ? (dark ? '#92deff' : '#167eb6') : (dark ? '#94eee3' : '#108875')
    flow.style.opacity = String(d.mix)
    show(true)
  }
  return { key: d.key, update, stopIfIdle, distance, destroy() { for (const pulse of pulses) pulse.cancel(); flow.remove() } }
}

function floorShadow(boxes) {
  const bounds = new T.Box3()
  for (const box of boxes) if (!box.isEmpty()) bounds.union(box)
  if (bounds.isEmpty()) bounds.set(v(-5, 0, -5), v(5, 0, 5))
  bounds.expandByScalar(0.82)
  const size = bounds.getSize(v()), center = bounds.getCenter(v())
  const n = 256, data = new Uint8Array(n * n * 4)
  for (let j = 0; j < n; j++) {
    const z = bounds.max.z - (j + 0.5) * size.z / n - 0.054
    for (let i = 0; i < n; i++) {
      const x = bounds.min.x + (i + 0.5) * size.x / n - 0.015
      let d2 = 1
      for (const { min, max } of boxes) {
        const dx = Math.max(0, min.x - x, x - max.x), dz = Math.max(0, min.z - z, z - max.z)
        d2 = Math.min(d2, dx * dx + dz * dz)
      }
      data[4 * (i + j * n) + 3] = Math.round(35 * Math.exp(-d2 / 0.14) + 69 * Math.exp(-d2 / 0.009))
    }
  }
  const map = new T.DataTexture(data, n, n)
  map.minFilter = map.magFilter = T.LinearFilter; map.needsUpdate = true
  const mesh = new T.Mesh(new T.PlaneGeometry(size.x, size.z), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }))
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(center.x, -0.272, center.z); mesh.renderOrder = -10
  return mesh
}

export async function mountHome(el, payloadBuffer, devices, onPick, config) {
  const layout = makeLayout(config), { roi, areas, aliases } = layout
  const garageCfg = config.garage?.enabled ? config.garage : null
  const garageRoom = garageCfg ? garageCfg.room || '车库' : null

  // Binary layout inside payloadBuffer: [house.glb][optional AO02][optional customCar.glb]
  const split = new DataView(payloadBuffer).getUint32(8, true)
  const aoSize = lightingBytes(payloadBuffer, split)
  const carOffset = split + aoSize
  const hasCarGlb = carOffset + 12 <= payloadBuffer.byteLength && new DataView(payloadBuffer).getUint32(carOffset, true) === 0x46546c67
  const carEnd = hasCarGlb ? carOffset + new DataView(payloadBuffer).getUint32(carOffset + 8, true) : carOffset

  const loader = new GLTFLoader()
  const [house, vehicleGltf] = await Promise.all([
    loader.parseAsync(payloadBuffer.slice(0, split), ''),
    hasCarGlb ? loader.parseAsync(payloadBuffer.slice(carOffset, carEnd), '') : Promise.resolve(null),
  ])

  const motion = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const model = house.scene
  const interior = finishInterior(house, aoSize ? payloadBuffer.slice(split, carOffset) : null, config.interior)
  const home = prepareModel(model, devices, layout, motion, interior, garageRoom)

  const scene = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.025, 100)
  let renderer, detail, gestures, observer, env, overlays, frame = 0, dead = false, visible = true, intersect
  let room = '', selected = null, topView = true, width = 0, height = 0, ratio = 0
  let maxDimension = 8192, lastSize = ''
  const initialTouchAction = el.style.touchAction
  const events = new AbortController(), ray = new T.Raycaster()
  const marks = [], maps = {}, glows = [], airflows = []
  const light = new T.DirectionalLight(), sky = new T.HemisphereLight()
  const fill = new T.DirectionalLight(0xfff7ed, 0)
  fill.position.set(-3, 15, 3.5)
  let dark, tracker = null, tour = null, hasTimeline = false

  const displayRoom = area => config.rooms.find(name => (aliases[name] || name) === area) || area
  const corners = Object.entries(areas).map(([name, [x, X, y, Y]]) =>
    [displayRoom(name), v(X - Math.min(0.72, (X - x) * 0.25), 2.75, -Y + Math.min(0.92, (Y - y) * 0.32))])

  function projectRooms() {
    return corners.map(([name, pt]) => {
      const p = pt.clone().project(camera)
      return [name, (1 + p.x) * width / 2, (1 - p.y) * height / 2, width, height]
    })
  }
  function panorama(view) {
    if (dead || view === tour) { request(); return }
    if (view && !tour) {
      view.begin?.(camera)
      for (const glow of glows) glow.visible = false
    }
    tour = view; shadow.visible = !view
    if (!view) { ceiling.visible = false; if (solar) solar.view.group.visible = false }
    resize()
  }

  const pinButtons = new Map()
  const rig = cameraRig(camera, motion, request)

  // Optional detached garage bay.
  let garage = null, garageBounds = null
  const garageMeshes = []
  const houseOnlyBounds = new T.Box3().setFromObject(model)
  if (garageCfg) {
    garage = createGarage(vehicleGltf?.scene || null, garageCfg, motion)
    const bayBounds = new T.Box3().setFromObject(garage.group)
    if (Array.isArray(garageCfg.bayOrigin) && garageCfg.bayOrigin.length === 2) {
      garage.group.position.set(garageCfg.bayOrigin[0], 0, garageCfg.bayOrigin[1])
    } else {
      garage.group.position.x = houseOnlyBounds.min.x - (bayBounds.max.x - bayBounds.min.x) * 0.5 - 1.2
      garage.group.position.z = houseOnlyBounds.min.z + (bayBounds.max.z - bayBounds.min.z) * 0.5
    }
    if (Number.isFinite(garageCfg.facing)) garage.group.rotation.y = T.MathUtils.degToRad(garageCfg.facing)
    model.add(garage.group)
    garage.group.updateWorldMatrix(true, true)
    garageBounds = new T.Box3().setFromObject(garage.group)
    if (garageRoom && !roi[garageRoom]) roi[garageRoom] = { box: garageBounds.clone() }
  }

  const carDevice = garageCfg ? home.byKey.get(garageCfg.carKey || 'GarageCar') : null
  const chargerDevice = garageCfg ? home.byKey.get(garageCfg.chargerKey || 'GarageCharger') : null

  const shadowBoxes = garageBounds ? [...home.slabs, garageBounds] : home.slabs
  const shadow = floorShadow(shadowBoxes)
  const ceiling = tourCeiling(home.slabs, config.tour?.ceilings, config.interior?.ceilingHeight || 2.65)
  home.zoneLighting(ceiling.material)
  scene.add(shadow, ceiling)

  const site = config.solar || { north: 0, windows: [], blocks: [], horizons: [] }
  const solar = config.features?.sunTimeline !== false ? solarShadows(site, home, ceiling, garageBounds) : null
  if (solar) scene.add(solar.group)

  function refreshGaragePicks() {
    if (!garage) return
    garageMeshes.length = 0
    garage.group.traverseVisible(o => { if (o.isMesh) garageMeshes.push({ obj: o, box: new T.Box3().setFromObject(o) }) })
    for (const [obj, d] of [[garage.car, carDevice], [garage.charger, chargerDevice]]) {
      if (!d) continue
      d.pickMesh.length = 0
      obj.traverseVisible(o => { if (o.isMesh) d.pickMesh.push(o) })
    }
  }
  function updateGarage(states) {
    if (!garage || !carDevice) return false
    const info = vehicleStatus(carDevice, states)
    const read = label => states?.[carDevice.sensors?.find(s => s.label === label)?.entity]?.state
    const windows = {}, tireFlags = {}
    for (const [key, label] of [['fl', '主驾'], ['fr', '副驾'], ['rl', '左后'], ['rr', '右后']]) {
      const raw = read(label + '车窗')
      windows[key] = info.stale || raw == null || raw === '' ? null : Number(raw)
      tireFlags[key] = !info.stale && info.tireFlags?.[key] === true
    }
    const trunk = !info.stale && ['开启', '开启中', '正在关闭', '关闭停止', '开启停止', '正在开启', '开', 'open'].includes(read('电动后备箱状态'))
    const was = garage.car.visible
    if (info.inBay !== null) garage.car.visible = info.inBay
    if (!garage.update({ garage: info.garage, windows, tireFlags, trunk }) && was === garage.car.visible) return false
    refreshGaragePicks()
    return true
  }
  function pickGarage(limit) {
    const entry = v(), candidates = [], hits = []
    for (const m of garageMeshes) {
      if (!ray.ray.intersectBox(m.box, entry)) continue
      m.near = entry.distanceTo(ray.ray.origin)
      if (m.near <= limit) candidates.push(m)
    }
    candidates.sort((a, b) => a.near - b.near)
    for (const m of candidates) {
      if (m.near > limit) break
      ray.intersectObject(m.obj, false, hits)
      if (hits.length) limit = Math.min(limit, hits[0].distance)
    }
    return hits[0]
  }
  if (garage) {
    for (const [object, d, pos] of [[garage.car, carDevice, [0, 1.35, 0]], [garage.charger, chargerDevice, garage.chargerPoint]]) {
      if (!d) continue
      d.point.set(...pos).applyQuaternion(garage.group.quaternion).add(garage.group.position)
      d.box.setFromObject(object)
    }
    refreshGaragePicks()
  }

  function track(fn) { if (!dead) { tracker = typeof fn === 'function' ? fn : null; request() } }

  const modelCenter = houseOnlyBounds.getCenter(v())
  const modelSpan = Math.max(8, houseOnlyBounds.getSize(v()).length() * 0.8)

  function night(enabled, sun = null, timeline = false) {
    if (dead) return
    if (hasTimeline !== timeline) { hasTimeline = timeline; resize() }
    const modeChanged = dark !== !!enabled
    dark = !!enabled
    const live = !!(solar && !dark && sun && sun.elevation > 0)
    solar?.enable(live)
    const s = light.shadow
    if (live) {
      const dir = sunVector(sun.azimuth, sun.elevation, site.north || 0)
      const day = T.MathUtils.smoothstep(sun.elevation, 0, 23)
      const warm = T.MathUtils.smoothstep(sun.elevation, 4, 46)
      solar.view.update(dir, sun.strength, day)
      light.target.position.set(modelCenter.x, 1.2, modelCenter.z)
      light.position.copy(light.target.position).addScaledVector(dir, 520)
      light.color.set(0xffac64).lerp(new T.Color(0xfff5dc), warm)
      light.intensity = 4.6 * sun.strength * Math.sqrt(Math.min(1, dir.y * 2.2))
      s.camera.far = 535; s.bias = -0.000006; s.normalBias = 0.009; s.radius = 1.65; s.intensity = 1
      fill.intensity = 0.28 + 0.19 * day
      sky.color.set(0xd1deff).lerp(new T.Color(0xf0f6ff), day)
      sky.groundColor.set(0xe8ddcf)
      sky.intensity = 0.87 + day * (0.8 + 0.12 * sun.strength)
      scene.environmentIntensity = 0.14 + 0.14 * day
    } else {
      light.target.position.copy(modelCenter)
      light.position.copy(modelCenter).add(fill.position)
      light.color.set(dark ? 0x98b9ff : 0xfff7ed)
      light.intensity = dark ? 0.18 : 1.08
      s.camera.far = 42; s.bias = -0.00015; s.normalBias = 0.012; s.radius = 3.6; s.intensity = 0.64
      fill.intensity = 0
      sky.color.set(dark ? 0xaecbff : 0xfff9f2)
      sky.groundColor.set(dark ? 0x899cbf : 0xe5e0d7)
      sky.intensity = dark ? 0.39 : 1.51
      scene.environmentIntensity = dark ? 0.075 : 0.28
    }
    s.camera.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate = true
    if (modeChanged) { home.night(dark); garage?.update({ night: dark }) }
    request()
  }

  let temperatureRooms = []
  function markers(items = [], rooms = []) {
    if (dead) return
    const show = new Map(items.map(row => [row.key, row]))
    let changed = rooms.length !== temperatureRooms.length || rooms.some((name, i) => temperatureRooms[i] !== name), refilter = false
    temperatureRooms = rooms
    for (const mark of marks) {
      const d = mark.userData.device, info = show.get(d.key), prev = mark.info
      if (d.overhead && !!prev !== !!info) { d.revealed = !!info; refilter = true }
      if (info?.tone === prev?.tone && info?.glyph === prev?.glyph && info?.text === prev?.text && info?.countdown === prev?.countdown) continue
      const w = info?.countdown ? 36 + info.countdown.length * 8 : 0
      if (!info || !prev || w !== mark.userData.clockWidth) changed = true
      mark.userData.clockWidth = w
      mark.info = info
      const btn = pinButtons.get(mark)
      if (!btn) continue
      if (!info) { btn.hidden = true; mark.visible = false; continue }
      if (prev?.glyph !== info.glyph || !!prev?.countdown !== !!w) {
        btn.innerHTML = symbol(info.glyph, true)
        btn.dataset.timed = String(!!w)
        if (w) { mark.clock = document.createElement('span'); btn.append(mark.clock) }
        else mark.clock = null
      }
      if (w) mark.clock.textContent = info.countdown
      btn.style.width = w ? w + 'px' : ''
      btn.dataset.tone = info.tone
      btn.title = '定位' + (info.label || d.label) + ' · ' + (w ? '剩余 ' + info.countdown : info.text)
      btn.setAttribute('aria-label', btn.title)
    }
    if (refilter) home.filter(selected)
    if (changed || refilter) request()
  }

  function destroy() {
    if (dead) return
    dead = true; tracker = null
    gestures?.cancel(); el.style.touchAction = initialTouchAction
    events.abort(); observer?.disconnect(); intersect?.disconnect()
    for (const btn of pinButtons.values()) btn.remove()
    for (const air of airflows) air.destroy()
    overlays?.remove(); pinButtons.clear()
    if (frame) cancelAnimationFrame(frame)
    for (const glow of glows) glow.material.dispose()
    for (const map of Object.values(maps)) map.dispose()
    shadow.geometry.dispose(); shadow.material.map.dispose(); shadow.material.dispose()
    solar?.dispose()
    ceiling.geometry.dispose(); ceiling.material.dispose()
    env?.dispose(); garage?.dispose(); home.dispose()
    scene.traverse(o => o.shadow?.dispose())
    scene.clear(); detail?.dispose(); renderer?.dispose(); renderer?.domElement.remove()
  }

  function request() { if (!dead && !frame && visible && width && height) frame = requestAnimationFrame(draw) }

  function animateModel(activeCamera) {
    const now = performance.now()
    if (home.animateOutputs(now, selected)) request()
    if (home.covers.moving) { renderer.shadowMap.needsUpdate = true; if (home.covers.animate(now)) request() }
    if (home.deviceMotion.animate(now, activeCamera)) request()
    if (garage?.animate(now, activeCamera)) request()
  }

  function sizeBuffer() {
    const desired = renderScale(width, height, maxDimension)
    const dimensions = width + 'x' + height
    if (ratio !== desired || lastSize !== dimensions) {
      ratio = desired; lastSize = dimensions
      renderer.setDrawingBufferSize(width, height, ratio)
    }
  }

  function draw() {
    frame = 0
    if (dead || !visible) return
    rig.advance()
    sizeBuffer()
    if (tour) {
      tour.draw(renderer, scene, width, height, camera, (dir, eye = camera) => {
        animateModel(eye)
        ceiling.visible = dir.lengthSq() === 0
        if (solar) solar.view.group.visible = ceiling.visible
        if (home.cut(dir)) renderer.shadowMap.needsUpdate = true
      }, request)
      if (tour || dead) return
      sizeBuffer()
    }
    animateModel(camera)
    const look = camera.getWorldDirection(v()).negate()
    if (home.cut(look)) renderer.shadowMap.needsUpdate = true
    const pixel = 2 / (height * camera.zoom)
    for (const glow of glows) {
      const d = glow.userData.device
      glow.visible = !!(d.visible && d.mix && d.present)
      if (!glow.visible) continue
      const level = Math.sqrt(d.brightness)
      glow.material.color.copy(d.tint)
      glow.material.opacity = (dark ? 0.78 : 0.4) * (0.25 + 0.75 * level) * d.mix
      glow.scale.setScalar(Math.min(glow.userData.diameter, pixel * (24 + level * 30)))
    }
    const temperatures = temperatureRooms.length ? projectRooms().filter(([name]) => temperatureRooms.includes(name)) : []
    placeMarkers(marks, selection, camera, width, height, temperatures)
    for (const air of airflows) air.update(camera, width, height, dark)
    for (const [mark, btn] of pinButtons) {
      if (btn.hidden === mark.visible) btn.hidden = !mark.visible
      if (btn.hidden) continue
      const { x, y, device: d, clockWidth, left, reverse } = mark.userData
      const current = selected === d ? 'true' : 'false'
      if (btn.dataset.selected !== current) btn.dataset.selected = current
      if (clockWidth && btn.dataset.reverse !== String(reverse)) btn.dataset.reverse = String(reverse)
      const pos = `translate3d(${(clockWidth ? left : x - 12).toFixed(2)}px,${(y - (clockWidth ? 15 : 12)).toFixed(2)}px,0)`
      if (btn._pos !== pos) { btn._pos = pos; btn.style.transform = pos }
    }
    if (tracker) {
      const projected = selection.visible ? selection.position.clone().project(camera) : null
      tracker(projected ? { x: (1 + projected.x) * width / 2, y: (1 - projected.y) * height / 2 } : null, projectRooms)
    }
    renderer.render(scene, camera)
    detail.resolve(width, Math.min(width, height) * pixel)
  }

  let selection, bounds
  function fit(snap = false, orient = null) {
    if (!width || !height) return
    if (snap && orient === null) orient = topView
    rig.frame(room ? roi[room].box : bounds, selected?.point, !room, orient, snap)
  }
  function resize() {
    if (dead || el.clientWidth < 1 || el.clientHeight < 1) return
    width = el.clientWidth; height = el.clientHeight
    if (!tour) {
      const phone = el.closest?.('main')?.classList.contains('drawer-mobile')
      rig.resize(width, height, fit, phone ? (hasTimeline ? 62 : 14) : 0)
    }
    request()
  }
  function focus(name = '全部', key = null, orient = null) {
    if (dead) return
    if (orient !== null) topView = !!orient
    const target = aliases[name] || name
    room = roi[target] ? target : ''
    selected = home.byKey.get(key) || null
    selection.userData.device = selected
    home.filter(selected)
    fit(false, orient)
    if (!selected?.visible || !width || !height) return null
    const pin = marks.find(m => m.visible && m.userData.device === selected)?.userData
    if (pin) return { x: pin.x, y: pin.y }
    const p = selected.point.clone().project(camera)
    return { x: (1 + p.x) * width / 2, y: (1 - p.y) * height / 2 }
  }
  function clearSelection() {
    if (dead) return
    rig.stop()
    selected = selection.userData.device = null; selection.visible = false
    home.filter(null); tracker?.(null); request()
  }
  function update(states) {
    if (dead) return
    const changed = updateGarage(states)
    if (home.update(states) || changed) {
      renderer.shadowMap.needsUpdate = true
      home.filter(selected)
      for (const air of airflows) air.stopIfIdle()
      request()
    }
  }
  function top() { if (!dead) { topView = !topView; fit(false, topView) } }
  function reset() { topView = true; focus('全部', null, true) }

  try {
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    detail = createOverviewDetail(renderer)
    const canvas = renderer.domElement, gl = renderer.getContext()
    maxDimension = Math.min(renderer.capabilities.maxTextureSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE))
    const anisotropy = Math.max(1, renderer.capabilities.getMaxAnisotropy())
    for (const p of home.parts) {
      const { map, normalMap } = p.obj.material
      if (map) map.anisotropy = anisotropy
      if (normalMap) normalMap.anisotropy = anisotropy
    }
    el.style.touchAction = 'none'
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none'
    canvas.setAttribute('aria-label', '住宅模型，点选设备查看状态')
    renderer.outputColorSpace = T.SRGBColorSpace
    renderer.toneMapping = T.NeutralToneMapping
    renderer.toneMappingExposure = 1.04
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
    light.castShadow = true
    light.shadow.mapSize.setScalar(Math.min(2048, maxDimension))
    Object.assign(light.shadow.camera, { near: 0.5, far: 42, left: -modelSpan, right: modelSpan, top: modelSpan, bottom: -modelSpan })
    scene.add(model, sky, light, light.target, fill)
    const environment = new RoomEnvironment(), pm = new T.PMREMGenerator(renderer)
    try { env = pm.fromScene(environment, 0.04) } finally { environment.dispose(); pm.dispose() }
    scene.environment = env.texture
    bounds = new T.Box3().setFromObject(model)

    selection = { visible: false, userData: { device: null }, position: v() }
    for (const device of home.byKey.values()) marks.push({ visible: false, userData: { device } })
    maps.glow = bloomTexture()
    for (const d of home.byTag.values()) {
      for (const emitter of d.emitters) {
        const m = new T.Sprite(new T.SpriteMaterial({
          map: maps.glow, transparent: true, depthTest: true, depthWrite: false, toneMapped: false, blending: T.AdditiveBlending,
        }))
        m.position.copy(emitter.p); m.userData.diameter = emitter.diameter
        m.userData.device = d; m.visible = false; m.renderOrder = 997
        glows.push(m); scene.add(m)
      }
    }

    el.append(canvas)
    if (typeof document !== 'undefined' && document.createElement && el.ownerDocument) {
      overlays = document.createElement('div')
      overlays.className = 'overlays'
      el.append(overlays)
      for (const d of home.byKey.values()) {
        if (d.kind !== 'climate') continue
        const air = makeAirflow(overlays, d, motion)
        if (air) airflows.push(air)
      }
      for (const mark of marks) {
        const d = mark.userData.device
        if (!d) continue
        const btn = document.createElement('button')
        btn.type = 'button'; btn.className = 'pin'; btn.dataset.key = d.key; btn.hidden = true
        btn.style.touchAction = 'none'
        btn.addEventListener('click', e => {
          e.stopPropagation()
          if (e.detail === 0 && !btn.hidden && d.visible && d.present) { gestures?.forget(); onPick?.(d.key) }
        }, { signal: events.signal })
        pinButtons.set(mark, btn); overlays.append(btn)
      }
    }

    const opts = { signal: events.signal }
    gestures = sceneGestures(el, canvas, rig, ({ x, y }, type, double, prior) => {
      if (double && prior?.room) { onPick?.(null, prior.room, false, true, prior.point); return }
      if (double) { onPick?.(null, null, true); return }
      let nearest = null, best = type === 'touch' ? 11 : 6
      for (const air of airflows) {
        const distance = air.distance(x, y)
        if (distance < best) { best = distance; nearest = air }
      }
      const icon = pickedMarker(marks, selection, x, y, nearest ? Math.min(7, best + 1) : type === 'mouse' ? 17 : 26)
      if (icon) { onPick?.(icon.key); return }
      if (nearest) { onPick?.(nearest.key); return }
      ray.setFromCamera(new T.Vector2(2 * x / width - 1, 1 - 2 * y / height), camera)
      const { device, point } = hitSurface(home, ray, garageRoom)
      if (garage && garageBounds && ray.ray.intersectsBox(garageBounds)) {
        const limit = point ? ray.ray.origin.distanceTo(point) + 0.002 : Infinity
        const hit = pickGarage(limit)
        if (hit && hit.distance <= limit) {
          const d = [carDevice, chargerDevice].find(item => item?.present && item.pickMesh.includes(hit.object))
          if (d) onPick?.(d.key)
          else onPick?.(null, garageRoom)
          return
        }
      }
      if (device) { onPick?.(device.key); return }
      const hitRoom = displayRoom(home.roomAt(point))
      if (pickedMarker(marks, selection, x, y, type === 'mouse' ? 21 : 30)) return
      onPick?.(null, hitRoom, hitRoom === null && rig.standard())
      return hitRoom ? { room: hitRoom, point: point.clone() } : true
    }, events.signal)

    window.addEventListener('resize', resize, opts)
    canvas.addEventListener('webglcontextrestored', () => { renderer.shadowMap.needsUpdate = true; request() }, opts)
    observer = new ResizeObserver(resize); observer.observe(el)
    if (typeof IntersectionObserver !== 'undefined') {
      intersect = new IntersectionObserver(entries => {
        if (entries.length) visible = entries[entries.length - 1].isIntersecting
        if (visible) request()
      })
      intersect.observe(el)
    }
    home.update({}); home.filter(null); resize()
    const hour = new Date().getHours()
    night(hour >= 18 || hour < 6)
    return { update, focus, top, reset, markers, night, track, clearSelection, panorama, destroy, windowShade: solar?.windowShade }
  } catch (error) {
    destroy()
    throw error
  }
}
