// World axes are east (+X), up (+Y), and north (-Z).
// A fixed equinox path repeats once per simulated day.
export function setSunDirection(target, dayFraction, latitude) {
  const hourAngle = (dayFraction - 0.5) * 2 * Math.PI
  const lat = latitude * Math.PI / 180
  const east = -Math.sin(hourAngle)
  const up = Math.cos(lat) * Math.cos(hourAngle)
  const north = -Math.sin(lat) * Math.cos(hourAngle)
  return target.set(east, up, -north).normalize()
}
