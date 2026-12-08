import { daysPhrase } from '../lib/day-ruler.ts'
import { ThemeToggle } from '../components/ThemeToggle.tsx'
import { Banner, BrandMark, Chip, CircuitTrace, DataTable, DayRulerCountdown, DayRulerMark, DayRulerStrip, EmptyState, ErrorNote, Field, Figure, GlowButton, GlowLink, GridBackdrop, HairlineDivider, Loading, Numeral, PageHeader, Pager, Panel, Section, Select, Status } from '../components/ui.tsx'
import type { Column, StatusKind } from '../components/ui.tsx'
import * as icons from '../components/icons.tsx'
import type { IconProps } from '../components/icons.tsx'

const { CloseIcon, IconBrainCircuit, IconCheck, IconForward, IconShieldCheck, IconTruck, IconWarehouse } = icons
/** كل الأيقونات بالاسم الجديد (`Icon*`) لشبكة العرض. */
const ICON_LIST = Object.entries(icons).filter(([name]) => name.startsWith('Icon')) as Array<[string, (props: IconProps) => React.JSX.Element]>

// ورقة الأنماط الحيّة (ADR-0057): كل مكوّنات الأساس في صفحة واحدة للمراجعة باللقطات.
// كل الصفوف والأرقام هنا عيّنات مكتوب عليها إنها عيّنات، ومفيش منها حاجة في build الإنتاج.

interface SampleRow {
  id: string
  name: string
  plan: string
  seats: number | null
  price: number | null
  status: StatusKind
  word: string
  renewsIn: number | null
}

const SAMPLE_ROWS: SampleRow[] = [
  { id: 's1', name: 'شركة عيّنة 1', plan: 'باقة عيّنة أ', seats: 12, price: 1500, status: 'active', word: 'نشط', renewsIn: 23 },
  { id: 's2', name: 'شركة عيّنة 2', plan: 'باقة عيّنة ب', seats: 250, price: 12000, status: 'pending', word: 'تجربة', renewsIn: 5 },
  { id: 's3', name: 'شركة عيّنة 3', plan: 'باقة عيّنة أ', seats: 8, price: 1500, status: 'attention', word: 'يتجدد قريب', renewsIn: 0 },
  { id: 's4', name: 'شركة عيّنة 4', plan: 'باقة عيّنة ج', seats: 1040, price: 48000, status: 'danger', word: 'متأخر', renewsIn: -3 },
  { id: 's5', name: 'شركة عيّنة 5', plan: 'باقة عيّنة ب', seats: null, price: null, status: 'ended', word: 'ملغي', renewsIn: null },
]

const COLUMNS: Column<SampleRow>[] = [
  { key: 'name', header: 'الشركة', cell: (row) => row.name },
  { key: 'plan', header: 'الباقة', cell: (row) => row.plan },
  { key: 'status', header: 'الحالة', cell: (row) => <Status kind={row.status}>{row.word}</Status> },
  { key: 'seats', header: 'المقاعد', numeric: true, cell: (row) => <Numeral value={row.seats} /> },
  { key: 'price', header: 'السعر الشهري (ج.م)', numeric: true, cell: (row) => <Numeral value={row.price} /> },
  {
    key: 'actions',
    header: 'إجراءات',
    actions: true,
    cell: () => (
      <>
        <button type="button" className="btn-link">
          فتح
        </button>
        <button type="button" className="btn-link btn-link-danger">
          تعليق
        </button>
      </>
    ),
  },
]

const SCALE: Array<[string, string, string]> = [
  ['display-1 · 8xl', 'display-1', 'مُدّة التجربة'],
  ['display-2 · 7xl', 'display-2', 'سجّل شركتك في STARK'],
  ['heading-1 · 6xl', 'heading-1', 'أنظمة شركتك في مكان واحد'],
  ['heading-2 · 5xl', 'heading-2', 'الباقات والأسعار لكل نظام'],
  ['heading-3 · 4xl', 'heading-3', 'الأسئلة الشائعة عن التجربة'],
  ['heading-4 · 3xl', 'heading-4', 'أعضاء الشركة والمقاعد'],
  ['heading-5 · 2xl', 'heading-5', 'تجديد الاشتراك في STARK'],
  ['heading-6 · xl', 'heading-6', 'بيانات الحساب'],
  ['lead-1 · xl', 'lead-1', 'سجّل شركتك مرة واحدة، واختار الأنظمة والباقات اللي تناسبك، وابدأ بتجربة مجانية.'],
  ['body-3 · base', 'body-3', 'النص العادي: حساب واحد للشركة، وكل نظام ليه اشتراكه وباقته وتاريخ تجديده. STARK 2026.'],
  ['body-6 · sm', 'body-6', 'النص الصغير: آخر تحديث 1 ديسمبر 2026، الساعة 10:30 ص.'],
  ['caption-5 · xs', 'caption-5', 'أصغر مقاس: ملاحظات قانونية وحقوق.'],
]

