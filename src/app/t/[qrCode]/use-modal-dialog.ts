import { useEffect, useRef, type MouseEvent, type SyntheticEvent } from 'react'

/**
 * Drives a native <dialog> as a modal: showModal() gives focus containment and an inert background,
 * Escape and backdrop clicks call onClose, and focus returns to whatever opened it when it unmounts.
 */
export function useModalDialog(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
      if (opener?.isConnected) opener.focus()
    }
  }, [])

  return {
    ref,
    onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
      event.preventDefault() // let React unmount it instead of the browser closing it
      onClose()
    },
    // The dialog element fills the screen as the backdrop; a click on it (not its content) closes.
    onClick: (event: MouseEvent<HTMLDialogElement>) => {
      if (event.target === event.currentTarget) onClose()
    },
  }
}
