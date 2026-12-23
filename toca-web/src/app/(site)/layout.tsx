import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import '@/styles/site.css'

export const metadata: Metadata = {
  title: 'Imóveis',
  description: 'Encontre imóveis para comprar ou alugar.',
  robots: {
    index: false,
    follow: false,
  },
  icons: [{ rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' }],
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f172a',
  colorScheme: 'light',
}

export default function SiteRootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        {/* Tipografia padrão da marca: Figtree (SIL Open Font License 1.1) */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Figtree:ital,wght@0,300..900;1,300..900&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  )
}
