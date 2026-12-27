# AXOR design direction: AI Navy (round 7, 2026-12-06)

Owner request (Mustafa, 2026-12-06 14:45 EET), with a reference banner (kept outside the repo, described in
ADR-0057): take the site's UI, colours and imagery from that image; animation; the interface enters the
artificial-intelligence field ("هنخليه قمة الذكاء الاصطناعي": shapes, icons, all of it); colours lean to navy /
dark blue. This **supersedes** the Swiss direction (`swiss-direction.md`, ADR-0046). The earlier goal "must not
look AI-made" is replaced by his explicit choice of an AI-themed look. Decision record: ADR-0057.

This file is the single source of truth for every screen. If a screen needs something that is not here, extend
this file first, then build. `src/lib/design-rules.test.ts` enforces the measurable parts.

## 1. What the reference is, and what we take from it

A dark navy tech banner: a white-and-black humanoid robot touching cyan holographic panels in a glass office at
night; white headline with a cyan second line; four thin outlined icons in a row divided by hairlines; a pill
button with a cyan outline and glow; circuit traces in a corner.

We take: the dark navy surface as the **primary theme**; electric cyan as the one accent and the glow colour;
white and ice-blue text; thin outlined icons; glowing outline pill buttons; holographic/glass panels with
hairline cyan borders; circuit-trace and grid/network motifs; subtle navy gradients; photoreal AI imagery.

We do **not** take: its wordmark (we have no file; the «القمة» mark stays, recoloured, and is easy to swap); its
English copy as claims. See section 8.

## 2. Tokens (exact)

Colours measured from the reference: `#01040D #010D20 #021229 #051C3C #0D284B #0E3F75 #4D7FB4 #9BC1E2`, glow
cyan `#20B1FA`. Raw values live only in the `--core-*` layer of `index.css`; components use role tokens.

### Dark (primary; the default for every visitor)
| Role | Value | Notes |
|---|---|---|
| `--bg` | `#010D20` | page |
| `--bg-deep` | `#01040D` | footer, hero vignette, overlay base |
| `--surface` | `#021229` | panels, cards, fields, tables |
| `--surface-2` | `#051C3C` | raised / hover / table head |
| `--surface-3` | `#0D284B` | selected / active nav |
| `--text` | `#FFFFFF` | 19.4:1 on bg |
| `--muted` | `#9BC1E2` | ice blue, 7.8:1 or better on every surface |
| `--rule` | `#0E3F75` | decorative hairlines and panel borders (not a UI boundary) |
| `--rule-soft` | `#0D284B` | row dividers |
| `--field-border` | `#4D7FB4` | >= 3:1 on bg, surface, surface-2 |
| `--accent` | `#20B1FA` | links, icons, focus, glow; 6.1:1 or better on every surface |
| `--accent-hover` | `#6FD0FF` | |
| `--accent-fill` | `#0E6FC4` | solid buttons (white text 5.1:1) |
| `--accent-fill-hover` | `#0B63B8` | |
| `--accent-text` | `#FFFFFF` | text on `--accent-fill` |
| `--danger` | `#FF6B7A` | errors, destructive, overdue |
| `--ok` | `#3DDC97` | status marker only |
| `--warn` | `#FFC857` | status marker only |
| `--overlay` | `rgb(1 4 13 / 0.72)` | |

### Light (secondary; designed on its own, not an inversion)
Ice-tinted paper with navy ink. The hero band, the page-header bands and the footer **stay dark navy in both
themes** (class `band-dark` re-applies the dark role tokens inside it), so the imagery and glow keep working.
| Role | Value |
|---|---|
| `--bg` | `#F4F8FC` |
| `--bg-deep` | `#E6EEF7` |
| `--surface` | `#FFFFFF` |
| `--surface-2` | `#E6EEF7` |
| `--surface-3` | `#D6E4F2` |
| `--text` | `#021229` |
| `--muted` | `#3D5878` |
| `--rule` | `#C3D5E8` |
| `--rule-soft` | `#DCE7F2` |
| `--field-border` | `#5B7A9E` |
| `--accent` | `#0B63B8` |
| `--accent-hover` | `#084E94` |
| `--accent-fill` | `#0B63B8` |
| `--accent-fill-hover` | `#084E94` |
| `--accent-text` | `#FFFFFF` |
| `--danger` | `#B3122E` |
| `--ok` | `#0B7A4B` |
| `--warn` | `#8A5A00` |
| `--overlay` | `rgb(2 18 41 / 0.5)` |

