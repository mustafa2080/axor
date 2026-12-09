import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  ShaderMaterial,
  TorusGeometry,
  Vector3,
} from 'three'
import type { Color } from 'three'
import type { StatusKind } from '../lib/ui-text.ts'
import { GRID_FRAGMENT, GRID_VERTEX, crystal, hash, network, pulseMaterial } from './field-kit.ts'
import type { Shared } from './field-kit.ts'
import type { SceneHandle, SceneOptions } from './scenes.ts'
import { createStage, disposeObject, glowDisc, tokenColor } from './stage.ts'

// مجسّم «غرفة تحكم المالك» (نظرة عامة، ADR-0059): نواة ذكاء اصطناعي بتلف في النص، ومنصتين زجاجيتين عليهم أعمدة
// هولوغرافية، واحدة للشركات وواحدة للاشتراكات، وارتفاع كل عمود = العدد الحقيقي من الخادم (مقارنة بأكبر عدد في
// المجموعتين). أقواس بيانات بتنبض من النواة لقمة كل عمود. المشهد زينة (aria-hidden) والأرقام نفسها في قايمة HTML
// جنبه. كله shaders وخطوط من غير إضاءة ولا ملفات (نفس أسلوب باقي المشاهد)، ونفس حارس الإطارات ومستويات الجودة.

export interface TowerData {
  key: string
  value: number
  kind: StatusKind
}

export interface StageData {
  companies: readonly TowerData[]
  subscriptions: readonly TowerData[]
}

export interface OwnerStageOptions extends SceneOptions {
  data: StageData
}

export interface OwnerStageHandle extends SceneHandle {
  /** أرقام جديدة (بعد تحديث الأرقام): الأعمدة بتطلع أو تنزل لارتفاعها الجديد. */
  update(data: StageData): void
}

const FOV = 34
const MAX_HEIGHT = 3.2
const TOWER_WIDTH = 0.56
const PLATE_WIDTH = 4.8
const PLATE_DEPTH = 2.3
/** الشركات على اليمين (بداية السطر في RTL) والاشتراكات على الشمال، زي ترتيب القايمة جنبه. */
const PLATE_X = 3.9
const CORE_Y = 1.7
const HALF_WIDTH = 8
const ARC_SEGMENTS = 18

/** لون كل حالة من متغيّرات الألوان (نفس ألوان علامات الحالة في الواجهة). */
const KIND_TOKEN: Readonly<Record<StatusKind, readonly [string, string]>> = {
  active: ['--ok', '#3ddc97'],
  pending: ['--accent', '#20b1fa'],
  attention: ['--warn', '#ffc857'],
  danger: ['--danger', '#ff6b7a'],
  ended: ['--muted', '#9bc1e2'],
}

/** عمود زجاجي: حافة مضيّة (fresnel) + شرايط ضي بتطلع لفوق + تدرّج يزيد ناحية القمة. */
const TOWER_VERTEX = `
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorld;
varying float vUp;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * world;
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  vWorld = world.xyz;
  vUp = position.y;
  gl_Position = projectionMatrix * mv;
}`
const TOWER_FRAGMENT = `
uniform vec3 uColor;
uniform float uTime;
varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorld;
varying float vUp;
void main() {
  float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 1.7);
  float s = fract(vWorld.y * 3.6 - uTime * 0.42);
  float band = smoothstep(0.0, 0.05, s) * smoothstep(0.2, 0.05, s);
  float alpha = clamp(0.1 + vUp * 0.1 + rim * 0.55 + band * 0.2, 0.0, 0.95);
  gl_FragColor = vec4(uColor * (0.85 + rim * 0.5 + band * 0.4), alpha);
}`

const unitBox = new BoxGeometry(1, 1, 1)
unitBox.translate(0, 0.5, 0)
const unitEdges = new EdgesGeometry(unitBox)

function heightOf(value: number, max: number): number {
  if (!(value > 0) || !(max > 0)) return 0.05
  return Math.max(0.16, (value / max) * MAX_HEIGHT)
}

interface Tower {
  pillar: Group
  beacon: Mesh
  hasValue: boolean
  x: number
  z: number
  target: number
  current: number
}

