// بيبني مجسّم المرشد (الروبوت) بالكود ويصدّره GLB: `node scripts/build-robot.mjs`
//
//   public/models/guide-robot.glb        المجسّم الأساسي (الست حركات: idle, wave, point, raise, talk, react)
//   ../e2e/fixtures/test-robot.glb       مجسّم اختبار بلون تاني وحركة idle بس (لاختبار التبديل)
//
// `ROBOT_OUT=<مجلد>` بيكتب الملفين في مجلد تاني (معاينة من غير ما نلمس الملف المشحون).
//
// المجسّم معمول من أشكال three.js الهندسية (lathe / capsule / sphere / tube) بخامات PBR ومن غير أي texture، فمفيش
// صور blob: وقت التحميل (الـ CSP بتاعنا `img-src 'self' data:`). اسم AXOR على الصدر هندسة (خطوط مجسّمة على سطح
// الصدر) مش صورة. الناتج بيتسجّل في git؛ السكريبت ده بيتشغّل باليد لما شكل الروبوت يتغيّر، مش جزء من `pnpm build`.
//
// الشكل (الجولة 7، المراجعة التانية): روبوت واقف على رجليه (مش طاير)، دروع بيضا فوق بدلة كحلي غامق، خوذة بوش
// زجاج غامق وعينين قوسين مبتسمين مضيّين، سماعتين بحلقة ضي، اسم AXOR على الصدر بعلامة «القمة» (حرف A ونقطة سماوي)،
// وخطوط فواصل بين الدروع. إيده اليمين (شمال الشاشة) مفتوحة بتقدّم اللي جنبه.
//
// عقد التبديل (docs/brand/README.md، «3D guide model»): Y لفوق، الوش ناحية +Z، الأصل عند مركز القاعدة،
// عُقد اختيارية `Head` `EyeL` `EyeR` `Breath`، وحركات اختيارية بالأسماء دي بالظبط.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

// GLTFExporter بيستخدم FileReader عشان يجمّع الملف الثنائي؛ Node عنده Blob بس.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => {
      this.result = buffer
      this.onloadend?.()
    })
  }
}

const here = dirname(fileURLToPath(import.meta.url))

// ترتيب YXZ: الأول فتح الدراع على جنبه (Z)، بعدين رفعه لقدّام (X)، وآخر حاجة لفّة حوالين المحور الرأسي (Y).
const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'))

function materials(variant) {
  const test = variant === 'test'
  const glowColor = test ? 0xff7a59 : 0x20b1fa
  return {
    shell: new THREE.MeshStandardMaterial({ name: 'Shell', color: test ? 0xf2c14e : 0xeef2f8, roughness: 0.3, metalness: 0.08 }),
    // البدلة اللي تحت الدروع والمفاصل: كحلي قريب من الأسود، لمعته أهدى من الدرع.
    under: new THREE.MeshStandardMaterial({ name: 'Under', color: 0x0a1220, roughness: 0.48, metalness: 0.55 }),
    visor: new THREE.MeshStandardMaterial({ name: 'Visor', color: 0x02060d, roughness: 0.08, metalness: 0.6 }),
    glow: new THREE.MeshStandardMaterial({ name: 'Glow', color: 0x06243a, emissive: glowColor, emissiveIntensity: 1.7, roughness: 0.4 }),
    // فواصل الدروع واسم AXOR: كحلي غامق مطفي.
    seam: new THREE.MeshStandardMaterial({ name: 'Seam', color: 0x10233f, roughness: 0.55, metalness: 0.3 }),
  }
}

// ---- أشكال ----

function named(mesh, name) {
  mesh.name = name
  return mesh
}

function sphere(radius, material, name, scale = [1, 1, 1]) {
  const big = radius > 0.1
  const mid = radius > 0.04
  const mesh = named(new THREE.Mesh(new THREE.SphereGeometry(radius, big ? 36 : mid ? 18 : 8, big ? 22 : mid ? 12 : 6), material), name)
  mesh.scale.set(...scale)
  return mesh
}

/** جسم دوراني من نقط (نصف القطر، الارتفاع) بمنحنى ناعم. */
function lathe(points, material, name, segments = 32, samples = 18) {
  const profile = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(samples)
  const geometry = new THREE.LatheGeometry(profile, segments)
  geometry.computeVertexNormals()
  return named(new THREE.Mesh(geometry, material), name)
}

