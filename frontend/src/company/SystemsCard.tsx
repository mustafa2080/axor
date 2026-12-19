import { useEffect, useState } from 'react'
import { listMySystems, openSystem } from '../api/company.ts'
import type { LinkedSystem } from '../api/company.ts'
import { ErrorNote, Section, Status } from '../components/ui.tsx'
import { textOrEmpty } from '../lib/format.ts'
import { openErrorMessage, postToSystem } from '../lib/linked-systems.ts'

/** قائمة الأنظمة المربوطة. `opening` = كود النظام اللي بيتفتح دلوقتي. */
export function SystemsList({
  systems,
  opening,
  error,
  onOpen,
}: {
  systems: LinkedSystem[]
  opening: string | null
  error: string | null
  onOpen: (code: string) => void
}) {
  if (systems.length === 0) return null
  return (
    <>
      {systems.map((system) => {
        const name = textOrEmpty(system.name)
        return (
          <Section
            key={system.code}
            label={name}
            rail={
              <div className="rail-meta">
                <Status kind={system.access ? 'active' : 'ended'}>{system.access ? 'الوصول مفتوح' : 'الوصول مقفول'}</Status>
                {system.canOpen ? (
                  <div className="rail-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={opening !== null}
                      aria-busy={opening === system.code}
                      onClick={() => onOpen(system.code)}
                    >
                      {opening === system.code ? 'جاري الفتح…' : 'افتح النظام'}
                      <span className="sr-only"> {name}</span>
                    </button>
                  </div>
                ) : null}
              </div>
            }
          >
            <p className="section-empty">
              {!system.access
                ? 'الاشتراك مش فعّال. بياناتك في النظام محفوظة، وترجع لها لما الاشتراك يتجدد.'
                : system.canOpen
                  ? 'بتدخل النظام بحسابك هنا، من غير كلمة سر تانية.'
                  : 'فتح النظام لمالك الشركة ومديرها.'}
            </p>
          </Section>
        )
      })}
      <ErrorNote message={error} />
    </>
  )
}

/** الأنظمة المربوطة اللي الشركة مشتركة فيها. لو مفيش، أو الطلب فشل، الكارت ما بيظهرش والصفحة شغّالة. */
export function SystemsCard() {
  const [systems, setSystems] = useState<LinkedSystem[]>([])
  const [opening, setOpening] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    listMySystems().then(
      (items) => {
        if (active) setSystems(Array.isArray(items) ? items : [])
      },
      () => {
        if (active) setSystems([])
      },
    )
    return () => {
      active = false
    }
  }, [])

  async function open(code: string) {
    setOpening(code)
    setError(null)
    try {
      const target = await openSystem(code)
      postToSystem(target.action, target.code)
    } catch (failure) {
      setError(openErrorMessage(failure))
      setOpening(null)
    }
  }

  return <SystemsList systems={systems} opening={opening} error={error} onOpen={(code) => void open(code)} />
}
