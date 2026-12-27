import { AdditiveBlending, BoxGeometry, BufferGeometry, EdgesGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, OctahedronGeometry, Shape, TorusGeometry } from 'three'
import type { Object3D } from 'three'
import { crystal, fresnel, hash, network } from './field-kit.ts'
import type { Shared } from './field-kit.ts'

// مجسّمات خلفية الصفحات (`page-field.ts` بيوزّعها): كل دالة بتبني مجسّم واحد حوالين نقطة الأصل وبتقول بيتحرك إزاي مع
// الوقت. من غير إضاءة ولا ملفات، فكلها بتشتغل على أضعف مستوى جودة.

type Spin = (object: Object3D, time: number) => void
export interface Made {
  object: Object3D
  spin: Spin
}
export type Make = (shared: Shared, low: boolean) => Made

const glass = (shared: Shared, opacity: number) => new MeshBasicMaterial({ color: shared.accent, wireframe: true, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })

/** خامة مضيّة (بتتجمع مع اللي وراها) من غير إضاءة. */
const glow = (shared: Shared, opacity: number) => new MeshBasicMaterial({ color: shared.accent, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })
const glowLine = (shared: Shared, opacity: number) => new LineBasicMaterial({ color: shared.accent, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false })

function ringOf(shared: Shared, radius: number, opacity: number): Mesh {
  return new Mesh(new TorusGeometry(radius, 0.006, 6, 120), glow(shared, opacity))
}

