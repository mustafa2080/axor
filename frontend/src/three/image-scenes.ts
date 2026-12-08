import { AdditiveBlending, BoxGeometry, BufferGeometry, EdgesGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PlaneGeometry, Points, TorusGeometry } from 'three'
import type { Object3D, ShaderMaterial } from 'three'
import { DISTANCE, FOV, VIEW_HEIGHT, crystal, hash, network, pointsMaterial, pulseMaterial } from './field-kit.ts'
import type { Shared } from './field-kit.ts'
import type { SceneHandle, SceneOptions } from './scenes.ts'
import { createStage, tokenColor } from './stage.ts'

// مشاهد 3D بتحل محل الصور الثابتة في صفحات العوالم (الصورة بتفضل fallback: من غير WebGL أو مع `?3d=off` أو «تقليل
// الحركة» بيتعرض إطار ثابت). كل مشهد بيتبني بالكود (من غير ملفات موديلات) على نفس أدوات `field-kit` وبنفس حارس الإطارات
// والإيقاف برّه الشاشة بتاع `createStage`، وبيتحمّل بـ import ديناميكي بعد ما المكان يقرّب من الشاشة.

export type ImageSceneName = 'neural-network' | 'hologram-dashboard' | 'crystal-lattice' | 'shipment-route' | 'vision-rings'

export interface ImageSceneOptions extends SceneOptions {
  scene: ImageSceneName
}

interface Built {
  object: Object3D
  /** بيحرّك المشهد عند الزمن ده (ثابت 12 لما مفيش حركة). */
  frame: (time: number) => void
  /** نص العرض والارتفاع اللي المشهد محتاجهم عشان يبان كله (بوحدات المشهد قبل التكبير). */
  extent: { x: number; y: number }
}
type Build = (shared: Shared, low: boolean) => Built

const glow = (shared: Shared, opacity: number) => new MeshBasicMaterial({ color: shared.accent, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })
const stroke = (shared: Shared, opacity: number) => new LineBasicMaterial({ color: shared.accent, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })

function dots(shared: Shared, positions: number[], size: number): Points {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('aSeed', new Float32BufferAttribute(Array.from({ length: positions.length / 3 }, (_, i) => hash(i + 77)), 1))
  return new Points(geometry, pointsMaterial(shared, size, 1))
}

function lines(positions: number[], material: LineBasicMaterial): LineSegments {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  return new LineSegments(geometry, material)
}

/** شبكة عصبية على شكل مخ بتلف، بنواة بلورية في النص وحلقة بيانات بتدور حواليه. */
const buildNeural: Build = (shared, low) => {
  const root = new Group()
  const brain = new Group()
  root.add(brain)
  const positions: number[] = []
  const count = low ? 90 : 170
  for (let i = 0; i < count; i += 1) {
    const theta = hash(i + 11) * Math.PI * 2
    const phi = Math.acos(2 * hash(i + 511) - 1)
    const radius = 2.1 * (0.5 + 0.5 * Math.cbrt(hash(i + 911)))
    positions.push(radius * Math.sin(phi) * Math.cos(theta) * 1.45, radius * Math.cos(phi) * 0.95, radius * Math.sin(phi) * Math.sin(theta))
  }
  brain.add(network(positions, shared, 7, 1.15))
  const core = crystal(shared, 0.5, 1)
  brain.add(core)

  const orbit = new Group()
  orbit.rotation.x = Math.PI / 2.2
  root.add(orbit)
  const spinner = new Group()
  orbit.add(spinner)
  spinner.add(new Mesh(new TorusGeometry(3.4, 0.012, 6, low ? 72 : 144), glow(shared, 0.5)))
  const bits: number[] = []
  const bitCount = low ? 24 : 48
  for (let i = 0; i < bitCount; i += 1) {
    const angle = (i / bitCount) * Math.PI * 2
    bits.push(Math.cos(angle) * 3.4, Math.sin(angle) * 3.4, 0)
  }
  spinner.add(dots(shared, bits, 9))

  return {
    object: root,
    extent: { x: 3.6, y: 2.2 },
    frame: (time) => {
      brain.rotation.y = time * 0.18
      brain.rotation.x = Math.sin(time * 0.2) * 0.12
      core.scale.setScalar(1 + 0.08 * Math.sin(time * 1.6))
      core.rotation.y = -time * 0.5
      spinner.rotation.z = time * 0.3
    },
  }
}

