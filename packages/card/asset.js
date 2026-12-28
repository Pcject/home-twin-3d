import { gcm } from '@noble/ciphers/aes.js'

export async function decode(bytes, unlock) {
  if (unlock) {
    const key = Uint8Array.from(atob(unlock.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
    try { bytes = gcm(key, bytes.subarray(0, 12)).decrypt(bytes.subarray(12)) }
    finally { key.fill(0) }
  }
  const raw = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const length = new DataView(raw).getUint32(0, true)
  const data = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, length)))
  return { ...data, glb: raw.slice(4 + length) }
}