const additive = { transparent: true, blending: AdditiveBlending, depthWrite: false } as const

function makeTower(shared: Shared, color: Color, x: number, z: number, hasValue: boolean): Tower {
  const pillar = new Group()
  pillar.add(
    new Mesh(unitBox, new ShaderMaterial({ uniforms: { uColor: { value: color }, uTime: shared.time }, vertexShader: TOWER_VERTEX, fragmentShader: TOWER_FRAGMENT, ...additive })),
    new LineSegments(unitEdges, new LineBasicMaterial({ color, opacity: 0.9, ...additive })),
  )
  pillar.position.set(x, 0, z)
  pillar.scale.set(TOWER_WIDTH, 0.05, TOWER_WIDTH)
  const beacon = new Mesh(new OctahedronGeometry(0.13, 0), new MeshBasicMaterial({ color, opacity: 0.95, toneMapped: false, ...additive }))
  beacon.visible = hasValue
  return { pillar, beacon, hasValue, x, z, target: 0.05, current: 0.05 }
}

/** منصة زجاجية (حواف مضيّة + جسم شفاف جدًا) بتقعد عليها مجموعة أعمدة. */
function plateAt(shared: Shared, x: number): Group {
  const geometry = new BoxGeometry(PLATE_WIDTH, 0.14, PLATE_DEPTH)
  const group = new Group()
  group.add(
    new LineSegments(new EdgesGeometry(geometry), new LineBasicMaterial({ color: shared.accent, opacity: 0.6, ...additive })),
    new Mesh(geometry, new MeshBasicMaterial({ color: shared.accent, opacity: 0.07, ...additive })),
  )
  group.position.set(x, -0.07, 0)
  return group
}

function ringOf(shared: Shared, radius: number, opacity: number): Mesh {
  return new Mesh(new TorusGeometry(radius, 0.008, 6, 128), new MeshBasicMaterial({ color: shared.accent, opacity, ...additive }))
}

function wireMaterial(shared: Shared, opacity: number): MeshBasicMaterial {
  return new MeshBasicMaterial({ color: shared.accent, wireframe: true, opacity, ...additive })
}

interface Core {
  group: Group
  spin(time: number): void
}

/** نواة الذكاء الاصطناعي: بلورة بشبكة عصبية جواها وتلات حلقات، على قاعدة من طبقتين وعمود ضي. */
function makeCore(shared: Shared, low: boolean): Core {
  const group = new Group()
  const gem = crystal(shared, 0.62, 1)
  gem.position.y = CORE_Y
  const points: number[] = []
  const count = low ? 70 : 130
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.399963
    const wobble = 1 + (hash(i + 400) - 0.5) * 0.1
    points.push(Math.cos(a) * r * 1.0 * wobble, y * 1.0 * wobble, Math.sin(a) * r * 1.0 * wobble)
  }
  const net = network(points, shared, 3.5, 0.55, 0.55)
  net.position.y = CORE_Y
  const rings = [1.1, 1.45, 1.8].map((radius, i) => {
    const ring = ringOf(shared, radius, 0.55 - i * 0.13)
    ring.position.y = CORE_Y
    return ring
  })
  const base = new Mesh(new CylinderGeometry(0.95, 1.15, 0.14, 40, 1, true), wireMaterial(shared, 0.4))
  base.position.y = 0.05
  const step = new Mesh(new CylinderGeometry(0.55, 0.75, 0.12, 32, 1, true), wireMaterial(shared, 0.5))
  step.position.y = 0.18
  const beam = new Mesh(new CylinderGeometry(0.03, 0.03, CORE_Y - 0.3, 10, 1, true), new MeshBasicMaterial({ color: shared.accent, opacity: 0.35, ...additive }))
  beam.position.y = 0.24 + (CORE_Y - 0.3) / 2
  group.add(gem, net, ...rings, base, step, beam)
  return {
    group,
    spin: (t) => {
      gem.rotation.set(t * 0.3, t * 0.5, 0)
      net.rotation.y = t * 0.16
      rings.forEach((ring, i) => ring.rotation.set(t * (0.5 + i * 0.2) + i, t * (0.35 - i * 0.1), i * 0.8))
    },
  }
}

