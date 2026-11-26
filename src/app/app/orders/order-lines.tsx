import type { OrderLine } from '@/lib/orders/schemas'

/** An order's lines for staff: quantity × English name, options and the customer's note. */
export function OrderLines({ items }: { items: OrderLine[] }) {
  return (
    <ul className="space-y-1 text-sm">
      {items.map((item, index) => (
        <li key={index}>
          <span className="font-medium">
            {item.qty} × {item.nameEn}
          </span>
          {item.options.length > 0 && (
            <span className="text-neutral-600"> ({item.options.map((option) => option.nameEn).join(', ')})</span>
          )}
          {item.note && <span className="block text-amber-800">Note: {item.note}</span>}
        </li>
      ))}
    </ul>
  )
}