Every text/background pair must pass WCAG 2.2 AA (4.5:1 text, 3:1 UI boundaries) in both themes and inside
`band-dark`; the contrast test enforces it. If a listed value fails on a real pair, adjust the value minimally,
record it here, and keep the test.

### Theme choice
Dark is the default for everyone, whatever the OS setting; the toggle switches to light and the choice is
remembered. `theme-init.js` and the prerendered HTML start as dark. `theme-color`: `#010D20` (dark), `#F4F8FC`
(light).

### Shape
- `--radius-sm: 8px` (fields, small controls, table wrappers), `--radius-md: 14px` (panels, cards, dialogs),
  `--radius-pill: 999px` (buttons, chips, toggles). No other radius.

### Depth, glow, gradients (tokens only; no raw shadow or gradient in a component)
- `--glow-sm: 0 0 12px rgb(32 177 250 / 0.35)`; `--glow-md: 0 0 28px rgb(32 177 250 / 0.45)`;
  `--glow-text: 0 0 18px rgb(32 177 250 / 0.55)` (hero accent line only).
- `--elev-1: 0 8px 24px rgb(1 4 13 / 0.45)` (dialogs, menus). Light theme: glow tokens drop to a soft blue
  shadow `0 6px 20px rgb(11 99 184 / 0.14)`; `--glow-text` is `none`.
- `--grad-page`: a faint radial cyan wash at the top of the page over `--bg`.
  `--grad-panel`: `linear-gradient(180deg, rgb(13 40 75 / 0.55), rgb(2 18 41 / 0.55))` (light: white to
  `#F4F8FC`). `--grad-hairline`: a horizontal cyan line fading to transparent at both ends (section dividers).
  `--grad-scrim`: navy scrim over hero imagery so text keeps AA.
- `backdrop-filter: blur()` only on the sticky public header and dialogs' overlays.
- **Glow discipline:** glow is for the primary action, focus, the hero accent line and holo-panel hover on public
  pages. In dashboards glow appears only on focus and the primary button. Never glow body text.

### Motion
- Durations `--dur-1: 150ms`, `--dur-2: 300ms`, `--dur-3: 600ms`; easings `--ease-out`, `--ease-in-out`.
- Transitions may change: colour, background-color, border-color, opacity, outline, box-shadow, transform.
- Keyframes (whitelist; extend here first): `pulse` (busy), `float` (holo panels, hero only), `trace` (circuit
  line draw), `glow-breathe` (primary CTA on public pages), `reveal` (scroll reveal).
- `prefers-reduced-motion: reduce` turns off every animation and transform transition; the hero canvas draws one
  still frame; counters show the final number; reveal content is simply visible.
- Content is never hidden waiting for JavaScript: prerendered HTML is fully visible; reveal is armed only after
  the script sets `html.reveal-on`, and only for sections below the first viewport. Animations use transform
  and opacity only (no layout shift).

### Typography
- IBM Plex Sans Arabic stays (it carries Arabic and Latin, is self-hosted, and its technical drawing fits the
  theme); IBM Plex Sans Condensed for data numerals. Weights 400/500/600 plus **700 for display headings**.
- Latin digits everywhere; dates and money through `lib/format.ts`; null rules of ADR-0037/0038 hold.
- Centring is allowed where the composition is symmetric (service icon row, closing CTA, auth panel, empty
  states). Tables, forms and long text stay start-aligned.
- Arabic is never letter-spaced. Letter-spacing/uppercase is allowed only on the Latin class `.latin-caps`
  (the tagline line), never on Arabic.
- The hero heading may colour its second line with `--accent` and `--glow-text` (as the reference does).

### Icons
- One set: **Lucide** (ISC licence), outline, 24px grid, stroke 1.5 (1.25 at 40px+), `currentColor`, shipped
  with the app (no CDN, no icon font). Sizes 16 / 20 / 24 / 40. Licence text in `docs/brand/`.
- No emoji, no unicode glyphs as icons, no second icon style. Icons are `aria-hidden` beside their label.

## 3. Components
- **Buttons** (pill): `btn-primary` = solid `--accent-fill`, white text, `--glow-sm` on hover/focus;
  `btn-glow` (public hero/closing CTA) = transparent navy fill, 1.5px `--accent` border, white text, `--glow-md`,
  a trailing chevron; `btn-secondary` = 1px `--field-border` outline; `btn-danger` = solid danger. Heights 44/36.
- **Holo panel** (`.panel`, `.panel-holo`): `--grad-panel` fill, 1px `--rule` border, `--radius-md`; the holo
  variant adds a cyan corner tick and brightens its border with `--glow-sm` on hover (public only).
