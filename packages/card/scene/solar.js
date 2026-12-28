import * as T from 'three'

const radians = T.MathUtils.degToRad

// HA azimuth is clockwise from true north. The plan's -Z axis has
// its own signed bearing. A directional light points *from* this vector.
export function sunVector(azimuth, elevation, north = 0) {
  const a = radians(azimuth - north), h = radians(elevation)
  return new T.Vector3(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h))
}

// Local metre offsets only. Near buildings are solids; distant skylines are vertical silhouettes.
export function siteGeometry(site) {
  const positions = [], indices = []
  function quad(a, b, c, d) {
    const k = positions.length / 3
    positions.push(...a, ...b, ...c, ...d)
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  for (const [x, X, z, Z, h] of site?.blocks || []) {
    const corners = [[x, z], [x, Z], [X, Z], [X, z]]
    for (let i = 0; i < 4; i++) {
      const [a, b] = corners[i], [c, d] = corners[(i + 1) % 4]
      quad([a, -10, b], [a, h, b], [c, h, d], [c, -10, d])
    }
    quad([x, h, z], [x, h, Z], [X, h, Z], [X, h, z])
  }
  for (const { eye: [x, y, z], spans } of site?.horizons || []) {
    function roof(a, h, range) {
      return [x + range * Math.sin(radians(a)), y + range * Math.tan(radians(h)), z - range * Math.cos(radians(a))]
    }
    for (const [a, b, l, m, r, range] of spans || []) {
      const left = roof(a, l, range), mid = roof((a + b) / 2, m, range), right = roof(b, r, range)
      for (const [p, q] of [[left, mid], [mid, right]]) quad(p, q, [q[0], -10, q[2]], [p[0], -10, p[2]])
    }
  }
  const shape = new T.BufferGeometry()
  shape.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  shape.setIndex(indices)
  return shape
}

function cutFaces(parts) {
  const pos = [], index = [], v = new T.Vector3()
  for (const { obj } of parts) {
    const g = obj.geometry, k = pos.length / 3, p = g.attributes.position
    obj.updateWorldMatrix(true, false)
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(obj.matrixWorld)
      pos.push(v.x, v.y, v.z)
    }
    for (let i = 0; i < (g.index?.count ?? p.count); i++) index.push(k + (g.index ? g.index.getX(i) : i))
  }
  const shape = new T.BufferGeometry()
  shape.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  shape.setIndex(index)
  return shape
}

export function solarShadows(site, home, ceiling, garageBounds = null) {
  const group = new T.Group()
  group.name = 'Solar occluders'
  group.visible = false
  const fixed = home.parts.filter(p => p.cut && !p.device && p.obj.castShadow)
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    colorWrite: false,
    depthWrite: false,
    vertexShader: 'void main(){gl_Position=vec4(2.,2.,2.,1.);}',
    fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
  })
  function add(name, geometry) {
    const mesh = new T.Mesh(geometry, mat)
    mesh.name = name
    mesh.castShadow = true
    group.add(mesh)
    return mesh
  }
  const blocks = siteGeometry(site), walls = cutFaces(fixed)
  const surroundings = add('Solar surroundings', blocks)
  add('Solar cut faces', walls)
  if (ceiling?.geometry) add('Solar ceiling', ceiling.geometry)
  let parking = null
  if (garageBounds && !garageBounds.isEmpty()) {
    const { min, max } = garageBounds
    parking = new T.BoxGeometry(max.x - min.x + 0.04, 3, max.z - min.z + 0.04)
    parking.translate((min.x + max.x) / 2, 1.2, (min.z + max.z) / 2)
    add('Solar garage', parking)
  }
  const view = daylightView(blocks)
  group.add(view.group)

  let cached
  function windowShade({ azimuth, elevation }) {
    if (!site?.windows?.length) return []
    if (cached?.azimuth === azimuth && cached?.elevation === elevation) return cached.rows
    const dir = sunVector(azimuth, elevation, site.north || 0)
    const ray = new T.Raycaster(undefined, dir)
    const rows = [], hits = []
    for (const [label, face, a, b, plane, low, high] of site.windows) {
      if ((face === 'N' && dir.z >= 0) || (face === 'S' && dir.z < 0)) continue
      const lateral = face === 'E' || face === 'W'
      if ((face === 'E' && dir.x <= 0) || (face === 'W' && dir.x >= 0)) {
        rows.push([label, '背阳'])
        continue
      }
      let blocked = 0
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 3; j++) {
          const t = T.MathUtils.lerp(a, b, i / 6)
          ray.ray.origin.set(lateral ? plane : t, T.MathUtils.lerp(low, high, j / 2), lateral ? t : plane)
          hits.length = 0
          if (ray.intersectObject(surroundings, false, hits).length) blocked++
        }
      }
      rows.push([label, blocked === 21 ? '全部遮挡' : blocked ? '部分遮挡' : '无遮挡'])
    }
    cached = { azimuth, elevation, rows }
    return rows
  }

  return {
    group,
    view,
    windowShade,
    enable(active) {
      if (active === group.visible) return
      group.visible = active
      for (const { obj } of fixed) obj.castShadow = !active
    },
    dispose() {
      view.dispose()
      mat.dispose()
      blocks.dispose()
      walls.dispose()
      parking?.dispose()
    },
  }
}

