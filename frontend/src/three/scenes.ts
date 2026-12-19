import { AdditiveBlending, BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Points, PointsMaterial, Raycaster, ShaderMaterial, TorusGeometry, Vector2, Vector3 } from 'three'
import type { Color } from 'three'
import { MAX_TILT, decay, dragRotation, rotationGap, rotationTo, stepToward } from '../public/world/globe-math.ts'
import type { Rotation } from '../public/world/globe-math.ts'
import { nextFrame } from './env.ts'
import type { SceneStatus } from './env.ts'
import { createGlobe } from './globe3d.ts'
import type { Globe3D, GlobeMarker } from './globe3d.ts'
import type { Tier } from './quality.ts'
import { createAndroid } from './android.ts'
import { loadRobot } from './robot.ts'
import type { Robot } from './robot.ts'
import { createStage, glowDisc, shadowDisc, tokenColor } from './stage.ts'
import type { Stage } from './stage.ts'

// التلات مشاهد: الروبوت لوحده (المرشد، وهيرو الرئيسية)، الكرة الأرضية (عالم المستقبل)، ومدخل العالم
// (الكرة على قاعدتها + الروبوت + حلقات ضي على الأرض + نجوم). الملف ده وكل اللي بيستورده (three) في chunk مؤجّل
// بيتحمّل بعد أول رسم، من الصفحات اللي فيها مشهد بس.

export interface SceneOptions {
  tier: Exclude<Tier, 'still'>
  reducedMotion: boolean
  onStatus: (status: SceneStatus) => void
}

export interface SceneHandle {
  dispose(): void
  /** متوسط الإطارات في الثانية (للقياس). */
  fps(): number
}

function globeColors(container: Element) {
  return {
    body: tokenColor(container, '--surface', '#021229'),
    land: tokenColor(container, '--muted', '#9bc1e2'),
    accent: tokenColor(container, '--accent', '#20b1fa'),
    line: tokenColor(container, '--rule', '#4d7fb4'),
  }
}

/**
 * تجهيز الخامات قبل أول إطار: `compileAsync` بيسيب المتصفح يجهّز الـ shaders في الخلفية (لو بيدعم) بدل ما أول
 * `render` يعلّق الصفحة بيهم كلهم مرة واحدة. بمهلة: لو ما ردّش (سياق ضايع مثلاً) بنكمل عادي.
 */
async function prepare(stage: Stage): Promise<void> {
  await Promise.race([stage.renderer.compileAsync(stage.scene, stage.camera).catch(() => undefined), new Promise((resolve) => window.setTimeout(resolve, 3000))])
  await nextFrame()
}

// ---- الروبوت لوحده ----

/** `full` الروبوت كله واقف؛ `bust` من الوسط لفوق (أكبر في نفس المساحة: المرشد في شريطه، ودراعه اللي بيشاور جوه الإطار). */
export type RobotFraming = 'full' | 'bust'

export interface RobotSceneOptions extends SceneOptions {
  modelUrl: string
  clip: string
  /** ضي وظل على الأرض تحت رجلين الروبوت (هيرو الرئيسية). */
  floor?: boolean
  /** لفّة الجسم حوالين Y بالراديان (موجب = ناحية يمين الشاشة). */
  yaw?: number
  framing?: RobotFraming
  /** `android` المساعد الذكي المبني بالكود (android.ts) بدل ملف GLB؛ عنده منصته وهالته، فـ `floor` مش لازم. */
  model?: 'glb' | 'android'
  onClips?: (clips: readonly string[]) => void
}

export interface RobotHandle extends SceneHandle {
  setClip(clip: string): void
}

