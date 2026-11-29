'use client'

import {
  createContext,
  useActionState,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
  useTransition,
  type ReactNode,
} from 'react'
import { DialogBody, DialogFooter, FormDialog } from '@/components/form-dialog'
import { FormMessage } from '@/components/form-message'
import { Field, Select } from '@/components/field'
import { PlusIcon, XIcon } from '@/components/icons'
import { useMessage, useStaffLang, useT } from '@/components/staff-text'
import { localized } from '@/lib/i18n'
import { formatTaka, takaAmount } from '@/lib/money'
import { computeBill, type BillFigures } from '@/lib/bill/compute'
import { TRX_METHODS, changeFor, remaining, type PaymentMethod } from '@/lib/bill/payments'
import {
  MAX_DISCOUNT_REASON,
  MAX_PAYMENTS,
  bpToPercent,
  parseDiscountValue,
  parsePaymentAmount,
  type BillPreview,
} from '@/lib/bill/schemas'
import type { FormState } from '@/lib/forms'
import { GENERIC_ERROR } from '@/lib/actions'
import type { OpenTab } from '@/lib/orders/schemas'
import { loadBill, loadReceipt, payBill, setDiscount } from '../bills/actions'
import { BluetoothPrintButton } from '../bills/bluetooth-print'

type OpenBill = (tab: OpenTab, opener: HTMLElement) => void

const BillPanelContext = createContext<OpenBill | null>(null)

/** Opens the bill panel for a tab (null outside a BillPanelHost). */
export function useOpenBill(): OpenBill | null {
  return useContext(BillPanelContext)
}

/**
 * Holds the open bill panel above the tab cards, so the "Paid · Bill #12" view stays on screen after the paid tab
 * leaves the list. While the tab is still open, the panel follows its latest orders (a new round reloads the bill).
 */
export function BillPanelHost({ tabs, isManager, children }: { tabs: OpenTab[]; isManager: boolean; children: ReactNode }) {
  const [open, setOpen] = useState<{ tab: OpenTab; opener: HTMLElement } | null>(null)
  const openBill = useCallback<OpenBill>((tab, opener) => setOpen({ tab, opener }), [])
  const current = open ? (tabs.find((tab) => tab.id === open.tab.id) ?? open.tab) : null
  return (
    <BillPanelContext.Provider value={openBill}>
      {children}
      {open && current && (
        <BillPanel tab={current} isManager={isManager} opener={open.opener} onClose={() => setOpen(null)} />
      )}
    </BillPanelContext.Provider>
  )
}

/** fresh: the prefilled first row, untouched so far (it follows the total until staff change it). */
type Row = { key: number; method: PaymentMethod; amount: string; trxId: string; received: string; fresh: boolean }
type DiscountKind = 'percent' | 'amount'
type Paid = { billNo: number; total: number }

function newRow(key: number, method: PaymentMethod, amount: number, fresh = false): Row {
  return { key, method, amount: amount > 0 ? takaAmount(amount) : '', trxId: '', received: '', fresh }
}

