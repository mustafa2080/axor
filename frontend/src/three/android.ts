import {
  AdditiveBlending,
  BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Points,
  PointsMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three'
import type { Robot } from './robot.ts'

// المساعد الذكي (Android): مجسّم مبني بالكود بالكامل، من غير ملف GLB. جسم علوي طاير فوق منصة ضي: خوذة بيضا
// لامعة، واجهة زجاج غامق فيها شريطين عيون مضيّين، رقبة معدن بحلقات نور، صدر فيه قلب مضيّ بينبض، ودراعين؛
// الدراع الشمال بيقدّم كرة بيانات بتلف فوق كفه. حواليه حلقات مدار وسحابة نقط موصولة (شبكة عصبية).
// بيطبّق نفس واجهة `Robot` (robot.ts)، فالمشهد بيشغّله زي المرشد بالظبط: متابعة المؤشر، رمش، نفَس، ووضع ثابت.

/** ارتفاع المجسّم بالوحدات قبل التطبيع (من قاعدة المنصة لأعلى الخوذة). */
const RAW_HEIGHT = 1.9

interface Palette {
  accent: Color
}

function materials({ accent }: Palette) {
  return {
    shell: new MeshPhysicalMaterial({ color: 0xe8eef6, metalness: 0.12, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.06 }),
    trim: new MeshPhysicalMaterial({ color: 0xb9c6d6, metalness: 0.6, roughness: 0.3, clearcoat: 0.6 }),
    metal: new MeshStandardMaterial({ color: 0x0c1828, metalness: 0.92, roughness: 0.3 }),
    glass: new MeshPhysicalMaterial({ color: 0x01050e, metalness: 0.3, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02 }),
    glow: new MeshBasicMaterial({ color: accent, toneMapped: false }),
    glowSoft: new MeshBasicMaterial({ color: accent, toneMapped: false, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false }),
    wire: new MeshBasicMaterial({ color: accent, toneMapped: false, wireframe: true, transparent: true, opacity: 0.85 }),
  }
}

/** شريط ضي منحني على سطح الخوذة بين زاويتين (حوالين Y)، على ارتفاع y من مركز الراس. */
function arcBar(radius: number, y: number, from: number, to: number, thickness: number, material: MeshBasicMaterial): Mesh {
  const points: Vector3[] = []
  for (let i = 0; i <= 12; i += 1) {
    const angle = from + ((to - from) * i) / 12
    points.push(new Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius))
  }
  return new Mesh(new TubeGeometry(new CatmullRomCurve3(points), 24, thickness, 8, false), material)
}

function ring(radius: number, tube: number, material: MeshBasicMaterial | MeshStandardMaterial | MeshPhysicalMaterial, segments = 96): Mesh {
  return new Mesh(new TorusGeometry(radius, tube, 12, segments), material)
}

/** سحابة نقط في قشرة كروية مفلطحة + خطوط بين النقط القريبة: شبكة عصبية حوالين المساعد. */
function neuralCloud(count: number, accent: Color): Group {
  const group = new Group()
  const positions: number[] = []
  const points: Vector3[] = []
  // توزيع ثابت (من غير Math.random) عشان الإطار الثابت والصورة يطلعوا نفس الشكل كل مرة.
  for (let i = 0; i < count; i += 1) {
    const t = i / count
    const phi = Math.acos(1 - 2 * ((i * 0.6180339887) % 1))
    const theta = Math.PI * 2 * t * 37
    const r = 0.72 + 0.26 * (((i * 7919) % 97) / 97)
    const p = new Vector3(Math.sin(phi) * Math.cos(theta) * r * 1.05, Math.cos(phi) * r * 0.82, Math.sin(phi) * Math.sin(theta) * r * 0.75)
    points.push(p)
    positions.push(p.x, p.y, p.z)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  group.add(new Points(geometry, new PointsMaterial({ color: accent, size: 0.022, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false, toneMapped: false })))
  const lines: number[] = []
  for (let a = 0; a < points.length; a += 1) {
    let links = 0
    for (let b = a + 1; b < points.length && links < 2; b += 1) {
      const pa = points[a]
      const pb = points[b]
      if (pa !== undefined && pb !== undefined && pa.distanceTo(pb) < 0.28) {
        lines.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z)
        links += 1
      }
    }
  }
  const lineGeometry = new BufferGeometry()
  lineGeometry.setAttribute('position', new Float32BufferAttribute(lines, 3))
  group.add(new LineSegments(lineGeometry, new LineBasicMaterial({ color: accent, transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, toneMapped: false })))
  return group
}

