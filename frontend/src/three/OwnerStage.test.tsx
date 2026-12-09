import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Loading } from '../components/ui.tsx'
import OwnerStage from './OwnerStage.tsx'

// vitest بيشتغل في node: مفيش window ولا WebGL، فالمجسّم ما بيترسمش وما بيسيبش لوحة فاضية، والقايمة والأرقام هي اللي بتفضل.
describe('OwnerStage without a browser', () => {
  const rows = [
    { key: 'active', value: 12, kind: 'active' as const },
    { key: 'closed', value: 0, kind: 'ended' as const },
  ]

  it('renders nothing, so no empty panel is left behind', () => {
    expect(renderToStaticMarkup(<OwnerStage companies={rows} subscriptions={rows} />)).toBe('')
  })

  it('leaves no stage block in the overview loading skeleton', () => {
    const html = renderToStaticMarkup(<Loading shape="overview" />)
    expect(html).not.toContain('skeleton-stage')
    expect(html).toContain('skeleton-pair')
  })
})
