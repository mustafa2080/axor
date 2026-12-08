import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../api/client.ts'
import { reactivateTenant, suspendTenant } from '../api/tenants.ts'
import type { AdminTenant } from '../api/tenants.ts'
import { ErrorNote, Field, Modal } from '../components/ui.tsx'
import { errorMessage } from '../lib/labels.ts'
import { REASON_MAX, normalizeReason } from '../lib/member-rules.ts'

export type TenantAction = 'suspend' | 'reactivate'

/**
 * تعليق شركة أو إعادة تفعيلها. التعليق بسبب إجباري وكلمة سر المنفّذ تاني (step-up، ADR-0034)؛ كلمة السر
 * بتتمسح من الحالة أول ما النافذة تتقفل أو الطلب يخلص. مشتركة بين قائمة الشركات وملف الشركة.
 */
export function TenantActionModal({
  action,
  tenant,
  onDone,
  onClose,
}: {
  action: TenantAction
  tenant: { id: string; name: string }
  onDone: (updated: AdminTenant) => void
  onClose: () => void
}) {
  const suspending = action === 'suspend'
  const [reason, setReason] = useState('')
  const [password, setPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)

  function close() {
    setPassword('')
    onClose()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (inFlight.current) return
    const normalized = normalizeReason(reason)
    if (suspending && normalized === null) {
      setError('اكتب سبب التعليق (من 3 لـ 500 حرف).')
      return
    }
    if (!suspending && reason.trim() !== '' && normalized === null) {
      setError('السبب لازم يكون من 3 لـ 500 حرف، أو سيبه فاضي.')
      return
    }
    if (suspending && password === '') {
      setError(null)
      setPasswordError('اكتب كلمة السر بتاعتك.')
      document.getElementById('suspend-password')?.focus()
      return
    }
    inFlight.current = true
    setBusy(true)
    setError(null)
    setPasswordError(null)
    try {
      const updated = suspending ? await suspendTenant(tenant.id, normalized ?? '', password) : await reactivateTenant(tenant.id, normalized)
      onDone(updated)
      close()
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'INVALID_CURRENT_PASSWORD') {
        setPassword('')
        setPasswordError('كلمة السر غير صحيحة')
        document.getElementById('suspend-password')?.focus()
      } else {
        setError(errorMessage(caught, 'tenant'))
      }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <Modal title={suspending ? 'تعليق شركة' : 'إعادة تفعيل شركة'} onClose={close}>
      <form noValidate onSubmit={(event) => void submit(event)} className="form">
        <p className="modal-subject">{tenant.name}</p>
        {suspending ? (
          <p className="notice notice-warn">التعليق بيمنع كل مستخدمي الشركة من الدخول فوراً، والسبب بيتسجّل في سجل التدقيق.</p>
        ) : (
          <p className="notice">مستخدمو الشركة هيقدروا يدخلوا تاني على طول.</p>
        )}
        <Field label={suspending ? 'سبب التعليق' : 'السبب (اختياري)'} hint="من 3 لـ 500 حرف.">
          <input type="text" value={reason} maxLength={REASON_MAX} required={suspending} onChange={(event) => setReason(event.target.value)} />
        </Field>
        {suspending ? (
          <Field label="كلمة السر بتاعتك للتأكيد" error={passwordError}>
            <input
              id="suspend-password"
              type="password"
              autoComplete="current-password"
              value={password}
              required
              aria-invalid={passwordError !== null}
              onChange={(event) => {
                setPassword(event.target.value)
                setPasswordError(null)
              }}
            />
          </Field>
        ) : null}
        <ErrorNote message={error} />
        <div className="modal-actions">
          <button type="submit" className={suspending ? 'btn btn-danger' : 'btn btn-primary'} disabled={busy} aria-busy={busy}>
            {busy ? 'جاري التنفيذ…' : suspending ? 'تأكيد التعليق' : 'تأكيد'}
          </button>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            إلغاء
          </button>
        </div>
      </form>
    </Modal>
  )
}