/** Take payment: the bill breakdown, a manager's discount, the payments, and Pay & close. Mount only while open. */
function BillPanel({
  tab,
  isManager,
  opener,
  onClose,
}: {
  tab: OpenTab
  isManager: boolean
  opener: HTMLElement
  onClose: () => void
}) {
  const t = useT()
  const message = useMessage()
  // Made once per opening: a repeated tap on Pay & close returns the same bill instead of paying twice.
  const [requestId] = useState(() => crypto.randomUUID())
  const [preview, setPreview] = useState<BillPreview | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [paid, setPaid] = useState<Paid | null>(null)
  const [payError, setPayError] = useState<string | null>(null)
  const [paying, startPaying] = useTransition()

  // Reload when a round arrives or changes status, or Pay & close was refused (and not once the tab is paid).
  const ordersKey = tab.orders.map((order) => `${order.id}:${order.status}:${order.total}`).join('|')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (paid) return
    let cancelled = false
    loadBill(tab.id).then(
      (result) => {
        if (cancelled) return
        if (result.ok) {
          setPreview(result.preview)
          setLoadError(null)
        } else {
          setLoadError(result.error)
        }
      },
      // Offline or the server action failed: say so, with Try again.
      () => {
        if (!cancelled) setLoadError(GENERIC_ERROR)
      },
    )
    return () => {
      cancelled = true
    }
  }, [tab.id, ordersKey, attempt, paid])

  // Discount (managers): the figures follow what is typed before it is saved.
  const [discountOpen, setDiscountOpen] = useState(false)
  const [kind, setKind] = useState<DiscountKind>('percent')
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [discountState, discountAction, savingDiscount] = useActionState<FormState, FormData>(
    async (prev, form) => {
      const result = await setDiscount(tab.id, prev, form)
      if (result.preview) {
        setPreview(result.preview)
        setDiscountOpen(false)
      }
      return { error: result.error, values: result.values }
    },
    {},
  )
  const draft = discountOpen && preview ? parseDiscountValue(kind, value) : null
  // The server refuses a ৳ discount above the subtotal (computeBill would cap it): say so while typing.
  const tooLarge = !!preview && draft?.kind === 'amount' && draft.poisha > preview.subtotal
  const figures: BillFigures | null = preview
    ? draft
      ? computeBill(preview.subtotal, preview.terms, draft)
      : preview
    : null

  // Payments: a fresh first row is prefilled with the whole total and follows it while untouched. Payments staff have
  // entered stay when the total changes (a new round, a discount): "Remaining" (or "Over by") shows the difference.
  const enabled = preview?.methods.filter((method) => method.enabled).map((method) => method.method) ?? []
  const [rows, setRows] = useState<Row[]>([])
  const [rowsTotal, setRowsTotal] = useState<number | null>(null)
  const [nextKey, setNextKey] = useState(1)
  if (preview && rowsTotal !== preview.total) {
    setRowsTotal(preview.total)
    if (rows.length === 0 || (rows.length === 1 && rows[0].fresh)) {
      setRows(preview.total > 0 && enabled.length > 0 ? [newRow(nextKey, enabled[0], preview.total, true)] : [])
      setNextKey(nextKey + 1)
    }
  }

  const total = preview?.total ?? 0
  const amounts = rows.map((row) => parsePaymentAmount(row.amount))
  const sum = amounts.reduce<number>((acc, amount) => acc + (amount ?? 0), 0)
  const left = remaining(total, amounts.map((amount) => amount ?? 0))
  const over = Math.max(0, sum - total)
  const rowsValid = rows.every((row, index) => {
    const amount = amounts[index]
    if (amount === null) return false
    if (row.method !== 'cash' || row.received.trim() === '') return true
    const received = parsePaymentAmount(row.received)
    return received !== null && received >= amount
  })
  const canPay =
    !!preview && preview.payable && !discountOpen && !paying && rowsValid && sum === total && left === 0

  function update(key: number, change: Partial<Row>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change, fresh: false } : row)))
  }

  function addRow() {
    const used = new Set(rows.map((row) => row.method))
    const method = enabled.find((candidate) => !used.has(candidate)) ?? enabled[0]
    if (!method) return
    setRows((current) => [...current, newRow(nextKey, method, left)])
    setNextKey(nextKey + 1)
  }

  function pay() {
    setPayError(null)
    const payments = rows.map((row, index) => {
      const received = row.method === 'cash' && row.received.trim() !== '' ? parsePaymentAmount(row.received) : null
      const trxId = TRX_METHODS.includes(row.method) ? row.trxId.trim() : ''
      return {
        method: row.method,
        amount: amounts[index] ?? 0,
        ...(trxId ? { trxId } : {}),
        ...(received !== null ? { received } : {}),
      }
    })
    startPaying(async () => {
      try {
        const result = await payBill(tab.id, { requestId, payments })
        if (result.ok) {
          setPaid({ billNo: result.billNo, total: result.total })
        } else {
          setPayError(result.error)
          // Refused: the bill may have changed elsewhere (a discount, a method turned off), so show today's figures.
          // The request id stays: nothing was paid.
          if (!result.alreadyPaid) setAttempt((current) => current + 1)
        }
      } catch {
        // The bill may or may not have been made: a retry sends the same request id, so it can't be paid twice.
        setPayError(GENERIC_ERROR)
      }
    })
  }

  return (
    <FormDialog title={t.bill.panelTitle(tab.tableLabel)} description={t.bill.panelHint} variant="panel" onClose={onClose} opener={opener}>
      {paid ? (
        <>
          <DialogBody>
            <div role="status" className="space-y-1 rounded-xl border border-line bg-brand-tint p-4">
              <p className="text-lg font-semibold text-brand-strong">{t.bill.paid(paid.billNo)}</p>
              <p className="text-sm text-ink">{t.bill.paidTotal(formatTaka(paid.total))}</p>
            </div>
          </DialogBody>
          <DialogFooter>
            <BluetoothPrintButton
              loadDoc={async () => {
                const result = await loadReceipt(tab.id)
                return result.ok ? result.doc : null
              }}
              fallback={
                <a
                  href={`/app/bills/${tab.id}/print?autoprint=1`}
                  target="_blank"
                  rel="noopener"
                  className="btn-secondary min-h-10"
                >
                  {t.bill.printInBrowser}
                </a>
              }
            />
            <a
              href={`/app/bills/${tab.id}/print?autoprint=1`}
              target="_blank"
              rel="noopener"
              className="btn-secondary min-h-11"
            >
              {t.bill.printBill}
            </a>
            <button type="button" onClick={onClose} className="btn min-h-11">
              {t.bill.done}
            </button>
          </DialogFooter>
        </>
      ) : (
        <>
          <DialogBody>
            {!preview && !loadError && <p className="text-sm text-muted">{t.bill.loadingBill}</p>}
            {loadError && (
              <div className="space-y-2">
                <p role="alert" className="text-sm font-medium text-red-700">
                  {message(loadError)}
                </p>
                <button type="button" onClick={() => setAttempt(attempt + 1)} className="btn-secondary min-h-10">
                  {t.common.tryAgain}
                </button>
              </div>
            )}
            <BillLines tab={tab} />
            {preview && figures && <Breakdown preview={preview} figures={figures} drafting={!!draft} />}
            {preview && isManager && (
              <section className="space-y-3">
                {discountOpen ? (
                  <form action={discountAction} aria-label={t.bill.discountFormLabel} className="space-y-3 rounded-xl border border-line p-3">
                    <fieldset className="space-y-2">
                      <legend className="mb-1.5 text-sm font-medium text-neutral-700">{t.bill.discountKind}</legend>
                      <div className="flex gap-2">
                        {(['percent', 'amount'] as const).map((option) => (
                          <label
                            key={option}
                            className={`flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold ${
                              kind === option ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink'
                            }`}
                          >
                            <input
                              type="radio"
                              name="kind"
                              value={option}
                              checked={kind === option}
                              onChange={() => setKind(option)}
                              className="sr-only"
                            />
                            {option === 'percent' ? t.bill.percentOff : t.bill.amountOff}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <Field
                      label={kind === 'percent' ? t.bill.discountValuePercent : t.bill.discountValueAmount}
                      name="value"
                      inputMode="decimal"
                      autoComplete="off"
                      value={value}
                      onChange={(event) => setValue(event.target.value)}
                    />
                    <Field
                      label={t.bill.discountReasonLabel}
                      name="reason"
                      maxLength={MAX_DISCOUNT_REASON}
                      autoComplete="off"
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                    <p className="text-sm text-muted">{t.bill.discountReasonHint}</p>
                    {tooLarge && (
                      <p role="alert" className="text-sm font-medium text-red-700">
                        {t.bill.discountTooLarge}
                      </p>
                    )}
                    <FormMessage state={discountState} />
                    <div className="flex flex-wrap justify-end gap-2">
                      <button type="button" onClick={() => setDiscountOpen(false)} className="btn-secondary min-h-10">
                        {t.common.cancel}
                      </button>
                      <button type="submit" disabled={savingDiscount || tooLarge} className="btn min-h-10">
                        {t.bill.applyDiscount}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const terms = preview.discountTerms
                        setKind(terms?.kind ?? 'percent')
                        setValue(terms ? (terms.kind === 'percent' ? bpToPercent(terms.value) : takaAmount(terms.value)) : '')
                        setReason(terms?.reason ?? '')
                        setDiscountOpen(true)
                      }}
                      className="btn-secondary min-h-10"
                    >
                      {preview.discountTerms ? t.bill.changeDiscount : t.bill.addDiscount}
                    </button>
                    {preview.discountTerms && (
                      <form action={discountAction}>
                        <input type="hidden" name="kind" value="none" />
                        <button type="submit" disabled={savingDiscount} className="btn-secondary min-h-10">
                          {t.bill.removeDiscount}
                        </button>
                      </form>
                    )}
                  </div>
                )}
                {!discountOpen && <FormMessage state={discountState} />}
              </section>
            )}
            {preview && rows.length > 0 && (
              <section className="space-y-3">
                <h3 className="text-sm font-bold uppercase tracking-wide text-ink">{t.bill.payments}</h3>
                {rows.map((row, index) => (
                  <PaymentRow
                    key={row.key}
                    row={row}
                    index={index}
                    amount={amounts[index]}
                    methods={enabled}
                    preview={preview}
                    removable={rows.length > 1 || total === 0}
                    onChange={(change) => update(row.key, change)}
                    onRemove={() => setRows((current) => current.filter((other) => other.key !== row.key))}
                  />
                ))}
                {rows.length < MAX_PAYMENTS && left > 0 && (
                  <button type="button" onClick={addRow} className="btn-secondary min-h-10">
                    <PlusIcon className="h-4 w-4" />
                    {t.bill.addPayment}
                  </button>
                )}
              </section>
            )}
          </DialogBody>
          <DialogFooter
            message={
              preview && (
                <div className="space-y-1">
                  {!preview.payable && <p className="text-sm text-neutral-600">{t.bill.serveBeforePaying}</p>}
                  {payError && (
                    <p role="alert" className="text-sm font-medium text-red-700">
                      {message(payError)}
                    </p>
                  )}
                  <p aria-live="polite" className={`text-sm font-semibold tabular-nums ${over > 0 ? 'text-red-700' : 'text-ink'}`}>
                    {over > 0
                      ? t.bill.overBy(formatTaka(over))
                      : left > 0
                        ? t.bill.remaining(formatTaka(left))
                        : t.bill.allPaid}
                  </p>
                </div>
              )
            }
          >
            <button type="button" onClick={pay} disabled={!canPay} className="btn min-h-11">
              {paying ? t.bill.paying : t.bill.payClose}
            </button>
          </DialogFooter>
        </>
      )}
    </FormDialog>
  )
}