- **Fields:** `--surface` fill, 1px `--field-border`, `--radius-sm`; focus = 2px `--accent` outline + `--glow-sm`.
- **Tables:** inside a panel; head row `--surface-2`; rows divided by `--rule-soft`; 48px rows; no glow, no motion.
- **Status:** 8px round marker in `--ok` / `--warn` / `--danger` / `--muted` plus the word (never colour alone).
- **Day ruler** (kept, ADR-0047/0054): ticks `--rule`, elapsed part `--accent`, overdue `--danger`.
- **Chips / badges:** pill, 1px border, no fill tint beyond `--surface-2`.
- **Dialogs:** panel on `--overlay`, `--elev-1`, primary action first.
- **Motifs:** `GridBackdrop` (CSS line grid masked to fade), `CircuitTrace` (inline SVG, geometry attributes
  only, draws once), `NetworkCanvas` (hero only; see 5).

## 4. Screens
- **Public site:** full treatment. Home order: hero band (dimmed backdrop image + the 3D guide robot via
  `RobotStage` + headline + CTA + real facts as holo chips; the 2D network canvas is no longer in the hero) → the two systems (real catalog: STARK and CAPRINA, holo panels with icons) → "ليه AXOR" as an
  icon row (real statements) → how to start (three steps joined by a trace) → image split sections (generated
  imagery beside real text) → FAQ (if 4 or more) → closing CTA with real plan prices → footer (deep navy,
  circuit trace, tagline slot off by default). **There is no services section at all** (owner, 2026-12-07; see
  section 8). The home page and the "Explore Our World" worlds lead to the two systems; the AI / innovation /
  vision worlds are outlook and company message, not products for sale. Inner pages open with a short dark band.
- **Auth:** dark split: form panel on one side, image with scrim on the other (image hidden under 960px).
- **Dashboards (company and platform):** palette, type, radius, icons (including the sidebar) and components,
  but calm: no canvas, no float, no reveal, no trace animation, no imagery behind tables or forms; glow only on
  focus and the primary button. Density and all round-5 functions unchanged.

## 5. Hero animation and performance budget
- `NetworkCanvas`: 2D canvas, drifting nodes joined by fading lines, slight pointer parallax; DPR capped at 2;
  capped frame rate; pauses when off-screen or the tab is hidden; loaded with a dynamic import after first paint
  (never in the critical bundle); sized by CSS so it causes no layout shift; `aria-hidden`.
- WebGL is used in exactly one place: the «عالم AXOR» pages and the reusable `RobotStage` (owner request 2026-12-07 13:46, ADR-0058). Library: `three` 0.187.0 only, lazy-loaded, CSP unchanged. Everywhere else (dashboards, plans, product pages, auth): Canvas and SVG/CSS only, no WebGL.
- Budget against round 6 (lab, same method): home CLS stays <= 0.01; LCP and public JS (gzip) are measured before
  and after and reported; the hero image is responsive (WebP + JPG, three widths), has explicit dimensions and
  is the only eagerly loaded image; everything else is lazy.

## 6. Imagery
Eight generated images (no baked text, logos or brand names), same world as the reference, under
`frontend/public/images/ai/` in WebP + JPG at two or three widths, with Arabic alt text that describes what is
drawn and never implies it is AXOR's own facility or product. Contact sheet for the owner:
`files/proposed-images/ai-contact-sheet.jpg`. Images are illustration; they are listed in the report for his
approval and are swappable (`docs/brand/README.md`).

## 7. What stays from earlier rounds
Arabic RTL first with logical properties; strict CSP, no inline styles or scripts (ADR-0014); locally hosted
fonts; light + dark; `prefers-reduced-motion`; WCAG 2.2 AA; Latin digits; null rules; the day ruler; every
round-5 dashboard function; every round-6 SEO behaviour (paths, prerender, meta, sitemap, indexing off by default).

## 8. Content honesty (where this direction is risky)
- The product has **no AI features**. The AI theme is visual. No copy says or implies "powered by AI", and no
  AI capability, number, client or testimonial is invented.
