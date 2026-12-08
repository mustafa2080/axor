import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, Points, ShaderMaterial, TorusGeometry, Vector3 } from 'three'
import type { Object3D } from 'three'
import type { SceneHandle, SceneOptions } from './scenes.ts'
import { createStage, tokenColor } from './stage.ts'
import { DISTANCE, FOV, GRID_FRAGMENT, GRID_VERTEX, POINT_FRAGMENT, POINT_VERTEX, VIEW_HEIGHT, crystal, fresnel, hash, network } from './field-kit.ts'
import type { Shared } from './field-kit.ts'

// خلفية الصفحة الرئيسية 3D: كانفاس واحد ثابت ورا الصفحة كلها (سياق WebGL واحد)، والكاميرا بتنزل مع التمرير.
// كل مجسّم متثبّت على قسم من الصفحة (بالـ id)، فبيمشي مع محتواه؛ اللي ورا (z سالب) بيتحرك أبطأ = عمق حقيقي.
// - شبكة عصبية بطول الصفحة: نقط وخطوط بتجري عليها نبضات ضي.
// - الأنظمة: نواتين بيانات سلكيين بيلفوا. «ليه AXOR»: بلورات زجاج بحافة مضيّة. الخطوات: تيار بيانات أفقي.
// - الدعوة الأخيرة: «عقل» كروي من نقط موصولة بينبض. الـ footer: أرضية شبكة ضي لحد الأفق.
// كلها shaders خفيفة من غير إضاءة ولا ملفات. الجودة والوقوف والتوفير من createStage (stage.ts).

export interface FieldOptions extends SceneOptions {
  /** المسافة بين الأقسام بتتغيّر (وصول الكتالوج، الأسئلة): الكانفاس بيعيد القياس لما ده يتغيّر. */
  root: HTMLElement
}

interface Anchored {
  object: Object3D
  /** id القسم (أو `footer`)، ومكانه جوه القسم: 0 أوله و1 آخره. */
  anchor: string
  at: number
  /** x بالنسبة لنص عرض المشهد (-1 شمال، 1 يمين). */
  side: number
  z: number
  spin?: (object: Object3D, time: number) => void
}

