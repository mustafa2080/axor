import { AdditiveBlending, BoxGeometry, EdgesGeometry, Group, IcosahedronGeometry, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, OctahedronGeometry, PlaneGeometry, ShaderMaterial, TorusGeometry, Vector3 } from 'three'
import type { Object3D } from 'three'
import { DISTANCE, FOV, GRID_FRAGMENT, GRID_VERTEX, VIEW_HEIGHT, crystal, fresnel, hash, network } from './field-kit.ts'
import type { Shared } from './field-kit.ts'
import type { SceneHandle, SceneOptions } from './scenes.ts'
import { createStage, tokenColor } from './stage.ts'

// خلفية باقي الصفحات العامة (العوالم والأنظمة والباقات): نفس فكرة خلفية الرئيسية (`ai-field.ts`)، كانفاس واحد
// ثابت ورا الصفحة (سياق WebGL واحد) والكاميرا بتنزل مع التمرير، بس المجسّمات مش متثبّتة على أقسام بالـ id:
// كل مجسّم له مكان كنسبة من طول الصفحة، فالمشهد بيشتغل على أي صفحة من غير ما يعتمد على محتواها.
// كل صفحة ليها مجسّمها المميّز (variant): الكرة للعالم، الجيروسكوب للمستقبل، العقل للذكاء الاصطناعي، المدينة
// لحلول الأعمال، البلورات للابتكار، الحلقات للرؤية، النواتين للأنظمة، الألواح للباقات، المسار للوجستيات.
// الشبكة العصبية بطول الصفحة وأرضية الـ footer مشتركين. كله shaders وخطوط خفيفة من غير إضاءة ولا ملفات.

export type PageVariant = 'world' | 'future' | 'ai' | 'business' | 'innovation' | 'vision' | 'systems' | 'plans' | 'logistics' | 'owner'

export interface PageFieldOptions extends SceneOptions {
  /** عنصر بيتغيّر طوله مع المحتوى (وصول الكتالوج): الكانفاس بيعيد القياس لما ده يتغيّر. */
  root: HTMLElement
  variant: PageVariant
}

type Spin = (object: Object3D, time: number) => void
interface Made {
  object: Object3D
  spin: Spin
}
type Make = (shared: Shared, low: boolean) => Made

interface Piece extends Made {
  /** مكانه كنسبة من طول الصفحة (0 فوق و1 تحت). */
  at: number
  /** x بالنسبة لنص عرض المشهد (-1 شمال، 1 يمين). */
  side: number
  z: number
  /** على الموبايل الضيق بنكتفي بالمجسّم الأساسي (الباقي بيزحم النص). */
  essential: boolean
}

const glass = (shared: Shared, opacity: number) => new MeshBasicMaterial({ color: shared.accent, wireframe: true, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })

function ringOf(shared: Shared, radius: number, opacity: number): Mesh {
  return new Mesh(new TorusGeometry(radius, 0.006, 6, 120), new MeshBasicMaterial({ color: shared.accent, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false }))
}

/** صندوق بحواف مضيّة وجسم زجاجي خفيف. */
function wireBox(shared: Shared, width: number, height: number, depth: number, opacity = 0.55): Group {
  const geometry = new BoxGeometry(width, height, depth)
  const group = new Group()
  group.add(new LineSegments(new EdgesGeometry(geometry), new LineBasicMaterial({ color: shared.accent, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })))
  group.add(new Mesh(geometry, new MeshBasicMaterial({ color: shared.accent, transparent: true, opacity: 0.05, blending: AdditiveBlending, depthWrite: false })))
  return group
}

/** نقط على كرة (فيبوناتشي) بتتحوّل لشبكة بنبضات. */
function sphereNet(shared: Shared, radius: number, count: number, reach: number, opacity: number): Group {
  const positions: number[] = []
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (2 * (i + 0.5)) / count
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.399963
    const wobble = 1 + (hash(i + 900) - 0.5) * 0.1
    positions.push(Math.cos(a) * r * radius * wobble, y * radius * wobble, Math.sin(a) * r * radius * wobble)
  }
  return network(positions, shared, 3.5, reach, opacity)
}

