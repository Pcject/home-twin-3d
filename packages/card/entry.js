import { decode } from './asset.js'
export { mount } from './card.js'

export async function load(unlock, signal) {
  const response = await fetch(new URL('model.bin', import.meta.url), { mode: 'same-origin', cache: 'no-cache', signal })
  if (!response.ok) throw Error('模型资源不可用')
  return decode(new Uint8Array(await response.arrayBuffer()), unlock)
}