/** صندوق بحواف مضيّة وجسم زجاجي خفيف. */
function wireBox(shared: Shared, width: number, height: number, depth: number, opacity = 0.55): Group {
  const geometry = new BoxGeometry(width, height, depth)
  const group = new Group()
  group.add(new LineSegments(new EdgesGeometry(geometry), glowLine(shared, opacity)))
  group.add(new Mesh(geometry, glow(shared, 0.05)))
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

export const makeGlobe: Make = (shared, low) => {
  const object = new Group()
  object.add(new Mesh(new IcosahedronGeometry(1.1, low ? 1 : 2), glass(shared, 0.22)), new Mesh(new IcosahedronGeometry(1.06, 2), fresnel(shared, 0.55)))
  const orbit = ringOf(shared, 1.65, 0.5)
  orbit.rotation.x = 1.2
  const tilt = ringOf(shared, 1.95, 0.3)
  tilt.rotation.set(0.5, 0, 0.6)
  object.add(orbit, tilt)
  return { object, spin: (o, t) => void o.rotation.set(0.25, t * 0.18, 0) }
}

export const makeGyro: Make = (shared) => {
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

export const makeBrain: Make = (shared, low) => {
  const object = new Group()
  object.add(sphereNet(shared, 1.35, low ? 130 : 220, 0.5, 0.5), new Mesh(new IcosahedronGeometry(0.7, 3), fresnel(shared, 0.3)))
  return { object, spin: (o, t) => void o.rotation.set(0.15, t * 0.14, 0) }
}

export const makeCity: Make = (shared) => {
  const object = new Group()
  for (let i = 0; i < 7; i += 1) {
    const height = 0.45 + hash(i + 11) * 1.5
    const tower = wireBox(shared, 0.3, height, 0.3)
    tower.position.set((i - 3) * 0.42, height / 2 - 0.8, (hash(i + 21) - 0.5) * 0.6)
    object.add(tower)
  }
  return { object, spin: (o, t) => void o.rotation.set(0.35, Math.sin(t * 0.25) * 0.6 + 0.5, 0) }
}

export const makeCrystals: Make = (shared) => {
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

export const makeRipples: Make = (shared) => {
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

export const makeCores: Make = (shared) => {
  const object = new Group()
  object.add(new Mesh(new IcosahedronGeometry(0.75, 1), glass(shared, 0.22)), crystal(shared, 0.38, -1))
  const ring = ringOf(shared, 1.05, 0.5)
  ring.rotation.x = 1.2
  object.add(ring)
  return { object, spin: (o, t) => void o.rotation.set(Math.sin(t * 0.4) * 0.2, t * 0.25, 0) }
}

export const makePlates: Make = (shared) => {
  const object = new Group()
  for (let i = 0; i < 3; i += 1) {
    const plate = wireBox(shared, 1.6 + i * 0.4, 0.06, 1.1 + i * 0.3, 0.6)
    plate.position.y = i * 0.55 - 0.55
    object.add(plate)
  }
  object.rotation.x = 0.35
  return { object, spin: (o, t) => void (o.rotation.y = t * 0.2) }
}

export const makeRoute: Make = (shared, low) => {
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
  return { object, spin: (o, t) => void o.rotation.set(0.25, Math.sin(t * 0.3) * 0.5, 0) }
}

/** درع بسُمك حقيقي وقفل جوّاه: صفحات الحساب والشروط. */
export const makeShield: Make = (shared) => {
  const object = new Group()
  const outline = new Shape()
  outline.moveTo(0, 1.25)
  outline.bezierCurveTo(0.4, 1.02, 0.75, 0.92, 1.02, 0.9)
  outline.bezierCurveTo(1.06, 0, 0.78, -0.82, 0, -1.28)
  outline.bezierCurveTo(-0.78, -0.82, -1.06, 0, -1.02, 0.9)
  outline.bezierCurveTo(-0.75, 0.92, -0.4, 1.02, 0, 1.25)
  const plate = new ExtrudeGeometry(outline, { depth: 0.22, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 14 })
  plate.translate(0, 0, -0.11)
  object.add(new Mesh(plate, fresnel(shared, 0.85)), new Mesh(plate, glow(shared, 0.06)), new LineSegments(new EdgesGeometry(plate, 28), glowLine(shared, 0.75)))
  const lock = wireBox(shared, 0.62, 0.48, 0.24, 0.9)
  lock.position.set(0, -0.14, 0.2)
  const shackle = new Mesh(new TorusGeometry(0.2, 0.045, 10, 32, Math.PI), glow(shared, 0.85))
  shackle.position.set(0, 0.1, 0.2)
  const orbit = ringOf(shared, 1.75, 0.45)
  const outer = ringOf(shared, 2.02, 0.22)
  object.add(lock, shackle, orbit, outer)
  return {
    object,
    spin: (o, t) => {
      o.rotation.set(Math.sin(t * 0.5) * 0.08, Math.sin(t * 0.35) * 0.55, 0)
      orbit.rotation.set(1.25, t * 0.5, 0)
      outer.rotation.set(1.05, -t * 0.35, 0.4)
    },
  }
}

/** نواة في النص وإجابات بتلف حواليها على مدارات مختلفة: الأسئلة الشائعة. */
export const makeAnswers: Make = (shared) => {
  const object = new Group()
  object.add(crystal(shared, 0.5, 1))
  const orbits = [1, 1.35, 1.7].map((radius, i) => {
    const orbit = new Group()
    orbit.rotation.set(1.1 + i * 0.25, 0, i * 0.7)
    orbit.add(ringOf(shared, radius, 0.4 - i * 0.08))
    for (let k = 0; k <= i; k += 1) {
      const gem = crystal(shared, 0.13, -1)
      const angle = (k / (i + 1)) * Math.PI * 2
      gem.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0)
      orbit.add(gem)
    }
    object.add(orbit)
    return orbit
  })
  return {
    object,
    spin: (o, t) => {
      o.rotation.y = t * 0.12
      orbits.forEach((orbit, i) => void (orbit.rotation.z = i * 0.7 + t * (0.4 - i * 0.1)))
    },
  }
}

/** ظرف بسُمك، وموجات إشارة طالعة منه: الاتصال. */
export const makeSignal: Make = (shared) => {
  const object = new Group()
  const envelope = wireBox(shared, 1.7, 1.1, 0.16, 0.85)
  const flap = new BufferGeometry()
  flap.setAttribute('position', new Float32BufferAttribute([-0.85, 0.55, 0.09, 0, -0.08, 0.09, 0, -0.08, 0.09, 0.85, 0.55, 0.09, -0.85, -0.55, 0.09, -0.24, 0.1, 0.09, 0.85, -0.55, 0.09, 0.24, 0.1, 0.09], 3))
  envelope.add(new LineSegments(flap, glowLine(shared, 0.85)))
  const waves = [0, 1, 2].map(() => {
    const wave = ringOf(shared, 1.05, 0.5)
    object.add(wave)
    return wave
  })
  object.add(envelope)
  return {
    object,
    spin: (o, t) => {
      o.rotation.set(Math.sin(t * 0.4) * 0.12, Math.sin(t * 0.3) * 0.5 + 0.25, Math.sin(t * 0.5) * 0.05)
      waves.forEach((wave, i) => {
        const age = (t * 0.22 + i / 3) % 1
        wave.scale.setScalar(1 + age * 1.1)
        ;(wave.material as MeshBasicMaterial).opacity = 0.5 * (1 - age)
      })
    },
  }
}

/** بوابة حلقات ورا بعض وبلورة بتعدّي منها: بداية التجربة. */
export const makeLaunch: Make = (shared) => {
  const object = new Group()
  const gates = [0, 1, 2, 3, 4].map((i) => {
    const gate = ringOf(shared, 1.35 - i * 0.12, 0.6 - i * 0.08)
    gate.position.z = 1 - i * 0.75
    object.add(gate)
    return gate
  })
  const craft = crystal(shared, 0.32, -1)
  craft.scale.set(1, 1.5, 1)
  object.add(craft)
  return {
    object,
    spin: (o, t) => {
      o.rotation.set(0.25, 0.75 + Math.sin(t * 0.3) * 0.2, 0)
      craft.position.z = 1.4 - ((t * 0.45) % 1) * 3.8
      craft.rotation.set(Math.PI / 2, 0, t * 0.8)
      gates.forEach((gate) => gate.scale.setScalar(1 + Math.max(0, 0.16 - Math.abs(craft.position.z - gate.position.z) * 0.2)))
    },
  }
}

/** مكعب من 8 وحدات بتبعد وترجع: صفحة النظام الواحد (نظام من أجزاء مربوطة). */
export const makeModules: Make = (shared) => {
  const object = new Group()
  const cells = Array.from({ length: 8 }, (_, i) => {
    const cell = wireBox(shared, 0.58, 0.58, 0.58, 0.7)
    cell.userData['dir'] = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]
    object.add(cell)
    return cell
  })
  object.add(crystal(shared, 0.24, 0))
  const ring = ringOf(shared, 1.6, 0.4)
  ring.rotation.x = 1.25
  object.add(ring)
  return {
    object,
    spin: (o, t) => {
      const gap = 0.36 + (0.5 + 0.5 * Math.sin(t * 0.7)) * 0.22
      for (const cell of cells) {
        const [x, y, z] = cell.userData['dir'] as [number, number, number]
        cell.position.set(x * gap, y * gap, z * gap)
      }
      o.rotation.set(0.45, t * 0.25, 0)
    },
  }
}

/** حلقة مكسورة وأجزاء سايبة: صفحة مش موجودة. */
export const makeBroken: Make = (shared) => {
  const object = new Group()
  const arcs = [0, 1, 2].map((i) => {
    const arc = new Mesh(new TorusGeometry(1.3, 0.03, 8, 48, 1.55), glow(shared, 0.8 - i * 0.2))
    object.add(arc)
    return arc
  })
  const shards = Array.from({ length: 7 }, (_, i) => {
    const shard = crystal(shared, 0.08 + hash(i + 61) * 0.14, -1)
    object.add(shard)
    return shard
  })
  return {
    object,
    spin: (o, t) => {
      o.rotation.set(0.3, Math.sin(t * 0.3) * 0.4, 0)
      arcs.forEach((arc, i) => {
        arc.rotation.z = i * 2.1 + Math.sin(t * 0.4 + i) * 0.12
        arc.position.set(Math.cos(i * 2.1 + 0.8) * 0.18, Math.sin(i * 2.1 + 0.8) * 0.18, (i - 1) * 0.25)
      })
      shards.forEach((shard, i) => {
        const angle = i * 0.9 + t * 0.15
        shard.position.set(Math.cos(angle) * (0.4 + i * 0.16), Math.sin(angle * 1.3) * 0.8, Math.sin(angle) * 0.6)
        shard.rotation.set(t * 0.6 + i, t * 0.4, 0)
      })
    },
  }
}
