import { useState } from 'react'
import type { ReactNode } from 'react'
import type { DownloadedFile } from '../api/client.ts'
import { ErrorNote, Loading, Status } from '../components/ui.tsx'
import type { LoadingShape } from '../components/ui.tsx'
import type { DistributionRow } from '../lib/dashboard.ts'
import { formatNumber } from '../lib/format.ts'
import { errorMessage } from '../lib/labels.ts'
import type { LoadState } from './useLoad.ts'

/** حالات القراءة لأي جزء: هيكل تحميل، أو خطأ ومعاه «إعادة المحاولة»، أو المحتوى. */
export function LoadGate<T>({
  state,
  retry,
  shape = 'table',
  children,
}: {
  state: LoadState<T>
  retry: () => void
  shape?: LoadingShape
  children: (data: T) => ReactNode
}) {
  if (state.status === 'loading') return <Loading shape={shape} />
  if (state.status === 'error') {
    return (
      <div className="load-error">
        <ErrorNote message={state.message} />
        <button type="button" className="btn btn-small" onClick={retry}>
          إعادة المحاولة
        </button>
      </div>
    )
  }
  return <>{children(state.data)}</>
}

/** بينزّل الملف من الذاكرة باسم ثابت. الرابط المؤقت بيتلغى بعد الضغط. */
function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * زرار تصدير CSV. التصدير طلب موثّق (مش رابط)، وبيتسجّل في سجل التدقيق. بعد التنزيل بيقول كام صف نزل،
 * ولو الملف اتقطع عند حد التصدير بيقول كده صريح.
 */
export function ExportButton({ filename, run }: { filename: string; run: () => Promise<DownloadedFile> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function download() {
    if (busy) return
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      const file = await run()
      saveBlob(file.blob, filename)
      const rows = file.total === null ? 'الملف نزل.' : `نزل ${formatNumber(file.total)} صف.`
      setDone(file.truncated ? `${rows} الملف اتقطع عند الحد الأقصى للتصدير.` : rows)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="export">
      <button type="button" className="btn" onClick={() => void download()} disabled={busy} aria-busy={busy}>
        {busy ? 'جاري التصدير…' : 'تصدير CSV'}
      </button>
      <span role="status" aria-live="polite" className="export-note">
        {done}
      </span>
      <ErrorNote message={error} />
    </div>
  )
}

/**
 * خط التوزيع: طوله بنسبة القيمة، وشكله بيختلف مع الحالة (مليان، مفرّغ، خط رفيع) فالصفوف بتتفرّق من غير لون.
 * SVG بخصائص هندسية بس (من غير style) عشان الـ CSP. الخط بيبدأ من حافة البداية (اليمين في RTL).
 */
function DistributionBar({ row }: { row: DistributionRow }) {
  // أقل طول ظاهر 2% (القيمة الصغيرة ما تبقاش نقطة)، وتخانة واحدة لكل الحالات: الشكل (مليان/مفرّغ) واللون هم الفرق.
  const width = row.share === 0 ? 0 : Math.max(row.share, 2)
  const x = 100 - width
  return (
    <svg className="dist-bar" viewBox="0 0 100 8" width="100" height="8" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <line className="dist-track" x1="0" x2="100" y1="7.5" y2="7.5" />
      {width === 0 ? null : row.kind === 'pending' ? (
        <rect className="dist-fill dist-fill-pending" x={x + 0.5} y="0.5" width={width - 1} height="7" />
      ) : (
        <rect className={`dist-fill dist-fill-${row.kind}`} x={x} y="0" width={width} height="8" />
      )}
    </svg>
  )
}

/** توزيع حسب الحالة: علامة الحالة وكلمتها، خط بطول نسبتها، والعدد. قائمة عادية لقارئ الشاشة. */
export function Distribution({ label, rows }: { label: string; rows: readonly DistributionRow[] }) {
  return (
    <ul className="dist" aria-label={label}>
      {rows.map((row) => (
        <li key={row.key} className="dist-row">
          <Status kind={row.kind}>{row.label}</Status>
          <DistributionBar row={row} />
          <span className="numeral dist-value">{formatNumber(row.value)}</span>
        </li>
      ))}
    </ul>
  )
}