/** كبسولة محورها Y وطرفها اللي فوق عند الأصل (عشان تلف من المفصل). */
function limb(radius, length, material, name) {
  const geometry = new THREE.CapsuleGeometry(radius, length, 3, 8)
  geometry.translate(0, -length / 2, 0)
  return named(new THREE.Mesh(geometry, material), name)
}

function ring(radius, tube, material, name, segments = 36) {
  const mesh = named(new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, segments), material), name)
  mesh.rotation.x = Math.PI / 2
  return mesh
}

function disc(radius, height, material, name) {
  return named(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 36), material), name)
}

/**
 * خط مجسّم (أنبوب رفيع) مرسوم على سطح: النقط 2D (x, y) بتتكثّف وكل نقطة بتاخد عمقها من `surface(x, y)`.
 * للفواصل بين الدروع، وحروف AXOR، وقوس العين.
 */
function surfaceLine(points, surface, radius, material, name, { closed = false, lift = 0.0015 } = {}) {
  const dense = []
  const count = closed ? points.length : points.length - 1
  for (let i = 0; i < count; i += 1) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.012))
    for (let s = 0; s < steps; s += 1) dense.push([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps])
  }
  if (!closed) dense.push(points[points.length - 1])
  const path = new THREE.CatmullRomCurve3(
    dense.map(([x, y]) => new THREE.Vector3(x, y, surface(x, y) + lift)),
    closed,
    'centripetal',
  )
  const group = new THREE.Group()
  group.name = name
  group.add(named(new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(6, dense.length), radius, 6, closed), material), `${name}Tube`))
  if (!closed) {
    // طرفين مدوّرين.
    for (const [index, point] of [dense[0], dense[dense.length - 1]].entries()) {
      const cap = sphere(radius, material, `${name}Cap${index}`)
      cap.position.set(point[0], point[1], surface(point[0], point[1]) + lift)
      group.add(cap)
    }
  }
  return group
}

const arc = (cx, cy, rx, ry, from, to, steps = 14) => Array.from({ length: steps + 1 }, (_, i) => [cx + rx * Math.cos(from + ((to - from) * i) / steps), cy + ry * Math.sin(from + ((to - from) * i) / steps)])

// ---- الجذع ----