function daylightView(blocks) {
  const group = new T.Group()
  group.name = 'Daylight view'
  group.visible = false
  const uniforms = { toSun: { value: new T.Vector3() }, clearSky: { value: 0 }, lightLevel: { value: 0 } }
  const vertexShader = `
    varying vec3 world;
    void main(){
      world=position;
      gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`
  const common = `
    uniform vec3 toSun;
    uniform float clearSky,lightLevel;
    varying vec3 world;
    float variation(vec2 p){
      vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    vec3 haze(){
      return mix(vec3(.90,.55,.37),vec3(.84,.91,.98),lightLevel);
    }
    vec3 horizon(vec3 sky,vec3 ray){
      float h=smoothstep(-.11,.012,ray.y);
      vec3 ground=mix(vec3(.18,.23,.18),vec3(.44,.52,.46),smoothstep(-.48,.0,ray.y));
      return mix(ground,sky,h)*(.62+.42*lightLevel);
    }`
  function add(geometry, source) {
    const mat = new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader,
      uniforms,
      fragmentShader: common + '\nvoid main(){\n' + source + '\n#include <colorspace_fragment>\n}',
    })
    const mesh = new T.Mesh(geometry, mat)
    mesh.renderOrder = 980
    group.add(mesh)
  }
  const dome = new T.SphereGeometry(600, 32, 16)
  add(dome, `
    vec3 ray=normalize(world-cameraPosition);
    float height=smoothstep(.0,.9,ray.y);
    vec3 blue=mix(vec3(.58,.66,.76),vec3(.18,.48,.90),clearSky);
    vec3 sky=mix(haze(),blue,height);
    float angle=length(ray-toSun);
    float glare=.38*exp(-angle*4.)+.7*exp(-angle*28.)+1.-smoothstep(.003,.006,angle);
    sky+=vec3(1.,.90,.72)*glare*clearSky;
    gl_FragColor=vec4(horizon(sky,ray),1.);`)
  if (blocks.attributes.position.count > 0) {
    add(blocks, `
      vec3 ray=world-cameraPosition;
      float range=length(ray);
      vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
      float lit=max(0.,dot(normal,toSun))*clearSky;
      bool tower=range>235.;
      float along=abs(normal.x)>.7?world.z:world.x;
      vec2 uv=vec2(along,world.y+10.)/(tower?vec2(1.66,4.1):vec2(2.7,3.05));
      vec2 q=abs(fract(uv)-.5);
      vec2 aa=min(fwidth(uv),vec2(.25))+.002;
      float tint=variation(floor(uv));
      vec3 glass=vec3(.12,.22,.32)+.18*tint+.04*normal.x;
      float bay=abs(fract((along+12.5)/15.)-.5);
      float pier=smoothstep(.24,.26,bay);
      float reveal=smoothstep(.07,.09,bay)*(1.-smoothstep(.15,.16,bay));
      vec2 pane=1.-smoothstep(vec2(.41,.34)-aa,vec2(.41,.34)+aa,q);
      float post=smoothstep(.012,.04,q.x);
      float line=1.-smoothstep(.42,.48,q.y);
      vec3 stone=mix(vec3(.75,.70,.64),vec3(.62,.53,.46),pier);
      vec3 face=mix(stone,glass,post*pane.x*pane.y*(1.-pier));
      face*=1.-.45*reveal;
      face=mix(vec3(.32,.30,.29),face,line);
      if(tower)face=mix(glass,vec3(.43,.57,.71),.38+.18*(1.-line));
      face*=.73+.17*normal.x+.45*lit;
      float mist=clamp(.26+range*.0013+.16*(1.-clearSky),.22,.8);
      face=mix(face,haze(),mist);
      face=mix(face,haze(),smoothstep(.0,.042,-ray.y/range)*.55);
      gl_FragColor=vec4(horizon(face,ray/range),1.);`)
  }
  return {
    group,
    update(dir, strength, day) {
      uniforms.toSun.value.copy(dir)
      uniforms.clearSky.value = strength
      uniforms.lightLevel.value = day
    },
    dispose() {
      dome.dispose()
      for (const m of group.children) m.material.dispose()
    },
  }
}