/** The tab's lines (rejected rounds left out), from the tab the card already has. */
function BillLines({ tab }: { tab: OpenTab }) {
  const t = useT()
  const lang = useStaffLang()
  const lines = tab.orders.filter((order) => order.status !== 'rejected').flatMap((order) => order.items)
  if (lines.length === 0) return null
  return (
    <section aria-label={t.bill.items}>
      <ul className="divide-y divide-line">
        {lines.map((line, index) => (
          <li key={index} className="flex items-start gap-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-bold tabular-nums">{line.qty} ×</span>{' '}
              <span className="font-semibold text-ink">{localized(lang, line.nameEn, line.nameBn)}</span>
              {line.options.length > 0 && (
                <span className="block text-neutral-500">
                  {line.options.map((option) => localized(lang, option.nameEn, option.nameBn)).join(' • ')}
                </span>
              )}
            </span>
            <span className="tabular-nums text-ink">{formatTaka(line.lineTotal)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Subtotal, discount (with its reason), service charge, VAT on top or included, and the total. */
function Breakdown({ preview, figures, drafting }: { preview: BillPreview; figures: BillFigures; drafting: boolean }) {
  const t = useT()
  const { terms, discountTerms } = preview
  const percent = discountTerms?.kind === 'percent' ? bpToPercent(discountTerms.value) : null
  return (
    <dl className="space-y-1.5 rounded-xl border border-line bg-mist/40 p-3 text-sm">
      <Figure label={t.bill.subtotal} value={formatTaka(figures.subtotal)} />
      {figures.discount > 0 && (
        <Figure
          label={percent && !drafting ? t.bill.discountPercent(percent) : t.bill.discount}
          value={`− ${formatTaka(figures.discount)}`}
          note={!drafting && discountTerms ? t.bill.discountReason(discountTerms.reason) : undefined}
        />
      )}
      {terms.serviceBp > 0 && (
        <Figure label={t.bill.serviceCharge(bpToPercent(terms.serviceBp))} value={formatTaka(figures.service)} />
      )}
      {terms.vatBp > 0 && !terms.vatInclusive && (
        <Figure label={t.bill.vat(bpToPercent(terms.vatBp))} value={formatTaka(figures.vat)} />
      )}
      <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2">
        <dt className="text-base font-semibold text-ink">{t.bill.total}</dt>
        <dd className="text-lg font-bold tabular-nums text-ink">{formatTaka(figures.total)}</dd>
      </div>
      {terms.vatBp > 0 && terms.vatInclusive && (
        <Figure label={t.bill.includesVat(bpToPercent(terms.vatBp))} value={formatTaka(figures.vat)} muted />
      )}
    </dl>
  )
}

function Figure({ label, value, note, muted }: { label: string; value: string; note?: string; muted?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${muted ? 'text-neutral-600' : 'text-ink'}`}>
      <dt>
        {label}
        {note && <span className="block text-xs text-neutral-500">{note}</span>}
      </dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}

function PaymentRow({
  row,
  index,
  amount,
  methods,
  preview,
  removable,
  onChange,
  onRemove,
}: {
  row: Row
  index: number
  amount: number | null
  methods: PaymentMethod[]
  preview: BillPreview
  removable: boolean
  onChange: (change: Partial<Row>) => void
  onRemove: () => void
}) {
  const t = useT()
  const id = useId()
  const setting = preview.methods.find((method) => method.method === row.method)
  const received = row.method === 'cash' && row.received.trim() !== '' ? parsePaymentAmount(row.received) : null
  const label = t.bill.paymentLabel(index + 1)
  return (
    <div role="group" aria-labelledby={id} className="space-y-3 rounded-xl border border-line p-3">
      <div className="flex items-center justify-between gap-2">
        <h4 id={id} className="text-sm font-semibold text-ink">
          {label}
        </h4>
        {removable && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={t.bill.removePayment(index + 1)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-neutral-600 hover:bg-mist"
          >
            <XIcon className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t.bill.method}
          name={`method-${row.key}`}
          value={row.method}
          onChange={(event) => onChange({ method: event.target.value as PaymentMethod })}
          options={methods.map((method) => ({ value: method, label: t.bill.methods[method] }))}
        />
        <Field
          label={t.bill.amount}
          name={`amount-${row.key}`}
          inputMode="decimal"
          autoComplete="off"
          value={row.amount}
          aria-invalid={amount === null}
          onChange={(event) => onChange({ amount: event.target.value })}
        />
      </div>
      {TRX_METHODS.includes(row.method) && (
        <div className="space-y-1">
          <Field
            label={t.bill.trxId}
            name={`trx-${row.key}`}
            autoComplete="off"
            maxLength={40}
            value={row.trxId}
            onChange={(event) => onChange({ trxId: event.target.value })}
          />
          {setting?.accountNumber && <p className="text-sm text-muted">{t.bill.sendTo(setting.accountNumber)}</p>}
        </div>
      )}
      {row.method === 'cash' && (
        <div className="space-y-1">
          <Field
            label={t.bill.received}
            name={`received-${row.key}`}
            inputMode="decimal"
            autoComplete="off"
            value={row.received}
            aria-invalid={received !== null && amount !== null && received < amount}
            onChange={(event) => onChange({ received: event.target.value })}
          />
          {received !== null && amount !== null && (
            <p className="text-sm font-semibold tabular-nums text-ink">{t.bill.change(formatTaka(changeFor(received, amount)))}</p>
          )}
        </div>
      )}
    </div>
  )
}
