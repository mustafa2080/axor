// رياضيات الكرة الأرضية (عالم المستقبل): إسقاط عمودي (orthographic) لكرة نصف قطرها 1 على مستوى الشاشة،
// دوران، اختبار الضغط على نقطة، وأقواس بين نقطتين. دوال نقية من غير DOM ولا canvas عشان تتختبر.
// الإحداثيات بعد الإسقاط: x يمين، y تحت، z ناحية الزائر (z > 0 = الوش الظاهر).

export interface GeoPoint {
  /** درجات، شمال موجب. */
  lat: number
  /** درجات، شرق موجب. */
  lon: number
}

/** خط الطول والعرض اللي في نص الشاشة. */
export type Rotation = GeoPoint

export interface Projected {
  x: number
  y: number
  z: number
  visible: boolean
}

export type Vector = readonly [number, number, number]

/** أقصى ميل للكرة لفوق أو لتحت، عشان القطب ما يبقاش في نص الشاشة والكرة ما تتقلبش. */
export const MAX_TILT = 60

const RAD = Math.PI / 180
const finite = (value: number) => (Number.isFinite(value) ? value : 0)

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, finite(value)))
}

/** خط الطول في المدى (-180، 180]. */
export function normalizeLon(lon: number): number {
  const wrapped = ((finite(lon) % 360) + 360) % 360
  return wrapped > 180 ? wrapped - 360 : wrapped
}

/** نقطة على الكرة كمتجه وحدة في إحداثيات الأرض. */
export function toVector({ lat, lon }: GeoPoint): Vector {
  const phi = finite(lat) * RAD
  const lambda = finite(lon) * RAD
  return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)]
}

/** متجه في إحداثيات الأرض ← إحداثيات الشاشة عند دوران معيّن. المتجه ممكن يكون أطول من 1 (قوس مرفوع عن السطح). */
export function projectVector([vx, vy, vz]: Vector, rotation: Rotation): Projected {
  const lambda0 = finite(rotation.lon) * RAD
  const phi0 = finite(rotation.lat) * RAD
  // لفّة حوالين محور الأرض عشان خط الطول المطلوب ييجي قدام.
  const ex = vx * Math.cos(lambda0) + vy * Math.sin(lambda0)
  const ey = -vx * Math.sin(lambda0) + vy * Math.cos(lambda0)
  // ميل لفوق أو لتحت.
  const z = ex * Math.cos(phi0) + vz * Math.sin(phi0)
  const up = -ex * Math.sin(phi0) + vz * Math.cos(phi0)
  // اللي بره قرص الكرة ظاهر حتى لو ورا شوية (قوس مرفوع)، واللي جوه القرص ظاهر لو قدام بس.
  const visible = z > 0 || ey * ey + up * up > 1
  return { x: ey, y: -up, z, visible }
}

export function project(point: GeoPoint, rotation: Rotation): Projected {
  return projectVector(toVector(point), rotation)
}

/** الدوران اللي بيحط النقطة في نص الشاشة (والميل محدود بـ MAX_TILT). */
export function rotationTo(point: GeoPoint): Rotation {
  return { lon: normalizeLon(point.lon), lat: clamp(point.lat, -MAX_TILT, MAX_TILT) }
}

/** خطوة من دوران لدوران تاني بنسبة t (0..1)، من أقصر طريق حوالين الكرة. */
export function stepToward(from: Rotation, to: Rotation, t: number): Rotation {
  const amount = clamp(t, 0, 1)
  const delta = normalizeLon(to.lon - from.lon)
  return { lon: normalizeLon(from.lon + delta * amount), lat: clamp(from.lat + (to.lat - from.lat) * amount, -MAX_TILT, MAX_TILT) }
}

/** الفرق بين دورانين بالدرجات (أكبر الاتنين: طول أو عرض)، عشان نعرف الحركة خلصت ولا لأ. */
export function rotationGap(a: Rotation, b: Rotation): number {
  return Math.max(Math.abs(normalizeLon(a.lon - b.lon)), Math.abs(a.lat - b.lat))
}

/**
 * سحب الكرة: `dx` و`dy` بوحدة نصف القطر (سحبة بطول نصف القطر = لفّة ~57 درجة). السحب لليمين بيجيب اللي على
 * الشمال، والسحب لتحت بيورّي اللي فوق.
 */
export function dragRotation(rotation: Rotation, dx: number, dy: number): Rotation {
  return {
    lon: normalizeLon(rotation.lon - finite(dx) / RAD),
    lat: clamp(rotation.lat + finite(dy) / RAD, -MAX_TILT, MAX_TILT),
  }
}

/** السرعة بعد `dtMs` من القصور الذاتي (بتقل للنص تقريباً كل 220ms)، وصفر لما تبقى مش محسوسة. */
export function decay(velocity: number, dtMs: number): number {
  const next = finite(velocity) * 0.5 ** (clamp(dtMs, 0, 1000) / 220)
  return Math.abs(next) < 0.002 ? 0 : next
}

/**
 * النقطة اللي اتضغط عليها: أقرب نقطة ظاهرة لمكان الضغط (بوحدة نصف القطر، والمركز 0،0) جوه `tolerance`،
 * أو -1.
 */
export function hitTest(points: readonly GeoPoint[], rotation: Rotation, x: number, y: number, tolerance: number): number {
  let best = -1
  let bestDistance = tolerance
  points.forEach((point, index) => {
    const p = project(point, rotation)
    if (p.z <= 0) return
    const distance = Math.hypot(p.x - x, p.y - y)
    if (distance <= bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

/**
 * قوس بين نقطتين على الكرة (أقصر طريق)، مرفوع عن السطح في النص بمقدار `lift` من نصف القطر. بيرجّع
 * `segments + 1` متجه في إحداثيات الأرض.
 */
export function arcVectors(from: GeoPoint, to: GeoPoint, segments: number, lift: number): Vector[] {
  const a = toVector(from)
  const b = toVector(to)
  const dot = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1)
  const omega = Math.acos(dot)
  const count = Math.max(1, Math.round(segments))
  const out: Vector[] = []
  for (let index = 0; index <= count; index += 1) {
    const t = index / count
    // نقطتين فوق بعض أو متقابلتين بالظبط: مفيش قوس واحد محدد، فبنرجّع نقطة البداية.
    const sin = Math.sin(omega)
    const wa = sin < 1e-6 ? 1 - t : Math.sin((1 - t) * omega) / sin
    const wb = sin < 1e-6 ? t : Math.sin(t * omega) / sin
    const scale = 1 + lift * Math.sin(Math.PI * t)
    const v: Vector = [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb]
    const length = Math.hypot(v[0], v[1], v[2]) || 1
    out.push([(v[0] / length) * scale, (v[1] / length) * scale, (v[2] / length) * scale])
  }
  return out
}
