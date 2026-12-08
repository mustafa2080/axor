# Round 5 research: similar sites, Swiss-style references, Arabic type, and "AI-made" tells

Read on 2026-12-01. **How to read this file:** nothing here comes from seeing a rendered page. Every judgement is from (F) fetched page text or (S) the text extract a search engine returned for that page. Layout, colour and imagery claims are therefore inferred from heading order, copy and image captions, and are marked "inferred" where it matters. Sources are listed at the end with F/S tags. Prices and counts are the vendors' own claims on the day read.

## 1. Logistics / shipping / warehouse sites

| Site | Hero | Section order (from text) | Proof shown | Pricing | Tone |
|---|---|---|---|---|---|
| ShipBob (UK home, product, about) | Short benefit headline + bullet list of regions | hero -> small-caps kicker + "industry leaders" logos -> premium tier promo -> big-number stats -> kicker + "end-to-end" -> "how it works" in 3 steps -> categories -> map of locations -> quote form | Vendor numbers (orders fulfilled, centres, accuracy %, channels), customer quotes, logos | No public plan table; "request a quote" everywhere | Friendly, sales-led; a kicker label over almost every heading |
| Flexport (home, platform) | Claim headline with "AI-powered", video behind | hero -> services list -> "13,000 companies" line -> network numbers -> charity -> news; platform page ends in FAQ | Vendor numbers (countries, companies, % of GDP), one customer quote, product animation | "Free for customers" (they sell freight) | Corporate, abstract ("command center", "single pane of glass") |
| Shippo (home variants, about) | "Simplify shipping and save"; on mobile, carrier cards with struck-through prices under the headline | hero -> "4.6M customers" + 4 quotes -> carriers/stores -> 4 big stats -> "Why Shippo" 4 feature blocks -> CTA slab | Vendor numbers, first-name testimonials, real carrier discounts | 3 tiers (free / paid by label volume / "contact us") | Plain, small-business, money-first |
| ShipStation (pricing) | "Flexible plans for every stage" | 3 plan columns each with a shipment-volume selector -> add-ons -> guarantee -> FAQ | 90-day refund, 30-day trial | 3 columns x volume dropdown; "Everything in X, plus" lists | Transactional |
| Logiwa (WMS pages) | Kicker ("Digital Warehousing") + "optimize/maximize" headline | hero -> "why choose" -> demo CTA -> benefits -> features -> customer quotes -> 3 pillars -> FAQ -> "5-star" CTA; same paragraph repeated across pages | G2-style rating, quotes | None public; demo request | Superlative-heavy, SEO-repetitive ("true SaaS", "cutting-edge") |
| project44 | Leads with "decision intelligence" and AI agents, not tracking | enterprise proof -> modules -> AI analyst | Named enterprise customers, network counts | None; demo/quote only | Enterprise jargon |
| Odoo (pricing) | The price table is the hero | 3 plans -> FAQ in plain questions | — | Three columns, almost no feature lists: the plan is defined by 2-5 lines ("one app", "all apps", hosting options). Strike-through list price beside discounted price | Very plain, almost rule-based ("install a second app and you move to Standard") |
| Bosta Egypt (Arabic home) | One-line mission statement + animated motorcycle GIF | six benefit blocks (next-day delivery, finance view, next-day cash collection, coverage, fulfilment, import) -> "first shipping partner" -> two audience blocks (business / SME) | Concrete operational numbers inside sentences: 96% success, 25+ hubs, 24-hour collection, 3 steps; **Western digits in Arabic text** | Not on home; via dashboard/sales | Modern Standard Arabic, formal, benefit-first; every block ends with "start now" |
| Aramex (SME page) | A checklist offer ("open a business account"): % off, zero upfront, account manager | offer -> 3 benefit blocks -> why Aramex -> chatbot -> solutions -> partners | Discount %, partner logos | "Up to 60% off" tied to volume; no table | Promotional, capitalised offers |
| Zid / Salla (via third-party summaries; official pages not fetched) | — | — | — | Free tier + 2 paid + "custom"; monthly/annual toggle with % saved; "most requested" badge on the middle plan; Zid Egypt prices quoted in EGP with Western digits | — |

Not fetched directly: zid.eg, salla.com, shipstation.com home, project44.com home (only its 2022 blog post and third-party descriptions), odoo.com home. A look-alike site (shipbobfulfillment.com, not ShipBob) is worth noting: its hero is a dashboard with numbers labelled "Demo data" and a footnote admitting they are sample figures - exactly the fake-dashboard pattern AXOR was already told to remove.

