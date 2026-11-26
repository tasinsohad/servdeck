'use client'

import type { ButtonHTMLAttributes } from 'react'

type Props = { message: string } & ButtonHTMLAttributes<HTMLButtonElement>

export function ConfirmSubmit({ message, children, ...rest }: Props) {
  return (
    <button
      type="submit"
      {...rest}
      onClick={(event) => {
        if (!window.confirm(message)) event.preventDefault()
      }}
    >
      {children}
    </button>
  )
}
