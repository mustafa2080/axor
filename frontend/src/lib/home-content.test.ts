import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  BUILTIN_IMAGES,
  DEFAULT_HERO_IMAGE,
  HERO_IMAGE,
  builtinImageSize,
  builtinImageWidths,
  DEFAULT_HOME,
  MAX,
  builtinImageSources,
  homeContentProblem,
  isAllowedImageUrl,
  isBuiltinImage,
  readHomeContent,
  trimHomeContent,
  uploadedImage,
  uploadedImageSources,
} from './home-content.ts'

const publicDir = fileURLToPath(new URL('../../public/', import.meta.url))
const clone = () => structuredClone(DEFAULT_HOME)

describe('DEFAULT_HOME', () => {
  it('is valid by every rule the editor and the page apply', () => {
    expect(homeContentProblem(DEFAULT_HOME)).toBeNull()
    expect(readHomeContent(DEFAULT_HOME)).toBe(DEFAULT_HOME)
    expect(DEFAULT_HOME.scene.images.length).toBeLessThanOrEqual(MAX.sceneImages)
    expect(DEFAULT_HOME.gallery.items.length).toBeLessThanOrEqual(MAX.galleryItems)
    expect(DEFAULT_HOME.splits.items.length).toBeLessThanOrEqual(MAX.splits)
    expect(DEFAULT_HOME.hero.image.url).toBe(DEFAULT_HERO_IMAGE)
    // الروبوت في الهيرو مجسّم 3D؛ الخلفية الافتراضية مشهد من غير روبوت، والصورة القديمة لسه مقبولة لمحتوى محفوظ.
    expect(DEFAULT_HERO_IMAGE).not.toBe(HERO_IMAGE)
    expect(isBuiltinImage(DEFAULT_HERO_IMAGE)).toBe(true)
    expect(isBuiltinImage(HERO_IMAGE)).toBe(true)
    expect(readHomeContent({ ...clone(), hero: { ...clone().hero, image: { url: HERO_IMAGE, alt: 'روبوت' } } })?.hero.image.url).toBe(HERO_IMAGE)
    // الأقسام الافتراضية من غير صورة: رسمها لوح مبني من كود الموقع حسب الرابط.
    for (const split of DEFAULT_HOME.splits.items) expect(split.image).toBeUndefined()
  })
})

describe('isAllowedImageUrl', () => {
  it('accepts only https on the allowed hosts', () => {
    expect(isAllowedImageUrl('https://images.pexels.com/photos/1/a.jpeg')).toBe(true)
    for (const url of [
      'http://images.unsplash.com/a.jpg',
      'https://example.com/a.jpg',
      'https://images.unsplash.com.evil.test/a.jpg',
      'https://u:p@images.unsplash.com/a.jpg',
      'https://images.unsplash.com:444/a.jpg',
      'javascript:alert(1)',
      'data:image/png;base64,AA',
      '',
    ]) {
      expect(isAllowedImageUrl(url), url).toBe(false)
    }
  })
})

