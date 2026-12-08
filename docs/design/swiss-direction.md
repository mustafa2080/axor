# AXOR design direction: Swiss (round 5, 2026-12-01)

Owner request (Mustafa, 2026-12-01): redesign the whole site so it does not read as AI-made or
templated; no repeated/generic design; professional; study similar sites and do something
different while respecting design rules. He approved the **Swiss** anchor of the
`Ilm-Alan/frontend-design` skill (read as guidance only; nothing from it is installed).
Research note: `docs/design/research-similar-sites.md`. Decision record: ADR-0046.

This file is the single source of truth for every screen. If a screen needs something that is
not here, extend this file first, then build.

## 1. Problem, anchor, differentiator

- **Problem (one sentence):** a company owner or a platform operator has to see, in seconds,
  which systems the company runs, on which plan, and how many days are left, with no marketing
  noise in the way.
- **Anchor:** Swiss / International Typographic Style. Why this and not the safe pairing: every
  logistics SaaS reaches for dark-blue gradients, rounded cards and a fake dashboard mock. AXOR's
  real material is timetables: trial lengths, period ends, renewal dates, seat counts. A printed
  timetable is exactly what Swiss design was made for.
- **Differentiator, "مسطرة الأيام" (the day ruler):** everything in AXOR that has a duration
  (trial, subscription period, renewal) is drawn on a hairline day ruler with tick marks and
  large condensed numerals, from the public plans page to the admin renewals screen. One sentence,
  visible in the render, built only from real dates.
- **No hybrid.** No Brutalist offsets, no Industrial mono, no gradients, no glass, no grain.

## 2. Tokens (exact)

### Light (the anchor's own surface)
| Role | Value |
|---|---|
| `--bg`, `--surface` | `#FFFFFF` |
| `--surface-2` (only alternate surface: table hover, skeletons, code) | `#F7F7F8` |
| `--text` | `#000000` |
| `--muted` | `#595959` |
| `--rule` (major hairline, 1px) | `#000000` |
| `--rule-soft` (minor hairline, grid lines, row dividers) | `#D9D9D9` |
| `--field-border` | `#767676` (>= 3:1 on white) |
| `--accent` | `#002FA7` (Yves Klein Blue) |
| `--accent-hover` | `#00237D` |
| `--accent-text` (on accent fill) | `#FFFFFF` |
| `--danger` (errors, destructive, overdue only) | `#B00020` |
| `--overlay` | `rgb(0 0 0 / 0.4)` |

One accent only. Klein Blue was chosen over Swiss Red and International Orange because the
product needs red to keep meaning "error / overdue", and orange fails AA contrast for text.
`--danger` is a functional signal, not a second accent: it never decorates.

There are no tinted "good/warn/info" backgrounds. Status is typography plus a drawn 8px square
marker (see 5.4).

### Dark (our own counterpart; the skill's Swiss anchor defines only the light surface)
| Role | Value |
|---|---|
| `--bg`, `--surface` | `#0B0B0C` |
| `--surface-2` | `#18181A` |
| `--text` | `#FFFFFF` |
| `--muted` | `#A6A6A6` |
| `--rule` | `#FFFFFF` |
| `--rule-soft` | `#3A3A3D` |
| `--field-border` | `#8C8C8C` |
| `--accent` | `#6B8CFF` (Klein Blue lifted until it passes AA on the dark surface) |
| `--accent-hover` | `#8FA8FF` |
| `--accent-text` | `#000000` |
| `--danger` | `#FF6B7A` |

Same structure, same rules, inverted. Every pair must pass WCAG 2.2 AA (4.5:1 text, 3:1 UI
boundaries); the contrast test in `design-rules.test.ts` enforces it for both themes.

### Shape, depth, motion
- **Radius: 0 everywhere.** (Native radio buttons stay round.) No `border-radius` token above 0.
- **No shadows.** No `box-shadow`, no `text-shadow`, no `filter: drop-shadow`. Layers are separated
  by hairlines; modals by a 1px `--rule` border on an overlay. Focus is an `outline`, not a glow.
- **No gradients, no background images for decoration, no blur.**
- **The 3D depth layer (ADR-0021/0022/0024) is removed**: `depth.css`, tilt, slabs, pressed
  buttons, the 3D toggle if any.