/** مقطع الصدر (نصف القطر، الارتفاع من الوسط): أعرض حاجة عند الكتاف ووسط مشدود. */
const TORSO_PROFILE = [
  [0.001, 0.0],
  [0.098, 0.004],
  [0.118, 0.05],
  [0.15, 0.17],
  [0.186, 0.29],
  [0.198, 0.355],
  [0.172, 0.418],
  [0.1, 0.452],
  [0.001, 0.46],
]
const TORSO_SCALE = { x: 1.14, z: 0.74 }
const torsoSamples = new THREE.SplineCurve(TORSO_PROFILE.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(120)

function torsoRadius(y) {
  let best = torsoSamples[0]
  for (const sample of torsoSamples) if (Math.abs(sample.y - y) < Math.abs(best.y - y)) best = sample
  return best.x
}
/** عمق سطح الصدر من قدّام عند (x, y). */
const torsoFront = (x, y) => TORSO_SCALE.z * Math.sqrt(Math.max(0.0001, torsoRadius(y) ** 2 - (x / TORSO_SCALE.x) ** 2))

/** اسم AXOR على الصدر: خطوط مجسّمة، وحرف A هو علامة «القمة» (من غير شرطة، وتحته نقطة المحور السماوي). */
function wordmark(m, centreY, height) {
  const group = new THREE.Group()
  group.name = 'Wordmark'
  const gap = 0.3
  const letters = [
    { width: 0.86, strokes: [[[0, 0], [0.43, 1], [0.86, 0]]] },
    { width: 0.8, strokes: [[[0, 0], [0.8, 1]], [[0, 1], [0.8, 0]]] },
    { width: 0.9, strokes: [arc(0.45, 0.5, 0.45, 0.5, 0, Math.PI * 2, 28).slice(0, -1)], closed: true },
    { width: 0.78, strokes: [[[0, 0], [0, 1], [0.46, 1], ...arc(0.46, 0.74, 0.3, 0.26, Math.PI / 2, -Math.PI / 2, 10), [0, 0.48]], [[0.36, 0.48], [0.78, 0]]] },
  ]
  const total = letters.reduce((sum, letter) => sum + letter.width, 0) + gap * (letters.length - 1)
  let cursor = -total / 2
  letters.forEach((letter, index) => {
    letter.strokes.forEach((stroke, strokeIndex) => {
      const points = stroke.map(([x, y]) => [(cursor + x) * height, centreY + (y - 0.5) * height])
      group.add(surfaceLine(points, torsoFront, height * 0.085, m.seam, `Letter${index}${strokeIndex}`, { closed: letter.closed === true, lift: 0.002 }))
    })
    if (index === 0) {
      const x = (cursor + 0.43) * height
      const y = centreY + (0.16 - 0.5) * height
      const dot = sphere(height * 0.13, m.glow, 'ApexDot', [1, 1, 0.4])
      dot.position.set(x, y, torsoFront(x, y) + 0.002)
      group.add(dot)
    }
    cursor += letter.width + gap
  })
  return group
}

// ---- الدراع ----

// الوضع الأساسي: إيده اليمين (-X، شمال الشاشة) ممدودة لقدّام وعلى جنبها وكفّها مفتوح لفوق (بيقدّم اللي جنبه)؛
// الشمال مرتاحة جنب الجسم وكفّها لجوّه.
const POSE = {
  rest: {
    ArmR: [-0.42, -0.5, -0.2],
    ForearmR: [-0.95, 0, 0],
    HandR: [-0.12, 0.2, 0],
    ArmL: [0.06, 0, 0.13],
    ForearmL: [-0.32, 0, 0],
    HandL: [0, -1.25, 0],
  },
}
const CURL = { open: [-0.16, 0, 0], closed: [-1.75, 0, 0] }
// وضع الكف والإبهام في الإشارة (point وraise).
const POINT_HAND = [0, 3.1, 0]
const THUMB_TUCK = [-0.9, 0, -0.15]

function buildArm(side, m) {
  // side: +1 = دراع الروبوت الشمال (+X، يمين الشاشة)، -1 = اليمين (-X)
  const tag = side > 0 ? 'L' : 'R'
  const arm = new THREE.Group()
  arm.name = `Arm${tag}`
  arm.position.set(side * 0.262, 0.372, 0)
  arm.add(sphere(0.062, m.under, `Shoulder${tag}`))
  // درع الكتف: عريض ومفلطح فوق المفصل.
  const pad = sphere(0.088, m.shell, `ShoulderPad${tag}`, [1.08, 0.78, 1.12])
  pad.position.set(side * 0.02, 0.026, 0)
  arm.add(pad)
  arm.add(
    lathe(
      [
        [0.001, -0.05],
        [0.044, -0.056],
        [0.05, -0.1],
        [0.047, -0.2],
        [0.04, -0.262],
        [0.001, -0.27],
      ],
      m.shell,
      `UpperArm${tag}`,
      24,
      14,
    ),
  )

  const forearm = new THREE.Group()
  forearm.name = `Forearm${tag}`
  forearm.position.y = -0.3
  forearm.add(sphere(0.044, m.under, `Elbow${tag}`))
  // الساعد بيوسع ناحية الرسغ (درع الساعد).
  forearm.add(
    lathe(
      [
        [0.001, -0.03],
        [0.038, -0.036],
        [0.047, -0.1],
        [0.055, -0.19],
        [0.052, -0.226],
        [0.001, -0.232],
      ],
      m.shell,
      `LowerArm${tag}`,
      24,
      14,
    ),
  )
  const cuff = ring(0.054, 0.006, m.glow, `Cuff${tag}`)
  cuff.position.y = -0.2
  forearm.add(cuff)
  arm.add(forearm)

  // الكف: راحته ناحية +Z والصوابع نازلة (-Y). الإبهام على الجنب البرّاني.
  const hand = new THREE.Group()
  hand.name = `Hand${tag}`
  hand.position.y = -0.262
  hand.add(sphere(0.03, m.under, `Wrist${tag}`))
  const palm = sphere(0.05, m.shell, `Palm${tag}`, [0.98, 1.12, 0.42])
  palm.position.y = -0.058
  hand.add(palm)
  const palmPad = sphere(0.034, m.under, `PalmPad${tag}`, [1, 1.1, 0.3])
  palmPad.position.set(0, -0.058, 0.014)
  hand.add(palmPad)
  const finger = (name, x, y, length, radius) => {
    const base = new THREE.Group()
    base.name = name
    base.position.set(x, y, 0)
    base.add(sphere(radius * 1.15, m.under, `${name}Knuckle`))
    base.add(limb(radius, length, m.shell, `${name}A`))
    const tip = limb(radius * 0.92, length * 0.82, m.shell, `${name}B`)
    tip.position.y = -length - radius * 0.6
    tip.rotation.x = -0.3
    base.add(tip)
    return base
  }
  // السبابة لوحدها (بتفضل مفرودة في حركة point)، والتلات صوابع التانية في مجموعة بتتقفل.
  const index = finger(`Index${tag}`, side * 0.033, -0.106, 0.04, 0.0118)
  index.quaternion.copy(euler(...CURL.open))
  hand.add(index)
  const fingers = new THREE.Group()
  fingers.name = `Fingers${tag}`
  ;[0.011, -0.011, -0.033].forEach((x, i) => fingers.add(finger(`Finger${tag}${i + 1}`, side * x, 0, i === 2 ? 0.031 : i === 0 ? 0.043 : 0.04, 0.0114)))
  fingers.position.set(0, -0.106, 0)
  fingers.quaternion.copy(euler(...CURL.open))
  hand.add(fingers)
  const thumb = new THREE.Group()
  thumb.name = `Thumb${tag}`
  thumb.position.set(side * 0.046, -0.04, 0.008)
  thumb.rotation.set(-0.35, 0, side * 0.75)
  thumb.add(limb(0.0128, 0.03, m.shell, `Thumb${tag}A`))
  const thumbTip = limb(0.0118, 0.024, m.shell, `Thumb${tag}B`)
  thumbTip.position.y = -0.038
  thumbTip.rotation.x = -0.3
  thumb.add(thumbTip)
  hand.add(thumb)
  forearm.add(hand)

  arm.quaternion.copy(euler(...POSE.rest[`Arm${tag}`]))
  forearm.quaternion.copy(euler(...POSE.rest[`Forearm${tag}`]))
  hand.quaternion.copy(euler(...POSE.rest[`Hand${tag}`]))
  return arm
}

// ---- الرجل ----

function buildLeg(side, m) {
  const tag = side > 0 ? 'L' : 'R'
  const leg = new THREE.Group()
  leg.name = `Leg${tag}`
  leg.position.set(side * 0.098, 0.84, 0)
  // وقفة ثابتة: الرجلين مفتوحين سنة صغيرة والقدم لافّة لبرّه.
  leg.rotation.z = side * 0.045
  leg.add(sphere(0.07, m.under, `Hip${tag}`))
  leg.add(
    lathe(
      [
        [0.001, -0.03],
        [0.07, -0.04],
        [0.078, -0.12],
        [0.068, -0.27],
        [0.055, -0.335],
        [0.001, -0.343],
      ],
      m.shell,
      `Thigh${tag}`,
      28,
      16,
    ),
  )
  const thighSeam = ring(0.0745, 0.0035, m.seam, `ThighSeam${tag}`)
  thighSeam.position.y = -0.2
  leg.add(thighSeam)
  const knee = sphere(0.052, m.under, `Knee${tag}`)
  knee.position.y = -0.375
  leg.add(knee)
  const cap = sphere(0.04, m.shell, `KneeCap${tag}`, [1, 1.15, 0.6])
  cap.position.set(0, -0.372, 0.034)
  leg.add(cap)
  // الساق بتوسع ناحية الكعب (شكل بوت).
  leg.add(
    lathe(
      [
        [0.001, -0.4],
        [0.048, -0.408],
        [0.062, -0.47],
        [0.058, -0.6],
        [0.066, -0.715],
        [0.07, -0.748],
        [0.001, -0.756],
      ],
      m.shell,
      `Shin${tag}`,
      28,
      16,
    ),
  )
  const anklet = ring(0.068, 0.006, m.glow, `Anklet${tag}`)
  anklet.position.y = -0.715
  leg.add(anklet)
  const ankle = sphere(0.045, m.under, `Ankle${tag}`)
  ankle.position.y = -0.765
  leg.add(ankle)

  const foot = new THREE.Group()
  foot.name = `Foot${tag}`
  foot.position.y = -0.84
  foot.rotation.z = -side * 0.045
  foot.rotation.y = side * 0.16
  // القدم: جسم مدوّر مفلطح من تحت، ونعل غامق.
  const boot = named(new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.11, 6, 20), m.shell), `Boot${tag}`)
  boot.rotation.x = Math.PI / 2
  boot.scale.set(1, 1, 0.82)
  boot.position.set(0, 0.052, 0.04)
  foot.add(boot)
  const sole = named(new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.115, 4, 20), m.under), `Sole${tag}`)
  sole.rotation.x = Math.PI / 2
  sole.scale.set(1, 1, 0.24)
  sole.position.set(0, 0.016, 0.04)
  foot.add(sole)
  leg.add(foot)
  return leg
}