const makeGlobe: Make = (shared, low) => {
  const object = new Group()
  object.add(new Mesh(new IcosahedronGeometry(1.1, low ? 1 : 2), glass(shared, 0.22)), new Mesh(new IcosahedronGeometry(1.06, 2), fresnel(shared, 0.55)))
  const orbit = ringOf(shared, 1.65, 0.5)
  orbit.rotation.x = 1.2
  const tilt = ringOf(shared, 1.95, 0.3)
  tilt.rotation.set(0.5, 0, 0.6)
  object.add(orbit, tilt)
  return { object, spin: (o, t) => void o.rotation.set(0.25, t * 0.18, 0) }
}

const makeGyro: Make = (shared) => {
  const object = new Group()
  const rings = [0.9, 1.2, 1.5].map((radius, i) => ringOf(shared, radius, 0.55 - i * 0.12))
  object.add(...rings, crystal(shared, 0.34, -1))
  return {
    object,
    spin: (_o, t) => {
      rings.forEach((ring, i) => ring.rotation.set(t * (0.5 + i * 0.2) + i, t * (0.35 - i * 0.1), i * 0.8))
    },
  }
}

const makeBrain: Make = (shared, low) => {
  const object = new Group()
  object.add(sphereNet(shared, 1.35, low ? 130 : 220, 0.5, 0.5), new Mesh(new IcosahedronGeometry(0.7, 3), fresnel(shared, 0.3)))
  return { object, spin: (o, t) => void o.rotation.set(0.15, t * 0.14, 0) }
}

const makeCity: Make = (shared) => {
  const object = new Group()
  for (let i = 0; i < 7; i += 1) {
    const height = 0.45 + hash(i + 11) * 1.5
    const tower = wireBox(shared, 0.3, height, 0.3)
    tower.position.set((i - 3) * 0.42, height / 2 - 0.8, (hash(i + 21) - 0.5) * 0.6)
    object.add(tower)
  }
  return { object, spin: (o, t) => void o.rotation.set(0.35, Math.sin(t * 0.25) * 0.6 + 0.5, 0) }
}

const makeCrystals: Make = (shared) => {
  const object = new Group()
  const gems = [0.55, 0.36, 0.26].map((radius, i) => {
    const gem = crystal(shared, radius, i === 0 ? 0 : -1)
    gem.position.set(Math.cos(i * 2.1) * 0.95, Math.sin(i * 2.1) * 0.7, 0)
    object.add(gem)
    return gem
  })
  object.add(ringOf(shared, 1.4, 0.35))
  return {
    object,
    spin: (o, t) => {
      o.rotation.z = t * 0.12
      gems.forEach((gem, i) => gem.rotation.set(t * 0.3 + i, t * 0.45 + i * 2, 0))
    },
  }
}

const makeRipples: Make = (shared) => {
  const object = new Group()
  const rings = [0.5, 0.9, 1.3, 1.7].map((radius, i) => ringOf(shared, radius, 0.5 - i * 0.09))
  object.add(...rings, new Mesh(new OctahedronGeometry(0.16, 0), glass(shared, 0.9)))
  object.rotation.x = 1.15
  return {
    object,
    spin: (_o, t) => {
      rings.forEach((ring, i) => ring.scale.setScalar(1 + Math.sin(t * 1.1 - i * 0.7) * 0.07))
    },
  }
}

const makeCores: Make = (shared) => {
  const object = new Group()
  object.add(new Mesh(new IcosahedronGeometry(0.75, 1), glass(shared, 0.22)), crystal(shared, 0.38, -1))
  const ring = ringOf(shared, 1.05, 0.5)
  ring.rotation.x = 1.2
  object.add(ring)
  return { object, spin: (o, t) => void o.rotation.set(Math.sin(t * 0.4) * 0.2, t * 0.25, 0) }
}