const p0 = new Vector3()
const p1 = new Vector3()
const p2 = new Vector3()
const pa = new Vector3()
const pb = new Vector3()

function bezier(u: number, out: Vector3): Vector3 {
  const a = (1 - u) * (1 - u)
  const b = 2 * (1 - u) * u
  const c = u * u
  return out.set(a * p0.x + b * p1.x + c * p2.x, a * p0.y + b * p1.y + c * p2.y, a * p0.z + b * p1.z + c * p2.z)
}

export async function mountOwnerStage(container: HTMLElement, canvas: HTMLCanvasElement, options: OwnerStageOptions): Promise<OwnerStageHandle> {
  const stage = createStage(canvas, container, { ...options, fov: FOV, environment: false })
  const low = options.tier === 'low'
  const shared: Shared = { time: { value: 0 }, pixel: { value: stage.renderer.getPixelRatio() }, accent: tokenColor(container, '--accent', '#20b1fa') }
  const scene = stage.scene

  const core = makeCore(shared, low)
  scene.add(core.group)
  scene.add(plateAt(shared, PLATE_X), plateAt(shared, -PLATE_X))

  const coreGlow = glowDisc(2.6, shared.accent, 0.5)
  coreGlow.position.y = 0.01
  const plateGlowA = glowDisc(3.2, shared.accent, 0.16)
  const plateGlowB = glowDisc(3.2, shared.accent, 0.16)
  plateGlowA.position.set(PLATE_X, -0.16, 0)
  plateGlowB.position.set(-PLATE_X, -0.16, 0)
  scene.add(coreGlow, plateGlowA, plateGlowB)

  const grid = new Mesh(
    new PlaneGeometry(44, 30),
    new ShaderMaterial({
      uniforms: { uColor: { value: shared.accent }, uTime: shared.time, uCentre: { value: new Vector3(0, 0, 0) } },
      vertexShader: GRID_VERTEX,
      fragmentShader: GRID_FRAGMENT,
      ...additive,
    }),
  )
  grid.rotation.x = -Math.PI / 2
  grid.position.y = -0.22
  scene.add(grid)

  // سحابة نقط وخيوط عايمة فوق المشهد كله (الشبكة العصبية).
  const cloud: number[] = []
  const cloudCount = low ? 36 : 72
  for (let i = 0; i < cloudCount; i += 1) cloud.push((hash(i + 31) - 0.5) * 15, 0.4 + hash(i + 77) * 4.4, (hash(i + 131) - 0.5) * 5)
  scene.add(network(cloud, shared, 4, 2.3, 0.7))

  const towers = new Group()
  scene.add(towers)
  let list: Tower[] = []
  let arcs: LineSegments | null = null
  let arcPositions = new Float32Array(0)
  let dirty = true
  let settled = !stage.isLive()
  let shape = ''

  const buildArcs = (count: number) => {
    if (arcs !== null) {
      scene.remove(arcs)
      arcs.geometry.dispose()
      ;(arcs.material as ShaderMaterial).dispose()
    }
    const vertexCount = count * ARC_SEGMENTS * 2
    arcPositions = new Float32Array(vertexCount * 3)
    const t: number[] = []
    const phase: number[] = []
    for (let i = 0; i < count; i += 1) {
      const seed = hash(i * 17 + 5)
      for (let k = 0; k < ARC_SEGMENTS; k += 1) {
        t.push(k / ARC_SEGMENTS, (k + 1) / ARC_SEGMENTS)
        phase.push(seed, seed)
      }
    }
    const geometry = new BufferGeometry()
    const position = new BufferAttribute(arcPositions, 3)
    position.setUsage(DynamicDrawUsage)
    geometry.setAttribute('position', position)
    geometry.setAttribute('aT', new Float32BufferAttribute(t, 1))
    geometry.setAttribute('aPhase', new Float32BufferAttribute(phase, 1))
    arcs = new LineSegments(geometry, pulseMaterial(shared, 0.12))
    arcs.frustumCulled = false
    scene.add(arcs)
  }

  const colorOf = (kind: StatusKind): Color => {
    const [token, fallback] = KIND_TOKEN[kind]
    return tokenColor(container, token, fallback)
  }

  const build = (data: StageData) => {
    disposeObject(towers)
    towers.clear()
    list = []
    const place = (rows: readonly TowerData[], centre: number, spacing: number) => {
      rows.forEach((row, i) => {
        const x = centre + (i - (rows.length - 1) / 2) * spacing
        const tower = makeTower(shared, colorOf(row.kind), x, 0, row.value > 0)
        towers.add(tower.pillar, tower.beacon)
        list.push(tower)
      })
    }
    place(data.companies, PLATE_X, 1.3)
    place(data.subscriptions, -PLATE_X, 0.88)
    buildArcs(list.length)
  }

  const apply = (data: StageData) => {
    const rows = [...data.companies, ...data.subscriptions]
    const nextShape = rows.map((row) => `${row.key}:${row.kind}`).join('|')
    if (nextShape !== shape) {
      shape = nextShape
      build(data)
    }
    const max = Math.max(0, ...rows.map((row) => row.value))
    rows.forEach((row, i) => {
      const tower = list[i]
      if (tower === undefined) return
      tower.target = heightOf(row.value, max)
      tower.hasValue = row.value > 0
      tower.beacon.visible = tower.hasValue
      // «تقليل الحركة» أو الحارس وقّف الحلقة: الأعمدة بتقف عند ارتفاعها النهائي فوراً.
      if (!stage.isLive()) tower.current = tower.target
    })
    dirty = true
    settled = false
  }
  apply(options.data)

  let distance = 9
  stage.onResize((width, height) => {
    const tan = Math.tan(((FOV / 2) * Math.PI) / 180)
    const aspect = width / Math.max(1, height)
    // يتسع للمنصتين على أي عرض (على الموبايل الكاميرا بتبعد)، ومايدخلش القمم برّه الإطار.
    distance = Math.max(HALF_WIDTH / (tan * aspect), 2.7 / tan, 8.6)
    dirty = true
    stage.invalidate()
  })

  let lookX = 0
  let lookY = 0
  stage.onFrame((dt, time) => {
    const live = stage.isLive()
    const t = live ? time : 8
    shared.time.value = t
    lookX += ((live ? stage.pointer.x : 0) * 1.1 - lookX) * Math.min(1, dt * 2)
    lookY += ((live ? stage.pointer.y : 0) * 0.6 - lookY) * Math.min(1, dt * 2)
    const sway = live ? Math.sin(t * 0.14) * 0.9 : 0.4
    stage.camera.position.set(sway + lookX, 3.0 - lookY, distance)
    stage.camera.lookAt(0, 1.5, 0)
    core.spin(t)

    let moving = false
    for (const tower of list) {
      if (live) {
        const diff = tower.target - tower.current
        if (Math.abs(diff) > 0.0005) {
          tower.current += diff * Math.min(1, dt * 3.2)
          moving = true
        } else tower.current = tower.target
      }
      tower.pillar.scale.y = tower.current
      tower.beacon.position.set(tower.x, tower.current + 0.5 + (live ? Math.sin(t * 1.6 + tower.x) * 0.05 : 0), tower.z)
      tower.beacon.rotation.y = t * 1.5
    }
    if (moving || dirty || !settled) {
      p0.set(0, CORE_Y, 0)
      list.forEach((tower, i) => {
        p2.copy(tower.beacon.position)
        p1.set((p0.x + p2.x) / 2, Math.max(p0.y, p2.y) + 1.6, 0)
        for (let k = 0; k < ARC_SEGMENTS; k += 1) {
          bezier(k / ARC_SEGMENTS, pa)
          bezier((k + 1) / ARC_SEGMENTS, pb)
          arcPositions.set([pa.x, pa.y, pa.z, pb.x, pb.y, pb.z], (i * ARC_SEGMENTS + k) * 6)
        }
      })
      const attribute = arcs?.geometry.getAttribute('position')
      if (attribute !== undefined) attribute.needsUpdate = true
      dirty = false
      settled = !moving
    }
  })

  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  stage.start()
  return {
    fps: stage.fps,
    update(next) {
      apply(next)
      stage.invalidate()
    },
    dispose: () => stage.dispose(),
  }
}
