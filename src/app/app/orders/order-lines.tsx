'use client'

import { NoteIcon } from '@/components/icons'
import { useStaffLang, useT } from '@/components/staff-text'
import { localized } from '@/lib/i18n'
import type { OrderLine } from '@/lib/orders/schemas'

/** An order's lines for staff: quantity × name (in the staff member's language when the dish has one), options and the customer's note. */
export function OrderLines({ items, dark = false }: { items: OrderLine[]; dark?: boolean }) {
  const t = useT()
  const lang = useStaffLang()
  return (
    <ul className={`divide-y ${dark ? 'divide-[#1F2937]' : 'divide-line'}`}>
      {items.map((item, index) => (
        <li key={index} className="py-2 first:pt-0 last:pb-0">
          <span className={`block ${dark ? 'text-lg text-slate-50' : 'text-sm text-ink'}`}>
            <span className="font-bold tabular-nums">{item.qty} ×</span>{' '}
            <span className="font-semibold">{localized(lang, item.nameEn, item.nameBn)}</span>
          </span>
          {item.options.length > 0 && (
            <span className={`block text-sm ${dark ? 'pl-8 text-slate-400' : 'text-neutral-500'}`}>
              {item.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(' • ')}
            </span>
          )}
          {item.note && (
            <span
              className={`mt-1 ${dark ? 'ml-8' : ''} inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-sm ${
                dark ? 'border-amber-500/70 text-amber-300' : 'border-amber-300 bg-amber-50 text-amber-800'
              }`}
            >
              <NoteIcon className="h-3.5 w-3.5" />
              {t.orders.note(item.note)}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}