**Patterns across the group**
- Hero = benefit headline + one or two buttons + either a product animation or a row of big numbers.
- Proof is numeric and belongs to the vendor (orders shipped, countries, % accuracy). AXOR has none of these yet, so this slot cannot be copied honestly.
- "How it works" in 3 or 4 numbered steps appears on ShipBob (twice), Bosta, and the look-alike.
- FAQ at the bottom, then a CTA slab, is near-universal (Flexport, Logiwa, ShipStation, Odoo).
- Enterprise players hide prices; SMB players show 3 columns with a "contact us" third or fourth column.
- Odoo and Bosta are the two most useful models: Odoo for defining a plan in very few lines, Bosta for putting hard numbers inside ordinary Arabic sentences.

## 2. Non-generic references: transferable rules

**Vignelli / Unimark (Canon summary; NYCTA Graphics Standards Manual text)**
- One grid per problem, chosen first; gutters about one line of type so text and images snap to the same module.
- Flush start alignment by default; centring reserved for ceremonial text.
- At most two type sizes on a page, heading about twice the body.
- Two rule weights only: a heavy rule (about 2pt) for major divisions and a hairline (0.5-1pt) for minor ones; **type hangs from the rule**, it does not float between rules.
- Subway manual: information is given only at the point of decision, never before or after; three sign categories, each with one fixed type size and a modular plate, so repetition itself becomes the identity. The original signs were black on white.
- Transfer to AXOR: three text roles only (identify / direct / inform), one size each; rules carry structure, so boxes are unnecessary.

**SBB (Swiss railways)**
- Müller-Brockmann's passenger information manual: consistency and "extreme rationality" over expression; pictograms where language would need translating.
- Today's Lyne system: principles include "reduced" (only what the task needs) and "recognisable"; two density presets (default and a compact "lean" one for staff tools); a "safety" theme where **red is allowed only for errors**. Transfer: AXOR's single accent should have one job, and the admin panel can use a denser preset than the marketing site.

**GOV.UK Design System**
- Tables: only for data, never layout; a caption styled like a heading; numbers aligned so they can be compared; tabular figures.
- Tags: adjectives not verbs; never interactive; start with the fewest statuses; often **one** status is enough, because absence of a tag already means "not done"; never colour alone.
- HMRC's variant dropped coloured boxes for task status entirely after research found them harder to read, and uses plain sentence-case text ("Not started / In progress / Completed"). This is direct evidence for status-as-text.
- Old GOV.UK Elements type scale is four steps (48/36/24/19) in one family.

**IBM Carbon**
- A status needs at least three of four cues: symbol, shape, colour, text. Shape differs per severity (so it survives greyscale). When several statuses are rolled up, show the most severe.
- Data table: four fixed row heights; header row height must match body rows; toolbar height paired to row height; zebra optional; truncate with full text on hover.