/** لوحة تحكم هولوجرام: تلات ألواح زجاجية عايمة (أعمدة بتتحرك، رسم بياني بنبضة بتجري عليه، مقياس بيلف). */
const buildDashboard: Build = (shared, low) => {
  const root = new Group()
  const panelGeometry = new PlaneGeometry(2.6, 3.2)
  const edges = new EdgesGeometry(panelGeometry)
  const fill = glow(shared, 0.07)
  const outline = stroke(shared, 0.85)
  const panels: Group[] = []
  const panel = (x: number, z: number, yaw: number, scale: number): Group => {
    const group = new Group()
    group.add(new Mesh(panelGeometry, fill), new LineSegments(edges, outline))
    group.position.set(x, 0, z)
    group.rotation.y = yaw
    group.scale.setScalar(scale)
    root.add(group)
    panels.push(group)
    return group
  }
  const left = panel(-3.4, -0.4, 0.5, 0.9)
  const centre = panel(0, 0.5, 0, 1.15)
  const right = panel(3.4, -0.4, -0.5, 0.9)

  // اللوح الشمال: أعمدة.
  const barGeometry = new BoxGeometry(0.26, 1, 0.05)
  barGeometry.translate(0, 0.5, 0)
  const barMaterial = glow(shared, 0.6)
  const bars: Mesh[] = []
  for (let i = 0; i < 6; i += 1) {
    const bar = new Mesh(barGeometry, barMaterial)
    bar.position.set(-0.9 + i * 0.36, -1.1, 0.03)
    left.add(bar)
    bars.push(bar)
  }
  left.add(lines([-1.05, -1.1, 0.02, 1.05, -1.1, 0.02, -1.0, 1.25, 0.02, 0.1, 1.25, 0.02], stroke(shared, 0.6)))

  // اللوح الأوسط: رسم بياني طالع، والنبضة بتجري على طوله.
  const steps = 22
  const point = (i: number): [number, number] => [-1 + (2 * i) / steps, -0.8 + (i / steps) * 1.3 + (hash(i + 5) - 0.5) * 0.45]
  const chart: number[] = []
  const t: number[] = []
  const phase: number[] = []
  const spots: number[] = []
  for (let i = 0; i < steps; i += 1) {
    const [ax, ay] = point(i)
    const [bx, by] = point(i + 1)
    chart.push(ax, ay, 0.03, bx, by, 0.03)
    t.push(i / steps, (i + 1) / steps)
    phase.push(0, 0)
  }
  for (let i = 0; i <= steps; i += 1) {
    const [x, y] = point(i)
    spots.push(x, y, 0.03)
  }
  const chartGeometry = new BufferGeometry()
  chartGeometry.setAttribute('position', new Float32BufferAttribute(chart, 3))
  chartGeometry.setAttribute('aT', new Float32BufferAttribute(t, 1))
  chartGeometry.setAttribute('aPhase', new Float32BufferAttribute(phase, 1))
  centre.add(new LineSegments(chartGeometry, pulseMaterial(shared, 0.45)))
  centre.add(dots(shared, spots, 7))
  centre.add(lines([-1.1, -0.9, 0.02, 1.1, -0.9, 0.02, -1.1, -0.1, 0.02, 1.1, -0.1, 0.02, -1.1, 0.7, 0.02, 1.1, 0.7, 0.02], stroke(shared, 0.18)))

  // اللوح اليمين: مقياس دايري ببلورة صغيرة في نصه.
  const gauge = new Mesh(new TorusGeometry(0.75, 0.05, 6, low ? 40 : 64, Math.PI * 1.5), glow(shared, 0.8))
  gauge.position.set(0, 0.35, 0.03)
  const track = new Mesh(new TorusGeometry(0.75, 0.012, 4, 64), glow(shared, 0.25))
  track.position.copy(gauge.position)
  const gem = crystal(shared, 0.3, -1)
  gem.position.set(0, 0.35, 0.05)
  right.add(gauge, track, gem)
  right.add(lines([-0.9, -0.95, 0.02, 0.9, -0.95, 0.02, -0.9, -1.25, 0.02, 0.4, -1.25, 0.02], stroke(shared, 0.5)))

  // نقط بعيدة ورا الألواح بتدّي عمق.
  const far: number[] = []
  const farCount = low ? 30 : 56
  for (let i = 0; i < farCount; i += 1) far.push((hash(i + 3) - 0.5) * 11, (hash(i + 303) - 0.5) * 5, -2 - hash(i + 603) * 2.5)
  const backdrop = network(far, shared, 5, 2.2, 0.6)
  root.add(backdrop)

  return {
    object: root,
    extent: { x: 4.6, y: 2 },
    frame: (time) => {
      panels.forEach((item, index) => {
        item.position.y = Math.sin(time * 0.8 + index * 1.7) * 0.1
      })
      bars.forEach((bar, index) => {
        bar.scale.y = 0.35 + 1.4 * (0.5 + 0.5 * Math.sin(time * 1.1 + index * 0.9 + hash(index) * 3))
      })
      gauge.rotation.z = time * 0.6
      gem.rotation.y = time * 0.7
      gem.rotation.x = time * 0.4
      backdrop.rotation.y = Math.sin(time * 0.15) * 0.1
    },
  }
}