const makePlates: Make = (shared) => {
  const object = new Group()
  for (let i = 0; i < 3; i += 1) {
    const plate = wireBox(shared, 1.6 + i * 0.4, 0.06, 1.1 + i * 0.3, 0.6)
    plate.position.y = i * 0.55 - 0.55
    object.add(plate)
  }
  object.rotation.x = 0.35
  return { object, spin: (o, t) => void (o.rotation.y = t * 0.2) }
}

const makeRoute: Make = (shared, low) => {
  const object = new Group()
  const crate = wireBox(shared, 0.7, 0.7, 0.7, 0.7)
  crate.position.set(1.15, 0.45, 0)
  const path: number[] = []
  const count = low ? 34 : 56
  for (let i = 0; i < count; i += 1) {
    const u = i / (count - 1)
    path.push(-1.8 + u * 2.9, Math.sin(u * Math.PI * 2) * 0.35 + u * 0.4 - 0.4, Math.cos(u * 5) * 0.2)
  }
  object.add(crate, network(path, shared, 4, 0.2, 0.85), ringOf(shared, 1.5, 0.28))
  return { object, spin: (o, t) => void o.rotation.set(0.25, Math.sin(t * 0.3) * 0.5, 0), }
}

interface Slot {
  make: Make
  at: number
  side: number
  z: number
}

/** الأول هو الأساسي (فوق عند الهيرو)، والباقي بيمشي مع التمرير على الجنبين. */
const LAYOUT: Readonly<Record<PageVariant, readonly Slot[]>> = {
  world: [
    { make: makeGlobe, at: 0.16, side: -0.9, z: -2.5 },
    { make: makeCores, at: 0.62, side: 0.92, z: -3 },
  ],
  future: [
    { make: makeGyro, at: 0.16, side: -0.9, z: -2.5 },
    { make: makeGlobe, at: 0.7, side: 0.92, z: -3.5 },
  ],
  ai: [
    { make: makeBrain, at: 0.16, side: -0.9, z: -2.5 },
    { make: makeCores, at: 0.55, side: 0.92, z: -3 },
    { make: makeCrystals, at: 0.86, side: -0.92, z: -3.5 },
  ],
  business: [
    { make: makeCity, at: 0.16, side: -0.9, z: -2.5 },
    { make: makePlates, at: 0.62, side: 0.92, z: -3 },
  ],
  innovation: [
    { make: makeCrystals, at: 0.16, side: -0.9, z: -2.5 },
    { make: makeGyro, at: 0.62, side: 0.92, z: -3 },
  ],
  vision: [
    { make: makeRipples, at: 0.16, side: -0.9, z: -2.5 },
    { make: makeBrain, at: 0.62, side: 0.92, z: -3.2 },
  ],
  systems: [
    { make: makeCores, at: 0.14, side: -0.9, z: -2.5 },
    { make: makeCores, at: 0.46, side: 0.92, z: -3 },
  ],
  plans: [
    { make: makePlates, at: 0.14, side: -0.9, z: -2.5 },
    { make: makeCrystals, at: 0.5, side: 0.92, z: -3 },
  ],
  logistics: [
    { make: makeRoute, at: 0.16, side: -0.88, z: -2.5 },
    { make: makeCity, at: 0.66, side: 0.92, z: -3 },
  ],
  owner: [
    { make: makeCity, at: 0.2, side: -0.9, z: -2.5 },
    { make: makePlates, at: 0.62, side: 0.92, z: -3 },
  ],
}

