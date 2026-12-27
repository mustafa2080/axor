import { useRef, useState } from 'react'
import { DateText } from './Value.tsx'

/**
 * رابط دعوة بيظهر مرة واحدة ومعاه زرار نسخ. مفيش خدمة بريد متوصّلة، فاللي دعا هو اللي بيبعت الرابط بنفسه.
 * لو المتصفح منع النسخ: النص بيتعلّم عليه عشان يتنسخ باليد.
 */
export function CopyLink({ link, email, expiresAt }: { link: string; email: string; expiresAt: string }) {
  const field = useRef<HTMLInputElement>(null)
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setState('copied')
    } catch {
      field.current?.focus()
      field.current?.select()
      setState('manual')
    }
  }

  return (
    <div className="copy-link">
      <p className="modal-text">
        ابعت الرابط ده لـ <bdi className="ltr">{email}</bdi>. هيختار كلمة سره بنفسه ويدخل على طول.
      </p>
      <div className="copy-link-row">
        <input ref={field} className="ltr" readOnly value={link} aria-label="رابط الدعوة" onFocus={(event) => event.target.select()} />
        <button type="button" className="btn btn-primary" onClick={() => void copy()}>
          {state === 'copied' ? 'اتنسخ' : 'انسخ الرابط'}
        </button>
      </div>
      <p className="field-hint" role="status">
        {state === 'manual' ? 'المتصفح منع النسخ. الرابط متعلّم عليه، انسخه باليد.' : null}
        {state !== 'manual' ? (
          <>
            صالح لمرة واحدة لحد <DateText value={expiresAt} />. مش هيظهر تاني بعد ما تقفل النافذة.
          </>
        ) : null}
      </p>
    </div>
  )
}