export async function mountRobot(container: HTMLElement, canvas: HTMLCanvasElement, options: RobotSceneOptions): Promise<RobotHandle> {
  const stage = createStage(canvas, container, { ...options, fov: 30 })
  await nextFrame()
  const android = options.model === 'android'
  let robot: Robot
  try {
    robot = android ? createAndroid(1.9, tokenColor(container, '--accent', '#20b1fa')) : await loadRobot(options.modelUrl, 1.5)
  } catch (error) {
    stage.dispose()
    throw error
  }
  await nextFrame()
  stage.scene.add(robot.object)
  options.onClips?.(robot.clips)
  const floor = options.floor === true
  // الإطار بيتقري من العنصر وقت كل تغيير مقاس (`data-framing` بيكتبه RobotStage)، فأداة التصوير تقدر تبدّله.
  const isBust = () => (container.dataset.framing ?? options.framing) === 'bust'
  if (floor) {
    // أرضية مضيّة: قرص ضي ناعم بيبهت للحافة + حلقة رفيعة واحدة + ظل تلامس، والروبوت واقف عليهم.
    const accent = tokenColor(container, '--accent', '#20b1fa')
    const disc = glowDisc(1.05, accent, 0.5)
    disc.position.y = 0.002
    const rim = new Mesh(new TorusGeometry(0.62, 0.006, 6, 72), new MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.75 }))
    rim.rotation.x = Math.PI / 2
    rim.position.y = 0.006
    const shadow = shadowDisc(0.42, 0.75)
    shadow.position.y = 0.004
    stage.scene.add(disc, rim, shadow)
  }
  // الكاميرا: الروبوت كله (ودراعه وهو بيحيّي أو بيشاور) جوه الإطار أياً كانت نسبة الحاوية.
  stage.onResize((width, height) => {
    const aspect = Math.max(0.4, width / height)
    if (android) {
      // المساعد وهالته (عرضها حوالي 1.9 وارتفاعها 1.95) جوه الإطار أياً كانت النسبة.
      const distance = Math.max(4.3, 1.0 / (aspect * 0.268))
      stage.camera.position.set(0, 1.25, distance)
      stage.camera.lookAt(0, 0.96, 0)
    } else if (isBust()) {
      // من الوسط لفوق، والدراعين جوه الإطار: اليمين وهو بيشاور لفوق (شمال الشاشة) والشمال وهو بيحيّي (يمين
      // الشاشة)، فالكاميرا في النص وواسعة كفاية للاتنين. (three.css بيكبّر الصورة الثابتة لنفس الإطار.)
      const distance = Math.max(2.8, 0.75 / (aspect * 0.268))
      stage.camera.position.set(0, 1.2, distance)
      stage.camera.lookAt(0, 1.12, 0)
    } else {
      const distance = floor ? 3.9 / Math.min(1, aspect) : Math.max(3.7, 2.5 / aspect + 1.4)
      stage.camera.position.set(0, floor ? 1.05 : 0.9, distance)
      stage.camera.lookAt(0, floor ? 0.7 : 0.76, 0)
    }
  })
  robot.play(options.clip)
  if (options.yaw !== undefined) {
    robot.face(options.yaw)
    robot.object.rotation.y = options.yaw
  }
  stage.onFrame((dt) => robot.update(dt, stage.pointer, stage.isLive()))
  // الخامات بتتجهّز (shader compile) من غير ما تعلّق الصفحة لو المتصفح بيدعم التجهيز المتوازي، وبعدها أول إطار.
  await prepare(stage)
  stage.start()
  return {
    setClip(clip) {
      robot.play(clip)
      stage.invalidate()
    },
    fps: stage.fps,
    dispose() {
      robot.dispose()
      stage.dispose()
    },
  }
}

// ---- الكرة الأرضية (بتتلف بالسحب) ----

export interface GlobeSceneOptions extends SceneOptions {
  points: readonly GlobeMarker[]
  selected: string | null
  onSelect?: (id: string) => void
}

export interface GlobeHandle extends SceneHandle {
  setSelected(id: string | null): void
}

interface Spinner {
  rotation: Rotation
  target: Rotation | null
  velocity: { lon: number; lat: number }
  dragging: boolean
}

function spinGlobe(globe: Globe3D, spinner: Spinner, dt: number, live: boolean, auto: number): void {
  if (spinner.target !== null) {
    spinner.rotation = live ? stepToward(spinner.rotation, spinner.target, Math.min(1, dt * 3.2)) : spinner.target
    if (rotationGap(spinner.rotation, spinner.target) < 0.3) spinner.target = null
  } else if (!spinner.dragging && live) {
    if (spinner.velocity.lon !== 0 || spinner.velocity.lat !== 0) {
      spinner.rotation = dragRotation(spinner.rotation, spinner.velocity.lon * dt, spinner.velocity.lat * dt)
      spinner.velocity.lon = decay(spinner.velocity.lon, dt * 1000)
      spinner.velocity.lat = decay(spinner.velocity.lat, dt * 1000)
    } else {
      spinner.rotation = { lon: spinner.rotation.lon + auto * dt, lat: spinner.rotation.lat }
    }
  }
  globe.setRotation(spinner.rotation.lon, spinner.rotation.lat)
}