- **AXOR's offer is two systems shown on AXOR: the catalog's STARK and CAPRINA. It is not a list of services**
  (owner's correction, 2026-12-07 13:09 EET). The reference's four services (cloud solutions, custom software,
  business automation, advanced security) are **not** taken: there is no services section anywhere, not even as
  a draft that is switched off. The home page and the "Explore Our World" worlds lead to the two systems; the
  AI / innovation / vision worlds are outlook and company message, not products for sale. Generic cloud / code /
  shield icons may stay in the icon set as plain icons.
- The reference's taglines ("Smart Solutions • Brighter Future", "Innovate . Automate . Grow") are not copied
  as claims. The tagline slot stays editable site content, a draft, **switched off by default**.
- **Arabic only** (owner, 2026-12-07): no English version, no language switch, and no second-language
  preparation. Latin appears only in names (AXOR, STARK, CAPRINA), digits and the optional `.latin-caps` tagline.
- Still avoided: fake data, filler kicker labels, glyph icons, inconsistent generated art, unreadable glow text.

## 9. As built: additions and deviations (foundation, 2026-12-07)
Recorded here so the spec and the code agree. Every value below is enforced by
`frontend/src/lib/design-rules.test.ts`.

**Colour roles**
- `--danger-text` (new role): the text on a solid danger button. Dark `#01040D`, light `#FFFFFF`. Reason: white
  on the dark theme's `--danger` `#FF6B7A` measures 2.75:1 and fails AA; navy on it passes. No spec colour was
  changed; the role just stops the button borrowing `--accent-text`.
- `--header-veil` (new token): the translucent page colour under the sticky public header's blur. Dark
  `rgb(1 13 32 / 0.82)`, light `rgb(244 248 252 / 0.86)`.
- Brand tokens `--brand-tile` `#051C3C`, `--brand-edge` `#0E3F75`, `--brand-ink` `#FFFFFF`, `--brand-dot`
  `#20B1FA`: the mark's own colours, the same in both themes, used by the mark only.
- Dark `--rule` (`#0E3F75`) is decorative: it measures 1.84:1 on the page, so it is never the only boundary of
  an interactive control. Buttons, fields, chips and the day ruler's base line use `--field-border` (3:1+).
- The dark role block is declared on `:root, :root[data-theme='dark'], .band-dark`, so `.band-dark` re-applies
  every role, glow and gradient inside it and sets its own `color` and `background-color`.

**Effects**
- `--grad-grid` (the line grid of `GridBackdrop`) and `--grad-mask` (its fade) are added to the `--grad-*` set.
- `--grad-halo` (round-7 critic pass): a soft elliptical accent light, `rgb(32 177 250 / 0.12)` fading to
  transparent (light: `rgb(11 99 184 / 0.08)`). Used only behind section headings on public pages
  (`.web-section-head`) and behind the shared closing band; never in the calm stylesheets.
- `--grad-fade` (round-7 second pass): a centred elliptical mask, opaque to 25% and fully transparent at
  the edge. Used only as the `mask-image` of the account screens' side artwork (`.auth-scene-img`), so the
  drawing melts into the navy on every side instead of ending on the edge of a rectangle.
- Light `--elev-1` is `0 8px 24px rgb(2 18 41 / 0.18)`. Light `--glow-sm` and `--glow-md` are the one soft blue
  shadow of the spec; light `--glow-text` is `none`.
- `--line-glow: 1.5px` (the glowing outline button's border; nothing else uses it), `--blur: 12px`,
  `--grid-cell: 3rem`, `--chip: 1.75rem` (chip height).

**Motion**
- `--dur-4: 1200ms` (the circuit trace draws once over it; also the delay step) and `--dur-loop: 6s` (the
  `float` and `glow-breathe` loops). Transitions still use `--dur-1/2/3` only.
- `pulse` lives in `components.css` (busy state); `float`, `trace`, `glow-breathe`, `reveal` live in
  `motifs.css`. Dashboard and application stylesheets carry no animation at all.
- Reveal is armed by script: `html.reveal-on` plus `data-reveal-state="pending"` on elements that start below
  the first viewport. The state is a separate attribute from `data-reveal`, so prerendered HTML and hydration
  agree. Under reduced motion nothing is ever hidden.

**Components**
- Day ruler: the base line and the major ticks use `--field-border` so the scale stays legible on navy; the
  elapsed part and the soft ticks use `--rule`; the running span is `--accent`; overdue is `--danger`.
- Links are accent-coloured **and always underlined** (stricter than "underline on hover"), so a link in running
  text never depends on colour alone.
- The corner tick of `.panel-holo` is drawn with the 2px `--bar` width, the third and last use of the bar
  (with the sidebar's current page and the editor's current tab).
- `.btn` without a modifier is the secondary outline button; `.btn-secondary` is the same thing by name.
- Type: weight 700 is used by `display-1/2` and `heading-1/2/3` only.

## 10. Critic pass (2026-12-07): what changed against sections 2-9

- **Theme (behaviour change).** Public pages and the world are dark only; the light theme applies to the app (`/app`) and the style guide. The theme toggle is no longer in the public header. Section 2 "Theme choice" still describes the stored choice; it is simply not applied on public paths (`public/theme-init.js`, ADR-0057 addendum).
- **Hub.** From 1024px the stage fills the viewport under the two bars, the globe is centred, the five world cards stand around it (two per side, one below) with hairline connectors in `--rule`. No tilt: the flat-transform rule stays.
- **One guide voice.** `.world-bubble` is the only speech surface (accent hairline, `--surface-2`, `--elev-1`) with a hairline-and-dot tail in `--accent`. Hub: welcome and tour steps share one place. Other worlds: a sticky band at the end of `main` with a small live robot beside the bubble.
- **Robot.** Rebuilt model (V torso, dark joints, oval face with round emissive eyes, raised open forearm at rest), antialiasing on in every tier, two cyan rim lights, an additive glow disc under the robot and under the globe pedestal instead of hard rings. Hero stage is larger and carries three decorative `aria-hidden` holo panels with outline icons and no text.
- **Home shell.** The data-free prerender carries the real `h1`, lead and actions with the default text.
- No token or keyframe was added in this group.

## 11. Second critic pass, hub and robot (2026-12-08): what changed against section 10

- **Robot.** Rebuilt as a standing character (legs and boots, feet on the floor): white armour over a dark under-suit, glass visor with two glowing smile arcs (`EyeL`/`EyeR`, they close on a blink), ear discs with glow rings, panel seams, and the AXOR wordmark on the chest as geometry (the A is the apex mark with its accent dot). Hands have a palm, thumb, a separate index and three fingers that curl, so pointing is a real pointing hand. New clip `raise` (points up and holds) beside `point`; new optional node `Breath` that the runtime moves so a held pose still breathes. No textures; GLB about 0.9 MB (limit stays 3 MB).
- **Hub scene.** A wide round floor with the globe's two-step pedestal on it; the globe is 1.2x, hovers on a light beam, turns at 14 deg/s and carries two thin orbits with moving points; the robot is 2.5 units tall and stands on the floor beside the globe with a contact shadow, a soft glow and one hairline ring under its feet. Camera distance is derived from the free width between the two card columns.
- **Hub cards.** Three and three: the column beside the robot holds the guide bubble and two worlds, the other column three worlds. No card on the pedestal and no connector stubs. Cards inside the stage are glass (transparent `background-color` under `--grad-panel`). Still no tilt: the flat-transform rule stays.
- **Hub ending.** One block (`.world-arrive`): STARK with its state, price line and one primary action, then a slim CAPRINA line with the "قريباً" chip and nothing else about it. The separate "next world" bar is not drawn on the hub.
- **Guide band.** The robot is shown from the waist up (`framing="bust"`), larger, and raises its arm at the section the step is about; robot and bubble are centred together within the content column. Phone landscape still drops the robot.
- **Business doors.** The open door (STARK) is wider, has the accent border, `--glow-sm` and a filled action; the coming-soon door is narrower, dimmed and quiet.
- **Frame-rate guard.** Three steps instead of two: simpler lighting, then lower resolution, then a still.
- No token or keyframe was added in this group.

## 12. 3D on every page (2026-12-26): what changed against sections 5, 10 and 11

Owner request 2026-12-26, recorded in ADR-0067.

- **Scenes.** Every public page has one main piece with a meaning (shield, answers, envelope, gate, module cube, broken ring), placed in the header band beside the title, never under body text on wide screens. Section 5's "WebGL in exactly one place" no longer holds; its budget does: lazy load after content, one shared frame loop, frame-rate guard, still image with reduced motion, nothing without WebGL.
- **Control panels.** One piece beside the page header. Tables, sections and empty states are opaque. Scene opacity: 0.55 dark, 0.35 light, 0.3 on phones. Public pages on phones: 0.45.
- **Depth.** `depth.css` is the only file with perspective and rotation (plus the `reveal` keyframe). Tokens: `--persp`, `--persp-near`, `--rise`, `--grad-sheen`, `--dur-orbit`. Cards lean up to 7 degrees towards a mouse, never on touch. Tables, forms, dialogs and long text never tilt.
- **Motion.** `reveal` rises from depth on public pages. `settle` (300 ms, no delay) opens dashboard sections, dialogs and the account card. Buttons press to 0.97. The AI core turns once every 12 s.
- **AI core.** CSS only; it no longer uses a WebGL context.
