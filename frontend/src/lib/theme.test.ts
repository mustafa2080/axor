import { describe, expect, it } from 'vitest'
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { DEFAULT_THEME, THEME_COLOR, THEME_STORAGE_KEY, nextTheme, parseStoredTheme, resolveTheme } from './theme.ts'

const frontendDir = path.resolve(import.meta.dirname, '..', '..')

/** بيشغّل public/theme-init.js الحقيقي في سياق معزول ويرجّع قيمة data-theme اللي حطها. */
function runInit(stored: string | null | 'throws', systemDark: boolean, pathname = '/app', hash = ''): { theme: string | undefined; color: string } {
  const attributes: Record<string, string> = {}
  const meta = { content: THEME_COLOR.dark, setAttribute: (_name: string, value: string) => void (meta.content = value) }
  const context = {
    localStorage: {
      getItem: (key: string) => {
        if (stored === 'throws') throw new Error('blocked')
        return key === THEME_STORAGE_KEY ? stored : null
      },
    },
    window: { matchMedia: () => ({ matches: systemDark }) },
    location: { pathname, hash },
    document: { querySelector: () => meta, documentElement: { setAttribute: (name: string, value: string) => void (attributes[name] = value) } },
  }
  vm.runInNewContext(readFileSync(path.join(frontendDir, 'public', 'theme-init.js'), 'utf8'), context)
  return { theme: attributes['data-theme'], color: meta.content }
}

describe('theme', () => {
  it('بيقبل light وdark بس من التخزين', () => {
    expect(parseStoredTheme('light')).toBe('light')
    expect(parseStoredTheme('dark')).toBe('dark')
    expect(parseStoredTheme(null)).toBeNull()
    expect(parseStoredTheme('')).toBeNull()
    expect(parseStoredTheme('DARK')).toBeNull()
    expect(parseStoredTheme('system')).toBeNull()
  })

  it('الداكن هو الأساس لكل زائر، والاختيار الصريح بيغلب', () => {
    expect(DEFAULT_THEME).toBe('dark')
    expect(resolveTheme(null)).toBe('dark')
    expect(resolveTheme('light')).toBe('light')
    expect(resolveTheme('dark')).toBe('dark')
  })

  it('سكربت البداية: داكن مهما كان إعداد الجهاز، وفاتح بس لو المستخدم اختاره', () => {
    for (const systemDark of [true, false]) {
      const darkStart = { theme: 'dark', color: THEME_COLOR.dark }
      expect(runInit(null, systemDark)).toEqual(darkStart)
      expect(runInit('dark', systemDark)).toEqual(darkStart)
      expect(runInit('light', systemDark)).toEqual({ theme: 'light', color: THEME_COLOR.light })
      expect(runInit('system', systemDark)).toEqual(darkStart)
      expect(runInit('throws', systemDark)).toEqual(darkStart)
    }
    // السكربت ما بيسألش عن إعداد الجهاز خالص.
    expect(readFileSync(path.join(frontendDir, 'public', 'theme-init.js'), 'utf8')).not.toContain('prefers-color-scheme')
  })

  it('الموقع العام وعالم AXOR داكنين دايماً: الاختيار المخزّن بيتطبّق في التطبيق ودليل التصميم بس', () => {
    const darkStart = { theme: 'dark', color: THEME_COLOR.dark }
    for (const pathname of ['/', '/plans', '/systems/stark', '/world', '/world/future', '/faq', '/login', '/application', '/apps']) {
      expect(runInit('light', false, pathname), pathname).toEqual(darkStart)
      expect(runInit('dark', false, pathname), pathname).toEqual(darkStart)
      expect(runInit(null, false, pathname), pathname).toEqual(darkStart)
    }
    for (const pathname of ['/app', '/app/', '/app.html', '/styleguide.html', '/styleguide']) {
      expect(runInit('light', true, pathname), pathname).toEqual({ theme: 'light', color: THEME_COLOR.light })
    }
  })

  it('صفحات الحساب (دخول، تسجيل، روابط البريد) داكنة حتى لو المخزّن فاتح، واللوحات بعدها بتاخد الاختيار المخزّن', () => {
    const darkStart = { theme: 'dark', color: THEME_COLOR.dark }
    for (const hash of ['#/login', '#/register', '#/register?plan=basic', '#/forgot-password', '#/reset-password?token=x', '#/verify-email?token=x']) {
      expect(runInit('light', false, '/app', hash), hash).toEqual(darkStart)
    }
    for (const hash of ['', '#/', '#/subscriptions', '#/companies', '#/login-history', '#/registered']) {
      expect(runInit('light', false, '/app', hash), hash).toEqual({ theme: 'light', color: THEME_COLOR.light })
    }
    // دليل التصميم مالوش صفحات حساب.
    expect(runInit('light', false, '/styleguide.html', '#/login')).toEqual({ theme: 'light', color: THEME_COLOR.light })
  })

  it('صفحات الـ HTML بتبدأ داكن: data-theme على <html> ووسم theme-color واحد بلون الداكن', () => {
    for (const file of ['index.html', 'app.html', 'styleguide.html']) {
      const html = readFileSync(path.join(frontendDir, file), 'utf8')
      expect(html, file).toMatch(/<html lang="ar" dir="rtl" data-theme="dark">/)
      expect(html, file).toContain('<script src="/theme-init.js"></script>')
      expect(html.match(/<meta name="theme-color"[^>]*>/g), file).toEqual([`<meta name="theme-color" content="${THEME_COLOR.dark}" />`])
    }
  })

  it('التبديل بيقلب الوضع', () => {
    expect(nextTheme('light')).toBe('dark')
    expect(nextTheme('dark')).toBe('light')
  })

  it('لكل وضع لون theme-color', () => {
    expect(THEME_COLOR).toEqual({ light: '#f4f8fc', dark: '#010d20' })
  })
})