export function createAndroid(height: number, accent: Color): Robot {
  const m = materials({ accent })
  const root = new Group()
  const model = new Group()
  root.add(model)

  // ---- المنصة: قرص ضي وحلقتين، وشعاع نور طالع منها للجسم ----
  const platform = new Group()
  const disc = new Mesh(new CircleGeometry(0.42, 64), m.glowSoft)
  disc.rotation.x = -Math.PI / 2
  const ringOuter = ring(0.4, 0.006, m.glow)
  ringOuter.rotation.x = Math.PI / 2
  const ringInner = new Mesh(new TorusGeometry(0.3, 0.004, 8, 6), m.glow)
  ringInner.rotation.x = Math.PI / 2
  const beamMaterial = new MeshBasicMaterial({ color: accent, toneMapped: false, transparent: true, opacity: 0.08, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
  const beam = new Mesh(new CylinderGeometry(0.16, 0.36, 0.4, 48, 1, true), beamMaterial)
  beam.position.y = 0.2
  platform.add(disc, ringOuter, ringInner, beam)
  model.add(platform)

  // ---- الجسم (بيطفو فوق المنصة) ----
  const body = new Group()
  body.position.y = 0.45
  model.add(body)

  // الحوض: حلقة ضي تحت الجسم = محرّك الطفو.
  const thruster = ring(0.1, 0.012, m.glow)
  thruster.rotation.x = Math.PI / 2
  const pelvis = new Mesh(new SphereGeometry(0.115, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m.metal)
  pelvis.scale.set(1, 0.7, 0.75)
  pelvis.position.y = 0.06
  thruster.position.y = 0.02
  body.add(pelvis, thruster)

  // الجذع: lathe لصدر عريض بيضيق عند الوسط، مفلطح من قدّام لورا.
  const profile = [
    [0.0, 0.06],
    [0.1, 0.07],
    [0.125, 0.16],
    [0.165, 0.34],
    [0.26, 0.55],
    [0.3, 0.66],
    [0.27, 0.73],
    [0.12, 0.77],
    [0.0, 0.775],
  ].map(([x, y]) => new Vector2(x, y))
  const torso = new Mesh(new LatheGeometry(profile, 64), m.shell)
  torso.scale.z = 0.62
  body.add(torso)
  // حزام الوسط المعدني وخطوط الألواح.
  const waist = ring(0.13, 0.022, m.metal)
  waist.rotation.x = Math.PI / 2
  waist.scale.y = 0.62
  waist.position.y = 0.17
  const seam = ring(0.276, 0.004, m.trim)
  seam.rotation.x = Math.PI / 2
  seam.scale.y = 0.62
  seam.position.y = 0.56
  body.add(waist, seam)

  // قلب الصدر: قاعدة معدن، حلقة ضي، وقرص بينبض.
  const core = new Group()
  core.position.set(0, 0.52, 0.168)
  core.rotation.x = -0.18
  const coreBase = new Mesh(new CylinderGeometry(0.062, 0.066, 0.02, 48), m.metal)
  coreBase.rotation.x = Math.PI / 2
  const coreRing = ring(0.05, 0.007, m.glow, 64)
  coreRing.position.z = 0.012
  const coreDisc = new Mesh(new CircleGeometry(0.036, 48), m.glowSoft)
  coreDisc.position.z = 0.012
  const coreTicks = new Mesh(new TorusGeometry(0.03, 0.003, 4, 3), m.glow)
  coreTicks.position.z = 0.013
  core.add(coreBase, coreRing, coreDisc, coreTicks)
  body.add(core)

  // ---- الرقبة: أسطوانات معدن بينها حلقات نور ----
  const neck = new Group()
  neck.position.y = 0.77
  for (let i = 0; i < 3; i += 1) {
    const segment = new Mesh(new CylinderGeometry(0.052 - i * 0.004, 0.058 - i * 0.004, 0.035, 32), m.metal)
    segment.position.y = 0.02 + i * 0.042
    neck.add(segment)
    if (i < 2) {
      const light = ring(0.05 - i * 0.004, 0.004, m.glow, 48)
      light.rotation.x = Math.PI / 2
      light.position.y = 0.041 + i * 0.042
      neck.add(light)
    }
  }
  body.add(neck)

  // ---- الراس ----
  const head = new Group()
  head.position.y = 1.08
  body.add(head)
  const skull = new Mesh(new SphereGeometry(0.2, 64, 48), m.shell)
  skull.scale.set(0.94, 1.08, 1)
  head.scale.setScalar(1.12)
  // الواجهة: شريحة كروية زجاج قدّام الوش.
  const visor = new Mesh(new SphereGeometry(0.203, 64, 32, Math.PI / 2 - 1.05, 2.1, 0.78, 1.0), m.glass)
  visor.scale.set(0.95, 1.08, 1.01)
  // خط ضي فوق الواجهة، وقمة الخوذة.
  const brow = arcBar(0.196, 0.072, -0.82, 0.82, 0.0035, m.glow)
  const crest = new Mesh(new TorusGeometry(0.202, 0.006, 8, 64, Math.PI * 0.72), m.trim)
  crest.rotation.y = Math.PI / 2
  crest.scale.set(1, 1.08, 1)
  head.add(skull, visor, brow, crest)
  // العينين: شريطين منحنيين جوه الزجاج (بيترمشوا بتصغير Y).
  const eyes = [arcBar(0.2, 0, -0.42, -0.1, 0.011, m.glow), arcBar(0.2, 0, 0.1, 0.42, 0.011, m.glow)].map((bar) => {
    const holder = new Group()
    holder.position.y = 0.02
    holder.add(bar)
    head.add(holder)
    return holder
  })
  // الودان: علبة معدن وحلقة ضي على كل جنب.
  for (const side of [-1, 1]) {
    const pod = new Mesh(new CylinderGeometry(0.06, 0.064, 0.05, 48), m.metal)
    pod.rotation.z = Math.PI / 2
    pod.position.set(side * 0.18, 0.0, -0.01)
    const light = ring(0.04, 0.006, m.glow, 48)
    light.rotation.y = Math.PI / 2
    light.position.set(side * 0.207, 0.0, -0.01)
    head.add(pod, light)
  }

  // ---- الكتفين والدراعين ----
  interface Arm {
    shoulder: Group
    elbow: Group
    hand: Group
  }
  const arm = (side: -1 | 1): Arm => {
    const shoulder = new Group()
    shoulder.position.set(side * 0.33, 0.66, 0)
    const joint = new Mesh(new SphereGeometry(0.075, 32, 24), m.metal)
    const pad = new Mesh(new SphereGeometry(0.1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), m.shell)
    pad.scale.set(1.05, 0.8, 0.95)
    pad.position.y = 0.012
    pad.rotation.z = side * -0.35
    const upper = new Mesh(new CapsuleGeometry(0.052, 0.18, 8, 24), m.shell)
    upper.position.y = -0.16
    const elbow = new Group()
    elbow.position.y = -0.31
    const elbowJoint = new Mesh(new SphereGeometry(0.048, 32, 16), m.metal)
    const fore = new Mesh(new CapsuleGeometry(0.045, 0.17, 8, 24), m.shell)
    fore.position.y = -0.14
    const cuff = ring(0.044, 0.005, m.glow, 48)
    cuff.rotation.x = Math.PI / 2
    cuff.position.y = -0.24
    const hand = new Group()
    hand.position.y = -0.29
    const palm = new Mesh(new SphereGeometry(0.048, 32, 16), m.metal)
    palm.scale.set(0.95, 1.1, 0.55)
    hand.add(palm)
    for (let f = 0; f < 3; f += 1) {
      const finger = new Mesh(new CapsuleGeometry(0.012, 0.045, 4, 12), m.trim)
      finger.position.set((f - 1) * 0.026, -0.065, 0)
      hand.add(finger)
    }
    const thumb = new Mesh(new CapsuleGeometry(0.012, 0.035, 4, 12), m.trim)
    thumb.position.set(side * -0.045, -0.025, 0.018)
    thumb.rotation.z = side * 0.6
    hand.add(thumb)
    elbow.add(elbowJoint, fore, cuff, hand)
    shoulder.add(joint, pad, upper, elbow)
    body.add(shoulder)
    return { shoulder, elbow, hand }
  }
  const right = arm(-1)
  const left = arm(1)

  // ---- كرة البيانات فوق الكف الشمال ----
  const orb = new Group()
  const orbWire = new Mesh(new IcosahedronGeometry(0.075, 1), m.wire)
  const orbCore = new Mesh(new SphereGeometry(0.038, 32, 16), m.glow)
  const orbHalo = new Mesh(new SphereGeometry(0.1, 32, 16), new MeshBasicMaterial({ color: accent, toneMapped: false, transparent: true, opacity: 0.12, blending: AdditiveBlending, depthWrite: false }))
  const orbRing = ring(0.11, 0.0025, m.glow, 64)
  orbRing.rotation.x = Math.PI / 2.4
  orb.add(orbWire, orbCore, orbHalo, orbRing)
  root.add(orb)

  // ---- الهالة: حلقات مدار ونقط شبكة ----
  const aura = new Group()
  aura.position.y = 1.05
  const orbits = [
    { radius: 0.62, tilt: [1.25, 0.15], speed: 0.18 },
    { radius: 0.74, tilt: [1.45, -0.35], speed: -0.12 },
    { radius: 0.86, tilt: [1.1, 0.5], speed: 0.08 },
  ].map(({ radius, tilt, speed }) => {
    const pivot = new Group()
    pivot.rotation.set(tilt[0] ?? 0, 0, tilt[1] ?? 0)
    const track = ring(radius, 0.0018, m.glowSoft, 160)
    const spinner = new Group()
    const satellite = new Mesh(new SphereGeometry(0.014, 16, 8), m.glow)
    satellite.position.x = radius
    spinner.add(satellite)
    pivot.add(track, spinner)
    aura.add(pivot)
    return { spinner, speed }
  })
  const cloud = neuralCloud(220, accent)
  aura.add(cloud)
  root.add(aura)

  // تطبيع الارتفاع (زي robot.ts): القاعدة عند y=0 وارتفاع المجسّم `height`.
  const scale = height / RAW_HEIGHT
  root.scale.setScalar(scale)

  const object = new Group()
  object.add(root)

  // ---- الحركة ----
  let clock = 0
  let present = 0
  let presentTarget = 0
  let targetYaw = 0
  let lookX = 0
  let lookY = 0
  let nextBlink = 2.2
  const handWorld = new Vector3()

  const pose = (t: number, amount: number) => {
    const sway = Math.sin(t * 0.9) * 0.03
    // الدراع اليمين (شمال الشاشة): نازل جنبه مع ميلة بسيطة.
    right.shoulder.rotation.set(-0.08 + sway, 0, -0.16)
    right.elbow.rotation.set(-0.35 - sway, 0, 0)
    right.hand.rotation.set(0.1, 0, 0)
    // الدراع الشمال: من الوقوف لتقديم الكرة (الساعد أفقي لقدّام والكف لفوق).
    left.shoulder.rotation.set(-0.08 - sway - amount * 0.42, 0, 0.16 + amount * 0.12)
    left.elbow.rotation.set(-0.35 + sway - amount * 1.05, 0, 0)
    left.hand.rotation.set(0.1 - amount * 0.25, 0, 0)
  }

  const place = (t: number, live: boolean) => {
    object.updateMatrixWorld(true)
    root.worldToLocal(left.hand.getWorldPosition(handWorld))
    const bob = live ? Math.sin(t * 1.6) * 0.015 : 0
    orb.position.set(handWorld.x, handWorld.y + 0.16 + bob, handWorld.z + 0.02)
    orb.scale.setScalar(0.25 + present * 0.75)
    orb.visible = present > 0.05
  }

  return {
    object,
    clips: ['idle', 'point', 'raise', 'wave', 'talk', 'react'],
    play(clip) {
      presentTarget = clip === 'idle' ? 0 : 1
    },
    face(yaw) {
      targetYaw = yaw
    },
    update(dt, pointer, live) {
      clock += dt
      const t = clock
      if (live) {
        present += (presentTarget - present) * Math.min(1, dt * 2.2)
        object.rotation.y += (targetYaw - object.rotation.y) * Math.min(1, dt * 4)
        body.position.y = 0.45 + Math.sin(t * 1.3) * 0.018
        torso.scale.y = 1 + Math.sin(t * 1.9) * 0.006
        lookX += (pointer.x * 0.45 - lookX) * Math.min(1, dt * 3)
        lookY += (pointer.y * 0.22 - lookY) * Math.min(1, dt * 3)
        head.rotation.set(lookY, lookX, 0)
        const pulse = 0.5 + Math.sin(t * 2.4) * 0.5
        coreDisc.scale.setScalar(0.85 + pulse * 0.25)
        m.glowSoft.opacity = 0.28 + pulse * 0.14
        beamMaterial.opacity = 0.06 + pulse * 0.04
        ringInner.rotation.z = t * 0.4
        coreTicks.rotation.z = -t * 0.8
        orbWire.rotation.set(t * 0.5, t * 0.7, 0)
        orbRing.rotation.z = t * 0.9
        for (const orbit of orbits) orbit.spinner.rotation.z = t * orbit.speed * 3
        cloud.rotation.y = t * 0.05
        if (t > nextBlink + 0.12) nextBlink = t + 2.6 + ((t * 1000) % 2.4)
        const closed = t > nextBlink
        for (const eye of eyes) eye.scale.y = closed ? 0.15 : 1
      } else {
        // وضع ثابت: الكرة متقدّمة والراس قدّام والعينين مفتوحين.
        present = presentTarget
        object.rotation.y = targetYaw
        head.rotation.set(0.04, 0.12, 0)
        for (const eye of eyes) eye.scale.y = 1
      }
      pose(live ? t : 0, present)
      place(t, live)
    },
    dispose() {
      for (const material of Object.values(m)) material.dispose()
      beamMaterial.dispose()
    },
  }
}
