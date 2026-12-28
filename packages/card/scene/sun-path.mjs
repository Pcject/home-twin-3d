// Meeus / NOAA solar position, with the same apparent elevation convention
// as Astral. https://gml.noaa.gov/grad/solcalc/calcdetails.html
const rad = Math.PI / 180
const { sin, cos, tan, asin, atan2 } = Math

function refraction(h) {
  if (h > 85) return 0
  const u = tan(h * rad)
  if (h > 5) return (58.1 - 0.07 / u ** 2 + 0.000086 / u ** 4) / (3600 * u)
  if (h > -0.575) return (1735 + h * (-518.2 + h * (103.4 + h * (-12.79 + 0.711 * h)))) / 3600
  return -20.774 / (3600 * u)
}

// The preview follows the home's civil clock even on a phone in another
// time zone. Resolve the offset at local noon, including on a DST change day.
export function sunPath(config, now = new Date()) {
  const { latitude, longitude, time_zone: timeZone } = config || {}
  if (
    !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
    typeof timeZone !== 'string' || !timeZone || !Number.isFinite(now?.getTime?.())
  ) return null
  let clock
  try {
    clock = new Intl.DateTimeFormat('en-GB', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })
  } catch {
    return null
  }
  const parts = date => Object.fromEntries(clock.formatToParts(date).map(p => [p.type, p.value]))
  const local = parts(now)
  const midnight = Date.UTC(+local.year, local.month - 1, +local.day)
  const minute = local.hour * 60 + Number(local.minute)
  const offsetNow = midnight / 60000 + minute - Math.floor(now.getTime() / 60000)
  const sample = midnight + (720 - offsetNow) * 60000
  const t = parts(sample)
  const offset = (Date.UTC(+t.year, t.month - 1, +t.day, +t.hour, +t.minute) - sample) / 60000
  const lat = latitude * rad
  const base = (midnight - Date.UTC(2000, 0, 1, 12)) / 86400000

  function at(m) {
    if (!Number.isFinite(m) || m < 0 || m >= 1440) return null
    const utc = m - offset
    const c = (base + utc / 1440) / 36525
    const L = (280.46646 + c * (36000.76983 + 0.0003032 * c)) * rad
    const M = (357.52911 + c * (35999.05029 - 0.0001537 * c)) * rad
    const e = 0.016708634 - c * (0.000042037 + 0.0000001267 * c)
    const omega = (125.04 - 1934.136 * c) * rad
    const tilt = (23 + 26 / 60 + (21.448 - c * (46.815 + c * (0.00059 - 0.001813 * c))) / 3600 + 0.00256 * cos(omega)) * rad
    const center = sin(M) * (1.914602 - c * (0.004817 + 0.000014 * c)) + sin(2 * M) * (0.019993 - 0.000101 * c) + 0.000289 * sin(3 * M)
    const decl = asin(sin(tilt) * sin(L + rad * (center - 0.00569 - 0.00478 * sin(omega))))
    const y = tan(tilt / 2) ** 2
    const equation = y * sin(2 * L) - 2 * e * sin(M) + 4 * e * y * sin(M) * cos(2 * L) - 0.5 * y * y * sin(4 * L) - 1.25 * e * e * sin(2 * M)
    const hour = (utc / 4 + longitude - 180) * rad + equation
    const up = sin(lat) * sin(decl) + cos(lat) * cos(decl) * cos(hour)
    const h = asin(Math.max(-1, Math.min(1, up))) / rad
    const azimuth = (atan2(sin(hour), cos(hour) * sin(lat) - tan(decl) * cos(lat)) / rad + 180) % 360
    return { azimuth, elevation: h + refraction(h), strength: 1 }
  }

  const altitude = m => at(m).elevation
  let noon = 0
  for (let m = 60; m < 1440; m += 60) if (altitude(m) > altitude(noon)) noon = m
  let a = Math.max(0, noon - 60), b = Math.min(1439, noon + 60)
  while (a < b) {
    const mid = (a + b) >> 1
    if (altitude(mid) < altitude(mid + 1)) a = mid + 1
    else b = mid
  }
  noon = a
  if (altitude(noon) <= 0) return null

  function boundary(outside) {
    let inside = noon
    while (Math.abs(outside - inside) > 1) {
      const mid = (inside + outside) >> 1
      if (altitude(mid) > 0) inside = mid
      else outside = mid
    }
    return inside
  }
  return {
    date: [local.year, local.month, local.day].join('-'),
    now: minute,
    noon,
    start: boundary(-1),
    end: boundary(1440),
    at,
  }
}