/** خطوط منفصلة (كل 6 أرقام = خط) كل واحد عليه نبضة بتجري من أوله لآخره. */
function pulses(segments: number[], material: ShaderMaterial, seed: number): LineSegments {
  const count = segments.length / 6
  const t: number[] = []
  const phase: number[] = []
  for (let i = 0; i < count; i += 1) {
    const p = hash(seed + i)
    t.push(0, 1)
    phase.push(p, p)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(segments, 3))
  geometry.setAttribute('aT', new Float32BufferAttribute(t, 1))
  geometry.setAttribute('aPhase', new Float32BufferAttribute(phase, 1))
  return new LineSegments(geometry, material)
}

/** بلورات الابتكار: نواة كبيرة بتلف وحواليها بلورات صغيرة بتدور في مدارات مايلة، كل واحدة متوصّلة بالنواة بخط بنبضة. */
const buildCrystals: Build = (shared, low) => {
  const root = new Group()
  const cluster = new Group()
  root.add(cluster)
  const core = crystal(shared, 1, 1)
  cluster.add(core)
  const ring = new Mesh(new TorusGeometry(2.7, 0.01, 6, low ? 72 : 144), glow(shared, 0.35))
  ring.rotation.x = Math.PI / 2.4
  cluster.add(ring)

  const spoke = pulseMaterial(shared, 0.22)
  const orbiters: { pivot: Group; gem: Group; speed: number; phase: number; spin: number }[] = []
  const count = low ? 5 : 8
  for (let i = 0; i < count; i += 1) {
    const radius = 1.8 + hash(i + 41) * 1.2
    const pivot = new Group()
    pivot.rotation.z = (hash(i + 81) - 0.5) * 1.1
    const gem = crystal(shared, 0.26 + hash(i + 21) * 0.2, i % 2 === 0 ? -1 : 0)
    gem.position.x = radius
    pivot.add(gem, pulses([0, 0, 0, radius, 0, 0], spoke, i + 5))
    cluster.add(pivot)
    orbiters.push({ pivot, gem, speed: 0.22 + hash(i + 61) * 0.3, phase: (i / count) * Math.PI * 2, spin: 0.4 + hash(i + 101) })
  }

  const dust: number[] = []
  const dustCount = low ? 40 : 90
  for (let i = 0; i < dustCount; i += 1) {
    const theta = hash(i + 7) * Math.PI * 2
    const phi = Math.acos(2 * hash(i + 307) - 1)
    const radius = 3.2 + hash(i + 607) * 1.2
    dust.push(radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi) * 0.6, radius * Math.sin(phi) * Math.sin(theta))
  }
  const sparks = dots(shared, dust, 6)
  root.add(sparks)

  return {
    object: root,
    extent: { x: 3.8, y: 2.4 },
    frame: (time) => {
      cluster.rotation.y = time * 0.12
      core.rotation.y = time * 0.35
      core.rotation.x = time * 0.2
      core.scale.setScalar(1 + 0.06 * Math.sin(time * 1.4))
      ring.rotation.z = time * 0.15
      orbiters.forEach((orbiter) => {
        orbiter.pivot.rotation.y = orbiter.phase + time * orbiter.speed
        orbiter.gem.rotation.x = time * orbiter.spin
        orbiter.gem.rotation.y = time * orbiter.spin * 0.7
      })
      sparks.rotation.y = -time * 0.05
    },
  }
}