export async function mountPageField(container: HTMLElement, canvas: HTMLCanvasElement, options: PageFieldOptions): Promise<SceneHandle> {
  const stage = createStage(canvas, container, { ...options, fov: FOV, environment: false })
  const low = options.tier === 'low'
  const shared: Shared = { time: { value: 0 }, pixel: { value: stage.renderer.getPixelRatio() }, accent: tokenColor(container, '--accent', '#20b1fa') }
  const scene = stage.scene

  // الشبكة العصبية بطول الصفحة (نفس فكرة الرئيسية بعدد نقط أقل).
  const spine = new Group()
  scene.add(spine)
  const nodes: number[] = []
  const nodeCount = low ? 120 : 240
  for (let i = 0; i < nodeCount; i += 1) nodes.push((hash(i + 7) - 0.5) * 1.15, -hash(i + 1007), -1.5 - hash(i + 2007) * 7)
  let net: Group | null = null
  const buildNet = (width: number, depth: number) => {
    if (net !== null) {
      spine.remove(net)
      net.traverse((child) => {
        const mesh = child as Mesh
        mesh.geometry?.dispose()
        ;(mesh.material as ShaderMaterial | undefined)?.dispose()
      })
    }
    const real: number[] = []
    for (let i = 0; i < nodes.length; i += 3) real.push((nodes[i] ?? 0) * width, (nodes[i + 1] ?? 0) * depth, nodes[i + 2] ?? 0)
    net = network(real, shared, 5, 1.6, 0.7)
    spine.add(net)
  }

  const pieces: Piece[] = LAYOUT[options.variant].map((slot, index) => {
    const made = slot.make(shared, low)
    scene.add(made.object)
    return { ...made, at: slot.at, side: slot.side, z: slot.z, essential: index === 0 }
  })

  // أرضية شبكة ضي عند الـ footer.
  const grid = new Mesh(
    new PlaneGeometry(40, 30),
    new ShaderMaterial({
      uniforms: { uColor: { value: shared.accent }, uTime: shared.time, uCentre: { value: new Vector3(0, 0, -9) } },
      vertexShader: GRID_VERTEX,
      fragmentShader: GRID_FRAGMENT,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
  )
  grid.rotation.x = -Math.PI / 2
  scene.add(grid)

  let scale = 1
  let scrollY = window.scrollY
  let lastHeight = 0
  const measure = () => {
    const height = Math.max(1, container.clientHeight)
    scale = VIEW_HEIGHT / height
    const viewWidth = (VIEW_HEIGHT * container.clientWidth) / height
    const pageHeight = document.documentElement.scrollHeight
    if (pageHeight !== lastHeight) {
      lastHeight = pageHeight
      buildNet(viewWidth * 1.1, pageHeight * scale)
    }
    // مجسّمات أصغر على الشاشات الضيقة، وعلى الموبايل الأساسي بس.
    const fit = Math.min(1, Math.max(0.5, viewWidth / 9))
    const narrow = viewWidth < 5
    for (const piece of pieces) {
      piece.object.visible = piece.essential || !narrow
      piece.object.scale.setScalar(fit)
      const depth = (DISTANCE - piece.z) / DISTANCE
      piece.object.position.set((piece.side * viewWidth * 0.5 - Math.sign(piece.side) * 0.5) * depth, -pageHeight * piece.at * scale, piece.z)
    }
    const footer = document.getElementById('site-footer')
    if (footer === null) grid.visible = false
    else {
      grid.visible = true
      const rect = footer.getBoundingClientRect()
      grid.position.set(0, -(rect.top + window.scrollY + rect.height * 0.85) * scale, -9)
    }
    stage.invalidate()
  }
  stage.onResize(() => {
    shared.pixel.value = stage.renderer.getPixelRatio()
    measure()
  })
  const observer = new ResizeObserver(measure)
  observer.observe(options.root)
  const onScroll = () => {
    scrollY = window.scrollY
    stage.invalidate()
  }
  window.addEventListener('scroll', onScroll, { passive: true })

  let lookX = 0
  let lookY = 0
  stage.onFrame((dt, time) => {
    const live = stage.isLive()
    shared.time.value = live ? time : 12
    lookX += (stage.pointer.x * 0.6 - lookX) * Math.min(1, dt * 2)
    lookY += (stage.pointer.y * 0.3 - lookY) * Math.min(1, dt * 2)
    const centre = -(scrollY + container.clientHeight / 2) * scale
    stage.camera.position.set(live ? lookX : 0, centre - (live ? lookY : 0), DISTANCE)
    stage.camera.lookAt(0, centre, 0)
    for (const piece of pieces) if (piece.object.visible) piece.spin(piece.object, shared.time.value)
  })

  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  stage.start()
  return {
    fps: stage.fps,
    dispose() {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll)
      stage.dispose()
    },
  }
}
