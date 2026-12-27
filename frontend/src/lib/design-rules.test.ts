/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { TILT_SELECTOR } from './tilt.ts'
import { THEME_COLOR } from './theme.ts'

// The AI Navy design rules of ADR-0057 (docs/design/ai-navy-direction.md), enforced on the CSS source so
// that a value outside the system fails the build instead of drifting in unnoticed: the exact dark and
// light palettes, role tokens only, three radii, shadows and gradients through tokens only, blur in two
// places, a keyframes whitelist, token durations, one type family with four weights, the type and
// spacing scales, role-coloured borders, AA contrast in dark, light and inside `.band-dark`.
// It replaces the Swiss rules of ADR-0046.

/**
 * Every stylesheet of the app. The rules below apply to all of them. Adding a stylesheet is one line
 * here (keep the list sorted); a .css file under src/ that is missing from the list fails the first test.
 */
const STYLESHEETS = [
  'app-screens.css',
  'auth.css',
  'components.css',
  'dashboard/dashboard.css',
  'depth.css',
  'fonts.css',
  'index.css',
  'motifs.css',
  'public.css',
  'public/info-pages.css',
  'shell.css',
  'site/site-editor.css',
  'styleguide/styleguide.css',
  'support/support.css',
  'three/three.css',
  'world.css',
]

/** Dashboard and application stylesheets stay calm (spec section 4): no animation beyond the busy pulse, no big glow. */
const CALM_STYLESHEETS = ['app-screens.css', 'auth.css', 'dashboard/dashboard.css', 'site/site-editor.css', 'shell.css', 'support/support.css']

const srcDir = path.resolve(import.meta.dirname, '..')

interface Decl {
  file: string
  /** Selector chain from the outermost at-rule to the rule itself, joined with ' | '. */
  context: string
  prop: string
  value: string
}

function cssFiles(): string[] {
  return readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file.endsWith('.css') && !file.startsWith('styles/'))
    .toSorted()
}

/** A stylesheet's source with its `@import './styles/...'` parts in place, the way the build reads it. */
function source(file: string): string {
  return readFileSync(path.join(srcDir, file), 'utf8').replace(/^@import '(\.[^']+)';$/gm, (_line, part: string) => source(path.posix.join(path.posix.dirname(file), part)))
}

/** A small CSS reader: enough for plain rules, at-rules and nesting by braces. No dependency. */
function declarations(file: string): Decl[] {
  const css = source(file).replace(/\/\*[\s\S]*?\*\//g, '')
  const out: Decl[] = []
  const stack: string[] = []
  let buffer = ''
  let depth = 0 // parentheses, so `;` and `{` inside url(...) do not split
  let quote = ''
  for (const ch of css) {
    if (quote !== '') {
      buffer += ch
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      buffer += ch
    } else if (ch === '(') {
      depth += 1
      buffer += ch
    } else if (ch === ')') {
      depth -= 1
      buffer += ch
    } else if (depth > 0) {
      buffer += ch
    } else if (ch === '{') {
      stack.push(buffer.trim().replace(/\s+/g, ' '))
      buffer = ''
    } else if (ch === '}' || ch === ';') {
      const text = buffer.trim()
      const colon = text.indexOf(':')
      if (text !== '' && colon > 0) {
        out.push({
          file,
          context: stack.join(' | '),
          prop: text.slice(0, colon).trim(),
          value: text.slice(colon + 1).trim().replace(/\s+/g, ' '),
        })
      }
      buffer = ''
      if (ch === '}') stack.pop()
    } else {
      buffer += ch
    }
  }
  return out
}

const all = cssFiles().flatMap(declarations)
const where = (d: Decl) => `${d.file} { ${d.context} } ${d.prop}: ${d.value}`
const plain = (value: string) => value.replace(/\s*!important$/, '')
const inKeyframes = (d: Decl) => d.context.includes('@keyframes')

/** Splits on top-level separators only, so `calc(a, b)` and `var(--x, y)` stay whole. */
function split(value: string, separator: ',' | ' '): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const ch of value) {
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (ch === separator && depth === 0) {
      if (current.trim() !== '') parts.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim() !== '') parts.push(current.trim())
  return parts
}

const milliseconds = (token: string): number | null => {
  const match = /^(\d*\.?\d+)(ms|s)$/.exec(token)
  if (match === null) return null
  return Number(match[1]) * (match[2] === 's' ? 1000 : 1)
}


const strict = all
const inFontFace = (d: Decl) => d.context.includes('@font-face')
const inReducedMotion = (d: Decl) => d.context.startsWith('@media (prefers-reduced-motion: reduce)')
const frontendDir = path.resolve(srcDir, '..')