/** مسار شحنات: محطات على خريطة ممتدة بعرض المكان، متوصّلة بمسار بنبضات، وشحنات صغيرة ماشية عليه، وحلقات بتنبض عند المحطات. */
const buildRoute: Build = (shared, low) => {
  const root = new Group()
  const hubs = low ? 9 : 14
  const path: [number, number, number][] = []
  for (let i = 0; i < hubs; i += 1) {
    const u = i / (hubs - 1)
    path.push([-8.6 + u * 17.2, Math.sin(u * Math.PI * 2.2) * 1.15 + (hash(i + 17) - 0.5) * 0.5, (hash(i + 217) - 0.5) * 3])
  }
  const at = (index: number): [number, number, number] => path[index] ?? [0, 0, 0]
  root.add(network(path.flat(), shared, 8, 4.2, 0.9))
  root.add(dots(shared, path.flat(), 18))
  root.position.y = 0.35

  const chain: number[] = []
  for (let i = 0; i < hubs - 1; i += 1) chain.push(...at(i), ...at(i + 1))
  root.add(pulses(chain, pulseMaterial(shared, 0.85), 9))

  // دبابيس من كل محطة لأرضية الخريطة.
  const pins: number[] = []
  path.forEach(([x, y, z]) => pins.push(x, y, z, x, -2.3, z))
  root.add(pulses(pins, pulseMaterial(shared, 0.3), 41))

  // أرضية شبكة خفيفة تحت المسار بتدّي إحساس الخريطة.
  const floor: number[] = []
  for (let i = 0; i <= 10; i += 1) floor.push(-9.2, -2.3, -4 + i * 0.8, 9.2, -2.3, -4 + i * 0.8)
  for (let j = 0; j <= 23; j += 1) floor.push(-9.2 + j * 0.8, -2.3, -4, -9.2 + j * 0.8, -2.3, 4)
  root.add(lines(floor, stroke(shared, 0.2)))

  const ringGeometry = new TorusGeometry(0.45, 0.02, 6, 32)
  const marks: { ring: Mesh; material: MeshBasicMaterial; offset: number }[] = []
  for (let i = 1; i < hubs - 1; i += 3) {
    const material = glow(shared, 0.9)
    const ring = new Mesh(ringGeometry, material)
    const [x, y, z] = at(i)
    ring.position.set(x, y, z)
    ring.rotation.x = Math.PI / 2
    root.add(ring)
    marks.push({ ring, material, offset: i * 0.37 })
  }

  const shipments: Group[] = []
  for (let i = 0; i < 3; i += 1) {
    const gem = crystal(shared, 0.26, -1)
    root.add(gem)
    shipments.push(gem)
  }

  return {
    object: root,
    extent: { x: 9.4, y: 2.6 },
    frame: (time) => {
      shipments.forEach((gem, index) => {
        const progress = (time * 0.045 + index / shipments.length) % 1
        const along = progress * (hubs - 1)
        const segment = Math.min(hubs - 2, Math.floor(along))
        const k = along - segment
        const [ax, ay, az] = at(segment)
        const [bx, by, bz] = at(segment + 1)
        gem.position.set(ax + (bx - ax) * k, ay + (by - ay) * k + 0.12, az + (bz - az) * k)
        gem.rotation.y = time * 1.4
      })
      marks.forEach((mark) => {
        const k = (time * 0.5 + mark.offset) % 1
        mark.ring.scale.setScalar(0.6 + k * 1.4)
        mark.material.opacity = 0.7 * (1 - k)
      })
    },
  }
}