describe('readHomeContent', () => {
  it('falls back to the default for null, wrong shapes and disallowed images', () => {
    expect(readHomeContent(null)).toBe(DEFAULT_HOME)
    expect(readHomeContent({ hero: 1 })).toBe(DEFAULT_HOME)
    const bad = clone()
    bad.gallery.items[0] = { url: 'https://example.com/a.jpg', alt: 'x', caption: 'x' }
    expect(readHomeContent(bad)).toBe(DEFAULT_HOME)
  })

  it('keeps valid saved content', () => {
    const saved = clone()
    saved.hero.title = 'عنوان جديد'
    expect(readHomeContent(saved)).toEqual(saved)
  })

  it('loads content saved before the image slots existed: the missing slots take the defaults, the rest stays', () => {
    const old = clone() as unknown as { hero: Record<string, unknown>; splits?: unknown }
    old.hero.title = 'عنوان قديم محفوظ'
    delete old.hero.image
    delete old.splits
    const read = readHomeContent(old)
    expect(read.hero.title).toBe('عنوان قديم محفوظ')
    expect(read.hero.image).toEqual(DEFAULT_HOME.hero.image)
    expect(read.splits).toEqual(DEFAULT_HOME.splits)
    expect(homeContentProblem(read)).toBeNull()
    // Only one of the two missing.
    const half = clone() as unknown as { splits?: unknown }
    delete half.splits
    expect(readHomeContent(half).splits).toEqual(DEFAULT_HOME.splits)
    expect(readHomeContent(half).hero.image).toEqual(DEFAULT_HOME.hero.image)
  })

  it('keeps an owner who removed every image section, and swaps images among the allowed ones only', () => {
    const none = clone()
    none.splits.items = []
    expect(readHomeContent(none).splits.items).toEqual([])
    const swapped = clone()
    swapped.hero.image = { url: '/images/ai/datacenter-960.jpg', alt: 'رسم لممر خوادم' }
    expect(readHomeContent(swapped).hero.image.url).toBe('/images/ai/datacenter-960.jpg')
    const badHero = clone()
    badHero.hero.image = { url: 'https://example.com/a.jpg', alt: 'x' }
    expect(readHomeContent(badHero)).toBe(DEFAULT_HOME)
    const badSplit = clone()
    ;(badSplit.splits.items[0] as { link: string }).link = 'https://evil.test'
    expect(readHomeContent(badSplit)).toBe(DEFAULT_HOME)
    const tooMany = clone()
    tooMany.splits.items = [...tooMany.splits.items, ...tooMany.splits.items]
    expect(readHomeContent(tooMany)).toBe(DEFAULT_HOME)
  })
})

describe('homeContentProblem', () => {
  it('names the first problem in Arabic', () => {
    const empty = clone()
    empty.hero.title = '   '
    expect(homeContentProblem(empty)).toContain('عنوان الواجهة')
    const url = clone()
    url.scene.images[0] = { url: 'https://example.com/a.jpg', alt: 'x' }
    expect(homeContentProblem(url)).toContain('صورة المجسم 1')
    const control = clone()
    control.final.button = 'a\nb'
    expect(homeContentProblem(control)).toContain('زر الدعوة الأخيرة')
  })
})

describe('trimHomeContent', () => {
  it('removes surrounding spaces everywhere', () => {
    const c = clone()
    c.hero.title = '  x  '
    c.gallery.items[0] = { url: ` ${BUILTIN_IMAGES[0]} `, alt: 'ممر مخزن', caption: 'المخازن' }
    const out = trimHomeContent(c)
    expect(out.hero.title).toBe('x')
    expect(isAllowedImageUrl(out.gallery.items[0]!.url)).toBe(true)
  })
})