describe('design rules: files', () => {
  it('reads every stylesheet of the app (add a new file to STYLESHEETS)', () => {
    expect(cssFiles()).toEqual(STYLESHEETS)
    expect(STYLESHEETS).toEqual(STYLESHEETS.toSorted())
    expect(strict.length).toBeGreaterThan(900)
  })

  it('keeps the 3D depth layer in one file: depth.css, plus the reveal keyframe (ADR-0067)', () => {
    const deep = (d: Decl) => /^(transform-style|perspective|perspective-origin|backface-visibility)$/.test(d.prop) || /(perspective|rotate[XYZ]?|translateZ|translate3d)\(/.test(d.value)
    expect(strict.filter(deep).filter((d) => d.file !== 'depth.css').map((d) => d.context)).toEqual(['@keyframes reveal | from'])
    // Tables, forms and long text never tilt, and depth never moves layout: transform and opacity only.
    expect(strict.filter((d) => d.file === 'depth.css' && /(^|[\s,>(])(\.table|\.form|\.field|\.prose|input|select|textarea)\b/.test(d.context)).map(where)).toEqual([])
    expect(TILT_SELECTOR).not.toMatch(/table|form|section|modal|auth/)
    // The angles are tokens or come from the pointer; the only fixed ones build the small AI core.
    const angles = strict.filter((d) => d.prop === 'transform' && /\d(deg|turn|rad)/.test(d.value)).map((d) => d.context)
    expect(angles.filter((context) => !/ai-orb|@keyframes orbit/.test(context))).toEqual([])
  })

  it('keeps every other transform flat, from the spacing scale', () => {
    // A transform is a mirror for direction-aware icons, or a move by a spacing token (motion uses transform and opacity only).
    const flat = /^(none|scaleX\(-1\)|translate[XY]\((calc\(-1 \* var\(--space-\d+\)\)|var\(--space-\d+\)|0)\))$/
    const offenders = strict
      .filter((d) => d.file !== 'depth.css' && d.context !== '@keyframes reveal | from')
      .filter((d) => /^(transform|translate|rotate|scale)$/.test(d.prop))
      .filter((d) => d.prop !== 'transform' || !flat.test(plain(d.value)))
      .map(where)
    expect(offenders).toEqual([])
  })

  it('uses no token name of an earlier direction', () => {
    const old = /var\(\s*--(border|border-strong|hover|radius|duration|ease|duration-(color|fade|move|reveal)|ring|focus|accent-strong|accent-soft|good|good-bg|warn-bg|info|info-bg|danger-bg|shadow-\d|slab-\d|rounded(-\w+)?|hero-(from|to)|final-(bg|text|muted)|drop|band|band-text)\s*[,)]/
    expect(all.filter((d) => old.test(d.value)).map(where)).toEqual([])
    expect(all.filter((d) => /^--(radius|duration|ease|shadow.*|slab.*|band.*)$/.test(d.prop)).map(where)).toEqual([])
  })
})

describe('design rules: type', () => {
  it('uses one family: Readex Pro, and IBM Plex Sans Condensed for numerals', () => {
    const families = new Set(strict.filter((d) => inFontFace(d) && d.prop === 'font-family').map((d) => d.value))
    expect([...families].toSorted()).toEqual(["'IBM Plex Sans Condensed'", "'Readex Pro'"])
    const tokens = Object.fromEntries(strict.filter((d) => /^--font(-numeral)?$/.test(d.prop)).map((d) => [d.prop, d.value]))
    expect(tokens).toEqual({
      '--font': "'Readex Pro', system-ui, sans-serif",
      '--font-numeral': "'IBM Plex Sans Condensed', 'Readex Pro', system-ui, sans-serif",
    })
    const offenders = strict
      .filter((d) => !inFontFace(d) && d.prop === 'font-family' && !/^(var\(--font(-numeral)?\)|inherit)$/.test(plain(d.value)))
      .map(where)
    expect(offenders).toEqual([])
  })

  it('has no monospace anywhere', () => {
    const offenders = strict.filter((d) => /mono|courier|consolas|cascadia/i.test(`${d.prop} ${d.value}`)).map(where)
    expect(offenders).toEqual([])
  })

  it('hosts the fonts locally as woff2 with font-display: swap, in weights 400/500/600/700', () => {
    const faces = strict.filter(inFontFace)
    const sources = faces.filter((d) => d.prop === 'src').map((d) => d.value)
    expect(sources).toHaveLength(10)
    expect(sources.filter((value) => !/^url\('@fontsource\/(readex-pro|ibm-plex-sans-condensed)\/files\/[a-z0-9-]+\.woff2'\) format\('woff2'\)$/.test(value))).toEqual([])
    expect(new Set(faces.filter((d) => d.prop === 'font-display').map((d) => d.value))).toEqual(new Set(['swap']))
    expect(new Set(faces.filter((d) => d.prop === 'font-weight').map((d) => d.value))).toEqual(new Set(['400', '500', '600', '700']))
    // Every font file named in fonts.css exists in the installed package.
    const missing = sources
      .map((value) => /url\('([^']+)'\)/.exec(value)?.[1] ?? '')
      .filter((file) => !existsSync(path.join(frontendDir, 'node_modules', file)))
    expect(missing).toEqual([])
  })

  it('sets the font shorthand only with a named text style', () => {
    const offenders = strict
      .filter((d) => d.prop === 'font' && !/^(var\(--(display|heading|title|body|lead|button|caption|figure|numeral)-(\d|lg|md|sm|xsm)\)|inherit)$/.test(plain(d.value)))
      .map(where)
    expect(offenders).toEqual([])
  })

  it('takes sizes and line heights only from the scale', () => {
    const size = /^(var\(--text-[a-z0-9]+\)|clamp\(var\(--text-[a-z0-9]+\), \d+(\.\d+)?vw, var\(--text-[a-z0-9]+\)\))$/
    const offenders = strict
      .filter(
        (d) =>
          (d.prop === 'font-size' && !size.test(plain(d.value))) ||
          (d.prop === 'line-height' && !/^var\(--leading-[a-z0-9]+\)$/.test(plain(d.value))),
      )
      .map(where)
    expect(offenders).toEqual([])
  })

  it('keeps the scale on the Tailwind steps plus 7xl, 8xl and 9xl', () => {
    const sizes = strict.filter((d) => /^--text-/.test(d.prop)).map((d) => d.value)
    expect(sizes).toEqual(['0.75rem', '0.875rem', '1rem', '1.125rem', '1.25rem', '1.5rem', '1.875rem', '2.25rem', '3rem', '3.75rem', '4.5rem', '6rem', '8rem'])
  })

  it('gives Arabic text a line height of at least 1.2 at every step', () => {
    const rem = (name: string) => Number.parseFloat(strict.find((d) => d.prop === name)?.value ?? 'NaN')
    const steps = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl']
    const offenders = steps.filter((step) => !(rem(`--leading-${step}`) / rem(`--text-${step}`) >= 1.2))
    expect(offenders).toEqual([])
    expect(rem('--leading-tight')).toBeGreaterThanOrEqual(1.2)
    // Only the numeral styles (digits, no Arabic letters) may use a line height of 1.
    const tight = strict.filter((d) => d.value.includes('var(--leading-none)')).filter((d) => !/^--figure-\d$/.test(d.prop))
    expect(tight.map(where)).toEqual([])
  })

  it('defines every named text style', () => {
    const names = new Set(strict.map((d) => d.prop))
    const expected = [
      ...[1, 2].map((n) => `--display-${n}`),
      ...[1, 2, 3, 4, 5, 6].map((n) => `--heading-${n}`),
      ...[1, 2, 3, 4, 5].map((n) => `--title-${n}`),
      ...[1, 2, 3, 4, 5, 6].map((n) => `--body-${n}`),
      ...[1, 2].map((n) => `--lead-${n}`),
      ...['lg', 'md', 'sm', 'xsm'].map((n) => `--button-${n}`),
      ...[1, 2, 3, 4, 5].map((n) => `--caption-${n}`),
      ...[1, 2, 3, 4, 5].map((n) => `--figure-${n}`),
      ...[1, 2, 3].map((n) => `--numeral-${n}`),
    ]
    expect(expected.filter((name) => !names.has(name))).toEqual([])
  })

  it('sets data numerals in the condensed face and nothing else in it', () => {
    const numeral = strict.filter((d) => /^--(figure|numeral)-\d$/.test(d.prop))
    expect(numeral.filter((d) => !d.value.endsWith('var(--font-numeral)')).map(where)).toEqual([])
    const others = strict.filter((d) => /^--(display|heading|title|body|lead|button|caption)-(\d|lg|md|sm|xsm)$/.test(d.prop))
    expect(others.filter((d) => !d.value.endsWith('var(--font)')).map(where)).toEqual([])
  })

  it('uses four weights, 700 for display headings only, and no italics', () => {
    const weights = strict.filter((d) => /^--weight-/.test(d.prop)).map((d) => Number(d.value))
    expect(weights).toEqual([400, 500, 600, 700])
    const offenders = strict
      .filter((d) => !inFontFace(d))
      .filter(
        (d) =>
          (d.prop === 'font-weight' && !/^(var\(--weight-[a-z]+\)|inherit)$/.test(plain(d.value))) ||
          (d.prop === 'font-style' && d.value !== 'normal'),
      )
      .map(where)
    expect(offenders).toEqual([])
    // Bold is a display weight: only the display and the three largest heading styles carry it.
    const bold = strict.filter((d) => d.value.includes('var(--weight-bold)')).map((d) => d.prop)
    expect(bold.toSorted()).toEqual(['--display-1', '--display-2', '--heading-1', '--heading-2', '--heading-3'])
  })

  it('never letter-spaces or uppercases text, except the Latin tagline class .latin-caps (never Arabic)', () => {
    const offenders = strict
      .filter((d) => d.prop === 'letter-spacing' || d.prop === 'text-transform' || (d.prop === 'font-variant' && d.value !== 'normal') || d.prop === 'font-variant-caps')
      .filter((d) => d.context !== '.latin-caps')
      .map(where)
    expect(offenders).toEqual([])
    const caps = Object.fromEntries(strict.filter((d) => d.context === '.latin-caps').map((d) => [d.prop, d.value]))
    // The class forces left-to-right isolation, so it cannot be put on running Arabic text by accident.
    expect(caps).toEqual({ direction: 'ltr', 'unicode-bidi': 'isolate', 'letter-spacing': '0.18em', 'text-transform': 'uppercase' })
  })

  it('sets numerals tabular and lining wherever it sets them', () => {
    const offenders = strict.filter((d) => d.prop === 'font-variant-numeric' && d.value !== 'tabular-nums lining-nums').map(where)
    expect(offenders).toEqual([])
    expect(strict.some((d) => d.context === 'body' && d.prop === 'font-variant-numeric')).toBe(true)
  })
})

describe('design rules: alignment', () => {
  it('aligns text to the start, or centres it; never justifies or uses a physical side', () => {
    // The one physical value: numeric table cells are set left-to-right and aligned to the physical
    // right edge (the start edge in RTL), because that is where the units digits line up.
    const numericCells = ['.table .num']
    const offenders = strict
      .filter((d) => d.prop === 'text-align')
      .filter((d) => !/^(start|end|center|inherit)$/.test(plain(d.value)))
      .filter((d) => !(plain(d.value) === 'right' && numericCells.includes(d.context)))
      .map(where)
    expect(offenders).toEqual([])
  })

  it('keeps tables, forms and long text start-aligned', () => {
    const offenders = strict
      .filter((d) => d.prop === 'text-align' && plain(d.value) === 'center')
      .filter((d) => /(^|[\s,>])(\.table|\.form|\.field|\.prose|input|select|textarea|p)\b/.test(d.context.split(' | ').at(-1) ?? ''))
      .map(where)
    expect(offenders).toEqual([])
  })
})

describe('design rules: spacing, shape and depth', () => {
  it('keeps the spacing scale to the allowed values', () => {
    const values = strict.filter((d) => /^--space-/.test(d.prop)).map((d) => d.value)
    expect(values).toEqual(['0', '2px', '4px', '8px', '12px', '16px', '24px', '32px', '40px', '48px', '64px', '80px', '96px'])
  })

  it('takes padding, margin and gap from the spacing scale', () => {
    const allowed = /^(0|auto|inherit|var\(--space-\d+\)|var\(--gutter\)|var\(--page-pad\)|calc\(-1 \* var\(--space-\d+\)\))$/
    const offenders = strict
      .filter((d) => /^(padding|margin)(-(block|inline|top|right|bottom|left))?(-(start|end))?$|^(row-|column-)?gap$/.test(d.prop))
      .filter((d) => !split(plain(d.value), ' ').every((token) => allowed.test(token)))
      .map(where)
    expect(offenders).toEqual([])
  })

  it('follows the 12-column grid: 1280px, 24px gutters (16px on mobile), rail of 3 and body of 9', () => {
    const root = (prop: string, context = ':root') => strict.find((d) => d.file === 'index.css' && d.context === context && d.prop === prop)?.value
    expect([root('--page-max'), root('--gutter'), root('--page-pad'), root('--rail-span'), root('--body-span')]).toEqual([
      '80rem',
      'var(--space-200)',
      'var(--space-200)',
      'span 3',
      'span 9',
    ])
    const wide = '@media (min-width: 768px) | :root'
    expect([root('--gutter', wide), root('--page-pad', wide)]).toEqual(['var(--space-300)', 'var(--space-300)'])
    const section = strict.filter((d) => d.file === 'components.css' && d.context === '@media (min-width: 960px) | .section')
    expect(section.find((d) => d.prop === 'grid-template-columns')?.value).toBe('repeat(12, minmax(0, 1fr))')
    // Tables fill their column, so every table starts and ends on the column's two edges.
    expect(strict.find((d) => d.context === '.table' && d.prop === 'inline-size')?.value).toBe('100%')
  })

  it('has exactly three radii: 8px, 14px and the pill', () => {
    expect(Object.fromEntries(strict.filter((d) => /^--radius/.test(d.prop)).map((d) => [d.prop, d.value]))).toEqual({
      '--radius-sm': '8px',
      '--radius-md': '14px',
      '--radius-pill': '999px',
    })
    const offenders = strict
      .filter((d) => /radius$/.test(d.prop) && !d.prop.startsWith('--'))
      .filter((d) => !/^(0|inherit|var\(--radius-(sm|md|pill)\))$/.test(plain(d.value)))
      .map(where)
    expect(offenders).toEqual([])
    // Shape by role: buttons and chips are pills, panels and dialogs 14px, fields 8px.
    const radius = (context: string) => strict.find((d) => d.context === context && d.prop === 'border-radius')?.value
    expect([radius('.btn'), radius('.chip, .badge'), radius('.panel'), radius('.modal'), radius('.table-wrap')]).toEqual([
      'var(--radius-pill)',
      'var(--radius-pill)',
      'var(--radius-md)',
      'var(--radius-md)',
      'var(--radius-sm)',
    ])
    expect(radius("input:not([type='checkbox'], [type='radio']), select, textarea")).toBe('var(--radius-sm)')
  })

  it('draws shadows and glow only through the tokens, with the exact values of the spec', () => {
    const darkBlock = strict.filter((d) => d.file === 'index.css' && d.context === ROLE_BLOCK)
    const value = (prop: string) => darkBlock.find((d) => d.prop === prop)?.value
    expect([value('--glow-sm'), value('--glow-md'), value('--glow-text'), value('--elev-1')]).toEqual([
      '0 0 12px rgb(32 177 250 / 0.35)',
      '0 0 28px rgb(32 177 250 / 0.45)',
      '0 0 18px rgb(32 177 250 / 0.55)',
      '0 8px 24px rgb(1 4 13 / 0.45)',
    ])
    const lightBlock = strict.filter((d) => d.file === 'index.css' && d.context === LIGHT_BLOCK)
    const lightValue = (prop: string) => lightBlock.find((d) => d.prop === prop)?.value
    // Light theme: glow drops to one soft blue shadow, and the text glow is off.
    expect([lightValue('--glow-sm'), lightValue('--glow-md'), lightValue('--glow-text')]).toEqual([
      '0 6px 20px rgb(11 99 184 / 0.14)',
      '0 6px 20px rgb(11 99 184 / 0.14)',
      'none',
    ])
    const offenders = strict
      .filter(
        (d) =>
          (d.prop === 'box-shadow' && !/^(none|var\(--glow-sm\)|var\(--glow-md\)|var\(--elev-1\))$/.test(plain(d.value))) ||
          (d.prop === 'text-shadow' && plain(d.value) !== 'var(--glow-text)') ||
          /^(filter)$/.test(d.prop) ||
          /drop-shadow\(/.test(d.value),
      )
      .map(where)
    expect(offenders).toEqual([])
  })

  it('keeps glow disciplined: text glow on the hero accent line only, the big glow on the public CTA only, none in dashboards', () => {
    expect(strict.filter((d) => d.value.includes('var(--glow-text)')).map((d) => d.context)).toEqual(['.accent-line'])
    const big = strict.filter((d) => d.value.includes('var(--glow-md)') && !d.prop.startsWith('--'))
    expect(big.filter((d) => !/^\.btn-glow\b/.test(d.context)).map(where)).toEqual([])
    const calm = strict
      .filter((d) => CALM_STYLESHEETS.includes(d.file))
      .filter((d) => /^(animation|text-shadow)/.test(d.prop) || (d.prop === 'box-shadow' && plain(d.value) !== 'none' && plain(d.value) !== 'var(--elev-1)'))
      .map(where)
    expect(calm).toEqual([])
    // Body text never glows: the base text rules carry no shadow.
    expect(strict.filter((d) => /^(body|p|li|a|h[1-6])$/.test(d.context) && /shadow/.test(d.prop)).map(where)).toEqual([])
  })

  it('blurs the backdrop in two places only: the sticky public header and the dialog overlay', () => {
    const blurs = strict.filter((d) => /^(-webkit-)?backdrop-filter$/.test(d.prop) || /blur\(/.test(d.value))
    expect(blurs.map((d) => `${d.context} ${d.prop}: ${d.value}`).toSorted()).toEqual([
      '.modal::backdrop backdrop-filter: blur(var(--blur))',
      '.site-nav backdrop-filter: blur(var(--blur))',
    ])
  })

  it('draws gradients only through the --grad-* tokens, and no background images from files', () => {
    const tokens = strict.filter((d) => /^--grad-/.test(d.prop))
    expect([...new Set(tokens.map((d) => d.prop))].toSorted()).toEqual(['--grad-fade', '--grad-grid', '--grad-hairline', '--grad-halo', '--grad-mask', '--grad-page', '--grad-panel', '--grad-scrim', '--grad-sheen'])
    expect(tokens.filter((d) => d.file !== 'index.css' || ![ROLE_BLOCK, LIGHT_BLOCK].includes(d.context)).map(where)).toEqual([])
    expect(strict.find((d) => d.context === ROLE_BLOCK && d.prop === '--grad-panel')?.value).toBe('linear-gradient(180deg, rgb(13 40 75 / 0.55), rgb(2 18 41 / 0.55))')
    const offenders = strict
      .filter((d) => !/^--grad-/.test(d.prop))
      .filter(
        (d) =>
          d.value.includes('gradient(') ||
          (/^(background-image|mask-image|-webkit-mask-image)$/.test(d.prop) && !/^(none|var\(--grad-[a-z]+\))$/.test(plain(d.value))) ||
          (/^(background|mask)$/.test(d.prop) && /url\(|var\(--grad-/.test(d.value)) ||
          (/^background/.test(d.prop) && d.value.includes('url(')),
      )
      .map(where)
    expect(offenders).toEqual([])
  })

  it('draws borders as hairlines in role colours; the 2px bar and the 1.5px glow line have named uses only', () => {
    const colour = 'var\\(--(rule|rule-soft|field-border|text|muted|accent|accent-hover|accent-fill|accent-fill-hover|accent-text|danger|ok|warn)\\)'
    const shorthand = new RegExp(`^(0|var\\(--(hairline|bar|line-glow)\\) solid ${colour})$`)
    const colourOnly = new RegExp(`^(${colour}|transparent|currentColor)$`)
    const offenders = strict
      .filter((d) => /^border(-(top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end))?(-(color|width|style))?$/.test(d.prop))
      .filter((d) => {
        if (d.prop.endsWith('-color')) return !colourOnly.test(plain(d.value))
        if (d.prop.endsWith('-width') || d.prop.endsWith('-style')) return true
        return !shorthand.test(plain(d.value))
      })
      .map(where)
    expect(offenders).toEqual([])
    expect(strict.filter((d) => /^--(hairline|bar|line-glow)$/.test(d.prop)).map((d) => d.value)).toEqual(['1px', '1.5px', '2px'])
    // The bar marks the current page (sidebar, editor tabs) and the corner tick of a holo panel. Nothing else.
    const bars = new Set(strict.filter((d) => /var\(--bar\)/.test(d.value)).map((d) => d.context))
    expect([...bars].toSorted()).toEqual([".side-item[aria-current='page']::before", ".site-tabs a[aria-current='page']", '.panel-holo::before'].toSorted())
    expect([...new Set(strict.filter((d) => /var\(--line-glow\)/.test(d.value)).map((d) => d.context))]).toEqual(['.btn-glow', '.ai-orb-spin > i'])
    // Notes are ruled above, never barred on the leading side.
    const sideBars = strict.filter((d) => /^\.(notice|error-note|staff-note|callout)/.test(d.context) && /^border-inline-start/.test(d.prop) && d.value !== '0').map(where)
    expect(sideBars).toEqual([])
    // Interactive boundaries use the field border (3:1), not the decorative rule.
    expect(strict.find((d) => d.context === '.btn' && d.prop === 'border')?.value).toBe('var(--hairline) solid var(--field-border)')
    expect(strict.find((d) => d.context === "input:not([type='checkbox'], [type='radio']), select, textarea" && d.prop === 'border')?.value).toBe('var(--hairline) solid var(--field-border)')
  })

  it('sizes controls for touch: 44px, 36px with an extended hit area, 48px table rows, 8px round markers', () => {
    const value = (prop: string) => strict.find((d) => d.prop === prop)?.value
    expect([value('--control'), value('--control-sm'), value('--row'), value('--marker'), value('--chip')]).toEqual(['2.75rem', '2.25rem', '3rem', '8px', '1.75rem'])
    expect(strict.find((d) => d.context === '.btn' && d.prop === 'min-block-size')?.value).toBe('var(--control)')
    expect(strict.find((d) => d.context === '.btn-small' && d.prop === 'min-block-size')?.value).toBe('var(--control-sm)')
    expect(strict.find((d) => d.context === '.btn-small::after' && d.prop === 'inset')?.value).toBe('calc(-1 * var(--space-50))')
    expect(strict.find((d) => d.context === '.icon-btn' && d.prop === 'inline-size')?.value).toBe('var(--control)')
    expect(strict.find((d) => d.context === '.table th, .table td' && d.prop === 'block-size')?.value).toBe('var(--row)')
    const marker = Object.fromEntries(strict.filter((d) => d.context === '.status::before').map((d) => [d.prop, d.value]))
    expect([marker['inline-size'], marker['block-size'], marker['border-radius']]).toEqual(['var(--marker)', 'var(--marker)', 'var(--radius-pill)'])
  })

  it('builds the components of the spec: solid primary, glowing outline CTA, panels, tables in a panel, round status', () => {
    const get = (context: string, prop: string) => strict.find((d) => d.file === 'components.css' && d.context === context && d.prop === prop)?.value
    expect(get('.btn-primary', 'background-color')).toBe('var(--accent-fill)')
    expect(get('.btn-primary', 'color')).toBe('var(--accent-text)')
    expect(get(".btn-primary:hover:not(:disabled, [aria-disabled='true'])", 'box-shadow')).toBe('var(--glow-sm)')
    expect(get('.btn-glow', 'border')).toBe('var(--line-glow) solid var(--accent)')
    expect(get('.btn-glow::after', 'box-shadow')).toBe('var(--glow-md)')
    expect(get('.btn-danger', 'background-color')).toBe('var(--danger)')
    expect(get('.btn-danger', 'color')).toBe('var(--danger-text)')
    expect(get('.panel', 'background-image')).toBe('var(--grad-panel)')
    expect(get('.panel', 'border')).toBe('var(--hairline) solid var(--rule)')
    expect(get('.panel-holo:hover, .panel-holo:focus-within', 'box-shadow')).toBe('var(--glow-sm)')
    expect(get('.table thead th', 'background-color')).toBe('var(--surface-2)')
    expect(get('.table th, .table td', 'border-block-end')).toBe('var(--hairline) solid var(--rule-soft)')
    expect(strict.filter((d) => /^\.table\b/.test(d.context) && /shadow|animation/.test(d.prop)).map(where)).toEqual([])
    expect(get('.status-active::before, .status-ok::before', 'background-color')).toBe('var(--ok)')
    expect(get('.status-attention::before, .status-warn::before', 'background-color')).toBe('var(--warn)')
    expect(get('.status-danger::before', 'background-color')).toBe('var(--danger)')
    expect(get('.status-ended::before, .status-muted::before', 'background-color')).toBe('var(--muted)')
    expect(get('.modal', 'box-shadow')).toBe('var(--elev-1)')
    expect(get('.modal::backdrop', 'background-color')).toBe('var(--overlay)')
    // Day ruler: ticks in the rule colour, the running part in the accent, overdue in danger.
    expect(get('.day-ruler-elapsed, .day-ruler-tick-soft', 'stroke')).toBe('var(--rule)')
    expect(get('.day-ruler-span', 'stroke')).toBe('var(--accent)')
    expect(get('.day-ruler-over', 'stroke')).toBe('var(--danger)')
    // Links: accent colour and always underlined, so a link in running text never depends on colour alone.
    const link = Object.fromEntries(strict.filter((d) => d.file === 'index.css' && d.context === 'a').map((d) => [d.prop, d.value]))
    expect([link.color, link['text-decoration-line']]).toEqual(['var(--accent)', 'underline'])
  })
})

describe('design rules: motion', () => {
  const KEYFRAMES = ['float', 'glow-breathe', 'orbit', 'pulse', 'reveal', 'settle', 'trace']

  it('has the motion tokens of the spec: three transition durations, three loop durations, two easings', () => {
    const value = (prop: string) => strict.filter((d) => d.prop === prop).map((d) => d.value)
    expect([value('--dur-1'), value('--dur-2'), value('--dur-3'), value('--dur-4'), value('--dur-loop'), value('--dur-orbit')].map((list) => list.map(milliseconds))).toEqual([[150], [300], [600], [1200], [6000], [12000]])
    expect([value('--ease-out'), value('--ease-in-out')]).toEqual([['cubic-bezier(0.2, 0, 0, 1)'], ['cubic-bezier(0.65, 0, 0.35, 1)']])
    expect([...new Set(strict.filter((d) => /^--(dur|ease)-/.test(d.prop)).map((d) => d.prop))].toSorted()).toEqual(['--dur-1', '--dur-2', '--dur-3', '--dur-4', '--dur-loop', '--dur-orbit', '--ease-in-out', '--ease-out'])
  })

  it('transitions only colour, opacity, outline, box-shadow and transform, with token durations and easings', () => {
    const allowed = new Set(['color', 'background-color', 'border-color', 'outline-color', 'text-decoration-color', 'opacity', 'box-shadow', 'transform'])
    const offenders = strict
      // The reduced-motion reset narrows the list for everything at once; checked below.
      .filter((d) => !inReducedMotion(d))
      .filter((d) => /^transition/.test(d.prop))
      .filter((d) => {
        if (d.prop !== 'transition') return true // longhands are not used: one shorthand per rule
        return !split(plain(d.value), ',').every((part) => {
          const [name, duration, easing, ...rest] = split(part, ' ')
          return allowed.has(name ?? '') && /^var\(--dur-[123]\)$/.test(duration ?? '') && /^var\(--ease-(out|in-out)\)$/.test(easing ?? '') && rest.length === 0
        })
      })
      .map(where)
    expect(offenders).toEqual([])
  })

  it('defines exactly the whitelisted keyframes, and they move only transform, opacity and the trace offset', () => {
    const keyframes = strict.filter(inKeyframes)
    const names = [...new Set(keyframes.map((d) => (d.context.split(' | ')[0] ?? '').replace('@keyframes ', '')))]
    expect(names.toSorted()).toEqual(KEYFRAMES)
    expect(keyframes.filter((d) => !/^(opacity|transform|stroke-dashoffset)$/.test(d.prop)).map(where)).toEqual([])
    expect(keyframes.filter((d) => d.prop === 'stroke-dashoffset' && !d.context.startsWith('@keyframes trace')).map(where)).toEqual([])
  })

  it('animates only with a whitelisted keyframe, token durations and easings', () => {
    // `linear` is for the constant turn of the AI core only.
    const word = /^(var\(--dur-(1|2|3|4|loop|orbit)\)|var\(--ease-(out|in-out)\)|infinite|alternate|both|forwards|linear)$/
    expect(strict.filter((d) => d.prop === 'animation' && /linear/.test(d.value)).map((d) => d.context)).toEqual(['.ai-orb-spin'])
    const offenders = strict
      .filter((d) => /^animation/.test(d.prop) && !inReducedMotion(d))
      .filter((d) => {
        if (d.prop === 'animation-delay') return !/^var\(--dur-(1|2|3|4)\)$/.test(plain(d.value))
        // Scroll-driven reveal of public sections: the one allowed timeline and range, only under `@supports` + no-preference.
        if (d.prop === 'animation-timeline') return plain(d.value) !== 'view()' || !/animation-timeline: view\(\)/.test(d.context)
        if (d.prop === 'animation-range') return plain(d.value) !== 'entry 0% entry 40%' || !/animation-timeline: view\(\)/.test(d.context)
        if (d.prop !== 'animation') return true
        const [name, ...rest] = split(plain(d.value), ' ')
        return !(KEYFRAMES.includes(name ?? '') && rest.length >= 2 && rest.every((token) => word.test(token)))
      })
      .map(where)
    expect(offenders).toEqual([])
    // The busy pulse is the only animation in the shared components; the rest live in motifs.css (public pages) and depth.css.
    const files = new Set(strict.filter((d) => /^animation/.test(d.prop) && !inReducedMotion(d)).map((d) => d.file))
    expect([...files].filter((file) => !['components.css', 'depth.css', 'motifs.css', 'public.css', 'world.css'].includes(file))).toEqual([])
    expect(strict.filter((d) => d.file === 'components.css' && d.prop === 'animation').map((d) => `${d.context}: ${d.value}`)).toEqual([
      ".btn[aria-busy='true']::before, .spinner: pulse var(--dur-3) var(--ease-in-out) infinite alternate",
    ])
  })

  it('keeps a reduced-motion reset that stops every animation and every transform transition', () => {
    const reset = strict.filter((d) => d.file === 'index.css' && d.context === '@media (prefers-reduced-motion: reduce) | *, ::before, ::after')
    expect(reset.find((d) => d.prop === 'transition-property')?.value).toBe('opacity, color, background-color, border-color, outline-color, box-shadow !important')
    expect(reset.find((d) => d.prop === 'animation-iteration-count')?.value).toBe('1 !important')
    expect(reset.find((d) => d.prop === 'animation-duration')?.value).toBe('0.01ms !important')
    expect(reset.find((d) => d.prop === 'animation-delay')?.value).toBe('0s !important')
  })

  it('never hides content waiting for script: reveal is armed under html.reveal-on only, and never under reduced motion', () => {
    // The only rule that hides revealable content is the armed one; nothing hides `[data-reveal]` itself.
    const hiding = strict.filter((d) => /reveal/.test(d.context) && !inKeyframes(d) && ((d.prop === 'opacity' && plain(d.value) !== '1') || /^(visibility|display)$/.test(d.prop)))
    expect(hiding.map((d) => `${d.context} ${d.prop}: ${d.value}`)).toEqual(["html.reveal-on [data-reveal-state='pending'] opacity: 0"])
    expect(strict.find((d) => d.context === "@media (prefers-reduced-motion: reduce) | html.reveal-on [data-reveal-state='pending']" && d.prop === 'opacity')?.value).toBe('1')
    expect(strict.filter((d) => /data-reveal/.test(d.context) && !d.context.includes('html.reveal-on')).map(where)).toEqual([])
    expect(strict.filter((d) => d.prop === 'visibility' && d.value === 'hidden' && /reveal/.test(d.context)).map(where)).toEqual([])
  })

  it('draws focus as a 2px accent outline everywhere, plus the small glow on fields and the primary button', () => {
    const focus = strict.filter((d) => d.context === ':where(a, button, input, select, textarea, summary, [tabindex]):focus-visible')
    expect(focus.map((d) => `${d.prop}: ${d.value}`)).toEqual(['outline: 2px solid var(--accent)', 'outline-offset: 2px'])
    const glow = (context: string) => strict.find((d) => d.context === context && d.prop === 'box-shadow')?.value
    expect(glow("input:not([type='checkbox'], [type='radio']):focus-visible, select:focus-visible, textarea:focus-visible")).toBe('var(--glow-sm)')
    expect(glow('.btn-primary:focus-visible')).toBe('var(--glow-sm)')
    // Nothing removes the outline except on programmatic focus targets (the main region and a page's h1 after navigation).
    const removed = strict.filter((d) => d.prop === 'outline' && /^(none|0)$/.test(plain(d.value))).map((d) => d.context)
    expect(removed.filter((context) => !/^(main|[.\w-]+ h1):focus$/.test(context))).toEqual([])
  })
})

// ---------- colours: the exact palettes, role tokens, contrast ----------

/** The role layer: dark is the default, and `.band-dark` re-applies it inside a band in the light theme. */
const ROLE_BLOCK = ":root, :root[data-theme='dark'], .band-dark"
const LIGHT_BLOCK = ":root[data-theme='light']"

function tokens(selector: string): Map<string, string> {
  return new Map(all.filter((d) => d.file === 'index.css' && d.context === selector && d.prop.startsWith('--')).map((d) => [d.prop, d.value]))
}
const base = tokens(':root')
const dark = new Map([...base, ...tokens(ROLE_BLOCK)])
const light = new Map([...dark, ...tokens(LIGHT_BLOCK)])
/** Inside `.band-dark` in the light theme: the light page's tokens, overridden by everything the band re-declares. */
const bandDark = new Map([...light, ...tokens(ROLE_BLOCK)])

function resolve(theme: Map<string, string>, name: string): string {
  let value = theme.get(name)
  for (let hops = 0; value !== undefined && hops < 8; hops += 1) {
    const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value)
    if (ref === null) return value.toLowerCase()
    value = theme.get(ref[1] ?? '')
  }
  throw new Error(`token ${name} does not resolve to a colour`)
}

function luminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/.exec(hex)
  if (match === null) throw new Error(`not a hex colour: ${hex}`)
  const channel = (index: number) => {
    const value = Number.parseInt((match[1] ?? '').slice(index, index + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x)
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05)
}

const ROLES = [
  '--bg',
  '--bg-deep',
  '--surface',
  '--surface-2',
  '--surface-3',
  '--text',
  '--muted',
  '--rule',
  '--rule-soft',
  '--field-border',
  '--accent',
  '--accent-hover',
  '--accent-fill',
  '--accent-fill-hover',
  '--accent-text',
  '--danger',
  '--danger-text',
  '--ok',
  '--warn',
]
/** Tokens of the role layer that are not single colours: translucent veils, glow, depth, gradients. */
const EFFECTS = ['--overlay', '--header-veil', '--glow-sm', '--glow-md', '--glow-text', '--elev-1', '--grad-page', '--grad-panel', '--grad-hairline', '--grad-scrim', '--grad-grid', '--grad-mask', '--grad-fade', '--grad-halo', '--grad-sheen']
const BRAND = ['--brand-tile', '--brand-edge', '--brand-ink', '--brand-dot']

describe('design rules: colour', () => {
  it('uses the exact dark palette of the spec, as the default for every visitor', () => {
    expect(Object.fromEntries(ROLES.map((name) => [name, resolve(dark, name)]))).toEqual({
      '--bg': '#010d20',
      '--bg-deep': '#01040d',
      '--surface': '#021229',
      '--surface-2': '#051c3c',
      '--surface-3': '#0d284b',
      '--text': '#ffffff',
      '--muted': '#9bc1e2',
      '--rule': '#0e3f75',
      '--rule-soft': '#0d284b',
      '--field-border': '#4d7fb4',
      '--accent': '#20b1fa',
      '--accent-hover': '#6fd0ff',
      '--accent-fill': '#0e6fc4',
      '--accent-fill-hover': '#0b63b8',
      '--accent-text': '#ffffff',
      '--danger': '#ff6b7a',
      '--danger-text': '#01040d',
      '--ok': '#3ddc97',
      '--warn': '#ffc857',
    })
    expect([dark.get('--overlay'), dark.get('--header-veil')]).toEqual(['rgb(1 4 13 / 0.72)', 'rgb(1 13 32 / 0.82)'])
    // Dark is declared on :root itself (no attribute, no media query), so it holds before any script runs.
    expect(ROLE_BLOCK.split(', ')).toEqual([':root', ":root[data-theme='dark']", '.band-dark'])
    expect(tokens(ROLE_BLOCK).size).toBeGreaterThan(0)
    expect(all.filter((d) => d.context.includes('prefers-color-scheme')).map(where)).toEqual([])
    expect([dark.get('color-scheme') ?? all.find((d) => d.context === ROLE_BLOCK && d.prop === 'color-scheme')?.value]).toEqual(['dark'])
  })

  it('uses the exact light palette of the spec', () => {
    expect(Object.fromEntries(ROLES.map((name) => [name, resolve(light, name)]))).toEqual({
      '--bg': '#f4f8fc',
      '--bg-deep': '#e6eef7',
      '--surface': '#ffffff',
      '--surface-2': '#e6eef7',
      '--surface-3': '#d6e4f2',
      '--text': '#021229',
      '--muted': '#3d5878',
      '--rule': '#c3d5e8',
      '--rule-soft': '#dce7f2',
      '--field-border': '#5b7a9e',
      '--accent': '#0b63b8',
      '--accent-hover': '#084e94',
      '--accent-fill': '#0b63b8',
      '--accent-fill-hover': '#084e94',
      '--accent-text': '#ffffff',
      '--danger': '#b3122e',
      '--danger-text': '#ffffff',
      '--ok': '#0b7a4b',
      '--warn': '#8a5a00',
    })
    expect([light.get('--overlay'), light.get('--header-veil')]).toEqual(['rgb(2 18 41 / 0.5)', 'rgb(244 248 252 / 0.86)'])
    // The light block redefines every colour role: nothing of the dark theme leaks into the light page.
    const lightOwn = tokens(LIGHT_BLOCK)
    expect(ROLES.filter((name) => !lightOwn.has(name))).toEqual([])
  })

  it('re-applies the whole dark role layer inside .band-dark, in either theme', () => {
    expect(Object.fromEntries(ROLES.map((name) => [name, resolve(bandDark, name)]))).toEqual(Object.fromEntries(ROLES.map((name) => [name, resolve(dark, name)])))
    expect(EFFECTS.filter((name) => bandDark.get(name) !== dark.get(name))).toEqual([])
    const band = Object.fromEntries(all.filter((d) => d.file === 'index.css' && d.context === '.band-dark').map((d) => [d.prop, d.value]))
    expect(band).toEqual({ color: 'var(--text)', 'background-color': 'var(--bg)' })
  })

  it('has one accent hue and exactly the roles of the spec', () => {
    const declared = [...tokens(ROLE_BLOCK).keys()]
    expect(declared.toSorted()).toEqual([...ROLES, ...EFFECTS].toSorted())
    expect([...tokens(LIGHT_BLOCK).keys()].filter((name) => !declared.includes(name))).toEqual([])
    expect([...base.keys()].filter((name) => /^--brand-/.test(name))).toEqual(BRAND)
  })

  it('keeps raw colours in the token layers of index.css only', () => {
    const raw = /#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|hsla|oklab|oklch|lab|lch|color-mix|color)\(/i
    const offenders = strict
      .filter((d) => raw.test(d.value))
      .filter((d) => !(d.file === 'index.css' && (/^--core-/.test(d.prop) || (EFFECTS.includes(d.prop) && [ROLE_BLOCK, LIGHT_BLOCK].includes(d.context)))))
      .map(where)
    expect(offenders).toEqual([])
    const core = strict.filter((d) => /^--core-/.test(d.prop))
    expect(core.filter((d) => d.file !== 'index.css' || d.context !== ':root' || !/^#[0-9a-f]{6}$/.test(d.value)).map(where)).toEqual([])
    // Every core colour is one of the spec's values, and each is used by a role or by the brand mark.
    const specValues = new Set([...ROLES.map((name) => resolve(dark, name)), ...ROLES.map((name) => resolve(light, name)), ...BRAND.map((name) => resolve(dark, name))])
    expect(core.filter((d) => !specValues.has(d.value)).map(where)).toEqual([])
    // The effects use the palette's own colours (as rgb triplets), never a new hue.
    const triplet = (hex: string) => [0, 2, 4].map((index) => Number.parseInt(hex.slice(1 + index, 3 + index), 16)).join(' ')
    const paletteTriplets = new Set([...core.map((d) => triplet(d.value)), '0 0 0'])
    const foreign = strict
      .filter((d) => EFFECTS.includes(d.prop))
      .flatMap((d) => [...d.value.matchAll(/rgb\((\d+ \d+ \d+)(?: \/ [\d.]+)?\)/g)].map((match) => ({ d, rgb: match[1] ?? '' })))
      .filter(({ rgb }) => !paletteTriplets.has(rgb))
      .map(({ d, rgb }) => `${d.prop}: rgb(${rgb})`)
    expect(foreign).toEqual([])
  })

  it('lets components use role tokens, never the core layer', () => {
    const roleLayer = [ROLE_BLOCK, LIGHT_BLOCK]
    const offenders = strict
      .filter((d) => d.value.includes('var(--core-'))
      .filter((d) => !(d.file === 'index.css' && ((roleLayer.includes(d.context) && ROLES.includes(d.prop)) || (d.context === ':root' && BRAND.includes(d.prop)))))
      .map(where)
    expect(offenders).toEqual([])
    // The brand tokens colour the mark only.
    expect(strict.filter((d) => /var\(--brand-/.test(d.value) && !/^\.brand-(tile|stroke|dot)$/.test(d.context)).map(where)).toEqual([])
  })

  it('never uses a named colour', () => {
    const named = /(^|[\s,(])(white|black|red|blue|green|gray|grey|silver|navy|orange|yellow|purple|pink|cyan|aqua|teal)(?=[\s,)]|$)/i
    const offenders = strict
      .filter((d) => /^(color|background|background-color|fill|stroke|outline|outline-color|accent-color|caret-color|scrollbar-color|box-shadow|text-shadow)$/.test(d.prop) || /^border/.test(d.prop))
      .filter((d) => named.test(d.value))
      .map(where)
    expect(offenders).toEqual([])
  })

  // [foreground, background, minimum ratio]. 4.5 for text (WCAG 1.4.3), 3 for UI boundaries, markers
  // and focus (1.4.11). Every text/background and boundary pair the foundation stylesheets produce.
  const SURFACES = ['--bg', '--bg-deep', '--surface', '--surface-2', '--surface-3']
  const pairs: Array<[string, string, number]> = [
    // Text of every role on every surface (page, footer, panels, raised, selected).
    ...['--text', '--muted', '--accent', '--accent-hover', '--danger'].flatMap((fg) => SURFACES.map((bg): [string, string, number] => [fg, bg, 4.5])),
    ['--accent-text', '--accent-fill', 4.5], // primary button, selection, skip link
    ['--accent-text', '--accent-fill-hover', 4.5],
    ['--danger-text', '--danger', 4.5], // danger button
    ['--danger', '--bg', 4.5], // danger button on hover (outline)
    // UI boundaries and markers.
    ...['--field-border', '--accent', '--ok', '--warn', '--danger', '--muted'].flatMap((fg) => SURFACES.filter((bg) => bg !== '--bg-deep').map((bg): [string, string, number] => [fg, bg, 3])),
    ['--accent-fill', '--bg', 3], // the solid button against the page
    ['--accent-fill', '--surface', 3],
    ['--accent-fill', '--surface-2', 3],
    ['--text', '--accent-fill', 3], // checkbox tick
  ]
  for (const [name, theme] of [
    ['dark', dark],
    ['light', light],
    ['band-dark', bandDark],
  ] as const) {
    it(`meets WCAG AA contrast in the ${name} theme`, () => {
      const offenders = pairs
        .map(([fg, bg, min]) => ({ fg, bg, min, ratio: contrast(resolve(theme, fg), resolve(theme, bg)) }))
        .filter((pair) => pair.ratio < pair.min)
        .map((pair) => `${pair.fg} on ${pair.bg}: ${pair.ratio.toFixed(2)} < ${pair.min}`)
      expect(offenders).toEqual([])
    })
  }

  it('keeps the brand mark readable on its own tile in both themes', () => {
    expect(contrast(resolve(dark, '--brand-ink'), resolve(dark, '--brand-tile'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(resolve(dark, '--brand-dot'), resolve(dark, '--brand-tile'))).toBeGreaterThanOrEqual(3)
    // The mark's colours do not change with the theme.
    expect(BRAND.filter((name) => tokens(LIGHT_BLOCK).has(name) || tokens(ROLE_BLOCK).has(name))).toEqual([])
    const favicon = readFileSync(path.join(frontendDir, 'public', 'favicon.svg'), 'utf8')
    for (const name of BRAND) expect(favicon).toContain(`"${resolve(dark, name)}"`)
  })

  it('keeps the browser theme-color in step with the page background, dark first', () => {
    expect(THEME_COLOR).toEqual({ dark: resolve(dark, '--bg'), light: resolve(light, '--bg') })
    for (const file of ['index.html', 'app.html']) {
      const html = readFileSync(path.join(frontendDir, file), 'utf8')
      expect(html).toContain(`<meta name="theme-color" content="${resolve(dark, '--bg')}" />`)
      expect(html).not.toContain('prefers-color-scheme')
    }
    expect(readFileSync(path.join(frontendDir, 'public', 'theme-init.js'), 'utf8')).toContain(`'${resolve(light, '--bg')}'`)
  })
})

describe('design rules: icons', () => {
  const icons = readFileSync(path.join(srcDir, 'components', 'icons.tsx'), 'utf8')

  it('ships one icon set: Lucide by named import, stroke 1.5, currentColor, aria-hidden', () => {
    const imports = [...icons.matchAll(/^import\s+(?:type\s+)?(.+?)\s+from\s+'([^']+)'/gms)].map((match) => ({ what: match[1] ?? '', from: match[2] ?? '' }))
    expect([...new Set(imports.map((entry) => entry.from))]).toEqual(['lucide-react'])
    // Named imports only (no namespace or default import), so the bundle keeps only what is used.
    expect(imports.filter((entry) => !entry.what.trim().startsWith('{'))).toEqual([])
    expect(icons).not.toMatch(/<svg|<path|dynamicIconImports|DynamicIcon/)
    expect(icons).toContain('aria-hidden="true"')
    expect(icons).toMatch(/size >= 40 \? 1\.25 : 1\.5/)
    expect(icons).not.toMatch(/\bcolor=|stroke="/)
    // No other file imports the library directly: one door, one style.
    const direct = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => /\.tsx?$/.test(file) && file !== 'components/icons.tsx' && !file.endsWith('design-rules.test.ts'))
      .filter((file) => readFileSync(path.join(srcDir, file), 'utf8').includes("'lucide-react"))
    expect(direct).toEqual([])
  })

  it('pins the icon library and keeps its licence text with the brand files', () => {
    const pkg = JSON.parse(readFileSync(path.join(frontendDir, 'package.json'), 'utf8')) as { dependencies: Record<string, string> }
    expect(pkg.dependencies['lucide-react']).toMatch(/^\d+\.\d+\.\d+$/)
    const licence = readFileSync(path.resolve(frontendDir, '..', 'docs', 'brand', 'lucide-LICENSE.txt'), 'utf8')
    expect(licence).toContain('ISC License')
    expect(licence).toContain('Lucide')
  })

  it('exports the icons the screens need, and keeps the earlier names working', () => {
    const exported = new Set([...icons.matchAll(/^export const (\w+) =/gm)].map((match) => match[1]))
    const needed = [
      ...['Cloud', 'Code', 'Workflow', 'ShieldCheck', 'Truck', 'Package', 'Building', 'Users', 'Calendar', 'Receipt', 'CreditCard', 'BarChart', 'Settings', 'Search', 'Globe', 'Cpu'],
      ...['BrainCircuit', 'Sparkles', 'Rocket', 'Eye', 'Layers', 'Forward', 'Back', 'ChevronForward', 'ChevronBack', 'ChevronDown', 'ChevronUp', 'Check', 'X', 'Menu', 'Sun', 'Moon', 'LogOut'],
      ...['Home', 'FileText', 'History', 'LifeBuoy', 'Mail', 'Phone', 'Clock', 'Lock', 'Key', 'Plus', 'Download', 'ExternalLink', 'AlertTriangle', 'Info'],
    ].map((name) => `Icon${name}`)
    const earlier = ['Menu', 'Close', 'Chevron', 'ChevronBack', 'Sun', 'Moon', 'Box', 'Layers', 'Repeat', 'Building', 'Shield', 'Image', 'Play', 'Users', 'User', 'Logout', 'Gauge', 'Check', 'Minus', 'Forward', 'Clock', 'Globe', 'CardOff', 'Search', 'Inbox'].map((name) => `${name}Icon`)
    expect([...needed, ...earlier].filter((name) => !exported.has(name))).toEqual([])
    // Direction-aware icons carry the class that mirrors them in RTL.
    expect(strict.find((d) => d.context === "[dir='rtl'] .icon-dir" && d.prop === 'transform')?.value).toBe('scaleX(-1)')
  })
})

describe('custom properties', () => {
  // A `var(--name)` that no stylesheet defines is silently invalid: the declaration is dropped and the
  // element falls back to something unplanned.
  it('every var() used is defined somewhere', () => {
    const css = cssFiles()
      .map((file) => readFileSync(path.join(srcDir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''))
      .join('\n')
    const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]))
    const used = new Set([...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]))
    expect([...used].filter((name) => !defined.has(name)).toSorted()).toEqual([])
  })

  it('the app markup uses no inline style and no raw colour attribute (CSP, ADR-0014)', () => {
    const files = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx'))
    const offenders = files.filter((file) => /\sstyle=|(fill|stroke)="(#|var\(|rgb)/.test(readFileSync(path.join(srcDir, file), 'utf8')))
    expect(offenders).toEqual([])
  })
})