// ---- الراس ----

function buildHead(m) {
  const head = new THREE.Group()
  head.name = 'Head'
  head.position.y = 0.478
  const centreY = 0.2
  const helmet = sphere(0.178, m.shell, 'Helmet', [1, 1.03, 1.06])
  helmet.position.y = centreY
  head.add(helmet)
  // فاصل الخوذة: خط غامق من السماعة للسماعة فوق الراس.
  const crown = named(new THREE.Mesh(new THREE.TorusGeometry(0.1795, 0.0035, 6, 48), m.seam), 'CrownSeam')
  crown.scale.set(1, 1.03, 1)
  crown.position.set(0, centreY, -0.012)
  head.add(crown)
  // الوش: زجاج غامق بيضاوي عريض داخل في الخوذة من قدّام.
  const face = { x: 0.162, y: 0.124, z: 0.158, cy: centreY - 0.008, cz: 0.052 }
  const visor = sphere(1, m.visor, 'Visor', [face.x, face.y, face.z])
  visor.position.set(0, face.cy, face.cz)
  head.add(visor)
  const visorFront = (x, y) => face.cz + face.z * Math.sqrt(Math.max(0.0001, 1 - (x / face.x) ** 2 - ((y - face.cy) / face.y) ** 2))

  for (const side of [1, -1]) {
    const tag = side > 0 ? 'L' : 'R'
    // العين: قوس مبتسم (∩) مرسوم على سطح الزجاج. الأصل في مركز القوس عشان الرمش (scale.y) يقفله في مكانه.
    const eyeX = side * 0.068
    const eyeY = face.cy + 0.004
    const eye = new THREE.Group()
    eye.name = `Eye${tag}`
    const points = arc(0, -0.014, 0.037, 0.034, Math.PI * 0.95, Math.PI * 0.05, 16)
    eye.add(surfaceLine(points, (x, y) => visorFront(eyeX + x, eyeY + y) - visorFront(eyeX, eyeY), 0.0105, m.glow, `EyeArc${tag}`, { lift: 0 }))
    eye.position.set(eyeX, eyeY, visorFront(eyeX, eyeY) + 0.001)
    head.add(eye)

    // السماعة: قرص أبيض، حلقة ضي، وقلب غامق.
    const ear = disc(0.064, 0.04, m.shell, `Ear${tag}`)
    ear.rotation.z = Math.PI / 2
    ear.position.set(side * 0.182, centreY, -0.004)
    head.add(ear)
    const earRing = named(new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.007, 8, 40), m.glow), `EarLight${tag}`)
    earRing.rotation.y = Math.PI / 2
    earRing.position.set(side * 0.203, centreY, -0.004)
    head.add(earRing)
    const earCore = disc(0.034, 0.014, m.under, `EarCore${tag}`)
    earCore.rotation.z = Math.PI / 2
    earCore.position.set(side * 0.2, centreY, -0.004)
    head.add(earCore)
  }
  return head
}

