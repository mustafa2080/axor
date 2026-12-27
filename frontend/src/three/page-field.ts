import { AdditiveBlending, Group, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import { DISTANCE, FOV, GRID_FRAGMENT, GRID_VERTEX, VIEW_HEIGHT, hash, network } from './field-kit.ts'
import type { Shared } from './field-kit.ts'
import { makeAnswers, makeBrain, makeBroken, makeCity, makeCores, makeCrystals, makeGlobe, makeGyro, makeLaunch, makeModules, makePlates, makeRipples, makeRoute, makeShield, makeSignal } from './page-pieces.ts'
import type { Made, Make } from './page-pieces.ts'
import type { SceneHandle, SceneOptions } from './scenes.ts'
import { createStage, tokenColor } from './stage.ts'

// خلفية كل الصفحات غير الرئيسية (العامة والحساب ولوحات التحكم، ADR-0067): نفس فكرة خلفية الرئيسية (`ai-field.ts`)، كانفاس واحد
// ثابت ورا الصفحة (سياق WebGL واحد) والكاميرا بتنزل مع التمرير، بس المجسّمات مش متثبّتة على أقسام بالـ id:
// كل مجسّم له مكان كنسبة من طول الصفحة، فالمشهد بيشتغل على أي صفحة من غير ما يعتمد على محتواها.
// كل صفحة ليها مجسّمها المميّز (variant) من `page-pieces.ts`: الكرة للعالم، الجيروسكوب للمستقبل، العقل للذكاء الاصطناعي، المدينة
// لحلول الأعمال، البلورات للابتكار، الحلقات للرؤية، النواتين للأنظمة، الألواح للباقات، المسار للوجستيات.
// الشبكة العصبية بطول الصفحة وأرضية الـ footer مشتركين. كله shaders وخطوط خفيفة من غير إضاءة ولا ملفات.

export type PageVariant = 'world' | 'future' | 'ai' | 'business' | 'innovation' | 'vision' | 'systems' | 'plans' | 'logistics' | 'owner' | 'account' | 'legal' | 'faq' | 'contact' | 'trial' | 'system' | 'lost' | 'console'

export interface PageFieldOptions extends SceneOptions {
  /** عنصر بيتغيّر طوله مع المحتوى (وصول الكتالوج): الكانفاس بيعيد القياس لما ده يتغيّر. */
  root: HTMLElement
  variant: PageVariant
}

interface Slot {
  make: Make
  /** مكانه كنسبة من طول الصفحة (0 فوق و1 تحت). */
  at: number
  /** بدل `at`: مسافة ثابتة من أول الصفحة بالبكسل (لصفحات طولها بيتغيّر كتير). */
  top?: number
  /** x بالنسبة لنص عرض المشهد (-1 شمال، 1 يمين). */
  side: number
  z: number
  size?: number
}

interface Piece extends Made {
  slot: Slot
  /** على الموبايل الضيق بنكتفي بالمجسّم الأساسي (الباقي بيزحم النص). */
  essential: boolean
}

/** جوه شريط رأس الصفحة كله، جنب العنوان: مش مقصوص عند الحافة ولا مستخبي ورا الكروت اللي تحته. */
const IN_HEADER = { at: 0, top: 182, side: -0.62, z: -2, size: 0.82 }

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
    { make: makeCores, ...IN_HEADER },
    { make: makeCores, at: 0.46, side: 0.92, z: -3 },
  ],
  plans: [
    { make: makePlates, ...IN_HEADER },
    { make: makeCrystals, at: 0.5, side: 0.92, z: -3 },
  ],
  logistics: [
    { make: makeRoute, at: 0.16, side: -0.88, z: -2.5 },
    { make: makeCity, at: 0.66, side: 0.92, z: -3 },
  ],
  // الدرع كبير في نص الشاشة الفاضي جنب النموذج؛ على الموبايل بيبهت ورا اللوح.
  account: [{ make: makeShield, at: 0.3, side: -0.5, z: -1, size: 1.35 }],
  legal: [
    { make: makeShield, ...IN_HEADER },
    { make: makeRipples, at: 0.6, side: 0.92, z: -3.5 },
  ],
  faq: [
    { make: makeAnswers, ...IN_HEADER },
    { make: makeCrystals, at: 0.62, side: 0.92, z: -3.2 },
  ],
  contact: [
    { make: makeSignal, ...IN_HEADER },
    { make: makeRipples, at: 0.66, side: 0.92, z: -3.2 },
  ],
  trial: [
    { make: makeLaunch, ...IN_HEADER },
    { make: makeCores, at: 0.64, side: 0.92, z: -3 },
  ],
  system: [
    { make: makeModules, ...IN_HEADER },
    { make: makePlates, at: 0.52, side: 0.92, z: -3 },
    { make: makeGyro, at: 0.8, side: -0.92, z: -3.2 },
  ],
  lost: [{ make: makeBroken, at: 0.24, side: -0.55, z: -1.5, size: 1.25 }],
  // لوحات التحكم: مجسّم واحد جنب رأس الصفحة بس (بالبكسل من فوق)، فمفيش حاجة بتعدّي ورا الجداول والأزرار.
  console: [{ make: makeBrain, at: 0, top: 130, side: -0.62, z: -3, size: 0.85 }],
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
    return { ...made, slot, essential: index === 0 }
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
      const { at, top, side, z, size = 1 } = piece.slot
      piece.object.scale.setScalar(fit * size)
      const depth = (DISTANCE - z) / DISTANCE
      piece.object.position.set((side * viewWidth * 0.5 - Math.sign(side) * 0.5) * depth, -(top ?? pageHeight * at) * scale, z)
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
