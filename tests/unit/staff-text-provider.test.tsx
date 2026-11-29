import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import { StaffTextProvider, useStaffLang, useT } from '@/components/staff-text'

function Probe() {
  const t = useT()
  return <span>{`${useStaffLang()}|${t.nav.kitchen}|${t.common.minutes(5)}`}</span>
}

describe('StaffTextProvider', () => {
  it('gives Bangla texts inside a Bangla provider, marking the language', () => {
    const html = renderToString(
      <StaffTextProvider lang="bn">
        <Probe />
      </StaffTextProvider>,
    )
    expect(html).toContain('bn|কিচেন|5 মিনিট')
    expect(html).toContain('lang="bn"')
  })
  it('falls back to English outside a provider (admin panel)', () => {
    expect(renderToString(<Probe />)).toContain('en|Kitchen|5 min')
  })
})
