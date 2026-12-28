import * as T from 'three'

// Down-facing lamps only bounce a small part of their output back onto
// the ceiling. Limit highlights near diffusers and preserve coloured light.
export const ceilingBounce = /* glsl */`
 float peak=max(flux.r,max(flux.g,flux.b));
 #ifdef TOUR_CEILING
  flux*=(.059+.083*peak/(peak+23.))/(1.+.03*peak);
 #else
  if(!isOrthographic){
   float upper=smoothstep(1.1,2.4,homeWorld.y);
   flux*=mix(.58,.26,upper)/(1.+.14*peak);
  }
 #endif
`

// Config-driven indoor ceiling generator. Uses explicit tour.ceilings when
// provided, or automatically caps every floor slab at ceilingHeight.
export function tourCeiling(slabs, ceilingSpecs = [], defaultHeight = 2.65) {
  const pos = [], color = [], index = []
  function vertex(x, y, z, value) {
    const i = pos.length / 3
    pos.push(x, y, z)
    color.push(value, value, value)
    return i
  }
  function quad(a, b, c, d) { index.push(a, b, c, a, c, d) }
  const shade = d => 1 - 0.24 * Math.exp(-Math.abs(d) * 10) - 0.08 * Math.exp(-Math.abs(d) * 2.8)
  function ticks(lo, hi) {
    const span = hi - lo
    const n = Math.max(1, Math.ceil(span / 0.24))
    const a = [lo]
    if (span > 0.16) a.push(lo + 0.03)
    for (let i = 1; i < n; i++) a.push(lo + span * i / n)
    if (span > 0.16) a.push(hi - 0.03)
    a.push(hi)
    return a
  }
  function panel(x, X, z, Z, h, value = 1) {
    const xs = ticks(x, X), zs = ticks(z, Z), stride = xs.length
    for (const [j, b] of zs.entries()) {
      for (const [i, a] of xs.entries()) {
        const edge = Math.min(a - x, X - a, b - z, Z - b)
        const k = vertex(a, h, b, value * shade(edge))
        if (i && j) quad(k - stride - 1, k - stride, k, k - 1)
      }
    }
  }
  function band(x0, z0, x1, z1, lo, hi, value = 0.94) {
    const a = vertex(x0, lo, z0, value * 0.9)
    const b = vertex(x1, lo, z1, value * 0.9)
    const c = vertex(x1, hi, z1, value)
    const d = vertex(x0, hi, z0, value)
    quad(a, b, c, d)
  }

  const specs = Array.isArray(ceilingSpecs) && ceilingSpecs.length
    ? ceilingSpecs
    : slabs.map(b => ({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, height: defaultHeight }))

  for (const s of specs) {
    const x0 = Math.min(s.x0, s.x1), x1 = Math.max(s.x0, s.x1)
    const z0 = Math.min(s.z0, s.z1), z1 = Math.max(s.z0, s.z1)
    const h = Number.isFinite(s.height) ? s.height : defaultHeight
    if (s.drop > 0 && x1 - x0 > 1.2 && z1 - z0 > 1.2) {
      const w = Math.min(0.42, (x1 - x0) * 0.18, (z1 - z0) * 0.18)
      const low = h - s.drop
      panel(x0 + w, x1 - w, z0 + w, z1 - w, h, 0.99)
      panel(x0, x1, z0, z0 + w, low, 0.96)
      panel(x0, x1, z1 - w, z1, low, 0.96)
      panel(x0, x0 + w, z0 + w, z1 - w, low, 0.96)
      panel(x1 - w, x1, z0 + w, z1 - w, low, 0.96)
      band(x0 + w, z0 + w, x1 - w, z0 + w, low, h)
      band(x1 - w, z0 + w, x1 - w, z1 - w, low, h)
      band(x1 - w, z1 - w, x0 + w, z1 - w, low, h)
      band(x0 + w, z1 - w, x0 + w, z0 + w, low, h)
    } else {
      panel(x0, x1, z0, z1, h, 0.98)
    }
  }

  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const material = new T.MeshStandardMaterial({
    name: 'Tour | Ceiling',
    color: 0xfaf8f5,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0,
    side: T.DoubleSide,
  })
  material.defines = { TOUR_CEILING: 1 }
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'TourCeiling'
  mesh.visible = false
  return mesh
}
