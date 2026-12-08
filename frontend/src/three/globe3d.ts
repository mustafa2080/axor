import { AdditiveBlending, BackSide, BufferGeometry, Color, Float32BufferAttribute, Group, Line, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Points, QuadraticBezierCurve3, ShaderMaterial, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { landDots } from '../public/world/land-mask.ts'

// الكرة الأرضية كمجسّم حقيقي: كرة غامقة، اليابسة نقط من قناع يدوي منخفض الدقة (land-mask.ts، من غير خرايط
// ولا بيانات من برّه)، خطوط طول وعرض، هالة جوّ (shader بسيط)، علامات النقط، وأقواس بين كل نقطتين متتاليتين.

export interface GlobeMarker {
  id: string
  lat: number
  lon: number
}

export interface Globe3D {
  readonly group: Group
  /** خط الطول والعرض اللي قدّام الكاميرا (درجات). */
  setRotation(lon: number, lat: number): void
  setSelected(id: string | null): void
  /** علامات النقط (للـ raycast): `userData.id`. */
  readonly markers: readonly Mesh[]
  update(time: number, live: boolean): void
}

const RAD = Math.PI / 180

export function geoVector(lat: number, lon: number, radius = 1): Vector3 {
  const cos = Math.cos(lat * RAD)
  return new Vector3(cos * Math.sin(lon * RAD) * radius, Math.sin(lat * RAD) * radius, cos * Math.cos(lon * RAD) * radius)
}

const DOT_VERTEX = `
uniform float size;
varying float facing;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 normalView = normalize(normalMatrix * normalize(position));
  facing = dot(normalView, normalize(-mv.xyz));
  gl_PointSize = size / -mv.z;
  gl_Position = projectionMatrix * mv;
}`
const DOT_FRAGMENT = `
uniform vec3 color;
varying float facing;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5 || facing < 0.0) discard;
  float alpha = smoothstep(0.5, 0.25, d) * (0.35 + 0.65 * smoothstep(0.0, 0.6, facing));
  gl_FragColor = vec4(color, alpha);
}`
const BODY_VERTEX = `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`
const BODY_FRAGMENT = `
uniform vec3 color;
uniform vec3 rim;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float edge = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0), 2.4);
  float light = 0.55 + 0.45 * clamp(dot(normalize(vNormal), normalize(vec3(-0.5, 0.6, 0.7))), 0.0, 1.0);
  gl_FragColor = vec4(mix(color * 2.2 * light + rim * 0.05, rim, edge * 0.75), 1.0);
}`
const ATMOSPHERE_VERTEX = `
varying vec3 vNormal;
void main() {
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const ATMOSPHERE_FRAGMENT = `
uniform vec3 color;
varying vec3 vNormal;
void main() {
  float glow = pow(clamp(0.62 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 2.6);
  gl_FragColor = vec4(color, 1.0) * glow * 0.9;
}`

export function createGlobe(points: readonly GlobeMarker[], colors: { body: Color; land: Color; accent: Color; line: Color }, landStep: number, dotSize: number): Globe3D {
  const group = new Group()
  const spin = new Group()
  group.add(spin)

  // جسم الكرة: كحلي غامق بحافة مضيّة (fresnel) عشان تبان كرة مش قرص.
  const body = new ShaderMaterial({ uniforms: { color: { value: colors.body }, rim: { value: colors.accent } }, vertexShader: BODY_VERTEX, fragmentShader: BODY_FRAGMENT })
  group.add(new Mesh(new SphereGeometry(1, 48, 32), body))

  // اليابسة.
  const dots = landDots(landStep)
  const positions: number[] = []
  for (let i = 0; i < dots.length; i += 2) {
    const v = geoVector(dots[i] ?? 0, dots[i + 1] ?? 0, 1.006)
    positions.push(v.x, v.y, v.z)
  }
  const land = new BufferGeometry()
  land.setAttribute('position', new Float32BufferAttribute(positions, 3))
  const landMaterial = new ShaderMaterial({ uniforms: { size: { value: dotSize }, color: { value: colors.land } }, vertexShader: DOT_VERTEX, fragmentShader: DOT_FRAGMENT, transparent: true, depthWrite: false })
  spin.add(new Points(land, landMaterial))

  // خطوط الطول والعرض.
  const grid: number[] = []
  const push = (a: Vector3, b: Vector3) => grid.push(a.x, a.y, a.z, b.x, b.y, b.z)
  for (let lat = -60; lat <= 60; lat += 30) for (let lon = -180; lon < 180; lon += 6) push(geoVector(lat, lon, 1.003), geoVector(lat, lon + 6, 1.003))
  for (let lon = -180; lon < 180; lon += 30) for (let lat = -84; lat < 84; lat += 6) push(geoVector(lat, lon, 1.003), geoVector(lat + 6, lon, 1.003))
  const gridGeometry = new BufferGeometry()
  gridGeometry.setAttribute('position', new Float32BufferAttribute(grid, 3))
  spin.add(new LineSegments(gridGeometry, new LineBasicMaterial({ color: colors.line, transparent: true, opacity: 0.22 })))

  // الهالة.
  const atmosphere = new Mesh(new SphereGeometry(1.14, 32, 24), new ShaderMaterial({ uniforms: { color: { value: colors.accent } }, vertexShader: ATMOSPHERE_VERTEX, fragmentShader: ATMOSPHERE_FRAGMENT, side: BackSide, blending: AdditiveBlending, transparent: true, depthWrite: false }))
  group.add(atmosphere)

  // العلامات والأقواس.
  const markerGeometry = new SphereGeometry(0.03, 16, 12)
  const markers = points.map((point) => {
    const marker = new Mesh(markerGeometry, new MeshBasicMaterial({ color: colors.accent }))
    marker.position.copy(geoVector(point.lat, point.lon, 1.012))
    marker.userData.id = point.id
    spin.add(marker)
    return marker
  })
  const pulses: { mesh: Mesh; curve: QuadraticBezierCurve3; offset: number }[] = []
  const pulseGeometry = new SphereGeometry(0.016, 10, 8)
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length]
    if (next === undefined || next === point) return
    const from = geoVector(point.lat, point.lon, 1.012)
    const to = geoVector(next.lat, next.lon, 1.012)
    const mid = from.clone().add(to).multiplyScalar(0.5)
    const lift = 1.15 + from.distanceTo(to) * 0.28
    mid.normalize().multiplyScalar(lift)
    const curve = new QuadraticBezierCurve3(from, mid, to)
    spin.add(new Line(new BufferGeometry().setFromPoints(curve.getPoints(40)), new LineBasicMaterial({ color: colors.accent, transparent: true, opacity: 0.55 })))
    const mesh = new Mesh(pulseGeometry, new MeshBasicMaterial({ color: 0xffffff }))
    mesh.position.copy(curve.getPoint(0.5))
    spin.add(mesh)
    pulses.push({ mesh, curve, offset: index / points.length })
  })

  // مدارين رفيعين مايلين حوالين الكرة، وعلى كل واحد نقطة ضي بتلف (حركة باينة حتى لو الزائر ما لمسش حاجة).
  const orbits: { ring: Group; dot: Mesh; radius: number; speed: number; offset: number }[] = []
  for (const [radius, tiltX, tiltZ, speed, offset] of [
    [1.3, 1.25, 0.32, 0.55, 0],
    [1.46, 1.42, -0.4, -0.38, 2.1],
  ] as const) {
    const ring = new Group()
    ring.rotation.set(tiltX, 0, tiltZ)
    ring.add(new Mesh(new TorusGeometry(radius, 0.004, 6, 120), new MeshBasicMaterial({ color: colors.accent, transparent: true, opacity: 0.5, depthWrite: false })))
    const dot = new Mesh(new SphereGeometry(0.026, 12, 10), new MeshBasicMaterial({ color: 0xffffff }))
    dot.position.set(Math.cos(offset) * radius, Math.sin(offset) * radius, 0)
    ring.add(dot)
    group.add(ring)
    orbits.push({ ring, dot, radius, speed, offset })
  }

  let selected: string | null = null
  return {
    group,
    markers,
    setRotation(lon, lat) {
      spin.rotation.set(lat * RAD, -lon * RAD, 0)
    },
    setSelected(id) {
      selected = id
      for (const marker of markers) marker.scale.setScalar(marker.userData.id === id ? 2.1 : 1)
    },
    update(time, live) {
      if (!live) return
      for (const pulse of pulses) pulse.mesh.position.copy(pulse.curve.getPoint((time * 0.22 + pulse.offset) % 1))
      for (const orbit of orbits) {
        const angle = orbit.offset + time * orbit.speed
        orbit.dot.position.set(Math.cos(angle) * orbit.radius, Math.sin(angle) * orbit.radius, 0)
      }
      for (const marker of markers) if (marker.userData.id === selected) marker.scale.setScalar(2.1 + Math.sin(time * 4) * 0.25)
    },
  }
}
