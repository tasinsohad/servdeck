'use client'

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { XIcon } from '@/components/icons'
import { useT } from '@/components/staff-text'
import { useModalDialog } from '@/components/use-modal-dialog'

const FIRST_FIELD = 'input:not([type=hidden]):not([type=file]):not([disabled]), select:not([disabled]), textarea:not([disabled])'

/** Moves focus to the first text field, select or textarea inside `root`. */
export function focusFirstField(root: ParentNode | null | undefined) {
  root?.querySelector<HTMLElement>(FIRST_FIELD)?.focus()
}

/**
 * State for a header button that opens a FormDialog. `opener` is the button element, so focus returns to it
 * when the dialog closes (iOS Safari does not focus buttons on tap, so the dialog cannot rely on document.activeElement).
 */
export function useDialogTrigger() {
  const [opener, setOpener] = useState<HTMLElement | null>(null)
  const [open, setOpen] = useState(false)
  const show = useCallback((button: HTMLElement) => {
    setOpener(button)
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  return { open, opener, show, close }
}

/**
 * A modal <dialog> for a create form: a centred card for short forms, a right-hand slide-over panel (full-screen
 * on phones) for long ones. Escape and the Close button call onClose; the backdrop does not, so a half-filled form
 * is never thrown away by a stray tap. Mount it only while open. Put a <form> inside with a DialogBody and a DialogFooter.
 */
export function FormDialog({
  title,
  description,
  variant = 'centered',
  onClose,
  opener,
  children,
}: {
  title: string
  description?: string
  variant?: 'centered' | 'panel'
  onClose: () => void
  opener: HTMLElement | null
  children: ReactNode
}) {
  const t = useT()
  const titleId = useId()
  const modal = useModalDialog(onClose, opener, { closeOnBackdrop: false })
  const { ref } = modal
  // Declared after the hook, so it runs once the dialog is open (showModal would otherwise focus the Close button).
  useEffect(() => {
    focusFirstField(ref.current)
  }, [ref])
  const panel = variant === 'panel'
  return (
    <dialog
      {...modal}
      aria-labelledby={titleId}
      className={`fixed inset-0 z-40 m-0 hidden h-full max-h-none w-full max-w-none bg-ink/40 p-0 backdrop:bg-transparent open:flex ${
        panel ? 'justify-end' : 'items-center justify-center p-4'
      }`}
    >
      <div
        className={`flex min-h-0 w-full flex-col overflow-hidden bg-white text-ink shadow-lg ${
          panel ? 'h-full max-w-xl sm:rounded-l-xl' : 'max-h-full max-w-md rounded-xl'
        }`}
      >
        <div className="flex items-start gap-3 border-b border-line px-4 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="-mr-2 -mt-1.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-mist"
          >
            <XIcon className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

/** The scrolling part of a dialog: fills the space between the heading and the footer. */
export function DialogBody({ children }: { children: ReactNode }) {
  return <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">{children}</div>
}

/** The dialog's sticky footer: an optional message (status, error, next step) above the buttons. */
export function DialogFooter({ message, children }: { message?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3 border-t border-line bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
      {message}
      <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  )
}

/** The header button that opens a dialog: primary (`.btn` with a + icon) or secondary. */
export function CreateTrigger({
  label,
  variant,
  onOpen,
  disabled,
  describedBy,
  icon,
  ariaLabel,
}: {
  label: string
  variant: 'primary' | 'secondary'
  onOpen: (button: HTMLElement) => void
  disabled?: boolean
  describedBy?: string
  icon?: ReactNode
  /** Overrides the accessible name (for a short visible label such as "Edit"). */
  ariaLabel?: string
}) {
  const ref = useRef<HTMLButtonElement>(null)
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      aria-haspopup="dialog"
      onClick={() => ref.current && onOpen(ref.current)}
      className={variant === 'primary' ? 'btn' : 'btn-secondary min-h-10'}
    >
      {icon}
      {label}
    </button>
  )
}
