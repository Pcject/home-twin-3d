// Export geometry in GLTFLoader vertex order, matching finishInterior's per-node UVs.
import { readFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// GLTFLoader requests image decoding for embedded textures. Only geometry is baked.
globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} })
globalThis.ProgressEvent = class {}
const bytes = readFileSync(0)
const { scene, parser } = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''
)
scene.updateMatrixWorld()

function xyz(attribute) {
  const data = new Float32Array(attribute.count * 3)
  for (let i = 0; i < attribute.count; i++) {
    data[3 * i] = attribute.getX(i)
    data[3 * i + 1] = attribute.getY(i)
    data[3 * i + 2] = attribute.getZ(i)
  }
  return data
}

const output = []
scene.traverse(mesh => {
  if (!mesh.isMesh || mesh.material.transparent || mesh.isSkinnedMesh) return
  const index = parser.associations.get(mesh)?.nodes
  // Multiple primitives share one node, with no stable per-primitive ID in AO02.
  if (index === undefined) return
  const geometry = mesh.geometry
  if (!geometry.attributes.normal) geometry.computeVertexNormals()
  const { position, normal } = geometry.attributes
  const indices = geometry.index ? Uint32Array.from(geometry.index.array)
    : Uint32Array.from({ length: position.count }, (_, i) => i)
  const origin = new Vector3(), rotation = new Quaternion(), scale = new Vector3()
  mesh.matrixWorld.decompose(origin, rotation, scale)
  const header = Uint32Array.of(index, position.count, indices.length)
  const transform = Float32Array.of(...origin, ...rotation, ...scale)
  for (const data of [header, transform, xyz(position), xyz(normal), indices]) {
    output.push(Buffer.from(data.buffer))
  }
})
process.stdout.write(Buffer.concat(output))