- **Motion:** colour/opacity/outline transitions only, 200ms, one easing token. No scroll-reveal,
  no entrance animation, no stagger. `prefers-reduced-motion` keeps working (it has little to remove).
- **Focus:** `outline: 2px solid var(--accent); outline-offset: 2px` on every interactive element.

### Typography
- **One family: IBM Plex.** `IBM Plex Sans Arabic` (SIL OFL 1.1) for Arabic and Latin text,
  self-hosted through its npm package (no CDN). `IBM Plex Sans Condensed` (same family, OFL),
  Latin subset only, self-hosted, is used **only for numerals that are data** (prices, days, counts)
  through `--font-numeral`. Cairo is removed. If the Arabic package lacks a needed weight or the
  Latin glyphs, record it in ADR-0046 and say what was used.
- **Weights:** 400, 500, 600 only. No italics.
- **Scale:** the existing Tailwind steps, extended with 7xl 4.5rem, 8xl 6rem, 9xl 8rem for display
  and numerals. Arabic display lines keep a line height >= 1.2; pure numerals may use 1.
- **Alignment:** start-aligned always (right in RTL). **Nothing is centred**: no centred headings,
  no centred empty states, no centred buttons, no centred footers. Only exception: glyphs inside
  their own box (a digit in a calendar cell, an icon in a button).
- **Numerals:** Latin digits 0-9 everywhere (as the product already does, and as Egyptian business
  software commonly does), `font-variant-numeric: tabular-nums lining-nums`. Never Arabic-Indic
  digits; never mix. `Intl` formatters are forced to Latin digits (`ar-EG-u-nu-latn`). Dates and money go through `lib/format.ts`.
- **Numerals are data, not decoration.** No "01 / 02" section numbering, no decorative counters.
  A big numeral appears only when it is a real quantity or a real ordinal (step 1, 2, 3).
- Headings: `h1` up to 7xl/8xl on desktop (clamped down on small screens), weight 600, tight
  tracking 0 (Arabic must not be letter-spaced). No uppercase/small-caps kickers above headings.

### Grid and structure
- 12 columns, max width 1280px, 24px gutters (16px on mobile), page side padding 24px/16px.
- **The rail:** on screens >= 960px every section is `rail (3 cols) | content (9 cols)`. The rail
  sits on the **start** side (right in RTL) and holds the section's plain label (and nothing
  decorative). A 1px `--rule-soft` vertical hairline separates rail from content. Below 960px the
  rail folds into one line above the content.
- **Every section opens with a full-width 1px `--rule` line.** These visible rules and the rail
  hairline are the "visible grid" of the anchor; do not replace them with cards.
- **Restraint (from the research note):** a Swiss treatment has its own template tells: hairlines
  boxing everything, "01/02/03" numbering, monospace labels, all-caps eyebrows. Each device does one
  job: the heavy `--rule` opens a section and frames a table header, and is not drawn around
  things; `--rule-soft` divides rows; ordinals appear only in the three steps; the accent marks
  the primary action and "needs attention", nothing else. No monospace anywhere in the UI.
- No cards: no bordered box with padding around a group as a default container. Group with
  rules, columns and whitespace. A box is allowed only for a modal and for form fields.
- Asymmetric balance: content may span 5/4, 6/3, 8/1 of the 9 content columns; avoid three equal
  icon columns.

## 3. Content discipline (the main anti-template lever)

Every string, number and label on screen is either real product data or authored copy that knows
what it is.

- **Removed:** the hero product mock with invented numbers and names; the "عيّنة للشكل فقط" note;
  pill badges above headings; kicker labels over every section heading; tinted rounded icon
  squares; trust chips with icons; numbered step circles joined by a line; the bottom photo CTA slab.
- **AI-generated photos:** the four gallery photos and the port photo are no longer shown by
  default. Photos of facilities that are not the company's own are content pretending to be
  something it is not, and generated imagery is the most recognisable tell. The files and the
  site editor's gallery fields stay; the gallery section renders only when the owner has put
  images there. (Behaviour change, reported to the owner.)
- **Real data instead:** the hero shows a facts table read from the live public catalog (systems
  available, number of plans, lowest monthly price with its currency, trial length). If the
  catalog is empty or fails, the table is not rendered; nothing is invented.