// ---- الروبوت كله ----

function buildRobot(variant) {
  const m = materials(variant)
  const root = new THREE.Group()
  root.name = 'Robot'
  const body = new THREE.Group()
  body.name = 'Body'
  root.add(body)

  body.add(buildLeg(1, m), buildLeg(-1, m))

  // الحوض: درع أبيض فوق مفصل غامق.
  const pelvis = sphere(0.15, m.shell, 'Pelvis', [1.02, 0.6, 0.8])
  pelvis.position.y = 0.9
  body.add(pelvis)
  const groin = sphere(0.09, m.under, 'Groin', [1.1, 0.9, 0.8])
  groin.position.y = 0.83
  body.add(groin)
  const belt = ring(0.151, 0.006, m.glow, 'Belt')
  belt.scale.set(1.02, 0.8, 1)
  belt.position.y = 0.915
  body.add(belt)
  // الوسط: مفصل غامق مقسّم (حلقات)، أرفع من الصدر.
  const abdomen = lathe(
    [
      [0.001, 0.93],
      [0.108, 0.935],
      [0.1, 0.965],
      [0.112, 0.99],
      [0.102, 1.02],
      [0.114, 1.05],
      [0.104, 1.08],
      [0.001, 1.085],
    ],
    m.under,
    'Abdomen',
    28,
    22,
  )
  abdomen.scale.set(1.02, 1, 0.68)
  body.add(abdomen)

  // النفَس: عقدة وقت التشغيل بيحرّكها (الصدر والراس والدراعين بيطلعوا وينزلوا سنة) والرجلين ثابتين على الأرض.
  const breath = new THREE.Group()
  breath.name = 'Breath'
  body.add(breath)
  const chest = new THREE.Group()
  chest.name = 'Chest'
  chest.position.y = 1.0
  breath.add(chest)

  const torso = lathe(TORSO_PROFILE, m.shell, 'Torso', 44, 28)
  torso.scale.set(TORSO_SCALE.x, 1, TORSO_SCALE.z)
  chest.add(torso)
  // فواصل الدروع على الصدر: خط الياقة، خط تحت الصدر، وخط النص.
  chest.add(surfaceLine([[-0.15, 0.405], [-0.07, 0.372], [0, 0.36], [0.07, 0.372], [0.15, 0.405]], torsoFront, 0.0032, m.seam, 'SeamCollar'))
  chest.add(surfaceLine([[-0.168, 0.21], [-0.09, 0.19], [0, 0.182], [0.09, 0.19], [0.168, 0.21]], torsoFront, 0.0032, m.seam, 'SeamChest'))
  chest.add(surfaceLine([[0, 0.182], [0, 0.075]], torsoFront, 0.0032, m.seam, 'SeamCentre'))
  // شرطتين ضي صغيرين على جنبين الصدر.
  for (const side of [1, -1]) chest.add(surfaceLine([[side * 0.118, 0.15], [side * 0.098, 0.085]], torsoFront, 0.0042, m.glow, `ChestLight${side > 0 ? 'L' : 'R'}`))
  chest.add(wordmark(m, 0.285, 0.058))
  // لوح الضهر.
  const pack = sphere(0.12, m.shell, 'BackPlate', [1.1, 1.25, 0.45])
  pack.position.set(0, 0.26, -0.115)
  chest.add(pack)

  // الرقبة.
  const neck = named(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.066, 0.09, 28), m.under), 'Neck')
  neck.position.y = 0.478
  chest.add(neck)
  const collar = ring(0.082, 0.007, m.glow, 'Collar')
  collar.position.y = 0.452
  chest.add(collar)

  chest.add(buildHead(m))
  chest.add(buildArm(1, m), buildArm(-1, m))
  return root
}

