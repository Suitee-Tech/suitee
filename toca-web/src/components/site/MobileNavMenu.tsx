'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { MenuIcon } from './icons'

interface MobileNavMenuProps {
  children: ReactNode
}

export function MobileNavMenu({ children }: MobileNavMenuProps) {
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const pathname = usePathname()

  const closeMenu = () => {
    if (detailsRef.current) {
      detailsRef.current.open = false
    }
  }

  useEffect(() => {
    closeMenu()
  }, [pathname])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu()
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      const el = detailsRef.current
      if (el?.open && event.target instanceof Node && !el.contains(event.target)) {
        el.open = false
      }
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [])

  return (
    <details
      ref={detailsRef}
      className="site-menu"
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a')) {
          closeMenu()
        }
      }}
    >
      <summary className="site-menu__trigger" aria-label="Abrir menu">
        <MenuIcon width={22} height={22} />
        <span>Menu</span>
      </summary>
      {children}
    </details>
  )
}
