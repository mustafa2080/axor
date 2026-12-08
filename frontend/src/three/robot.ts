import { AnimationMixer, Box3, Group, LoopOnce, LoopRepeat, Quaternion, Vector3 } from 'three'
import type { AnimationAction, Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { NODE_NAMES, normalizedScale, playModeOf, resolveClip, safeModelUrl } from './model-contract.ts'

// تحميل مجسّم المرشد (GLB) وتشغيله. المجسّم بيتبدّل من غير كود: أي GLB بيلتزم بالعقد (model-contract.ts).
// الناقص بيتعامل معاه بهدوء: حركة مش موجودة ← idle، مفيش حركات خالص ← طفو خفيف بالكود، مفيش عقدة راس أو
// عينين ← من غير متابعة مؤشر ولا رمش، مفيش عقدة `Breath` ← من غير نفَس (المجسّم اللي رجليه على الأرض بيتنفّس من صدره،
// مش بطلوع ونزول الجسم كله).

const FADE = 0.3
const tmpQuaternion = new Quaternion()
const X_AXIS = new Vector3(1, 0, 0)
const Y_AXIS = new Vector3(0, 1, 0)

export interface Robot {
  /** المجسّم بعد التطبيع: القاعدة عند y=0 والارتفاع `height`. */
  readonly object: Group
  /** أسماء الحركات اللي في الملف. */
  readonly clips: readonly string[]
  /** شغّل حركة (بالاسم المطلوب؛ الناقص بيرجع لـ idle). */
  play(clip: string): void
  /** لفّ الجسم حوالين Y ناحية زاوية (راديان). */
  face(yaw: number): void
  /** `live` false = وضع ثابت: مفيش رمش ولا متابعة، والحركة بتقف على وضع معبّر. */
  update(dt: number, pointer: { x: number; y: number }, live: boolean): void
  dispose(): void
}

export async function loadRobot(url: string, height: number): Promise<Robot> {
  const response = await fetch(safeModelUrl(url), { credentials: 'same-origin' })
  if (!response.ok) throw new Error(`model ${response.status}`)
  const gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '')
  const model = gltf.scene

  // تطبيع: أياً كان مقاس الملف، الارتفاع ثابت والقاعدة عند الأصل.
  const box = new Box3().setFromObject(model)
  const size = box.getSize(new Vector3())
  const centre = box.getCenter(new Vector3())
  const scale = normalizedScale(size.y, height)
  model.scale.multiplyScalar(scale)
  model.position.set(-centre.x * scale, -box.min.y * scale, -centre.z * scale)
  const object = new Group()
  object.add(model)

  const mixer = new AnimationMixer(model)
  const actions = new Map<string, AnimationAction>()
  for (const clip of gltf.animations) actions.set(clip.name, mixer.clipAction(clip))
  const clips = [...actions.keys()]

  const head: Object3D | undefined = model.getObjectByName(NODE_NAMES.head)
  const headRest = head?.quaternion.clone()
  const eyes = NODE_NAMES.eyes.map((name) => model.getObjectByName(name)).filter((eye): eye is Object3D => eye !== undefined)
  const eyeRest = eyes.map((eye) => eye.scale.y)
  const breath: Object3D | undefined = model.getObjectByName(NODE_NAMES.breath)
  const breathRest = breath?.position.y ?? 0

  let current: AnimationAction | null = null
  let base = resolveClip('idle', clips)
  let requested = 'idle'
  let poseDirty = true
  let targetYaw = 0
  let clock = 0
  let nextBlink = 2.5
  let lookX = 0
  let lookY = 0

  const start = (name: string | null) => {
    const next = name === null ? null : (actions.get(name) ?? null)
    if (next === current) return
    if (next !== null && name !== null) {
      const mode = playModeOf(name)
      next.reset()
      next.setLoop(mode === 'loop' ? LoopRepeat : LoopOnce, mode === 'loop' ? Infinity : 1)
      next.clampWhenFinished = mode !== 'loop'
      next.play()
      if (current !== null) next.crossFadeFrom(current, FADE, false)
      else next.fadeIn(FADE)
    } else if (current !== null) {
      current.fadeOut(FADE)
    }
    current = next
    poseDirty = true
  }

  mixer.addEventListener('finished', (event) => {
    // حركة المرة الواحدة (تحية، ردّ فعل) بترجع للحلقة الأساسية؛ الإشارة بتفضل واقفة.
    if (event.action === current && playModeOf(requested) === 'once') {
      requested = base ?? 'idle'
      start(base)
    }
  })
  start(base)

  return {
    object,
    clips,
    play(clip) {
      requested = clip
      const resolved = resolveClip(clip, clips)
      if (resolved !== null && playModeOf(resolved) === 'loop') base = resolved
      if (resolved !== null && actions.get(resolved) === current && playModeOf(resolved) !== 'loop') {
        current.reset().play()
        poseDirty = true
        return
      }
      start(resolved)
    },
    face(yaw) {
      targetYaw = yaw
    },
    update(dt, pointer, live) {
      clock += dt
      if (head !== undefined && headRest !== undefined) head.quaternion.copy(headRest)
      if (live) {
        mixer.update(dt)
        object.rotation.y += (targetYaw - object.rotation.y) * Math.min(1, dt * 4)
      } else {
        if (poseDirty && current !== null) {
          // وضع ثابت: الحركة على وضع معبّر (آخر الإشارة، أو تلت التحية) من غير تشغيل.
          const clip = current.getClip()
          const at = playModeOf(clip.name) === 'hold' ? clip.duration : playModeOf(clip.name) === 'once' ? clip.duration * 0.4 : 0
          for (const action of actions.values()) if (action !== current) action.stop()
          current.reset().play()
          current.setEffectiveWeight(1)
          mixer.setTime(at)
          poseDirty = false
        }
        object.rotation.y = targetYaw
      }
      // النفَس: دايماً شغال فوق أي حركة (حتى الإشارة الواقفة على آخر وضع)، فالروبوت عمره ما يبقى تمثال.
      if (breath !== undefined) breath.position.y = breathRest + (live ? (Math.sin(clock * 1.9) * 0.5 + 0.5) * 0.007 * (size.y || 1) : 0)
      if (clips.length === 0 && live) model.position.y = -box.min.y * scale + Math.sin(clock * 1.6) * 0.012 * height
      if (head !== undefined && live) {
        lookX += (pointer.x * 0.32 - lookX) * Math.min(1, dt * 3)
        lookY += (pointer.y * 0.18 - lookY) * Math.min(1, dt * 3)
        head.quaternion.multiply(tmpQuaternion.setFromAxisAngle(Y_AXIS, lookX)).multiply(tmpQuaternion.setFromAxisAngle(X_AXIS, lookY))
      }
      if (eyes.length > 0) {
        let closed = false
        if (live) {
          if (clock > nextBlink + 0.13) nextBlink = clock + 2.4 + Math.random() * 3
          closed = clock > nextBlink
        }
        eyes.forEach((eye, index) => {
          eye.scale.y = (eyeRest[index] ?? 1) * (closed ? 0.12 : 1)
        })
      }
    },
    dispose() {
      mixer.stopAllAction()
      mixer.uncacheRoot(model)
    },
  }
}
