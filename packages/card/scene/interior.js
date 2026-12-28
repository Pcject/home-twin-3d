/** Generic interior finishes and optional precomputed AO02 contact visibility.
 * Households can extend this module via custom material hooks (see docs/recipes/custom-interior-finish.md).
 */
import * as T from 'three'

export function lightingBytes(buffer, offset) {
  if (!buffer || offset + 8 > buffer.byteLength) return 0
  const header = new DataView(buffer, offset)
  return header.getUint32(0) === 0x414f3032 ? header.getUint32(4, true) : 0
}

function bindVisibility(gltf, buffer) {
  const view = new DataView(buffer)
  const w = view.getUint16(40, true), h = view.getUint16(42, true), count = view.getUint32(44, true)
  const byNode = new Map()
  let cursor = 48
  for (let i = 0; i < count; i++) {
    const node = view.getUint16(cursor, true), size = view.getUint16(cursor + 2, true)
    byNode.set(node, new Uint16Array(buffer, cursor + 4, size * 2))
    cursor += 4 + size * 4
  }
  if (cursor + w * h !== buffer.byteLength) throw Error('室内光照图尺寸不符')
  gltf.scene.traverse(o => {
    if (!o.isMesh) return
    const id = gltf.parser.associations.get(o)?.nodes, coords = byNode.get(id)
    if (!coords) return
    const source = o.geometry
    if (source.attributes.position.count * 2 !== coords.length) throw Error('室内光照网格不符 ' + o.name)
    const g = new T.BufferGeometry()
    g.index = source.index
    Object.assign(g.attributes, source.attributes)
    g.boundingBox = source.boundingBox
    g.boundingSphere = source.boundingSphere
    g.setAttribute('indoorUV', new T.BufferAttribute(coords, 2))
    o.geometry = g
    byNode.delete(id)
  })
  if (byNode.size) throw Error('室内光照节点不符')
  const map = new T.DataTexture(new Uint8Array(buffer, cursor), w, h, T.RedFormat)
  map.name = 'Interior | Contact visibility'
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

function buildBounceGLSL(daylightZ) {
  const [s0, s1] = daylightZ?.south || [-1.0, 4.5]
  const [n0, n1] = daylightZ?.north || [3.5, 7.5]
  return /* glsl */`
uniform sampler2D indoorMap;
uniform float roomDay;
varying vec2 roomCoord;
float roomOcclusion(){
 if(roomCoord.x<.5)return roomCoord.y/255.;
 return texture2D(indoorMap,(roomCoord+.5)/vec2(textureSize(indoorMap,0))).r;
}
float windowLight(vec3 p){
 float south=smoothstep(${s0.toFixed(2)},${s1.toFixed(2)},p.z);
 float north=smoothstep(${n0.toFixed(2)},${n1.toFixed(2)},-p.z);
 return max(south,north);
}
`
}

const shadeGLSL = /* glsl */`
 #include <aomap_fragment>
 float occlusion=roomOcclusion();
 float soft=max(.15,pow(1.-.87*occlusion,1.62));
 #ifdef TOUR_CEILING
  float glass=windowLight(homeWorld);
  vec3 skyBounce=mix(vec3(.78,.80,.84),vec3(.62,.82,.97),glass);
  reflectedLight.indirectDiffuse*=mix(vec3(.96,.935,.91),skyBounce,roomDay);
  reflectedLight.directDiffuse*=mix(.85,.34,roomDay);
 #else
  float sun=windowLight(homeWorld)*roomDay;
  vec3 skyBounce=mix(vec3(.96,.935,.91),vec3(1.18,1.26,1.35),sun);
  reflectedLight.indirectDiffuse*=soft*skyBounce;
  reflectedLight.directDiffuse*=mix(1.,soft,.28);
 #endif
`

function finishGenericWalls(model) {
  const plaster = new T.MeshStandardMaterial({
    name: 'Walls | Pale ivory',
    color: 0xfffefd,
    roughness: 0.92,
    metalness: 0,
    side: T.DoubleSide,
    emissive: 0xf7fbff,
    emissiveIntensity: 0.34,
  })
  const wallPattern = /^(?:Cut_[NEWS]_)?(?:Wall|Head|Plinth|Coping|Lintel)(?:\.\d+)?/i
  model.traverse(obj => {
    if (!obj.isMesh) return
    const name = obj.userData.name || obj.name
    const mName = obj.material?.name || ''
    if (mName === 'Warm plaster' || (wallPattern.test(name) && !mName.includes('Tile') && !mName.includes('Glass'))) {
      obj.material = plaster
    }
  })
  return night => {
    plaster.emissiveIntensity = night ? 0.11 : 0.34
  }
}

export function finishInterior(gltf, lighting = null, interiorConfig = {}) {
  const model = gltf.scene
  const wallNight = finishGenericWalls(model)
  const map = lighting?.byteLength ? bindVisibility(gltf, lighting) : null
  const uniforms = { indoorMap: { value: map }, roomDay: { value: 1 } }
  const bounce = buildBounceGLSL(interiorConfig?.daylightZ)

  function lightingHook(material, shader) {
    if (!map || !material?.isMeshStandardMaterial) return
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = 'attribute vec2 indoorUV;\nvarying vec2 roomCoord;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nroomCoord=indoorUV;')
    shader.fragmentShader = bounce + '\n' +
      shader.fragmentShader.replace('#include <aomap_fragment>', shadeGLSL)
  }

  return {
    map,
    lighting: lightingHook,
    night(enabled) {
      uniforms.roomDay.value = enabled ? 0 : 1
      wallNight(enabled)
    },
  }
}