export async function mountGlobe(container: HTMLElement, canvas: HTMLCanvasElement, options: GlobeSceneOptions): Promise<GlobeHandle> {
  const stage = createStage(canvas, container, { ...options, fov: 30, environment: false })
  // نفَس للمتصفح بين تجهيز الـ renderer وبناء الكرة: شغل التجهيز بيتقسّم بدل ما يبقى مهمة واحدة طويلة.
  await nextFrame()
  const globe = createGlobe(options.points, globeColors(container), stage.settings.landStep, 1)
  stage.scene.add(globe.group)
  const dotSize = (height: number) => height * (stage.settings.landStep / 2.5) * 0.058 * stage.renderer.getPixelRatio()
  const dots = globe.group.getObjectByProperty('isPoints', true) as Points | undefined
  stage.onResize((width, height) => {
    const aspect = width / height
    stage.camera.position.set(0, 0, aspect < 1 ? 4.6 / aspect : 4.6)
    stage.camera.lookAt(0, 0, 0)
    const material = dots?.material as { uniforms?: { size: { value: number } } } | undefined
    if (material?.uniforms !== undefined) material.uniforms.size.value = dotSize(height)
  })

  const spinner: Spinner = { rotation: { lon: 20, lat: 18 }, target: null, velocity: { lon: 0, lat: 0 }, dragging: false }
  const select = (id: string | null) => {
    globe.setSelected(id)
    const point = options.points.find((candidate) => candidate.id === id)
    if (point !== undefined) spinner.target = rotationTo(point)
    spinner.velocity = { lon: 0, lat: 0 }
    stage.invalidate()
  }
  select(options.selected)

  // السحب: بالمؤشر أو اللمس (touch-action: pan-y في CSS، فالسحب الرأسي بيفضل تمرير للصفحة).
  const raycaster = new Raycaster()
  let last = { x: 0, y: 0, time: 0 }
  let moved = 0
  const radiusPx = () => container.clientHeight * 0.36
  const onDown = (event: PointerEvent) => {
    spinner.dragging = true
    spinner.target = null
    moved = 0
    last = { x: event.clientX, y: event.clientY, time: event.timeStamp }
    container.setPointerCapture(event.pointerId)
  }
  const onMove = (event: PointerEvent) => {
    if (!spinner.dragging) return
    const dx = (event.clientX - last.x) / radiusPx()
    const dy = (event.clientY - last.y) / radiusPx()
    const dtSeconds = Math.max(0.008, (event.timeStamp - last.time) / 1000)
    moved += Math.abs(event.clientX - last.x) + Math.abs(event.clientY - last.y)
    spinner.rotation = dragRotation(spinner.rotation, dx, dy)
    spinner.velocity = { lon: dx / dtSeconds, lat: dy / dtSeconds }
    last = { x: event.clientX, y: event.clientY, time: event.timeStamp }
    stage.invalidate()
  }
  const onUp = (event: PointerEvent) => {
    if (!spinner.dragging) return
    spinner.dragging = false
    if (event.timeStamp - last.time > 80) spinner.velocity = { lon: 0, lat: 0 }
    if (moved < 6) {
      // ضغطة من غير سحب: لو على علامة، اختارها.
      const rect = container.getBoundingClientRect()
      raycaster.setFromCamera(new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -(((event.clientY - rect.top) / rect.height) * 2 - 1)), stage.camera)
      raycaster.params.Points = { threshold: 0 }
      let best: { id: string; distance: number } | null = null
      for (const marker of globe.markers) {
        const world = marker.getWorldPosition(new Vector3())
        const distance = raycaster.ray.distanceToPoint(world)
        if (world.z > 0.1 && distance < 0.12 && (best === null || distance < best.distance)) best = { id: String(marker.userData.id), distance }
      }
      if (best !== null) options.onSelect?.(best.id)
    }
  }
  container.addEventListener('pointerdown', onDown)
  container.addEventListener('pointermove', onMove)
  container.addEventListener('pointerup', onUp)
  container.addEventListener('pointercancel', onUp)

  stage.onFrame((dt, time) => {
    spinGlobe(globe, spinner, dt, stage.isLive(), 5)
    globe.update(time, stage.isLive())
  })
  stage.start()
  return {
    setSelected: select,
    fps: stage.fps,
    dispose() {
      container.removeEventListener('pointerdown', onDown)
      container.removeEventListener('pointermove', onMove)
      container.removeEventListener('pointerup', onUp)
      container.removeEventListener('pointercancel', onUp)
      stage.dispose()
    },
  }
}

