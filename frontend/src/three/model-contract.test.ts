import { readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CLIP_NAMES, DEFAULT_MODEL_URL, MAX_MODEL_BYTES, POSE_CLIP, isValidModelUrl, normalizedScale, playModeOf, resolveClip, safeModelUrl } from './model-contract.ts'
import { FpsGuard, isSoftwareRenderer, pickTier } from './quality.ts'

const env = { webgl: true, saveData: false, cores: 8, memory: 8, width: 1440, off: false }

describe('عقد مجسّم المرشد', () => {
  it('بيقبل مسارات `/models/*.glb` من نفس الموقع بس', () => {
    for (const ok of ['/models/guide-robot.glb', '/models/robot_2.glb', '/models/new.v2.glb']) expect(isValidModelUrl(ok)).toBe(true)
    for (const bad of [
      'https://example.com/models/a.glb',
      '//evil.test/models/a.glb',
      '/models/../secret.glb',
      '/models/a.gltf',
      '/models/sub/a.glb',
      '/models/a.glb?x=1',
      '/models/.glb',
      'models/a.glb',
      '/images/a.glb',
      '',
      null,
      undefined,
      7,
    ])
      expect(isValidModelUrl(bad)).toBe(false)
    expect(safeModelUrl('/models/other.glb')).toBe('/models/other.glb')
    expect(safeModelUrl('javascript:alert(1)')).toBe(DEFAULT_MODEL_URL)
  })

  it('بيرجّع المجسّم الأساسي لأي قيمة عدائية: روابط خارجية، بروتوكولات، ترميز، مسارات ملتوية، وأنواع غلط', () => {
    const hostile: unknown[] = [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)//.glb',
      'data:model/gltf-binary;base64,AAAA',
      'data:text/html,<script>alert(1)</script>.glb',
      'blob:https://axor.test/1.glb',
      'file:///models/a.glb',
      'https://evil.test/models/a.glb',
      'http://evil.test/models/a.glb',
      '//evil.test/models/a.glb',
      '///evil.test/models/a.glb',
      '/\\evil.test/models/a.glb',
      '\\\\evil.test\\models\\a.glb',
      '/models/../../api/v1/auth/me.glb',
      '/models/..%2f..%2fsecret.glb',
      '/models/%2e%2e/secret.glb',
      '/models/a%00.glb',
      '/models/a.glb%00.png',
      '/models/a.glb#x',
      '/models/a.glb?url=https://evil.test',
      '/models/a.glb/../../x.glb',
      '/models//a.glb',
      '/models/a .glb',
      ' /models/a.glb',
      '/models/a.glb ',
      '/models/a.glb\n',
      '/models/a\u202Eblg.glb',
      '/models/ａ.glb',
      '/MODELS/a.glb',
      '/models/a.GLB',
      '/models/-a.glb',
      '/models/a..glb',
      `/models/${'a'.repeat(200)}.glb`,
      ['/models/a.glb'],
      { toString: () => '/models/a.glb' },
      new String('/models/a.glb'),
      true,
      Symbol('x'),
    ]
    for (const value of hostile) {
      expect(isValidModelUrl(value), String(typeof value === 'symbol' ? 'symbol' : JSON.stringify(value))).toBe(false)
      expect(safeModelUrl(value)).toBe(DEFAULT_MODEL_URL)
    }
  })

  it('الحركة الناقصة بترجع لـ idle، ومن غير أي حركة null', () => {
    expect(resolveClip('wave', ['idle', 'wave'])).toBe('wave')
    expect(resolveClip('wave', ['idle'])).toBe('idle')
    expect(resolveClip('react', ['Walk', 'idle'])).toBe('idle')
    expect(resolveClip('idle', [])).toBeNull()
    expect(resolveClip('point', ['Dance'])).toBeNull()
  })

  it('نوع التشغيل لكل حركة، وكل وضعية ليها حركة معروفة', () => {
    expect(playModeOf('idle')).toBe('loop')
    expect(playModeOf('talk')).toBe('loop')
    expect(playModeOf('point')).toBe('hold')
    expect(playModeOf('wave')).toBe('once')
    expect(playModeOf('react')).toBe('once')
    for (const clip of Object.values(POSE_CLIP)) expect(CLIP_NAMES).toContain(clip)
  })

  it('التطبيع بيتحمّل ارتفاع صفر أو مش رقم', () => {
    expect(normalizedScale(2, 1.5)).toBe(0.75)
    expect(normalizedScale(0, 1.5)).toBe(1)
    expect(normalizedScale(Number.NaN, 1.5)).toBe(1)
  })

  it('الملف المرفوع GLB سليم، تحت الحد، وفيه الست حركات والعُقد المسمّاة ومن غير صور', () => {
    const file = new URL('../../public/models/guide-robot.glb', import.meta.url)
    expect(statSync(file).size).toBeLessThanOrEqual(MAX_MODEL_BYTES)
    const data = readFileSync(file)
    expect(data.toString('latin1', 0, 4)).toBe('glTF')
    expect(data.readUInt32LE(4)).toBe(2)
    const jsonLength = data.readUInt32LE(12)
    const json = JSON.parse(data.toString('utf8', 20, 20 + jsonLength)) as { animations?: { name: string }[]; nodes: { name?: string }[]; images?: unknown[]; textures?: unknown[]; extensionsRequired?: string[] }
    expect((json.animations ?? []).map((clip) => clip.name).sort()).toEqual([...CLIP_NAMES].sort())
    const names = json.nodes.map((node) => node.name)
    for (const name of ['Head', 'EyeL', 'EyeR', 'Breath', 'ArmL', 'ArmR']) expect(names).toContain(name)
    expect(json.images ?? []).toEqual([])
    expect(json.textures ?? []).toEqual([])
    expect(json.extensionsRequired ?? []).toEqual([])
  })

  it('روبوت بديل بحركة واحدة (ملف الاختبار): سليم، وكل وضعية بترجع لـ idle', () => {
    const data = readFileSync(new URL('../../../e2e/fixtures/test-robot.glb', import.meta.url))
    expect(data.length).toBeLessThanOrEqual(MAX_MODEL_BYTES)
    expect(data.toString('latin1', 0, 4)).toBe('glTF')
    const json = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12))) as { animations?: { name: string }[]; images?: unknown[] }
    const clips = (json.animations ?? []).map((clip) => clip.name)
    expect(clips).toEqual(['idle'])
    expect(json.images ?? []).toEqual([])
    for (const wanted of CLIP_NAMES) expect(resolveClip(wanted, clips)).toBe('idle')
  })
})