export async function mountAiField(container: HTMLElement, canvas: HTMLCanvasElement, options: FieldOptions): Promise<SceneHandle> {
  const stage = createStage(canvas, container, { ...options, fov: FOV, environment: false })
  const low = options.tier === 'low'
  const shared: Shared = { time: { value: 0 }, pixel: { value: stage.renderer.getPixelRatio() }, accent: tokenColor(container, '--accent', '#20b1fa') }
  const scene = stage.scene

  // ---- الشبكة العصبية بطول الصفحة (إحداثيات نسبية؛ بتتمد على طول الصفحة وعرض الشاشة) ----
  const spine = new Group()
  const nodes: number[] = []
  const nodeCount = low ? 260 : 520
  for (let i = 0; i < nodeCount; i += 1) {
    nodes.push((hash(i) - 0.5) * 1.15, -hash(i + 1000), -1.5 - hash(i + 2000) * 7)
  }
  scene.add(spine)
  let net: Group | null = null
  const buildNet = (width: number, depth: number) => {
    if (net !== null) spine.remove(net)
    // نبني بالمقاس الفعلي (مش scale)، عشان المسافات بين النقط والوصلات تفضل طبيعية.
    const real: number[] = []
    for (let i = 0; i < nodes.length; i += 3) real.push((nodes[i] ?? 0) * width, (nodes[i + 1] ?? 0) * depth, nodes[i + 2] ?? 0)
    net = network(real, shared, 5, 1.25, 0.8)
    spine.add(net)
  }

  // ---- مجسّمات الأقسام ----
  const anchored: Anchored[] = []
  const add = (item: Anchored) => {
    anchored.push(item)
    scene.add(item.object)
  }
  // الأنظمة: نواتين بيانات على الجنبين.
  for (const side of [-1, 1]) {
    const core = new Group()
    const shell = new Mesh(new IcosahedronGeometry(0.75, 1), new MeshBasicMaterial({ color: shared.accent, wireframe: true, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false }))
    const inner = crystal(shared, 0.38, -1)
    const ring = new Mesh(new TorusGeometry(1.05, 0.006, 6, 120), new MeshBasicMaterial({ color: shared.accent, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false }))
    ring.rotation.x = 1.2
    core.add(shell, inner, ring)
    add({ object: core, anchor: 'home-systems', at: side < 0 ? 0.3 : 0.7, side: side * 0.86, z: -2.5, spin: (o, t) => {
      o.rotation.y = t * 0.25 * side
      o.rotation.x = Math.sin(t * 0.4) * 0.2
    } })
  }
  // «ليه AXOR»: بلورات بتطفو.
  // في الهوامش بس (برّه عمود المحتوى)، عشان ما تعدّيش على النص.
  for (let i = 0; i < 4; i += 1) {
    const gem = crystal(shared, 0.3 + hash(i + 50) * 0.25, 0)
    add({ object: gem, anchor: 'home-why', at: [0.05, 0.85, 0.35, 1.05][i] ?? 0.5, side: i % 2 === 0 ? -1.02 : 1.02, z: -2 - hash(i + 70) * 2, spin: (o, t) => {
      o.rotation.set(t * 0.3 + i, t * 0.45 + i * 2, 0)
      o.position.y += Math.sin(t * 0.8 + i) * 0.003
    } })
  }
  // الخطوات: تيار بيانات أفقي (النقط بتجري على طول الخط في الـ shader).
  {
    const count = low ? 160 : 360
    const positions: number[] = []
    const seeds: number[] = []
    for (let i = 0; i < count; i += 1) {
      positions.push(hash(i + 300) * 2 - 1, (hash(i + 400) - 0.5) * 0.5, (hash(i + 500) - 0.5) * 1.2)
      seeds.push(hash(i + 600))
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 1))
    const streamWidth = { value: 10 }
    const material = new ShaderMaterial({
      uniforms: { uTime: shared.time, uPixel: shared.pixel, uSize: { value: 4 }, uColor: { value: shared.accent }, uOpacity: { value: 0.9 }, uWidth: streamWidth },
      vertexShader: POINT_VERTEX.replace(
        'vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        `float x = mod(position.x * uWidth * 0.5 - uTime * (0.6 + aSeed * 1.4), uWidth) - uWidth * 0.5;
  vec3 p = vec3(x, position.y + sin(x * 0.8 + aSeed * 6.0) * 0.12, position.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);`,
      ).replace('uniform float uPixel;', 'uniform float uPixel;\nuniform float uWidth;'),
      fragmentShader: POINT_FRAGMENT,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    })
    const stream = new Points(geometry, material)
    stream.frustumCulled = false
    add({ object: stream, anchor: 'home-steps', at: 0.62, side: 0, z: -0.8 })
    stage.onResize((width, height) => {
      streamWidth.value = (VIEW_HEIGHT * width) / height + 2
    })
  }
  // حلقات ورا أقسام «صورة ونص».
  for (let i = 0; i < 3; i += 1) {
    const ring = new Mesh(new TorusGeometry(1.4 + i * 0.45, 0.005, 6, 160), new MeshBasicMaterial({ color: shared.accent, transparent: true, opacity: 0.35 - i * 0.08, blending: AdditiveBlending, depthWrite: false }))
    add({ object: ring, anchor: 'home-splits', at: 0.5, side: 0, z: -5, spin: (o, t) => {
      o.rotation.set(1.1 + Math.sin(t * 0.3 + i) * 0.2, t * (0.1 + i * 0.05), 0)
    } })
  }
  // الدعوة الأخيرة: «عقل» كروي (نقط فيبوناتشي على كرة + وصلات بنبضات) وقلب ضي.
  {
    const brain = new Group()
    const positions: number[] = []
    const count = low ? 260 : 520
    for (let i = 0; i < count; i += 1) {
      const y = 1 - (2 * (i + 0.5)) / count
      const r = Math.sqrt(1 - y * y)
      const a = i * 2.399963
      const wobble = 1 + (hash(i + 900) - 0.5) * 0.12
      positions.push(Math.cos(a) * r * 2.3 * wobble, y * 2.1 * wobble, Math.sin(a) * r * 2.3 * wobble)
    }
    brain.add(network(positions, shared, 3.5, 0.62, 0.4))
    brain.add(new Mesh(new IcosahedronGeometry(1.1, 3), fresnel(shared, 0.3)))
    add({ object: brain, anchor: 'home-start', at: 0.5, side: 0, z: -7, spin: (o, t) => {
      o.rotation.y = t * 0.12
      o.scale.setScalar(1 + Math.sin(t * 1.4) * 0.015)
    } })
  }
  // الـ footer: أرضية شبكة ضي بتجري لحد الأفق.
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
  add({ object: grid, anchor: 'site-footer', at: 0.85, side: 0, z: -9 })

  // ---- القياس: مكان كل قسم في الصفحة ← y في المشهد ----
  let scale = 1
  let viewWidth = 1
  let scrollY = window.scrollY
  let lastHeight = 0
  const measure = () => {
    const height = Math.max(1, container.clientHeight)
    scale = VIEW_HEIGHT / height
    viewWidth = (VIEW_HEIGHT * container.clientWidth) / height
    const pageHeight = document.documentElement.scrollHeight
    if (pageHeight !== lastHeight) {
      lastHeight = pageHeight
      buildNet(viewWidth * 1.1, pageHeight * scale)
    }
    for (const item of anchored) {
      const element = document.getElementById(item.anchor)
      if (element === null) {
        item.object.visible = false
        continue
      }
      const rect = element.getBoundingClientRect()
      const top = rect.top + window.scrollY + rect.height * item.at
      // الحاجة اللي ورا (z سالب) بتتشاف أصغر: بنكبّر x بنسبة البعد عشان تفضل على حافة الشاشة.
      const depth = (DISTANCE - item.z) / DISTANCE
      item.object.visible = true
      item.object.position.set((item.side * viewWidth * 0.5 - Math.sign(item.side) * 0.5) * depth, -top * scale, item.z)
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
    for (const item of anchored) if (item.spin !== undefined && item.object.visible) item.spin(item.object, shared.time.value)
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

/** مجسّم صغير للنافبار: نواة AI سلكية بحلقة بتلف (سياق WebGL صغير لوحده). */
export async function mountAiOrb(container: HTMLElement, canvas: HTMLCanvasElement, options: SceneOptions): Promise<SceneHandle> {
  const stage = createStage(canvas, container, { ...options, fov: 30, environment: false })
  const shared: Shared = { time: { value: 0 }, pixel: { value: stage.renderer.getPixelRatio() }, accent: tokenColor(container, '--accent', '#20b1fa') }
  const orb = new Group()
  const wire = new Mesh(new IcosahedronGeometry(0.62, 1), new MeshBasicMaterial({ color: shared.accent, wireframe: true, transparent: true, opacity: 0.9, toneMapped: false }))
  const glass = new Mesh(new IcosahedronGeometry(0.6, 3), fresnel(shared, 1.2))
  const core = new Mesh(new IcosahedronGeometry(0.22, 2), new MeshBasicMaterial({ color: shared.accent, toneMapped: false }))
  const ring = new Mesh(new TorusGeometry(0.9, 0.025, 8, 96), new MeshBasicMaterial({ color: shared.accent, toneMapped: false, transparent: true, opacity: 0.85 }))
  ring.rotation.x = 1.2
  orb.add(wire, glass, core, ring)
  stage.scene.add(orb)
  stage.camera.position.set(0, 0, 4.4)
  stage.camera.lookAt(0, 0, 0)
  stage.onFrame((_dt, time) => {
    const t = stage.isLive() ? time : 1
    wire.rotation.set(t * 0.6, t * 0.9, 0)
    ring.rotation.z = t * 1.4
    core.scale.setScalar(1 + Math.sin(t * 3) * 0.12)
  })
  stage.start()
  return { fps: stage.fps, dispose: () => stage.dispose() }
}
