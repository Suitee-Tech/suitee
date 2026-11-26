/**
 * usePWARegister — Registra o Service Worker gerado pelo vite-plugin-pwa
 * apenas dentro do contexto do Portal do Cliente (/portal).
 *
 * Comportamento:
 * - Em produção: registra automaticamente o `sw.js` via workbox-window.
 *   Quando há atualização disponível, recarrega a aba silenciosamente após
 *   o SW assumir o controle (autoUpdate).
 * - Em desenvolvimento: não-op — o plugin está com devOptions.enabled=false.
 * - Fora do escopo /portal: não registra nada.
 *
 * Uso: chamar no topo de PortalProviders (useEffect sem deps extras).
 */
import { useEffect } from 'react'

export function usePWARegister(): void {
  useEffect(() => {
    // Só registra em produção (sw.js não existe no dev)
    if (import.meta.env.DEV) return
    // Garante que estamos dentro do escopo do portal
    if (!window.location.pathname.startsWith('/portal')) return
    // Service workers requerem contexto seguro
    if (!('serviceWorker' in navigator)) return

    // Carregamento dinâmico para não impactar o bundle principal
    // O virtual:pwa-register é gerado pelo vite-plugin-pwa
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        registerSW({
          // autoUpdate já está configurado no vite.config.ts; aqui apenas
          // monitoramos o ciclo de vida para logging.
          onRegistered(registration) {
            if (import.meta.env.DEV) {
              console.debug('[PWA] Service Worker registrado:', registration?.scope)
            }
          },
          onRegisterError(error) {
            console.warn('[PWA] Erro ao registrar Service Worker:', error)
          },
        })
      })
      .catch((err) => {
        // Falha silenciosa — PWA é progressive enhancement; a app funciona sem SW
        console.warn('[PWA] Módulo de registro não disponível:', err)
      })
  }, [])
}