describe('built-in images (ADR-0039)', () => {
  it('ships an empty default gallery: generated photos show only when the owner adds them (ADR-0046)', () => {
    expect(DEFAULT_HOME.gallery.items).toEqual([])
    expect(DEFAULT_HOME.gallery.title.trim()).not.toBe('')
  })

  it('still accepts the built-in photos when the owner turns the gallery on', () => {
    const c = clone()
    c.gallery.items = BUILTIN_IMAGES.slice(0, MAX.galleryItems).map((url) => ({ url, alt: 'صورة من الشغل', caption: 'تعليق' }))
    expect(homeContentProblem(c)).toBeNull()
    expect(readHomeContent(c)).toBe(c)
    for (const item of c.gallery.items) expect(isBuiltinImage(item.url), item.url).toBe(true)
  })

  it('accepts a built-in path only by exact match', () => {
    for (const url of BUILTIN_IMAGES) expect(isAllowedImageUrl(url)).toBe(true)
    for (const url of [
      '/images/gallery/other.jpg',
      '/images/gallery/port-960.jpg?x=1',
      '/images/gallery/../../favicon.svg',
      '//images/gallery/port-960.jpg',
      'images/gallery/port-960.jpg',
      '/images/gallery/port-960.jpg ',
      'https://evil.test/images/gallery/port-960.jpg',
    ]) {
      expect(isAllowedImageUrl(url), url).toBe(false)
    }
  })

  it('ships every size and format of every built-in image', () => {
    for (const url of BUILTIN_IMAGES) {
      const { webp, jpg } = builtinImageSources(url)
      const files = [...webp.split(', '), ...jpg.split(', ')].map((entry) => entry.split(' ')[0]!)
      expect(files).toHaveLength(builtinImageWidths(url).length * 2)
      for (const file of files) {
        const onDisk = path.join(publicDir, file)
        expect(existsSync(onDisk), file).toBe(true)
        // صورة بطاقة مش المفروض تعدّي 150KB: الصفحة الأولى تفضل خفيفة. الاستثناء الوحيد نسخة الهيرو الـ JPG
        // بعرض 1920 (احتياطي للمتصفحات اللي من غير WebP): لحد 210KB. كل نسخ الـ WebP تحت 100KB.
        expect(statSync(onDisk).size, file).toBeLessThan(file.endsWith('-1920.jpg') ? 210_000 : 150_000)
        if (file.endsWith('.webp')) expect(statSync(onDisk).size, file).toBeLessThan(100_000)
      }
    }
  })

  it('knows the widths and the size of each built-in image (hero 16:9 in three large widths, the rest 3:2)', () => {
    expect(builtinImageWidths(HERO_IMAGE)).toEqual([960, 1440, 1920])
    expect(builtinImageSize(HERO_IMAGE)).toEqual({ width: 960, height: 540 })
    expect(builtinImageWidths('/images/ai/cloud-960.jpg')).toEqual([480, 960, 1440])
    expect(builtinImageWidths('/images/gallery/port-960.jpg')).toEqual([480, 960])
    expect(builtinImageSize('/images/ai/cloud-960.jpg')).toEqual({ width: 960, height: 640 })
    expect(builtinImageSources('/images/ai/cloud-960.jpg').webp).toBe('/images/ai/cloud-480.webp 480w, /images/ai/cloud-960.webp 960w, /images/ai/cloud-1440.webp 1440w')
    expect(builtinImageSources('/images/gallery/port-960.jpg').jpg).toBe('/images/gallery/port-480.jpg 480w, /images/gallery/port-960.jpg 960w')
  })

  it('keeps the same built-in list as the API', () => {
    const backend = readFileSync(path.resolve(publicDir, '../../backend/src/modules/site/home-content.ts'), 'utf8')
    const list = backend.match(/BUILTIN_IMAGES\s*=\s*\[([^\]]*)\]/)?.[1] ?? ''
    expect([...list.matchAll(/'([^']+)'/g)].map((match) => match[1])).toEqual([...BUILTIN_IMAGES])
  })
})

describe('brand mark (ADR-0039)', () => {
  const read = (file: string) => readFileSync(path.join(publicDir, file), 'utf8')

  it('draws the same A mark in the favicon and in the app, and no crossing X', () => {
    const favicon = read('favicon.svg')
    const ui = readFileSync(path.resolve(publicDir, '../src/components/ui.tsx'), 'utf8')
    const shape = 'M17 47 32 17l15 30'
    expect(favicon).toContain(shape)
    expect(ui).toContain(shape)
    // العلامة القديمة كانت خطين متقاطعين (شكل زرار القفل).
    for (const text of [favicon, ui]) expect(text).not.toContain('M9.5 9.5l9 9M18.5 9.5l-9 9')
  })

  it('links local icon files that exist', () => {
    const html = readFileSync(path.resolve(publicDir, '../index.html'), 'utf8')
    for (const file of ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png']) {
      expect(html).toContain(`href="/${file}"`)
      expect(existsSync(path.join(publicDir, file)), file).toBe(true)
    }
  })
})

describe('uploaded images (ADR-0060)', () => {
  const base = `/api/v1/media/${'0123456789abcdef'.repeat(2)}-960x640`
  it('reads the size from the name and builds the three widths', () => {
    expect(uploadedImage(`${base}-960.webp`)).toEqual({ base, width: 960, height: 640 })
    expect(uploadedImageSources(base)).toBe(`${base}-480.webp 480w, ${base}-960.webp 960w, ${base}-1440.webp 1440w`)
    expect(isAllowedImageUrl(`${base}-960.webp`)).toBe(true)
  })
  it('refuses anything else, like the server', () => {
    for (const url of [`${base}-480.webp`, `https://evil.test${base}-960.webp`, `${base}-960.webp?x`, '/api/v1/media/x-960.webp']) {
      expect(uploadedImage(url), url).toBeNull()
      expect(isAllowedImageUrl(url), url).toBe(false)
    }
  })
})
