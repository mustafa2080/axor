import { ACESFilmicToneMapping, AdditiveBlending, CircleGeometry, Color, DirectionalLight, HemisphereLight, Mesh, PMREMGenerator, PerspectiveCamera, PointLight, Scene, ShaderMaterial, WebGLRenderer } from 'three'
import type { Material, Object3D, Texture } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { SceneStatus } from './env.ts'
import { FpsGuard, TIER_SETTINGS, isSoftwareRenderer } from './quality.ts'
import type { Tier, TierSettings } from './quality.ts'

// أساس أي مشهد 3D عندنا: renderer على canvas موجود، كاميرا، إضاءة وبيئة انعكاس مبنية بالكود (من غير أي
// ملف HDR ولا تحميل من برّه)، وحلقة رسم بتقف لما المشهد يبقى برّه الشاشة أو التبويب مخفي، وبتنزّل الجودة ثم
// تقف على إطار ثابت لو الجهاز مش ملاحق. مع «تقليل الحركة» مفيش حلقة خالص: إطار واحد، وبيترسم تاني عند الطلب.

/** أقصى عدد بكسلات للمشهد على الرسم البرمجي (حوالي 800×600). */
const SOFTWARE_MAX_PIXELS = 320_000

const WARM_UP_MS = 2500

export interface StageOptions {
  tier: Exclude<Tier, 'still'>
  reducedMotion: boolean
  fov?: number
  /** بيئة الانعكاس (PMREM) والإضاءة: لازمة لخامات PBR (الروبوت). مشهد من shaders بس (الكرة) بيقفلها ويوفّر بناءها. */
  environment?: boolean
  onStatus: (status: SceneStatus) => void
}

export interface Stage {
  readonly scene: Scene
  readonly camera: PerspectiveCamera
  readonly renderer: WebGLRenderer
  readonly settings: TierSettings
  /** مؤشر الزائر جوه الحاوية، من -1 لـ 1 (0 لو مفيش). */
  readonly pointer: { x: number; y: number }
  /** الحلقة شغالة؟ false = إطار ثابت بيترسم عند الطلب (تقليل حركة، أو الحارس وقّف الحلقة). */
  isLive(): boolean
  onFrame(callback: (dt: number, time: number) => void): void
  onResize(callback: (width: number, height: number) => void): void
  /** اطلب رسم إطار (في الوضع الثابت). */
  invalidate(): void
  start(): void
  /** آخر متوسط إطارات في الثانية (0 قبل ما يتحسب). */
  fps(): number
  dispose(): void
}

/** لون من متغيّر CSS على العنصر، أو البديل لو مش متعرّف. */
export function tokenColor(element: Element, name: string, fallback: string): Color {
  const value = getComputedStyle(element).getPropertyValue(name).trim()
  try {
    return new Color(value === '' ? fallback : value)
  } catch {
    return new Color(fallback)
  }
}

/** اسم كارت الرسم لو المتصفح بيقوله (للتعرّف على الرسم البرمجي بس؛ ما بيتخزّنش ولا بيتبعت). */
function softwareRendererName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name: unknown = info === null ? gl.getParameter(gl.RENDERER) : gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    return typeof name === 'string' ? name : ''
  } catch {
    return ''
  }
}

const GLOW_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const GLOW_FRAGMENT = `
uniform vec3 color;
uniform float strength;
uniform float core;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float soft = pow(clamp(1.0 - d, 0.0, 1.0), 2.2);
  float hot = smoothstep(core, 0.0, d);
  // الشفافية = الشدة: الكانفاس شفاف فوق الصفحة، فالقرص لازم يبهت لشفاف مش لأسود.
  float a = clamp(soft * strength + hot * strength * 0.9, 0.0, 1.0);
  gl_FragColor = vec4(color, a);
}`

/**
 * قرص ضي ناعم على الأرض (بيبهت من المركز للحافة، additive، من غير أي صورة): أرضية مضيّة تحت الروبوت أو القاعدة
 * بدل حلقات حادة. `core` نسبة القلب الأسطع (0 لـ 1).
 */
export function glowDisc(radius: number, color: Color, strength: number, core = 0.35): Mesh {
  const material = new ShaderMaterial({
    uniforms: { color: { value: color }, strength: { value: strength }, core: { value: core } },
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  })
  const disc = new Mesh(new CircleGeometry(radius, 48), material)
  disc.rotation.x = -Math.PI / 2
  return disc
}