// ---- الحركات ----

const quat = (name, times, eulers) =>
  new THREE.QuaternionKeyframeTrack(
    `${name}.quaternion`,
    times,
    eulers.flatMap((e) => euler(...e).toArray()),
  )
const pos = (name, times, values) => new THREE.VectorKeyframeTrack(`${name}.position`, times, values.flat())
const nudge = (e, dx = 0, dy = 0, dz = 0) => [e[0] + dx, e[1] + dy, e[2] + dz]
const CHEST = [0, 1.0, 0]
const lift = (dy) => [0, 1.0 + dy, 0]

function clips(variant) {
  const R = POSE.rest
  // الوقوف: حياة هادية باينة: الجذع بيميل سنة، الراس بتبص يمين وشمال، والإيد المفتوحة بتتحرك حركة تقديم صغيرة.
  const idle = new THREE.AnimationClip('idle', 6, [
    quat('Chest', [0, 1.5, 3, 4.5, 6], [[0, 0, 0], [0.012, 0.05, 0.008], [0, 0, 0], [0.012, -0.05, -0.008], [0, 0, 0]]),
    quat('Head', [0, 1.5, 3, 4.5, 6], [[0, 0, 0], [0.03, 0.16, 0.03], [-0.02, 0, 0], [0.03, -0.16, -0.03], [0, 0, 0]]),
    quat('ArmR', [0, 3, 6], [R.ArmR, nudge(R.ArmR, -0.08, -0.06, -0.04), R.ArmR]),
    quat('ForearmR', [0, 1.5, 3, 4.5, 6], [R.ForearmR, nudge(R.ForearmR, 0.1), R.ForearmR, nudge(R.ForearmR, -0.1), R.ForearmR]),
    quat('HandR', [0, 2, 4, 6], [R.HandR, nudge(R.HandR, -0.1, 0.12), nudge(R.HandR, 0.06, -0.08), R.HandR]),
    quat('ArmL', [0, 3, 6], [R.ArmL, nudge(R.ArmL, -0.05, 0, 0.04), R.ArmL]),
    quat('ForearmL', [0, 3, 6], [R.ForearmL, nudge(R.ForearmL, -0.08), R.ForearmL]),
  ])
  if (variant === 'test') return [idle]

  // التحية: الدراع الشمال (+X، يمين الشاشة) يترفع والساعد يهزّ وكفّه ناحية الزائر؛ اليمين بتفضل مفتوحة.
  const up = [0, 0, 2.25]
  const wave = new THREE.AnimationClip('wave', 2.8, [
    quat('ArmL', [0, 0.5, 2.3, 2.8], [R.ArmL, up, up, R.ArmL]),
    quat('ForearmL', [0, 0.5, 0.8, 1.1, 1.4, 1.7, 2.0, 2.3, 2.8], [R.ForearmL, [0, 0, -0.75], [0, 0, -0.3], [0, 0, -0.95], [0, 0, -0.3], [0, 0, -0.95], [0, 0, -0.4], [0, 0, -0.75], R.ForearmL]),
    quat('HandL', [0, 0.5, 2.3, 2.8], [R.HandL, [0, 0, 0], [0, 0, 0], R.HandL]),
    quat('Head', [0, 0.5, 2.3, 2.8], [[0, 0, 0], [0.03, 0.1, 0.12], [0.03, 0.1, 0.12], [0, 0, 0]]),
    quat('Chest', [0, 0.5, 2.3, 2.8], [[0, 0, 0], [0, 0.06, -0.03], [0, 0.06, -0.03], [0, 0, 0]]),
  ])

  // الإشارة: الدراع اليمين (-X، شمال الشاشة) يتمد على جنبه ولفوق شوية، السبابة مفرودة والباقي مقفول، والراس
  // والجذع بيلفّوا ناحية الإشارة؛ آخر وضع بيتثبّت. (في المدخل الكرة على شمال الشاشة من الروبوت.)
  // قبضة الإشارة: السبابة مفرودة لآخرها (عقلتها التانية كمان)، والإبهام مضموم على الصوابع المقفولة، وضهر
  // الكف ناحية الزائر، فالإيد تتقري «بيشاور» من غير ما تبان ملووية أو مكسورة.
  const fist = (times) => [
    quat('FingersR', times, [CURL.open, CURL.closed, CURL.closed]),
    quat('IndexR', times, [CURL.open, [0, 0, 0], [0, 0, 0]]),
    quat('IndexRB', times, [[-0.3, 0, 0], [0, 0, 0], [0, 0, 0]]),
    quat('ThumbR', times, [[-0.35, 0, -0.75], THUMB_TUCK, THUMB_TUCK]),
  ]
  const aim = [-0.3, 0, -1.88]
  const point = new THREE.AnimationClip('point', 1.2, [
    quat('ArmR', [0, 0.75, 1.2], [R.ArmR, nudge(aim, 0, 0, -0.06), aim]),
    quat('ForearmR', [0, 0.75, 1.2], [R.ForearmR, [-0.16, 0, 0], [-0.2, 0, 0]]),
    quat('HandR', [0, 0.6, 1.2], [R.HandR, POINT_HAND, POINT_HAND]),
    ...fist([0, 0.55, 1.2]),
    quat('Head', [0, 0.75, 1.2], [[0, 0, 0], [-0.05, -0.48, -0.05], [-0.05, -0.45, -0.05]]),
    quat('Chest', [0, 0.75, 1.2], [[0, 0, 0], [0, -0.2, 0.03], [0, -0.18, 0.03]]),
  ])

  // الإشارة لفوق: نفس الدراع مرفوع ناحية اللي فوقه (المرشد في شريطه تحت الصفحة بيشاور على القسم اللي بيتكلم عنه).
  const high = [-0.35, 0, -2.5]
  const raise = new THREE.AnimationClip('raise', 1.2, [
    quat('ArmR', [0, 0.75, 1.2], [R.ArmR, nudge(high, 0, 0, -0.06), high]),
    quat('ForearmR', [0, 0.75, 1.2], [R.ForearmR, [-0.2, 0, 0], [-0.26, 0, 0]]),
    quat('HandR', [0, 0.6, 1.2], [R.HandR, POINT_HAND, POINT_HAND]),
    ...fist([0, 0.55, 1.2]),
    quat('Head', [0, 0.75, 1.2], [[0, 0, 0], [-0.26, -0.32, -0.06], [-0.24, -0.3, -0.06]]),
    quat('Chest', [0, 0.75, 1.2], [[0, 0, 0], [-0.03, -0.14, 0.04], [-0.03, -0.12, 0.04]]),
  ])

  // الشرح: الساعدين قدّام وبيتحرّكوا حركة صغيرة مع إيماءة بالراس.
  const talkR = [-0.4, -0.25, -0.16]
  const talkL = [-0.36, 0.25, 0.16]
  const talk = new THREE.AnimationClip('talk', 2.6, [
    quat('ArmR', [0, 1.3, 2.6], [talkR, nudge(talkR, -0.08, 0, -0.05), talkR]),
    quat('ForearmR', [0, 0.65, 1.3, 1.95, 2.6], [[-1.2, 0, 0], [-1.0, 0, 0], [-1.28, 0, 0], [-1.05, 0, 0], [-1.2, 0, 0]]),
    quat('HandR', [0, 1.3, 2.6], [[-0.1, 0.5, 0], [-0.25, 0.3, 0], [-0.1, 0.5, 0]]),
    quat('ArmL', [0, 1.3, 2.6], [talkL, nudge(talkL, -0.06, 0, 0.04), talkL]),
    quat('ForearmL', [0, 0.85, 1.7, 2.6], [[-0.95, 0, 0], [-1.15, 0, 0], [-0.9, 0, 0], [-0.95, 0, 0]]),
    quat('HandL', [0, 1.3, 2.6], [[-0.1, -0.5, 0], [-0.25, -0.3, 0], [-0.1, -0.5, 0]]),
    quat('Head', [0, 0.65, 1.3, 1.95, 2.6], [[0.03, 0, 0], [0.08, 0.07, 0.02], [0.02, 0, 0], [0.08, -0.07, -0.02], [0.03, 0, 0]]),
    quat('Chest', [0, 1.3, 2.6], [[0, 0.03, 0], [0.015, -0.03, 0], [0, 0.03, 0]]),
  ])

  // ردّ الفعل: الجذع يطلع طلعة صغيرة والراس تومي والدراعين يتفتحوا (الرجلين ثابتين).
  const react = new THREE.AnimationClip('react', 0.9, [
    pos('Chest', [0, 0.2, 0.45, 0.65, 0.9], [CHEST, lift(-0.01), lift(0.022), lift(-0.004), CHEST]),
    quat('Head', [0, 0.2, 0.45, 0.9], [[0, 0, 0], [0.22, 0, 0], [-0.08, 0, 0], [0, 0, 0]]),
    quat('ArmL', [0, 0.45, 0.9], [R.ArmL, nudge(R.ArmL, 0, 0, 0.3), R.ArmL]),
    quat('ArmR', [0, 0.45, 0.9], [R.ArmR, nudge(R.ArmR, 0, 0, -0.25), R.ArmR]),
  ])
  return [idle, wave, point, raise, talk, react]
}

async function exportGlb(variant, file) {
  const scene = new THREE.Scene()
  const robot = buildRobot(variant)
  // من غير textures مفيش لازمة للـ UV: بنشيلها عشان الملف يصغر.
  robot.traverse((node) => node.geometry?.deleteAttribute('uv'))
  scene.add(robot)
  const buffer = await new GLTFExporter().parseAsync(scene, { binary: true, animations: clips(variant), onlyVisible: false })
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, Buffer.from(buffer))
  console.log(`${file}: ${(buffer.byteLength / 1024).toFixed(1)} kB`)
}

const out = process.env.ROBOT_OUT
await exportGlb('default', out ? resolve(out, 'guide-robot.glb') : resolve(here, '../public/models/guide-robot.glb'))
await exportGlb('test', out ? resolve(out, 'test-robot.glb') : resolve(here, '../../e2e/fixtures/test-robot.glb'))