**Linear (as analysed by third parties, not Linear's own page)**
- Density reads as competence (small text, short rows); depth from flat value steps and a 1px border, no shadows; one colour used in two places only; status as a grey icon rather than a coloured pill; labels start-aligned, numbers and dates end-aligned, nothing centred; a 4px grid.
- Counter-view from the same discussion: many practitioners say removing colour from status slows scanning. So monochrome status must be compensated with shape and position.

**Pricing as a statement (Basecamp/37signals, Linear, GitHub; via a pricing-layout article)**
- Alternatives to three cards: a single oversized price block with the unit spelled out; a dense comparison table grouped by category with sticky headers and no sales copy; a prose "manifesto" page stating pricing principles.

Not researched to source in this pass (no page read): Stripe dashboard/docs, Vercel, Teenage Engineering, Braun/Vitsoe, Bloomberg Businessweek, Experimental Jetset. Anything said about them would be from general knowledge, so they are left out.

## 3. Arabic typefaces for a Swiss/grotesque feel

| Family | Licence (where confirmed) | Weights / format | Latin + digits | Self-host package seen | Notes for display sizes and tables |
|---|---|---|---|---|---|
| **IBM Plex Sans Arabic** | SIL OFL 1.1 - confirmed on the official repo page (github.com/IBM/plex) | 7 static weights, 100-700; no variable, no italics | Includes Plex Sans Latin, designed together; Latin digits tabular by default | `@ibm/plex-sans-arabic` (official repo), `@fontsource/ibm-plex-sans-arabic` | Narrowest sans in a 12-font dashboard test (more fits per cell); default line-height about 1.5. Stops at 700, so no heavy display weight. Arabic-Indic digits are proportional even with `tabular-nums` - only matters if AXOR chose ٠-٩ |
| **Noto Sans Arabic** | OFL 1.1 - per Google Fonts catalogue data and distro packaging pointing at notofonts; official repo page itself not fetched | Variable, 100-900 plus a width axis (62.5-100) | Latin subset included; pairs with Noto Sans; both Latin and Arabic-Indic digits tabular by default | `@fontsource-variable/noto-sans-arabic` | Default line-height measured at 2.11 (tallest tested) - must be set explicitly. Several reviewers call it plain/generic. Width axis is useful for dense admin tables; 800-900 exist for big numerals |
| Readex Pro | OFL per several catalogue articles; **not confirmed at source** | Variable 160-700 + HEXP axis | Latin from the Lexend method | not verified | Proportional digits only: unsuitable for price/renewal columns. Wide letters |
| Alexandria | OFL 1.1 - licence text naming the project repo (Gue3bara/Alexandria) seen on a font-service licence page | Variable 100-900 | Companion of Montserrat (geometric, not grotesque) | not verified | Widest in the test; good for headlines, costly in tables; digits tabular only with `tabular-nums` |
| Vazirmatn | OFL 1.1 - licence text naming rastikerdar/vazirmatn seen in a third-party copy | Variable 100-900 | Latin is Roboto | not verified | Persian-first design; Latin digits tabular by default |
| Cairo | OFL per catalogue articles | Variable 200-1000 | Latin is Titillium Web | not verified | Kufi-flavoured and extremely common on Arabic sites - itself a "template" signal |

**Recommendation: IBM Plex Sans Arabic**, one family for everything (Arabic, Latin product names, digits). Reasons: the only candidate whose Arabic and Latin were drawn as one system with a grotesque skeleton; tabular Latin digits without extra CSS; narrow enough for tables; licence verified at the source. Cost: 7 static files instead of one variable file (load 400/500/700 only), and no weight above 700 - so "numerals as composition" must come from **size**, not blackness, which is the more Swiss answer anyway.
**Runner-up: Noto Sans Arabic (variable)**, if a single file, a condensed width for the admin panel, or a 900 weight for giant numerals is wanted. Set line-height by hand.
General settings from the sources: no letter-spacing on Arabic; Arabic about 1-2px larger than the Latin equivalent; body 16-18px with generous line-height; nothing lighter than 400 at small sizes; always add `font-variant-numeric: tabular-nums` on prices, counts and dates. Large-size behaviour of Plex Arabic (joins, kashida, diacritics at 120px+) could not be checked without a render - **needs a visual check**.

## 4. Arabic RTL conventions that matter for a Swiss layout

- **Start alignment** means the right edge. Set `dir="rtl"` at the root and use logical properties (`margin-inline-start`, `text-align: start`); the browser then mirrors columns, tables and form fields.
- **The margin rail** (section numbers, labels, dates) is a start-side element, so it sits on the **right**; content flows leftwards from it. The asymmetric empty column therefore falls on the left.
- What mirrors: navigation, breadcrumbs, back/next arrows, progress bars, steppers, sidebars. What does not: digits within a number, clocks, logos, media controls, photos.
- **Numerals.** Unicode locale data defaults `ar-EG` to Arabic-Indic digits, so `Intl.NumberFormat("ar-EG")` will output ٠-٩ unless told otherwise. Practice differs: an Egyptian agency's guide says Western digits are now more common on Egyptian and Saudi sites and clearer for prices and phone numbers; Bosta's Arabic home page uses Western digits; Zid's Egypt prices are quoted in Western digits. One source says the opposite (Arabic-Indic "suits Egypt"). Decision for AXOR: Western 0-9 everywhere, forced with the `-u-nu-latn` locale extension, never mixed. This also keeps Plex's tabular digits.
- **Latin inside Arabic** (STARK, AXOR, emails, plan codes, "+12%"): wrap in `<bdi>` or isolate, otherwise punctuation and signs jump sides. Email/URL/phone inputs stay LTR but sit on the start edge.
- **Numbers in tables.** GOV.UK's rule is "align so digits can be compared". One RTL source says figures align to the end of the column (the left edge in RTL). My own reasoning disagrees for RTL: a number is still written left-to-right, so its units digit is on its right; to line up units the numbers must share a **right** edge, which in RTL is the start edge. Proposal: put the currency in the column header, not in cells, keep a fixed number of decimals, and settle the edge by looking at a real render. **Open point, not settled by sources.**
- Time axes in charts: right-to-left or left-to-right are both defensible; pick one and never mix.

## 5. Tells of AI-made or templated sites (2025-2026)

First wave, agreed across four independent write-ups:
- Purple/indigo-to-blue gradient on the hero, button or headline text; violet glow behind a screenshot.
- Centred hero, small pill badge (often with a sparkle) above the headline, two buttons side by side.
- Logo strip, then three (or six) identical cards: icon in a tinted rounded square, two-word title, one vague sentence.
- Everything in rounded cards with the same radius and the same soft shadow; cards inside cards; coloured left border on cards.
- Glass panels, glow, blurred blobs, grain overlay; dark theme with mid-grey text.
- Emoji or stock line icons (bolt, shield, rocket) where the product should be shown.
- One typeface at a few safe sizes; identical spacing and section height all the way down; fade-and-slide on every section; hover-grow buttons.
- Copy that fits any product ("all-in-one", "seamless", "supercharge"); three-word slogans.
- Round unsourced numbers, placeholder logos, first-name testimonials; features/benefits/"why us" repeating the same claims.
- Same page order every time: hero, logos, three cards, testimonials, three-column pricing, gradient banner.
- Pricing: three cards with the middle one highlighted is now its own named pattern.

**Second wave - important for AXOR's chosen direction.** By late 2026 the "tasteful" escape routes are themselves flagged: cream + serif + terracotta; near-black with one acid accent; **small all-caps eyebrow labels over every heading; "01 / 02 / 03" section numbering with monospace labels; hairlines and outlined boxes everywhere ("broadsheet" look)**; the same fade-in on every section. Three of these are things a naive Swiss treatment would do by default. The writers' common conclusion: no single device is the problem; the tell is a device applied uniformly because nobody decided where it belongs.

## What they all do alike

- Benefit headline, two buttons, product visual or big vendor numbers in the first screen.
- Small-caps kicker label above headings (ShipBob, Logiwa) and a "how it works" in three or four numbered steps.
- Proof by vendor statistics and customer logos/quotes.
- Feature blocks in equal columns, each ending in the same "start now".
- FAQ accordion near the bottom, followed by a full-width CTA band.
- Pricing either hidden behind "request a quote" (enterprise) or three to four columns with a highlighted middle plan, a monthly/annual toggle and "everything in X, plus" lists (SMB).
- Arabic sites in the set translate this structure rather than rethink it, in formal Modern Standard Arabic.
- Dashboards default to coloured status pills and KPI cards.

## What reads as generic or AI-made

- Any hero with a centred headline, pill badge and gradient; any dashboard mock with invented numbers (even when labelled "demo data").
- Three identical icon cards; tinted rounded icon squares; emoji bullets.
- "Trusted by" with no real logos; round numbers with no source; testimonials with first names only.
- Kicker over every heading; numbered steps joined by a line; identical section rhythm from top to bottom.
- Rounded card + soft shadow as the universal container; coloured status pills for everything.
- Three pricing cards with a glowing "most popular".
- FAQ accordion followed by a gradient CTA slab.
- Filler verbs and adjectives; the same claim restated in three sections.
- And, for a Swiss direction specifically: hairlines around everything, "01/02/03" in front of every section, monospace data labels, and all-caps eyebrows used as decoration.

## What AXOR should do differently

Guiding rule: every Swiss device must do a job in exactly one place. If a rule, a number or a label appears somewhere, it should be because that spot needs it, and it should be absent elsewhere.

**Home page structure**
- First screen is a start-aligned statement set large in Plex Arabic, on a visible column grid, with the facts AXOR really has set as the composition: the trial length (14 days), the number of systems available today (one: STARK), and the lowest real monthly price read live from the plans table. No badge, no mock dashboard, no invented totals.
- Replace "features in three cards" with a **systems index**: a ruled list like a timetable, one row per system - name (Latin, as branded), what it does in one Arabic sentence, state ("available" / "coming", as plain text), starting price. One row today is honest and looks intentional in a table; it would look empty in a card grid.
- Replace "how it works" circles with a single sentence-level sequence in running text, or a three-row ruled table (step, what you do, what you get). Number only this, nowhere else.
- No logo strip, no testimonials, no statistics band until real ones exist. Leave the slot out rather than fill it.
- Use the heavy rule only between major parts of the page (three or four times in total) and hairlines only inside tables. No outlined boxes around text blocks.
- Vary section size deliberately: one very tall typographic moment (the statement), one dense moment (the index/pricing table), short connective sections between.
- FAQ as an open, start-aligned two-column list of questions with answers visible (or a plain definition list), not an accordion; end the page with contact details set as information, not a coloured band.
- The four generated photos: use one, large and cropped hard to the grid, or none. A four-photo gallery is a template habit.

**Pricing presentation**
- One comparison table, plans as columns, rows grouped by category (seats, limits, support), hairline row rules, sticky header. Prices as the largest numerals on the page, tabular, Western digits, with the unit written out once ("ج.م / شهر").
- Define each plan in a few lines the way Odoo does, and state the rule that moves a company from one plan to the next.
- No highlighted "most popular" unless the owner decides one; no annual toggle unless annual pricing exists.
- State the two facts competitors bury, in a sentence under the table: the trial is 14 days, and payment is not online yet (say how it is arranged).

**Dashboard tables**
- Real `<table>` with a caption styled as the section heading; header row same height as body rows; two density presets (comfortable for company users, compact for platform admin).
- Text start-aligned; numbers, money and dates share one alignment edge chosen from a render (see open point in section 4); `tabular-nums` always; currency in the header.
- Hairline between rows, heavy rule under the header only; no zebra, no card around the table, no shadow. Row hover changes background value only.
- Identifying column (company name) sticky; truncation shows full text on hover/focus.

**Status display**
- Plain text in sentence case as the default ("نشط"، "تجريبي"، "موقوف"، "منتهي"), following the HMRC finding.
- Add a small geometric mark before the text whose **shape** changes with state (filled square = active, hollow square = trial, bar = suspended, cross = expired), so it survives greyscale and satisfies the "three of four cues" rule with shape + text + position.
- Reserve the single accent colour for the one state that needs action (expiring soon / expired). Everything else stays black on white.
- Show the fewest statuses possible; a row with nothing unusual shows no mark at all.

**Renewal / time display**
- Treat days remaining as the main numeral of the company profile: a very large tabular number with the unit beside it and the exact renewal date beneath in small text. No ring, no progress pie.
- In lists, a "days left" numeric column sorted ascending by default, with the accent applied only under a threshold the owner sets.
- Optional departure-board view for the platform admin: rows ordered by renewal date, date in the start rail, company, plan, days left. This is the timetable idea used where it is literally true.
- Never mix relative and absolute time without both: "باقي 12 يوم - 13 ديسمبر 2026".

**Empty states**
- Keep the table header and rules visible; inside, one sentence saying what is missing and one text link to create it. No illustration, no icon in a circle, no centred block.
- For a brand-new company, the empty dashboard should show the real next step and the trial end date, since those are the only true facts available.

**Copy tone (Egyptian Arabic)**
- Short, concrete, second person, the register of a competent colleague: say what happens, with the real number. Examples of shape (wording to be confirmed by the owner): «سجّل شركتك مرة واحدة، واشترك في النظام اللي محتاجه.» / «جرّب 14 يوم. من غير بيانات دفع.» / «الدفع مش أونلاين دلوقتي - هنتواصل معاك قبل ما التجربة تخلص.»
- Avoid the Arabic equivalents of filler: «حلول متكاملة»، «تجربة سلسة»، «ارتقِ بأعمالك»، «الأول في مصر». Avoid claims about customers, counts or rankings entirely.
- Legal pages and error messages can stay in simple Modern Standard Arabic; marketing and dashboard microcopy in Egyptian. Keep one term per concept (اشتراك، باقة، مقعد) across site and dashboard.
- Product names stay in Latin (AXOR, STARK) and are isolated for bidi; numbers always Western.
- Buttons name the action and its object («ابدأ التجربة»، «أضف عضو»), never «اكتشف المزيد».

**Checks the build should carry**
- Count the devices: heavy rules per page, places where section numbers appear, places where the accent appears. If any of them is "everywhere", it has become decoration.
- Look at every page in greyscale: status and hierarchy must still read.
- Compare screenshots side by side with Bosta, Zid and ShipBob; if the AXOR page could be swapped with theirs after a colour change, it is not different yet.

## Sources read

Fetched page text (F):
- https://bosta.co/ar-eg/home
- https://codexdesign.io/guides/ai-ui-design-tells
- https://www.aniq-ui.com/en/blog/arabic-fonts-for-web
- https://github.com/IBM/plex

Search-result text extracts (S):
- ShipBob: https://www.shipbob.com/about/ , https://www.shipbob.com/product/ , https://support.shipbob.com/s/article/Dashboard-Homepage ; look-alike: https://www.shipbobfulfillment.com/
- Flexport: https://www.flexport.com/ , https://www.flexport.com/products/flexport-platform/ , https://www.flexport.com/lp/flexport-europe/
- Shippo: https://goshippo.com/try-small-business-shipping , https://goshippo.com/about , https://goshippo.com/blog/shippos-new-brand-look , https://www.usagepricing.com/blueprint/shippo
- ShipStation: https://www.shipstation.com/pricing/
- Logiwa: https://www.logiwa.com/scaleable-warehouse-management-system/ , https://www.logiwa.com/industries/logistics-software , https://www.logiwa.com/company
- project44: https://www.project44.com/blog/meet-movement-by-project44/ , https://www.lilachbullock.com/project44-alternatives/
- Odoo: https://www.odoo.com/pricing
- Aramex: https://www.aramex.com/km/en/services-solutions/ecommercesme
- Zid/Salla (third party): https://mtajerhub.com/blog/zid-plans-prices-comparison , https://www.sauragency.com/ar/tools/salla-zid-calculator , https://halaorders.com/compare/zid
- GOV.UK: http://design-system.service.gov.uk/components/table/ , https://design-system.service.gov.uk/components/tag/ , https://design-system.service.gov.uk/components/task-list/ , https://design.tax.service.gov.uk/hmrc-design-patterns/status-tags-in-task-list-pages/ , https://ministryofjustice.github.io/bower-playground/GOV.UK/
- Carbon: https://v10.carbondesignsystem.com/patterns/status-indicator-pattern/ , https://v10.carbondesignsystem.com/components/data-table/usage/
- SBB: https://digital.sbb.ch/llms.txt , https://digital.sbb.ch/en/design-system/lyne/themes/ , https://segd.org/resources/design-manual-swiss-federal-railways/
- Vignelli/Unimark: https://skillmd.com/skills/mouadja02/vignelli-canon (a third-party summary of the Canon) , https://archive.org/stream/nycta-gs-manual/NYCTA%20GS%20Manual_djvu.txt , https://www.untappedcities.com/10-fun-facts-about-the-nyc-transit-authority-graphics-standard/
- Linear / pricing layouts: https://designmotionhq.com/patterns/reverse-engineered-linear , https://sailop.com/blog/pricing-page-anti-slop-15-layouts-2026
- AI tells: https://www.regards.design/blog/make-website-look-less-vibe-coded , https://www.twindesigns.tech/website-looks-ai-generated , https://systra.tools/guides/vibe-coding-without-ai-slop
- Fonts: https://www.fontarray.com/font/google-ibm-plex-sans-arabic , https://www.simplebuthow.com/fonts/ibm-plex-sans-arabic/ , https://www.simplebuthow.com/fonts/noto-sans-arabic/ , https://everythingfonts.com/font/noto-sans-arabic , https://fonts.adobe.com/variations/56927/eula , https://gitlab.abriment.com/vaajino/vaajino-api/-/blame/main/public/admin/fonts/OFL.txt , https://www.tremoloo.com/blog/best-arabic-fonts-app-ui , https://www.mshtechnologies.in/blog/arabic-web-fonts
- RTL: https://blog.thatinygiants.com/en/rtl-design-best-practices/ , https://skilld.dev/gh/heydamir/unslop/unslop/-/references/rtl.md , https://www.youssefmohamed.dev/blog/arabic-rtl-websites-and-apps , https://creative.com.eg/en/arabic-rtl-website-ux-rules/

Gaps: no rendered pages seen; Stripe, Vercel, Teenage Engineering, Braun/Vitsoe, Businessweek and Experimental Jetset not read; Zid/Salla official pages not read; licences for Readex Pro, Cairo and the fontsource package names for Alexandria/Vazirmatn/Readex Pro not confirmed at source.
