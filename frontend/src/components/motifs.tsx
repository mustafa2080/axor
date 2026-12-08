// زخارف اتجاه «AI Navy» (ADR-0057، المرجع docs/design/ai-navy-direction.md قسم 3 «Motifs»). كلها زينة:
// aria-hidden، من غير أي inline style (الـ CSP)، والألوان والحركة من motifs.css. للصفحات العامة بس؛ اللوحات
// الداخلية هادية ومن غير زخارف متحركة.

/**
 * شبكة خطوط خفيفة ورا المحتوى، بتبهت ناحية الأطراف. حطها أول ابن جوه عنصر عليه `has-backdrop`
 * (بيخلّيه position: relative ويعزل ترتيب الطبقات)، والمحتوى بعدها.
 */
export function GridBackdrop({ className }: { className?: string }) {
  return <div className={className === undefined ? 'grid-backdrop' : `grid-backdrop ${className}`} aria-hidden="true" />
}

export type CircuitTraceVariant = 'corner' | 'line' | 'steps'

interface TraceShape {
  viewBox: string
  width: number
  height: number
  paths: string[]
  nodes: Array<[number, number]>
}

/** الأشكال: خصائص هندسية بس. `pathLength="1"` على كل مسار، فالرسم بيتحرّك بـ stroke-dashoffset من 1 لـ 0 في الـ CSS. */
const TRACE_SHAPES: Record<CircuitTraceVariant, TraceShape> = {
  // خطوط دايرة كهربية طالعة من ركن (زي ركن الصورة المرجعية).
  corner: {
    viewBox: '0 0 240 160',
    width: 240,
    height: 160,
    paths: ['M0 140H70L100 110H170', 'M0 100H40L80 60H150L170 40H240', 'M30 160V130L60 100', 'M120 160V134L146 108H210'],
    nodes: [
      [170, 110],
      [240, 40],
      [60, 100],
      [210, 108],
    ],
  },
  // خط أفقي واحد بانحناءة (فاصل أو ذيل للـ footer).
  line: {
    viewBox: '0 0 480 24',
    width: 480,
    height: 24,
    paths: ['M0 12H150L162 4H300L312 12H480'],
    nodes: [
      [150, 12],
      [312, 12],
      [480, 12],
    ],
  },
  // خط بيوصل تلات محطات (خطوات «ازاي تبدأ»).
  steps: {
    viewBox: '0 0 600 24',
    width: 600,
    height: 24,
    paths: ['M12 12H588'],
    nodes: [
      [12, 12],
      [300, 12],
      [588, 12],
    ],
  },
}

/**
 * خط دايرة كهربية: SVG بخصائص هندسية بس. `draw` بيرسم الخط مرة واحدة (keyframe `trace`)؛ من غيره، ومع
 * «تقليل الحركة»، الخط مرسوم كامل من الأول.
 */
export function CircuitTrace({ variant = 'corner', draw = false, className }: { variant?: CircuitTraceVariant; draw?: boolean; className?: string }) {
  const shape = TRACE_SHAPES[variant]
  const classes = ['circuit-trace', `circuit-trace-${variant}`, draw ? 'circuit-trace-draw' : '', className ?? ''].filter((part) => part !== '').join(' ')
  return (
    <svg className={classes} viewBox={shape.viewBox} width={shape.width} height={shape.height} fill="none" aria-hidden="true" focusable="false">
      {shape.paths.map((d) => (
        <path key={d} className="circuit-trace-path" d={d} pathLength="1" />
      ))}
      {shape.nodes.map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} className="circuit-trace-node" cx={cx} cy={cy} r="3" />
      ))}
    </svg>
  )
}

/** فاصل أقسام: خط شعري سماوي بيبهت عند الطرفين (`--grad-hairline`). */
export function HairlineDivider({ className }: { className?: string }) {
  return <hr className={className === undefined ? 'hairline-divider' : `hairline-divider ${className}`} aria-hidden="true" />
}