/** ظل تلامس ناعم على الأرض تحت المجسّم (قرص غامق بيبهت للحافة): بيثبّت رجليه على الأرض بدل ما يبان طاير. */
export function shadowDisc(radius: number, strength: number): Mesh {
  const material = new ShaderMaterial({
    uniforms: { color: { value: new Color(0x00040c) }, strength: { value: strength }, core: { value: 0.5 } },
    vertexShader: GLOW_VERTEX,
    fragmentShader: GLOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  })
  const disc = new Mesh(new CircleGeometry(radius, 40), material)
  disc.rotation.x = -Math.PI / 2
  return disc
}

export function disposeObject(root: Object3D): void {
  root.traverse((node) => {
    const mesh = node as Object3D & { geometry?: { dispose(): void }; material?: Material | Material[] }
    mesh.geometry?.dispose()
    const materials = mesh.material === undefined ? [] : Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture === true) (value as Texture).dispose()
      material.dispose()
    }
  })
}

export function createStage(canvas: HTMLCanvasElement, container: HTMLElement, options: StageOptions): Stage {
  const settings = { ...TIER_SETTINGS[options.tier] }
  // لو المتصفح رفض السياق، ده بيرمي والمستدعي بيرجع للصورة الثابتة.
  const renderer = new WebGLRenderer({ canvas, antialias: settings.antialias, alpha: true, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.setClearColor(0x000000, 0)

  const scene = new Scene()
  const camera = new PerspectiveCamera(options.fov ?? 35, 1, 0.1, 100)

  // الإضاءة الكاملة: بيئة انعكاس (PMREM) + 4 أضواء. المبسّطة: ضوء سما وضوء اتجاه بس، من غير بيئة ولا أضواء
  // نقطية: شكل أهدى شوية بس تكلفة الرسم لكل بكسل أقل بكتير. بنبدأ بيها على الرسم البرمجي (من غير كارت شاشة)،
  // وبنتحوّل ليها لو الحارس لقى الجهاز مش ملاحق.
  const software = isSoftwareRenderer(softwareRendererName(renderer.getContext()))
  let environment: Texture | null = null
  let simple = false
  const extras: PointLight[] = []
  let sky: HemisphereLight | null = null
  let key: DirectionalLight | null = null
  const simplify = () => {
    if (simple) return
    simple = true
    scene.environment = null
    environment?.dispose()
    environment = null
    for (const light of extras) scene.remove(light)
    if (sky !== null) sky.intensity = 2.0
    if (key !== null) key.intensity = 2.6
  }
  if (options.environment !== false) {
    const accent = tokenColor(container, '--accent', '#20b1fa')
    sky = new HemisphereLight(0xdcebff, 0x0a2a55, 0.95)
    key = new DirectionalLight(0xffffff, 2.1)
    key.position.set(-2.5, 4, 5)
    // ضوء حافة سماوي من ورا: بيرسم خط ضي على حدود المجسّم ويفصله عن الخلفية الغامقة. بيفضل حتى في الإضاءة المبسّطة.
    const edge = new DirectionalLight(accent, 3.2)
    edge.position.set(3.5, 2.2, -4)
    const edgeLeft = new DirectionalLight(accent, 1.9)
    edgeLeft.position.set(-4, 1.2, -3)
    scene.add(sky, key, edge, edgeLeft)
    const rim = new PointLight(accent, 30, 14, 1.6)
    rim.position.set(3, 2.4, -2.5)
    const fill = new PointLight(accent, 8, 10, 1.8)
    fill.position.set(-3, 0.6, 2)
    extras.push(rim, fill)
    scene.add(rim, fill)
    if (software) {
      simplify()
    } else {
      const pmrem = new PMREMGenerator(renderer)
      const room = new RoomEnvironment()
      environment = pmrem.fromScene(room, 0.04).texture
      disposeObject(room)
      pmrem.dispose()
      scene.environment = environment
      scene.environmentIntensity = 0.55
    }
  }

  const frameCallbacks: ((dt: number, time: number) => void)[] = []
  const resizeCallbacks: ((width: number, height: number) => void)[] = []
  const pointer = { x: 0, y: 0 }
  const guard = new FpsGuard()
  let live = !options.reducedMotion
  let visible = true
  let shown = !document.hidden
  let lost = false
  let disposed = false
  let raf = 0
  let previous = 0
  let warmUp = 0
  const fullPixelRatio = Math.min(window.devicePixelRatio || 1, settings.maxPixelRatio)
  let pixelRatio = fullPixelRatio

  const resize = () => {
    const width = Math.max(1, container.clientWidth)
    const height = Math.max(1, container.clientHeight)
    // على الرسم البرمجي التكلفة بعدد البكسلات: المشهد الكبير بيترسم بدقة أقل بدل ما يقف.
    renderer.setPixelRatio(software ? Math.min(pixelRatio, Math.sqrt(SOFTWARE_MAX_PIXELS / (width * height))) : pixelRatio)
    // false: المقاس في CSS (world.css / three.css)، مش style على العنصر.
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    for (const callback of resizeCallbacks) callback(width, height)
  }

  const renderFrame = (dt: number, time: number) => {
    for (const callback of frameCallbacks) callback(dt, time)
    renderer.render(scene, camera)
  }

  const tick = (now: number) => {
    raf = 0
    if (disposed || lost) return
    const dtMs = previous === 0 ? 16 : now - previous
    previous = now
    if (live) {
      // أول ثانيتين ونص برّه الحساب: تحميل الصفحة وتجهيز الخامات بيبطّأوا الإطارات الأولى على أي جهاز.
      warmUp += dtMs
      const verdict = warmUp > WARM_UP_MS && dtMs < 1500 ? guard.push(dtMs) : 'ok'
      if (verdict === 'down') {
        // أول إنذار: إضاءة أبسط لو لسه كاملة (أكبر توفير)، وإلا دقة أقل.
        if (options.environment !== false && !simple) simplify()
        else pixelRatio = Math.max(0.5, pixelRatio * 0.62)
        resize()
      } else if (verdict === 'stop') {
        // الجهاز مش ملاحق حتى بعد التخفيف مرتين: نقف على إطار ثابت، بس بالدقة الكاملة (إطار واحد تقيل أحسن من صورة مبكسلة دايمة).
        live = false
        pixelRatio = fullPixelRatio
        resize()
        options.onStatus('static')
      }
    }
    renderFrame(Math.min(dtMs, 100) / 1000, now / 1000)
    if (live) schedule()
  }

  const schedule = () => {
    if (raf === 0 && !disposed && !lost && visible && shown) raf = requestAnimationFrame(tick)
  }

  const observer = new ResizeObserver(() => {
    resize()
    if (!live) schedule()
  })
  observer.observe(container)
  const intersection = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting)
    previous = 0
    if (visible) schedule()
  })
  intersection.observe(container)
  const onVisibility = () => {
    shown = !document.hidden
    previous = 0
    if (shown) schedule()
  }
  document.addEventListener('visibilitychange', onVisibility)
  const onPointer = (event: PointerEvent) => {
    const rect = container.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    pointer.x = Math.min(1, Math.max(-1, ((event.clientX - rect.left) / rect.width) * 2 - 1))
    pointer.y = Math.min(1, Math.max(-1, ((event.clientY - rect.top) / rect.height) * 2 - 1))
  }
  if (!options.reducedMotion) window.addEventListener('pointermove', onPointer, { passive: true })
  const onLost = (event: Event) => {
    event.preventDefault()
    lost = true
    options.onStatus('failed')
  }
  const onRestored = () => {
    lost = false
    previous = 0
    options.onStatus(live ? 'live' : 'static')
    schedule()
  }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)

  return {
    scene,
    camera,
    renderer,
    settings,
    pointer,
    isLive: () => live,
    onFrame: (callback) => void frameCallbacks.push(callback),
    onResize: (callback) => void resizeCallbacks.push(callback),
    invalidate: () => {
      if (!live) schedule()
    },
    start: () => {
      resize()
      options.onStatus(live ? 'live' : 'static')
      schedule()
    },
    fps: () => guard.fps,
    dispose: () => {
      disposed = true
      if (raf !== 0) cancelAnimationFrame(raf)
      observer.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pointermove', onPointer)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      disposeObject(scene)
      environment?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
