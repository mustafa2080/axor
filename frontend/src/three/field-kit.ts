import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Group, IcosahedronGeometry, LineSegments, Mesh, MeshBasicMaterial, OctahedronGeometry, Points, ShaderMaterial } from 'three'

// أدوات مشتركة بين مشاهد الخلفية (الرئيسية `ai-field.ts` وباقي الصفحات `page-field.ts`): shaders خفيفة من غير إضاءة ولا ملفات.

export const FOV = 40
export const DISTANCE = 10
/** ارتفاع اللي باين من مستوى z=0 بوحدات المشهد. */
export const VIEW_HEIGHT = 2 * DISTANCE * Math.tan(((FOV / 2) * Math.PI) / 180)

/** عدد ثابت شبه عشوائي (من غير Math.random): الشكل نفسه في كل تحميل وفي الإطار الثابت. */
export function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

// uSize بالبكسل على بعد DISTANCE من الكاميرا؛ الأبعد أصغر.
export const POINT_VERTEX = `
uniform float uTime;
uniform float uSize;
uniform float uPixel;
attribute float aSeed;
varying float vTwinkle;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vTwinkle = 0.55 + 0.45 * sin(uTime * (0.8 + aSeed * 1.6) + aSeed * 40.0);
  gl_PointSize = uSize * uPixel * (10.0 / -mv.z) * (0.6 + aSeed * 0.8);
  gl_Position = projectionMatrix * mv;
}`
export const POINT_FRAGMENT = `
uniform vec3 uColor;
uniform float uOpacity;
varying float vTwinkle;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor, a * a * vTwinkle * uOpacity);
}`

/** خط عليه نبضة ضي بتجري من أوله لآخره (aT من 0 لـ 1 على طول الخط). */
export const LINE_VERTEX = `
attribute float aT;
attribute float aPhase;
varying float vT;
varying float vPhase;
void main() {
  vT = aT;
  vPhase = aPhase;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
export const LINE_FRAGMENT = `
uniform vec3 uColor;
uniform float uTime;
uniform float uBase;
varying float vT;
varying float vPhase;
void main() {
  float head = fract(uTime * 0.25 + vPhase);
  float pulse = smoothstep(0.14, 0.0, abs(vT - head));
  gl_FragColor = vec4(uColor, uBase + pulse * 0.85);
}`

export const FRESNEL_VERTEX = `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`
export const FRESNEL_FRAGMENT = `
uniform vec3 uColor;
uniform float uStrength;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float f = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.2);
  gl_FragColor = vec4(uColor, f * uStrength);
}`

export const GRID_VERTEX = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`
export const GRID_FRAGMENT = `
uniform vec3 uColor;
uniform float uTime;
uniform vec3 uCentre;
varying vec3 vWorld;
void main() {
  vec2 cell = vec2(vWorld.x, vWorld.z + uTime * 0.6) / 0.8;
  vec2 g = abs(fract(cell - 0.5) - 0.5) / fwidth(cell);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float dist = length(vWorld.xz - uCentre.xz);
  float fade = smoothstep(14.0, 2.0, dist);
  gl_FragColor = vec4(uColor, line * fade * 0.4);
}`

export interface Shared {
  time: { value: number }
  pixel: { value: number }
  accent: Color
}

export function pointsMaterial(shared: Shared, size: number, opacity: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: shared.time, uPixel: shared.pixel, uSize: { value: size }, uColor: { value: shared.accent }, uOpacity: { value: opacity } },
    vertexShader: POINT_VERTEX,
    fragmentShader: POINT_FRAGMENT,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  })
}

export function pulseMaterial(shared: Shared, base: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uTime: shared.time, uColor: { value: shared.accent }, uBase: { value: base } },
    vertexShader: LINE_VERTEX,
    fragmentShader: LINE_FRAGMENT,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  })
}

/** نقط ووصلات بين كل نقطة وأقرب جارين ليها، بنبضات. */
export function network(positions: number[], shared: Shared, size: number, reach: number, opacity = 0.9): Group {
  const group = new Group()
  const count = positions.length / 3
  const seeds = Array.from({ length: count }, (_, i) => hash(i + positions.length))
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 1))
  group.add(new Points(geometry, pointsMaterial(shared, size, opacity)))
  const lines: number[] = []
  const t: number[] = []
  const phase: number[] = []
  const at = (i: number, axis: number) => positions[i * 3 + axis] ?? 0
  for (let a = 0; a < count; a += 1) {
    let links = 0
    for (let b = a + 1; b < count && links < 2; b += 1) {
      const dx = at(a, 0) - at(b, 0)
      const dy = at(a, 1) - at(b, 1)
      const dz = at(a, 2) - at(b, 2)
      if (dx * dx + dy * dy + dz * dz < reach * reach) {
        lines.push(at(a, 0), at(a, 1), at(a, 2), at(b, 0), at(b, 1), at(b, 2))
        t.push(0, 1)
        const p = hash(a * 31 + b)
        phase.push(p, p)
        links += 1
      }
    }
  }
  const lineGeometry = new BufferGeometry()
  lineGeometry.setAttribute('position', new Float32BufferAttribute(lines, 3))
  lineGeometry.setAttribute('aT', new Float32BufferAttribute(t, 1))
  lineGeometry.setAttribute('aPhase', new Float32BufferAttribute(phase, 1))
  group.add(new LineSegments(lineGeometry, pulseMaterial(shared, 0.07)))
  return group
}

export function fresnel(shared: Shared, strength: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: shared.accent }, uStrength: { value: strength } },
    vertexShader: FRESNEL_VERTEX,
    fragmentShader: FRESNEL_FRAGMENT,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  })
}

/** بلورة: زجاج بحافة مضيّة + هيكل سلكي. */
export function crystal(shared: Shared, radius: number, detail: number): Group {
  const group = new Group()
  const geometry = detail < 0 ? new OctahedronGeometry(radius, 0) : new IcosahedronGeometry(radius, detail)
  group.add(new Mesh(geometry, fresnel(shared, 0.9)))
  group.add(new Mesh(geometry, new MeshBasicMaterial({ color: shared.accent, wireframe: true, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false })))
  return group
}