describe('مستوى الجودة', () => {
  it('من غير WebGL أو مع توفير البيانات أو `?3d=off`: الصورة الثابتة', () => {
    expect(pickTier({ ...env, webgl: false })).toBe('still')
    expect(pickTier({ ...env, saveData: true })).toBe('still')
    expect(pickTier({ ...env, off: true })).toBe('still')
    expect(pickTier({ ...env, cores: 1 })).toBe('still')
    expect(pickTier({ ...env, memory: 1 })).toBe('still')
  })

  it('جهاز ضعيف أو شاشة صغيرة: مشهد أخف', () => {
    expect(pickTier({ ...env, cores: 4 })).toBe('low')
    expect(pickTier({ ...env, memory: 4 })).toBe('low')
    expect(pickTier({ ...env, width: 390 })).toBe('low')
    expect(pickTier(env)).toBe('high')
    expect(pickTier({ ...env, cores: undefined, memory: undefined })).toBe('high')
  })

  it('الحارس: نافذة بطيئة = خفّف (مرتين: إضاءة ثم دقة)، والتالتة = وقّف؛ والسريعة ok', () => {
    const guard = new FpsGuard(10, 20)
    const feed = (dt: number) => Array.from({ length: 10 }, () => guard.push(dt)).at(-1)
    expect(feed(16)).toBe('ok')
    expect(Math.round(guard.fps)).toBe(63)
    expect(feed(100)).toBe('down')
    expect(feed(16)).toBe('ok')
    expect(feed(100)).toBe('down')
    expect(feed(100)).toBe('stop')
    const strict = new FpsGuard(10, 20, 2000, 1)
    expect(Array.from({ length: 10 }, () => strict.push(100)).at(-1)).toBe('stop')
    expect(guard.push(Number.NaN)).toBe('ok')
  })

  it('بيتعرّف على الرسم البرمجي من اسم الـ renderer', () => {
    for (const name of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'Microsoft Basic Render Driver', 'Software Rasterizer']) expect(isSoftwareRenderer(name)).toBe(true)
    for (const name of ['ANGLE (Apple, Apple M2, OpenGL 4.1)', 'Adreno (TM) 650', 'Mali-G78', '']) expect(isSoftwareRenderer(name)).toBe(false)
  })

  it('حارس الإطارات بيحكم على الجهاز البطيء جداً بالزمن، من غير ما يستنى النافذة كلها', () => {
    const guard = new FpsGuard(45, 20, 2000)
    // 5 إطارات في الثانية: الحكم بعد ثانيتين (10 إطارات) مش بعد 45 إطار (9 ثواني).
    const verdicts = Array.from({ length: 10 }, () => guard.push(200))
    expect(verdicts.slice(0, 9).every((verdict) => verdict === 'ok')).toBe(true)
    expect(verdicts[9]).toBe('down')
    expect(Math.round(guard.fps)).toBe(5)
    // إطار واحد طويل لوحده (تعليقة) مش حكم.
    const fresh = new FpsGuard(45, 20, 2000)
    expect(fresh.push(450)).toBe('ok')
    expect(fresh.push(16)).toBe('ok')
  })
})