export function StyleGuide() {
  return (
    <main className="page">
      <div className="sg-title sg-row">
        <BrandMark />
        <ThemeToggle />
      </div>
      <PageHeader
        title="ورقة الأنماط"
        text="أساس اتجاه «AI Navy» لـ AXOR: الخط، الألوان، الأيقونات، الزخارف، والمكوّنات المشتركة. كل البيانات هنا عيّنات للمراجعة."
        figure={{ value: 5, unit: 'صفوف', label: 'عيّنات في الجدول' }}
      />

      <Section label="سلّم الخط" note="IBM Plex Sans Arabic بأوزان 400 و500 و600، و700 لعناوين العرض.">
        <dl className="sg-scale">
          {SCALE.map(([name, className, sample]) => (
            <div key={name}>
              <dt className="ltr">{name}</dt>
              <dd className={className}>{sample}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section label="الألوان" note="كحلي داكن، سماوي واحد للإبراز، وألوان حالة وظيفية. نفس الأدوار في الوضعين.">
        <ul className="sg-swatches">
          {[
            ['sg-bg', 'الصفحة'],
            ['sg-bg-deep', 'العميق (footer)'],
            ['sg-surface', 'السطح'],
            ['sg-surface-2', 'المرفوع'],
            ['sg-surface-3', 'المختار'],
            ['sg-text', 'النص'],
            ['sg-muted', 'النص الثانوي'],
            ['sg-rule', 'الخط الزخرفي'],
            ['sg-rule-soft', 'فاصل الصفوف'],
            ['sg-field', 'حد الحقل'],
            ['sg-accent', 'الإبراز'],
            ['sg-accent-hover', 'الإبراز عند المرور'],
            ['sg-accent-fill', 'تعبئة الزرار'],
            ['sg-danger', 'الخطر'],
            ['sg-ok', 'تمام'],
            ['sg-warn', 'تنبيه'],
          ].map(([className, name]) => (
            <li key={className}>
              <span className={`sg-swatch ${className}`} />
              {name}
            </li>
          ))}
        </ul>
      </Section>

      <Section label="الأزرار والروابط" note="كبسولة. الرئيسي مصمت، والتوهّج للدعوة العامة بس.">
        <div className="sg-stack">
          <div className="sg-row">
            <button type="button" className="btn btn-primary">
              حفظ
            </button>
            <button type="button" className="btn btn-secondary">
              إلغاء
            </button>
            <button type="button" className="btn btn-danger">
              إلغاء الاشتراك
            </button>
            <button type="button" className="btn-link">
              التالي
            </button>
            <p className="muted">
              نص عادي وفيه <a href="#top">رابط وسط النص</a> تحته خط.
            </p>
          </div>
          <div className="sg-row">
            <button type="button" className="btn btn-primary btn-small">
              حفظ
            </button>
            <button type="button" className="btn btn-small">
              إلغاء
            </button>
            <button type="button" className="btn btn-primary" disabled>
              حفظ
            </button>
            <button type="button" className="btn" disabled>
              إلغاء
            </button>
            <button type="button" className="btn btn-primary" aria-busy="true">
              جاري الحفظ…
            </button>
            <button type="button" className="btn btn-lg btn-primary">
              ابدأ تجربتك
              <IconForward size={20} />
            </button>
          </div>
          <div className="sg-row">
            <GlowLink href="#top">ابدأ تجربتك</GlowLink>
            <GlowButton breathe>اكتشف الأنظمة</GlowButton>
          </div>
        </div>
      </Section>

      <Section label="الشريط الداكن" note="band-dark: بيفضل كحلي في الوضع الفاتح كمان (الهيرو، رأس الصفحات العامة، الـ footer).">
        <div className="band-dark has-backdrop sg-band">
          <GridBackdrop />
          <p className="latin-caps caption-1 muted">Sample tagline slot</p>
          <h2 className="heading-2">
            أنظمة شركتك <span className="accent-line">في مكان واحد</span>
          </h2>
          <p className="lead-2 muted">عيّنة للشكل بس: عنوان بسطر إبراز متوهّج، شبكة خلفية، خط دايرة، وزرار الدعوة.</p>
          <div className="sg-row">
            <GlowLink href="#top" breathe>
              ابدأ تجربتك
            </GlowLink>
            <Chip tone="fill">تجربة مجانية (عيّنة)</Chip>
            <Chip tone="accent">من غير بطاقة (عيّنة)</Chip>
          </div>
          <CircuitTrace variant="corner" draw className="sg-trace" />
        </div>
      </Section>

      <Section label="الألواح والشرايح" note="panel للّوحات، وpanel-holo (علامة الركن والتوهّج مع المرور) للصفحات العامة.">
        <div className="sg-panels">
          <Panel holo as="article">
            <IconTruck size={40} className="sg-accent-icon" />
            <h3 className="panel-title">لوح هولوجرام (عيّنة)</h3>
            <p className="panel-text">أيقونة 40px، عنوان، وسطرين نص. الحد بينوّر مع المرور.</p>
            <div className="sg-row">
              <Chip>شريحة</Chip>
              <Chip tone="accent">إبراز</Chip>
            </div>
          </Panel>
          <Panel holo as="article">
            <IconWarehouse size={40} className="sg-accent-icon" />
            <h3 className="panel-title">لوح هولوجرام تاني (عيّنة)</h3>
            <p className="panel-text">نفس الشكل بالظبط، عشان الصف يبان متسق.</p>
            <div className="sg-row">
              <Chip tone="muted">هادي</Chip>
              <Chip tone="danger">خطر</Chip>
            </div>
          </Panel>
          <Panel as="article">
            <IconShieldCheck size={24} className="sg-accent-icon" />
            <h3 className="panel-title">لوح عادي (عيّنة)</h3>
            <p className="panel-text">للّوحات الداخلية: من غير علامة ركن ولا توهّج.</p>
            <p className="sg-row">
              <IconCheck /> سطر بأيقونة 16px
            </p>
          </Panel>
        </div>
      </Section>

      <Section label="الأيقونات" note="Lucide: خطية، سُمك 1.5، بلون النص. المقاسات 16 و20 و24 و40.">
        <div className="sg-stack">
          <div className="sg-row sg-row-end">
            <IconBrainCircuit size={16} />
            <IconBrainCircuit size={20} />
            <IconBrainCircuit size={24} />
            <IconBrainCircuit size={40} />
          </div>
          <ul className="sg-icons">
            {ICON_LIST.map(([name, Icon]) => (
              <li key={name}>
                <Icon size={24} />
                <span className="ltr caption-5">{name}</span>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section label="الزخارف" note="خط الدايرة الكهربية بأشكاله التلاتة، وفاصل الأقسام. للصفحات العامة بس.">
        <div className="sg-stack">
          <CircuitTrace variant="corner" />
          <div className="sg-full">
            <CircuitTrace variant="line" />
          </div>
          <div className="sg-full">
            <CircuitTrace variant="steps" />
          </div>
          <div className="sg-full">
            <HairlineDivider />
          </div>
        </div>
      </Section>

      <Section label="النماذج" note="العنوان فوق الحقل، والمساعدة والخطأ تحته.">
        <div className="form">
          <Field label="اسم الشركة" hint="زي ما هو في السجل التجاري.">
            <input defaultValue="شركة عيّنة 1" />
          </Field>
          <Field label="البريد الإلكتروني" error="اكتب بريد إلكتروني صحيح.">
            <input className="ltr" defaultValue="sample@" />
          </Field>
          <Field label="الباقة">
            <Select defaultValue="a">
              <option value="a">باقة عيّنة أ</option>
              <option value="b">باقة عيّنة ب</option>
            </Select>
          </Field>
          <Field label="ملاحظات">
            <textarea rows={3} placeholder="اختياري" />
          </Field>
          <fieldset className="fieldset">
            <legend>الإشعارات</legend>
            <label className="check">
              <input type="checkbox" defaultChecked /> قبل التجديد بـ 7 أيام
            </label>
            <label className="check">
              <input type="radio" name="sg-radio" defaultChecked /> بريد إلكتروني
            </label>
            <label className="check">
              <input type="radio" name="sg-radio" /> من غير إشعار
            </label>
          </fieldset>
          <div className="form-actions">
            <button type="button" className="btn btn-primary">
              حفظ
            </button>
            <button type="button" className="btn">
              إلغاء
            </button>
          </div>
        </div>
      </Section>

      <Section label="الجدول" note="أعمدة الأرقام محاذية لليمين الفعلي عشان الآحاد تتراص.">
        <DataTable caption="شركات (عيّنات)" count={SAMPLE_ROWS.length} columns={COLUMNS} rows={SAMPLE_ROWS} rowKey={(row) => row.id} />
        <Pager from={1} to={5} total={20014} onNext={() => undefined} />
      </Section>

      <Section label="الحالات" note="دايرة 8px والكلمة دايماً موجودة.">
        <div className="sg-row">
          <Status kind="active">نشط</Status>
          <Status kind="pending">تجربة</Status>
          <Status kind="attention">يتجدد قريب</Status>
          <Status kind="danger">متأخر</Status>
          <Status kind="ended">ملغي</Status>
        </div>
      </Section>

      <Section label="الأرقام" note="الخط المضغوط للأرقام اللي هي بيانات بس.">
        <div className="sg-row sg-row-end">
          <Figure value={20014} label="الشركات (عيّنة)" size="xl" />
          <Figure value={9} unit="أيام" label="باقي على التجديد (عيّنة)" size="lg" />
          <Figure value="1,500" unit="ج.م / شهر" label="السعر (عيّنة)" />
          <Figure value={12} unit="من 25" label="المقاعد (عيّنة)" size="sm" />
          <Figure value={null} label="قيمة غايبة" size="sm" />
        </div>
      </Section>

      <Section label="مسطرة الأيام" note="عدّ تنازلي على مقياس 30 يوم، وشريط التجديدات. الأيام أرقام من الخادم.">
        <div className="sg-stack">
          <div className="sg-row sg-row-end">
            <DayRulerCountdown daysRemaining={9} endLabel="10 ديسمبر 2026" />
            <DayRulerCountdown daysRemaining={0} endLabel="1 ديسمبر 2026" size="md" />
            <DayRulerCountdown daysRemaining={-3} endLabel="28 نوفمبر 2026" size="md" />
          </div>
          <div className="sg-row sg-row-end">
            <DayRulerCountdown daysRemaining={212} endLabel="1 يوليو 2027" size="md" />
            <DayRulerCountdown daysRemaining={null} />
            <DayRulerCountdown daysRemaining={12} status="cancelled" endLabel="13 ديسمبر 2026" />
          </div>
          <div className="table-wrap sg-full">
            <table className="table sg-strip-table">
              <caption className="table-caption">تجديدات الـ 30 يوم الجاية (عيّنات)</caption>
              <thead>
                <tr>
                  <th scope="col">الشركة</th>
                  <th scope="col">التجديد</th>
                  <th scope="col">
                    <DayRulerStrip days={30} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {SAMPLE_ROWS.map((row) => (
                  <tr key={row.id}>
                    <td>{row.name}</td>
                    <td>
                      <DayRulerMarkWords day={row.renewsIn} />
                    </td>
                    <td>
                      <DayRulerMark day={row.renewsIn} days={30} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Section>

      <Section label="فاضي، تحميل، خطأ">
        <div className="sg-stack">
          <div className="sg-full">
            <EmptyState title="مفيش اشتراكات لسه." text="ابدأ تجربة مجانية لأي نظام متاح، وهتلاقيها هنا.">
              <button type="button" className="btn btn-primary">
                ابدأ تجربة
              </button>
            </EmptyState>
          </div>
          <div className="sg-full">
            <Loading shape="table" />
          </div>
          <ErrorNote message="ما قدرناش نحمّل الاشتراكات. جرّب تاني بعد شوية." />
          <p className="notice notice-good">تم حفظ التغييرات.</p>
          <p className="notice notice-warn">الاشتراك هيتجدد خلال 3 أيام (عيّنة).</p>
          <div className="sg-full">
            <Banner message="مفيش اتصال بالإنترنت. التغييرات مش هتتحفظ لحد ما الاتصال يرجع." />
          </div>
        </div>
      </Section>

      <Section label="النافذة" note="لوح بزوايا 14px وعمق، العنوان على البداية، والإجراء الرئيسي أول واحد.">
        <dialog open className="modal sg-dialog" aria-labelledby="sg-dialog-title">
          <div className="modal-body">
            <header className="modal-header">
              <h2 id="sg-dialog-title">تعليق الشركة</h2>
              <button type="button" className="icon-btn" aria-label="إغلاق">
                <CloseIcon />
              </button>
            </header>
            <div className="form">
              <p className="modal-subject">شركة عيّنة 4</p>
              <p className="modal-text">أعضاء الشركة مش هيقدروا يدخلوا لحد ما التعليق يتشال. الاشتراكات بتفضل زي ما هي.</p>
              <Field label="كلمة السر بتاعتك" hint="للتأكيد إنك إنت.">
                <input type="password" className="ltr" autoComplete="off" />
              </Field>
              <div className="modal-actions">
                <button type="button" className="btn btn-danger">
                  تعليق الشركة
                </button>
                <button type="button" className="btn">
                  إلغاء
                </button>
              </div>
            </div>
          </div>
        </dialog>
      </Section>
    </main>
  )
}

/** الجملة المكتوبة جنب علامة الشريط (نفس اللي لقارئ الشاشة). */
function DayRulerMarkWords({ day }: { day: number | null }) {
  if (day === null) return <span className="muted">من غير تاريخ</span>
  if (day < 0) return <Status kind="danger">متأخر {daysPhrase(-day)}</Status>
  if (day === 0) return <Status kind="attention">اليوم</Status>
  return (
    <>بعد {daysPhrase(day)}</>
  )
}