- **Standard copy for standard actions:** دخول، تسجيل، حفظ، إلغاء، التالي. No themed verbs.
- **Icons:** the existing hand-drawn SVG set only, 16px, 1.5px stroke, `currentColor`, used only
  where they carry function (navigation, an action that needs a glyph, sort direction). No unicode
  glyphs as icons, no emoji, no decorative icon above a heading.
- **Tone:** plain Egyptian Arabic, short factual sentences. No slogans stacked on slogans.
- **Empty slots stay empty.** No testimonials, customer counts, logos or statistics exist, so none
  are shown. Missing content is listed for the owner in the report.
- Null rules from ADR-0037/0038 still hold: never print `null`, `undefined`, `NaN`,
  `Invalid Date`; an absent value is the word «غير محدد» or the slot is omitted.

## 4. The day ruler (`DayRuler`)

An inline SVG component (SVG geometry attributes only; no inline `style`, so the CSP stays strict).

- A baseline hairline with one tick per day; every 7th tick is longer and carries its day number
  in the condensed numeral face. Time runs from the start side to the end side (right to left in RTL).
- Variants:
  1. **Span** (public plans, trial page): a ruler of N days (the plan's real trial length) with the
     whole span marked; label «14 يوم تجربة».
  2. **Countdown** (company dashboard, company profile): the current period from its start to its
     end, a "today" marker, the remaining part drawn in `--accent` (2px), the elapsed part in
     `--rule-soft`; beside it the number of days left as a large numeral with the unit «يوم» and
     the end date. States: ends today, overdue (`--danger`), no end date (no ruler; the words
     «من غير تاريخ انتهاء»), cancelled, expired.
  3. **Strip** (admin renewals): a 30-day ruler as the table's header scale; each company row
     carries a mark at its day, so the column of marks reads as a timetable.
- Accessible: `role="img"` with an Arabic `aria-label` that states the same fact in words; the
  numbers are also present as text next to it. It must not be the only carrier of the information.
- Days come from the server (`daysRemaining`); the client never computes calendar days itself.

## 5. Components

### 5.1 Buttons and links
- Rectangular, 44px high (36px small), 1px border, weight 500.
- **Primary** (at most one per view): `--accent` fill, `--accent-text`. Hover: `--accent-hover`.
- **Secondary:** transparent, 1px `--rule` border, `--text`. Hover: inverts (`--text` fill, `--bg` text).
- **Danger:** transparent, 1px `--danger` border and text. Hover: `--danger` fill.
- **Link:** `--text`, underlined (1px, offset 3px). Hover: `--accent`. Links in running text are
  always underlined.
- Disabled: `--muted` text, `--rule-soft` border, no opacity tricks below AA where text must be read.

### 5.2 Forms
- Label above the field, weight 500; help text under it in `--muted`; error text in `--danger`
  starting with «خطأ:» and linked by `aria-describedby`.
- Inputs/selects/textareas: 44px, 1px `--field-border`, `--surface`, no radius; focus outline as above.
- On >= 960px, long forms use the rail: group title in the rail, fields in the content columns,
  field width capped at 32rem. A hairline between groups.
- Checkboxes and radios: native, `accent-color: var(--accent)`.

### 5.3 Tables (they were called "stock" before; they are the product)
- No outer box. Header row between two 1px `--rule` lines; header cells weight 500, `--muted`,
  small, start-aligned. Body rows divided by 1px `--rule-soft`; row height 48px; hover `--surface-2`.
- First column is the row's name in weight 600. Numeric columns use the numeral face, tabular,
  set left-to-right and aligned to the **physical right** edge of the cell (the start edge in RTL),
  because that is where the units digits line up.
- Row actions are text buttons at the end; no icon-only mystery buttons, no kebab menus unless
  there are more than three actions.
- A caption line above the table states what it shows and the count («الشركات: 20,014»).
- Paging: «السابق / التالي» text buttons and the range; no numbered pill pager.
- Below 720px a table becomes a ruled list: each row a block with label/value pairs.

### 5.4 Status
- `Status` = 8px square marker + the word. Marker styles: filled `--text` (active/normal),
  outlined `--text` (trial/pending), filled `--accent` (needs attention soon), filled `--danger`
  (overdue/failed/suspended), filled `--muted` (ended/closed/cancelled). The word is always there;
  colour is never the only carrier.
- No pills, no tinted chips, no dots with glow.

### 5.5 Page header (app screens)
- A full-width `--rule`, then the page title (h1, 3xl-5xl) at the start edge and, at the end edge
  on the same baseline, the page's **one key figure** in the numeral face when the page has one
  (companies count, days left, seats used). Under it one plain sentence at most.

### 5.6 Navigation
- Public: logo, text links, a hairline under the bar; primary action as a rectangular accent
  button; theme toggle as a text/icon button. Current page: weight 600 with a 2px underline.
- App shell: sidebar on the start side with a 1px `--rule` hairline on its inner edge; items are
  text with a 16px icon; current item: weight 600 and a 3px `--accent` bar on the start edge
  (no tinted pill). Collapse and mobile drawer keep working, without 3D.

### 5.7 Feedback
- Empty state: a hairline, one factual sentence, one action. Start-aligned. No illustration, no icon.
- Loading: flat `--surface-2` blocks in the shape of the content, no shimmer; an Arabic
  `aria-live` label.
- Error note: `--danger` text with a 3px `--danger` bar on the start edge; no tinted box.
- Modal: `--surface`, 1px `--rule` border, no radius, no shadow; title start-aligned; actions at
  the end, primary last in reading order.
- Toast/banner (offline, busy): a full-width strip with a top `--rule`, plain text.

### 5.8 Brand
- Keep the «القمة» mark; recolour its tile to `--accent` and square its corners (radius 0).
  Update favicon and touch icon to match. The word AXOR is set in the text face, weight 600.

## 6. Screens (what "done" means)

Every screen below is rebuilt on these rules, in light and dark, at 1440, 960 and 390 widths.

- **Public:** home; systems; system page; plans (cards and compare); trial; FAQ; contact; terms;
  privacy; trial terms; 404 and error pages.
- **Auth:** login; register; forgot; reset; verify email; account security panel.
- **Company:** home/dashboard with the renewal countdown; start trial; subscriptions; members and
  seats; company profile.
- **Platform admin:** overview; companies; company profile; renewals (list + ruler); renewal
  calendar; forecast; subscriptions; systems and activities; plans and versions; site content
  editor; audit log; platform users and permissions; settings; quick search.
- **States:** empty, loading, error, offline banner, modals, confirmation with password step-up.

### Home page structure
1. Nav bar.
2. Hero: rail empty; content 6/3. Start side: h1 (the editor's headline), one paragraph, primary
   button + one underlined link. End side: the facts table from the live catalog (hairline rows,
   label start, figure end in the numeral face).
3. الأنظمة: ruled list, one row per system: name (2xl, 600), status, activities, link.
4. إزاي تبدأ: three columns divided by vertical hairlines, each a large ordinal numeral, a title
   and one sentence.
5. ليه AXOR: a ruled definition list (term 4 cols / description 5 cols), no icons.
6. الباقات: one column per plan divided by vertical hairlines; plan name; price as a large numeral
   with currency and period; the trial ruler; limits as ruled rows; the action. Link to the compare view.
7. Gallery: only when the owner has supplied images.
8. الأسئلة الشائعة: ruled list of native `details`.
9. Closing band: the one large accent surface of the page: full-bleed `--accent`, the question
   as a large start-aligned line and the action as a white rectangular button.
10. Footer: ruled columns of links, small text.

## 7. What stays from earlier decisions
Strict CSP with no inline styles (ADR-0014); RTL first with logical properties; light and dark;
`prefers-reduced-motion`; WCAG 2.2 AA; locally hosted fonts; the spacing scale; null-safety rules;
tokens-first CSS enforced by `design-rules.test.ts` (rewritten for these tokens).

## 8. Amendments after the screenshot critique (2026-12-01)

These decisions replace the matching lines above where they differ. Each is enforced by a unit test or by `lib/design-rules.test.ts`.

### 8.1 Status vocabulary (replaces 5.4; operator AND customer screens)

One square, always with its word. The colour never carries the meaning alone.

| Marker | Kind | Means | Used for |
| --- | --- | --- | --- |
| filled, text colour | `active` | running, nothing to do | active subscription or company, renewal later than 7 days, health "good", permission allowed |
| hollow | `pending` | trial | trialing subscription |
| filled, accent blue | `attention` | due soon / needs follow-up | renewal within 7 days, health "attention", sensitive audit action |
| filled, red | `danger` | overdue / suspended / at risk / critical | overdue renewal, past-due, suspended company, health "at_risk" and "critical" |
| filled, grey | `ended` | closed / cancelled / expired | cancelled or expired subscription, closed company, "coming soon" system |

The permission matrix shows the square alone (screen-reader text «مسموح»); a dash means not allowed.

### 8.2 Day ruler (replaces the scale rules of section 4)

- The ruler appears only where it measures time remaining on a subscription: company home, overview, renewals, company profile. It is not used on public price blocks or the trial page (plain words there).
- One scale everywhere: 30 days from today, with a short overdue zone on the other side of today. Two rulers side by side are comparable. The remaining part is marked on the full scale, so 2 days is a short mark on a full ruler, not a short ruler.
- No ruler when more than 30 days remain, when there is no end date, or when the subscription is cancelled or expired: the number and words only.
- The renewals table rescales the header ruler and the row marks to the chosen window (7, 14 or 30 days); overdue rows sit in the overdue zone.
- The overview strip is one column per day (HTML, not SVG), marks 12px, labels 13px or larger, an overdue cell before today, each day a link to the renewals table.
- Counts of 1 and 2 are written as words («يوم واحد», «يومين»).

### 8.3 Dialogs (extends 5.7)

Primary action first in reading order (start side); the secondary is always «إلغاء», except when the action itself is a cancellation, where it is «رجوع» so the two words cannot be confused. The action bar is sticky at the bottom of the dialog so it stays visible in tall dialogs.

### 8.4 Controls (extends 5.2)

Select, checkbox and radio are the native elements with `appearance: none`, drawn square with the 1px field border; the tick and chevron are drawn with `clip-path`. Short option sets inside dialogs use the segmented control. FAQ `details` uses a drawn plus/minus. Text fields show focus as one 2px accent line in place of the field border (no second ring).

### 8.5 Tables and lists (extends 5.3)

- Pure list pages (companies, renewals, subscriptions, audit, members) have no label rail: the table leads, sized to its content, row actions right after the last data cell. Destructive row actions live in the detail page or in the quiet «المزيد» row menu.
- 20 rows per page with server paging.
- Companies list: columns company · «النظام / الباقة» (one line per subscription, plan code only: the API has no plan name there) · «أقرب تجديد» (status square + days-left words, date under it; «مفيش تجديد منتظر» when null) · members · registered. A two-way sort switch (newest registered / nearest renewal) sits in the toolbar; paging is the server cursor.
- Subscriptions list: a «الباقي» cell (status square by band + days-left words). Row action is «تجديد» on active/trialing and «تفعيل» only on past_due/expired/canceled (the action matrix in `docs/api/dashboard.md`).
- Every count states its definition in its label (ADR-0054): overview/forecast/renewals header = running trial + paid within the window, overdue excluded; the renewals table lists every non-cancelled subscription; the calendar counts the whole calendar month.
- Under 720px a table becomes compact two-line rows: line 1 name + status + days left, line 2 plan · date · amount; the row links to the detail.

### 8.6 Page header figure (extends 5.5)

A list page shows its total as the header figure. A page that exists for a decision shows the numbers of that decision instead: the overview shows overdue and within-7-days (at most two figures); renewals shows the count of the chosen window. Form and settings pages have no figure.

### 8.7 Navigation (replaces the icon line of 5.6)

The sidebar is type only with the active bar: no icons and no collapse-to-icons mode. Its rule runs the full page height. The keyboard hint for the command box is hidden on touch and small screens. The mobile menu button sits at the end side on the public site and in the dashboards.

### 8.8 Formats

- Money: «1,299 ج.م. / شهر», decimals only when non-zero, currency from the plan.
- Dates: «2026/11/30»; date-time «2026/11/30 4:00 م». Every date, date-time and money value is rendered through the bidi-isolated `Value` components.
- Counters go through `lib/plural.ts`.
- Feature state: «متاحة» / «غير متاحة».

### 8.9 Home page structure (replaces "Home page structure" in section 6)

1. Hero, full width without a rail: title and lead, and at the end side only two catalog facts (lowest monthly price, trial length). No counts of systems or plans. Under it one line with the three "how to start" steps.
2. Systems: rail + rows.
3. Plans: one compact row per plan (name, price, link). The full price and limits are shown once, in the comparison table, which is the default view of the plans page. The system page shows "plans from" and a link.
4. "Why AXOR": one full-width statement, only claims the product verifiably does.
5. Gallery (only when the owner adds images) and FAQ.
6. Closing band: identity blue with white text in both themes (`--band`, `--band-text`).

Footer: one row (brand, information and account links, copyright).

## 9. Amendments after the second screenshot critique (2026-12-01)

Two reviewers looked at the build after section 8. These rules replace or extend the ones named. Where they conflict with an earlier section, this section wins.

### 9.1 One grid in the dashboards (extends 5.3 and 8.5)

- A dashboard page has two content widths only: the full column, and the column beside the label rail.
- A table's rules span its whole column (`.table { inline-size: 100% }`). Columns stay content-sized and packed from the start edge; one column takes the spare width (the last one; on the renewals timetable the ruler column).
- A filter bar sits on the same two edges as the table under it.
- Public pages keep one content width per page; the plans table and the plan columns share it.

### 9.2 Rules (replaces the 3px lines)

- One rule per boundary. A section's top rule is the boundary; the first child does not draw another.
- Every rule is 1px. The only thicker mark is the 2px current-page bar (`--bar`) on the sidebar item and the site-editor tab. It is a marker, not a rule.
- Vertical dividers end with the last row of the block they divide.

### 9.3 Notes (replaces the leading-side bar of 5.7)

A note, warning or error is a ruled note: a 1px rule above, a small label («ملاحظة», «تنبيه», «خطأ»), then the text. No coloured bar on the leading side, no tinted background. Errors keep the danger colour on the label and rule.

### 9.4 Explaining copy

- A page subtitle is one line.
- "How this number is counted" goes in a `details` disclosure under the subtitle: «إزاي الرقم ده محسوب؟».
- A legend is a short key (mark + word), not a paragraph.
- List marks are the system's squares or plain lines, never the browser's round bullets.
- No text tells the reader about the server. Raw identifiers (time zone id, environment, plan code) appear only as a secondary value under or behind an Arabic label.

### 9.5 Navigation (extends 8.7)

The operator sidebar has three labelled groups, in this order: «متابعة» (overview, renewals, calendar, forecast), «الكتالوج» (companies, subscriptions, systems, plans, site content), «الإدارة» (audit, staff, settings). Role filtering is unchanged; an empty group is not rendered. The account block is pinned to the bottom of the sidebar and shows the person's name when the API returns one. Still no icons.

### 9.6 Dialogs and controls (extends 8.3 and 8.4)

- An either/or choice is a two-part segmented control built on real radio inputs.
- Preset values sit beside the field they fill, in equal cells of the field's height.
- A dialog's sticky footer has a full-strength top rule: it is the edge of the scroll area.
- The confirm button of a destructive dialog is solid danger colour with the surface colour as text, in both themes.
- Column captions in an editable row list use the field-label size and sit directly on the first row of inputs.

### 9.7 Day ruler (extends 8.2)

- The overdue zone is 7 slots wide. A mark is placed by days late; anything later sits on the last slot with «+».
- Ruler text is never under 12px.
- Under 720px the scale is drawn once above the list; each row carries only its mark.

### 9.8 Formats (extends 8.8)

- In a table where every row has the same currency and period, the unit is written once in the column header («سعر الباقة (ج.م. / شهر)») and the cells hold numbers. If rows differ, each cell keeps its unit.
- Counts of one and two are written as words («نظامين», «اشتراكين»); lists of counts never produce «7 و1 يوم».
- A plan code without an Arabic name is shown as «باقة خاصة»; the code itself only behind the label «الكود» on the operator's plans page.
- A time zone is named («بتوقيت القاهرة») when it is a known zone; otherwise its id is shown.

### 9.9 Home page structure (replaces 8.9)

1. Hero: title, lead and actions on the start side; on the end side, starting on the headline's top line, the two catalog facts followed by the three steps as ruled rows.
2. Systems: rail + rows.
3. "Why AXOR": one full-width statement.
4. Gallery (only when the owner adds images) and FAQ (only when it has at least 4 questions; fewer live on the FAQ page only).
5. Closing section, tied to the product: the trial rule from the catalog («تجربة 14 يوم، من غير بيانات دفع.»), one row per plan with its price, one primary action. It replaces both the old plans section and the blue closing band.

There is no accent band any more, so `--band` and `--band-text` are removed: a page has one blue (the accent role) in each theme.

A system page shows its plans inline (activity filter, then one row per plan). The separate activities section remains only for a system that cannot be subscribed to yet.

### 9.10 Site editor

At 1100px and wider: fields on the start side, a framed live preview on the other side that stays in view while the fields scroll. Page tabs are normal-size links under the title. A delete action sits beside the title of the thing it deletes.

### 9.11 Operator defaults

- The companies list opens sorted by nearest renewal; the other orders remain available.
- A closed company never carries a due-soon mark: it shows a grey «الشركة مقفولة».
- An "needs attention" row on the overview carries the plan price and, for roles that may renew, a «تجديد» link that opens the renew dialog.
- The calendar's day panel lists every subscription of the selected day (`GET /api/v1/admin/renewals/calendar/day`, at most 200), scrolling inside the panel.

### 9.12 Customer screens

- Company home: each system block has its three columns on one top line; «إلغاء الاشتراك» is the foot of the plan-facts column. Below the blocks, seat usage as used / limit with a hairline bar (no bar without a limit).
- «ابدأ تجربة» is offered in the header only when a system is left to try.
- The renewal note names a contact address only when the published contact page has one.
- The members page says plainly that adding a member is not available from the panel (the API has no such operation).

## 10. Defect pass after the third screenshot review (2026-12-01)

Rules added or changed by this pass. Where a rule here differs from sections 8 and 9, this one holds.

### 10.1 Tables (replaces the column rule in 9.1)

- A table spans the full width of its content column, and its row rules end at the table's edge.
- Text columns share the free width. Numeric columns (`.num`) and the action column (`.cell-actions`) take only the width of their content; the action column is the last one, at the far edge.
- A table is never wider than `--page-table` (75rem). A table with three or four short columns is capped at `--page-table-medium` (56rem), one with two columns at `--page-table-narrow` (40rem) (`measure` on `DataTable`), so that no gap between neighbouring columns grows out of proportion. The renewals ruler table is unchanged.
- A caption does not repeat a count that the page header figure already states.
- Stacked (mobile) tables with a caption: caption first, then the rule.

### 10.2 Page header

- Reading order in the markup and on a phone: title, lede, figure, actions. At 720px and wider the figure sits on the far side of the title row.
- The title row has one minimum height (`--page-header-row`), so the header is the same height with or without a figure, and in the loading state.
- Header actions use the standard button height.

### 10.3 Calendar

- Every non-empty day shows a large numeral and its noun in the same pattern.
- The selected day has an outline and an inverted day number; out-of-month cells stay grey and empty.
- At 1200px and wider the day panel ends on the calendar's bottom edge. Its list is a keyboard-reachable scroll region that shows whole rows only, and a plain text line («7 اشتراكات، انزل لباقيهم») appears under it only when rows are hidden.

### 10.4 Dialogs

- The sticky action bar of a long dialog is opaque with its rule, and the dialog's height is fitted (`lib/modal-fit.ts`) so the bar never cuts through a line at rest: it ends on a section or field boundary.
- Renew dialog: the days field is the single value; the presets only fill it and are not shown as selected. Before confirming it shows «النهاية الجديدة», computed by the server's documented rule (`renewedEnd` in `lib/subscription-actions.ts`), and the plan price when there is one. When the new end cannot be computed from what the screen knows, nothing is shown.

### 10.5 Formats and small rules

- Every date-time goes through `DateTimeText` (one isolated run, date then time); `formatDateTime` is called nowhere else (tested).
- Bars fill from the start side, have one thickness for every status, and a minimum visible length.
- On renewals rows the overdue zone is drawn in the danger colour only on overdue rows; other rows carry it in the quiet rule colour.
- A filter select has one width on every page.
- Facts beside a large numeral start on a fixed column (`--figure-col`), not after the numeral's width.
