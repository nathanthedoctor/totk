import { useEffect, useRef, useState } from 'react'
import { supabase } from './db'

export function AccountMenu({ name }: { name: string }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    addEventListener('pointerdown', onPointer)
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('pointerdown', onPointer)
      removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="account" ref={box}>
      <button ref={button} aria-expanded={open} aria-label={`Account: ${name}`} onClick={() => setOpen(!open)}>
        <svg className="person-icon" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="8" r="4.5" />
          <path d="M3 21c0-5 4-7.5 9-7.5s9 2.5 9 7.5z" />
        </svg>
        <span className="name">{name}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d={open ? 'M1 7l4-4 4 4' : 'M1 3l4 4 4-4'} />
        </svg>
      </button>
      {open && (
        <div className="menu">
          <a href="#/history" onClick={() => setOpen(false)}>History</a>
          <a href="#/settings" onClick={() => setOpen(false)}>Settings</a>
          <button onClick={() => void supabase.auth.signOut({ scope: 'local' })}>Sign out</button>
        </div>
      )}
    </div>
  )
}
