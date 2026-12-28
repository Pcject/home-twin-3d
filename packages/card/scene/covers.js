import { Box3, MathUtils } from 'three'

const { clamp, lerp } = MathUtils
const validPct = x => x !== null && x !== undefined && x !== '' && Number.isFinite(+x)
const percent = x => clamp(+x / 100, 0, 1)

function initBlind(d) {
  const slats = d.parts.filter(p => /Venetian blind|Blind_Slat/i.test(p.name))
  slats.sort((a, b) => b.center.y - a.center.y)
  slats.forEach((p, i) => { p.slat = i })
  d.blindCount = slats.length
}

function blind(d, p, open, tilt) {
  const { obj, name } = p
  const top = d.originalTop - 0.006
  const low = Math.max(0.285, d.originalBottom ?? 0.285)
  const rail = lerp(low, top - 0.144, open)
  const n = d.blindCount, stack = 0.0039
  if (p.slat !== undefined) {
    const pitch = (top - low - 0.02) / n
    const hanging = top - (p.slat + 0.5) * pitch
    const folded = rail + 0.021 + (n - p.slat - 0.5) * stack
    const t = clamp(1 + (folded - hanging) / (pitch * 0.44), 0, 1)
    obj.position.y = Math.max(hanging, folded)
    const angle = tilt == null ? 1.18 : lerp(1.32, 0.08, tilt)
    obj.rotation.x = lerp(angle, 0, t * t * (3 - 2 * t))
    obj.scale.y *= 0.19
    obj.scale.z *= 2.18
  } else if (/Bottom rail|Blind_Rail/i.test(name)) {
    obj.position.y = rail
  } else if (/Venetian cord|Blind_Cord/i.test(name)) {
    obj.position.y = (top + rail) / 2
    obj.scale.y *= (top - rail) / Math.max(0.01, p.size.y)
  }
}

const box = new Box3()
function apply(d, open, tilt) {
  d.lift = open
  d.tilt = tilt
  d.box.makeEmpty()
  const isCurtain = p => /^(?:Cut_[NEWS]_)?(?:Drape|Curtain(?!Box)|Cover_Curtain)/i.test(p.name) || d.role === 'curtain'
  const isAirer = p => /^Drying_|^Cover_Airer/i.test(p.name) || d.role === 'airer'
  for (const p of d.parts) {
    const { obj, position, scale, name } = p
    obj.position.copy(position)
    obj.scale.copy(scale)
    if (d.blindCount) {
      blind(d, p, open, tilt)
    } else if (isAirer(p)) {
      const drop = (1 - open) * 1.12
      if (/Rail|Fixing|Rod|Bar/i.test(name) || d.parts.length === 1) obj.position.y -= drop
      if (/Lift|Cord|Cable/i.test(name)) {
        obj.position.y -= drop * 0.5
        obj.scale.y *= 1 + drop / Math.max(0.01, p.size.y)
      }
    } else if (isCurtain(p)) {
      const axis = d.originalSize?.z > d.originalSize?.x ? 'z' : 'x'
      const mid = d.originalCenter[axis]
      const edge = p.center[axis] + (p.center[axis] < mid ? -0.5 : 0.5) * p.size[axis]
      const factor = lerp(Math.max(0.18, Math.abs(mid - edge) / Math.max(0.05, p.size[axis])), 1, open)
      obj.position[axis] = edge + (position[axis] - edge) * factor
      obj.scale[axis] *= factor
    }
    obj.updateMatrix()
    d.box.union(box.setFromObject(obj))
  }
  d.box.getCenter(d.point)
  if (d.parts[0] && isCurtain(d.parts[0])) box.setFromObject(d.parts[0].obj).getCenter(d.point)
  if (d.parts[0] && isAirer(d.parts[0])) d.point.y = d.box.min.y + 0.014
  if (d.anchor) { d.point.x = d.anchor.x; d.point.z = d.anchor.z }
}

export function createCoverMotion(motion) {
  const moves = new Map()
  function update(d, a, state) {
    if (!d.parts.length) return
    if ((d.role === 'blind' || d.parts.some(p => /Venetian blind|Blind_Slat/i.test(p.name))) && !d.blindCount) {
      initBlind(d)
    }
    if (d.offline) { moves.delete(d); return }
    const moving = state === 'opening' || state === 'closing'
    const goal = validPct(a.current_position) ? percent(a.current_position)
      : state === 'closed' ? 0 : state === 'open' ? 1 : null
    if (goal === null) return
    const tilt = validPct(a.current_tilt_position) ? percent(a.current_tilt_position) : d.tilt ?? null
    const old = moves.get(d)
    if (old && old.goal === goal && old.tilt === tilt) return
    if (d.lift === undefined || !motion) {
      moves.delete(d)
      apply(d, goal, tilt)
      return
    }
    const span = Math.max(Math.abs(goal - d.lift), Math.abs((tilt ?? 0) - (d.tilt ?? tilt ?? 0)))
    if (span < 1e-6) { moves.delete(d); apply(d, goal, tilt); return }
    moves.set(d, {
      from: d.lift, goal, angle: d.tilt ?? tilt, tilt,
      start: performance.now(), duration: clamp(120 + span * 900, 130, 1020), moving,
    })
  }
  function animate(now) {
    for (const [d, m] of moves) {
      const t = clamp((now - m.start) / m.duration, 0, 1)
      const eased = m.moving ? t * (2 - t) : t * t * (3 - 2 * t)
      apply(d, lerp(m.from, m.goal, eased), m.tilt === null ? null : lerp(m.angle, m.tilt, eased))
      if (t === 1) moves.delete(d)
    }
    return moves.size > 0
  }
  return {
    update,
    animate,
    get moving() { return moves.size > 0 },
    dispose() { moves.clear() },
  }
}