// ---- مدخل العالم ----

export interface HubSceneOptions extends SceneOptions {
  points: readonly GlobeMarker[]
  modelUrl: string
  onClips?: (clips: readonly string[]) => void
}

export interface HubHandle extends SceneHandle {
  /** العالم اللي الزائر واقف عليه (رقمه) أو null. */
  setFocus(index: number | null): void
  setClip(clip: string): void
}

function starField(count: number, color: Color): Points {
  const positions: number[] = []
  // توزيع ثابت (من غير Math.random) عشان الصورة تبقى هي هي في كل تحميل.
  for (let i = 0; i < count; i += 1) {
    const a = i * 2.39996
    const r = 7 + ((i * 37) % 11) * 0.7
    positions.push(Math.cos(a) * r, ((i * 53) % 17) * 0.45 - 1.2, -4 - ((i * 29) % 13) * 0.6 + Math.sin(a) * 2)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  return new Points(geometry, new PointsMaterial({ color, size: 0.045, transparent: true, opacity: 0.7, blending: AdditiveBlending, depthWrite: false }))
}

const BEAM_VERTEX = `
varying float vHeight;
void main() {
  vHeight = uv.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const BEAM_FRAGMENT = `
uniform vec3 color;
uniform float strength;
varying float vHeight;
void main() {
  float a = pow(1.0 - vHeight, 1.6) * strength;
  gl_FragColor = vec4(color, a);
}`

/** عمود ضي طالع من القاعدة ناحية الكرة (مخروط مفتوح بيبهت لفوق): الكرة طافية على ضي، مش متعلّقة في الهوا. */
function beam(accent: Color, bottom: number, top: number, height: number): Mesh {
  const material = new ShaderMaterial({ uniforms: { color: { value: accent }, strength: { value: 0.42 } }, vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, toneMapped: false })
  const mesh = new Mesh(new CylinderGeometry(top, bottom, height, 48, 1, true), material)
  mesh.position.y = height / 2
  return mesh
}

/** المنصة: أرضية مدوّرة واسعة (الروبوت واقف عليها) وفوقها قاعدة الكرة. الأصل في مركز قاعدة الكرة. */
function platform(accent: Color): Group {
  const group = new Group()
  // جسم كحلي مضي شوية من جوّاه (emissive)، فما يبقاش قرص أسود لما الإضاءة تبقى مبسّطة.
  const body = new MeshStandardMaterial({ color: 0x12325e, emissive: 0x06224a, emissiveIntensity: 1.1, roughness: 0.35, metalness: 0.55 })
  const deck = new MeshStandardMaterial({ color: 0x0b2247, emissive: 0x041a3c, emissiveIntensity: 1.0, roughness: 0.3, metalness: 0.6 })
  const glow = new MeshBasicMaterial({ color: accent })
  const dim = new MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.4, depthWrite: false })
  const torus = (radius: number, tube: number, y: number, material: MeshBasicMaterial, x = 0, z = 0) => {
    const ring = new Mesh(new TorusGeometry(radius, tube, 6, 120), material)
    ring.rotation.x = Math.PI / 2
    ring.position.set(x, y, z)
    group.add(ring)
  }
  // الأرضية الواسعة: مركزها بين الكرة والروبوت.
  const floor = new Mesh(new CylinderGeometry(FLOOR_RADIUS, FLOOR_RADIUS + 0.12, FLOOR_TOP, 96), deck)
  floor.position.set(FLOOR_X, FLOOR_TOP / 2, FLOOR_Z)
  group.add(floor)
  torus(FLOOR_RADIUS + 0.01, 0.014, FLOOR_TOP, glow, FLOOR_X, FLOOR_Z)
  torus(FLOOR_RADIUS - 0.42, 0.005, FLOOR_TOP + 0.004, dim, FLOOR_X, FLOOR_Z)
  torus(1.5, 0.005, FLOOR_TOP + 0.004, dim)
  // قاعدة الكرة: درجتين.
  const base = new Mesh(new CylinderGeometry(1.0, 1.14, 0.15, 72), body)
  base.position.y = FLOOR_TOP + 0.075
  const top = new Mesh(new CylinderGeometry(0.76, 0.88, 0.13, 72), body)
  top.position.y = FLOOR_TOP + 0.215
  group.add(base, top)
  torus(1.01, 0.012, FLOOR_TOP + 0.155, glow)
  torus(0.77, 0.012, FLOOR_TOP + 0.285, glow)
  // ضي طالع من وش القاعدة تحت الكرة، وعمود ضي لحد الكرة، وانعكاس ناعم على الأرض حواليها.
  const emitter = glowDisc(0.74, accent, 0.95, 0.6)
  emitter.position.y = FLOOR_TOP + 0.283
  const light = beam(accent, 0.56, 0.98, 0.95)
  light.position.y += FLOOR_TOP + 0.285
  const reflection = glowDisc(2.2, accent, 0.4, 0.3)
  reflection.position.y = FLOOR_TOP + 0.003
  group.add(emitter, light, reflection)
  return group
}

const HUB_FOV = 32
const HUB_TAN = Math.tan((HUB_FOV / 2) * (Math.PI / 180))
/** من العرض ده الكروت بتبقى حوالين الكرة (نفس نقطة التحول في world.css). */
const HUB_SURROUND = '(min-width: 1024px)'
// هندسة المدخل (وحدات المشهد). الكرة على قاعدتها شمال، والروبوت واقف على الأرضية يمينها وقدّامها شوية.
const FLOOR_TOP = 0.1
const FLOOR_RADIUS = 2.65
const FLOOR_X = 0.85
const FLOOR_Z = 0.3
const GLOBE_SCALE = 1.2
const GLOBE_Y = FLOOR_TOP + 0.28 + 0.42 + GLOBE_SCALE
const SET_X = -0.85
const ROBOT_HEIGHT = 2.5
const ROBOT_OFFSET = { x: 2.0, z: 0.9 }
/** نص عرض التكوين (من مركزه لحافة الكرة أو إيد الروبوت) وارتفاعه، بوحدات المشهد: منهم بتتحسب مسافة الكاميرا. */
const HUB_HALF_WIDTH = 2.6
const HUB_HEIGHT = 4.0

export async function mountHub(container: HTMLElement, canvas: HTMLCanvasElement, options: HubSceneOptions): Promise<HubHandle> {
  const stage: Stage = createStage(canvas, container, { ...options, fov: HUB_FOV })
  // الشغل متقسّم على كذا إطار (الكرة، المنصة، الروبوت) بدل مهمة واحدة طويلة بتعلّق الصفحة.
  await nextFrame()
  const colors = globeColors(container)
  const globe = createGlobe(options.points, colors, stage.settings.landStep, 1)
  globe.group.scale.setScalar(GLOBE_SCALE)
  const dots = globe.group.getObjectByProperty('isPoints', true) as Points | undefined
  await nextFrame()
  const stand = platform(colors.accent)
  stage.scene.add(stand, globe.group, starField(stage.settings.stars, colors.land))
  await nextFrame()

  let robot: Robot | null = null
  const feet = new Group()
  try {
    robot = await loadRobot(options.modelUrl, ROBOT_HEIGHT)
    await nextFrame()
    stage.scene.add(robot.object)
    // رجليه على الأرضية: ظل تلامس غامق، وحواليه ضي ناعم وحلقة رفيعة.
    const shadow = shadowDisc(0.66, 0.8)
    shadow.position.y = 0.006
    const halo = glowDisc(1.0, colors.accent, 0.36, 0.4)
    halo.position.y = 0.004
    const ring = new Mesh(new TorusGeometry(0.78, 0.006, 6, 96), new MeshBasicMaterial({ color: colors.accent, transparent: true, opacity: 0.6, depthWrite: false }))
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.008
    feet.add(halo, shadow, ring)
    stage.scene.add(feet)
    options.onClips?.(robot.clips)
    robot.play('wave')
  } catch {
    // المجسّم ما اتحمّلش: المشهد بيكمل بالكرة، والصورة الثابتة للمرشد بتفضل في الـ HTML.
    options.onClips?.([])
  }

  let focus: number | null = null
  // الروبوت واقف يمين الكرة ولافف ناحيتها شوية؛ لما بيشاور بيلف لحد ما دراعه اليمين يبقى على خط الكرة.
  const REST_YAW = -0.3
  const POINT_YAW = -0.42
  const lookTarget = new Vector3(0, 1.8, 0)
  const cameraHome = new Vector3(0, 2.2, 8)
  const cameraTarget = cameraHome.clone()
  const layout = (width: number, height: number) => {
    const surround = typeof window.matchMedia === 'function' && window.matchMedia(HUB_SURROUND).matches
    // المساحة المتاحة للتكوين: على الديسكتوب بين عمودين الكروت وتحت العنوان؛ على الموبايل صندوق المشهد كله.
    let halfWidth = width / 2
    let top = height * 0.04
    if (surround) {
      const column = Math.min(272, Math.max(208, width * 0.19))
      halfWidth = Math.min(width - 64, 1328) / 2 - column - 8
      top = Math.min(170, height * 0.21)
    }
    const perUnit = Math.min(halfWidth / HUB_HALF_WIDTH, (height - top) / HUB_HEIGHT)
    const distance = height / (2 * HUB_TAN * perUnit)
    const centreX = SET_X + 1.0
    // قمة الكرة (وهالتها) تحت العنوان بالظبط، والأرضية عند آخر المشهد.
    const lookY = GLOBE_Y + GLOBE_SCALE * 1.16 - (height / 2 - top) / perUnit
    stand.position.set(SET_X, 0, 0)
    globe.group.position.set(SET_X, GLOBE_Y, 0)
    const robotX = SET_X + ROBOT_OFFSET.x
    robot?.object.position.set(robotX, FLOOR_TOP, ROBOT_OFFSET.z)
    feet.position.set(robotX, FLOOR_TOP, ROBOT_OFFSET.z)
    cameraHome.set(centreX, lookY + 0.55, distance)
    lookTarget.set(centreX, lookY, 0)
    const material = dots?.material as { uniforms?: { size: { value: number } } } | undefined
    if (material?.uniforms !== undefined) material.uniforms.size.value = height * (stage.settings.landStep / 2.5) * 0.02 * stage.renderer.getPixelRatio() * (7.6 / distance) * 2.2 * GLOBE_SCALE
    applyFocus(true)
  }
  const applyFocus = (cut: boolean) => {
    cameraTarget.copy(cameraHome)
    if (focus !== null) cameraTarget.z -= 0.4
    robot?.face(focus === null ? REST_YAW : POINT_YAW)
    if (cut) stage.camera.position.copy(cameraTarget)
    stage.invalidate()
  }
  stage.onResize(layout)

  const spinner: Spinner = { rotation: { lon: 25, lat: 16 }, target: null, velocity: { lon: 0, lat: 0 }, dragging: false }
  stage.onFrame((dt, time) => {
    const live = stage.isLive()
    spinGlobe(globe, spinner, dt, live, 14)
    globe.update(time, live)
    robot?.update(dt, stage.pointer, live)
    if (live) {
      // parallax خفيف مع المؤشر، والكاميرا بتتحرك ناحية الهدف بنعومة.
      const goal = cameraTarget.clone()
      goal.x += stage.pointer.x * 0.3
      goal.y -= stage.pointer.y * 0.15
      stage.camera.position.lerp(goal, Math.min(1, dt * 2.4))
    } else {
      stage.camera.position.copy(cameraTarget)
    }
    stage.camera.lookAt(lookTarget)
  })
  // الخامات بتتجهّز (shader compile) من غير ما تعلّق الصفحة لو المتصفح بيدعم التجهيز المتوازي، وبعدها أول إطار.
  await prepare(stage)
  stage.start()

  return {
    setFocus(index) {
      if (index === focus) return
      focus = index
      const point = index === null ? undefined : options.points[index % Math.max(1, options.points.length)]
      if (point !== undefined) spinner.target = rotationTo({ lat: Math.min(MAX_TILT, point.lat), lon: point.lon })
      applyFocus(!stage.isLive())
      robot?.play(index === null ? 'idle' : 'point')
    },
    setClip(clip) {
      robot?.play(clip)
      // وهو بيشاور (خطوة «الكرة» في الجولة) بيلف ناحية الكرة، وغير كده بيرجع يبص للزائر.
      if (focus === null) robot?.face(clip === 'point' ? POINT_YAW : REST_YAW)
      stage.invalidate()
    },
    fps: stage.fps,
    dispose() {
      robot?.dispose()
      stage.dispose()
    },
  }
}