/** حلقات الرؤية: تلات حلقات جيروسكوب ممدودة بعرض المكان حوالين نواة بلورية، وخط أفق بنبضة، ونقط بعيدة بتدّي عمق. */
const buildVision: Build = (shared, low) => {
  const root = new Group()
  const gyro = new Group()
  gyro.scale.x = 2.2
  root.add(gyro)
  const rings = [1.1, 1.55, 2].map((radius, index) => {
    const pivot = new Group()
    pivot.rotation.z = index * 0.6
    pivot.add(new Mesh(new TorusGeometry(radius, index === 0 ? 0.06 : 0.035, 6, low ? 72 : 144), glow(shared, 0.85 - index * 0.15)))
    gyro.add(pivot)
    return pivot
  })
  const core = crystal(shared, 0.7, 1)
  root.add(core)
  root.position.y = 0.3
  root.add(pulses([-9, 0, 0, 9, 0, 0], pulseMaterial(shared, 0.45), 3))

  const far: number[] = []
  const farCount = low ? 36 : 80
  for (let i = 0; i < farCount; i += 1) far.push((hash(i + 13) - 0.5) * 18, (hash(i + 413) - 0.5) * 5.2, -3 + hash(i + 813) * 3.4)
  const backdrop = dots(shared, far, 6)
  root.add(backdrop)

  return {
    object: root,
    extent: { x: 9, y: 2.9 },
    frame: (time) => {
      rings.forEach((ring, index) => {
        ring.rotation.x = time * (0.25 + index * 0.1) * (index % 2 === 0 ? 1 : -1)
        ring.rotation.y = time * (0.12 + index * 0.05)
      })
      core.rotation.y = time * 0.4
      core.rotation.x = time * 0.25
      core.scale.setScalar(1 + 0.1 * Math.sin(time * 1.3))
      backdrop.rotation.y = Math.sin(time * 0.12) * 0.08
    },
  }
}

const BUILDERS: Record<ImageSceneName, Build> = {
  'neural-network': buildNeural,
  'hologram-dashboard': buildDashboard,
  'crystal-lattice': buildCrystals,
  'shipment-route': buildRoute,
  'vision-rings': buildVision,
}

export async function mountImageScene(container: HTMLElement, canvas: HTMLCanvasElement, options: ImageSceneOptions): Promise<SceneHandle> {
  const stage = createStage(canvas, container, { ...options, fov: FOV, environment: false })
  const shared: Shared = { time: { value: 0 }, pixel: { value: stage.renderer.getPixelRatio() }, accent: tokenColor(container, '--accent', '#20b1fa') }
  const built = BUILDERS[options.scene](shared, options.tier === 'low')
  stage.scene.add(built.object)

  // المشهد بيتكبّر أو بيتصغّر عشان يبان كله في المكان بأي نسبة (مقسوم 3:2، باب عريض، خلفية الشاشة كلها، موبايل).
  const measure = () => {
    const width = Math.max(1, container.clientWidth)
    const height = Math.max(1, container.clientHeight)
    const halfWidth = (VIEW_HEIGHT * width) / height / 2
    built.object.scale.setScalar(Math.min(1.2, (halfWidth / built.extent.x) * 0.94, (VIEW_HEIGHT / 2 / built.extent.y) * 0.94))
    stage.invalidate()
  }
  measure()
  stage.onResize(() => {
    shared.pixel.value = stage.renderer.getPixelRatio()
    measure()
  })
  const observer = new ResizeObserver(measure)
  observer.observe(container)

  let lookX = 0
  let lookY = 0
  stage.onFrame((dt, time) => {
    const live = stage.isLive()
    shared.time.value = live ? time : 12
    built.frame(shared.time.value)
    lookX += (stage.pointer.x * 0.8 - lookX) * Math.min(1, dt * 2)
    lookY += (stage.pointer.y * 0.4 - lookY) * Math.min(1, dt * 2)
    stage.camera.position.set(live ? lookX : 0, live ? -lookY : 0, DISTANCE)
    stage.camera.lookAt(0, 0, 0)
  })

  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  stage.start()
  return {
    fps: () => stage.fps(),
    dispose() {
      observer.disconnect()
      stage.dispose()
    },
  }
}
