import { useEffect, useRef, type MouseEvent, type PointerEvent, type SyntheticEvent } from 'react'

type Options = {
  /** Close when the backdrop is clicked. Off for sheets where a stray tap would throw away choices. */
  closeOnBackdrop?: boolean
}

/**
 * Drives a native <dialog> as a modal: showModal() gives focus containment and an inert background,
 * the page behind stops scrolling, Escape (and backdrop clicks unless turned off) call onClose, and focus
 * returns to the opener (passed in, because iOS Safari does not focus buttons on tap) when it unmounts.
 * A press that starts inside the dialog and is released on the backdrop (a drag, a text selection) does not
 * count as a backdrop click.
 */
export function useModalDialog(
  onClose: () => void,
  opener: HTMLElement | null,
  { closeOnBackdrop = true }: Options = {},
) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressStartedOnBackdrop = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    // iOS scrolls the page behind a modal through its backdrop: lock it while the dialog is open.
    const root = document.documentElement
    const previousOverflow = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = previousOverflow
      if (dialog.open) dialog.close()
      if (opener?.isConnected) opener.focus()
    }
    // The opener is fixed for the dialog's lifetime (it mounts when opened), so run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return {
    ref,
    onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
      event.preventDefault() // let React unmount it instead of the browser closing it
      onClose()
    },
    onPointerDown: (event: PointerEvent<HTMLDialogElement>) => {
      pressStartedOnBackdrop.current = event.target === event.currentTarget
    },
    // The dialog element fills the screen as the backdrop; a click that started and ended on it closes.
    onClick: (event: MouseEvent<HTMLDialogElement>) => {
      const startedOnBackdrop = pressStartedOnBackdrop.current
      pressStartedOnBackdrop.current = false
      if (closeOnBackdrop && startedOnBackdrop && event.target === event.currentTarget) onClose()
    },
  }
}
