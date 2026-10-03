// Troca única do refresh token, compartilhada por todos os caminhos do app.
//
// Três lugares renovam a sessão: o interceptor do httpClient (ao ver um 401), o
// boot do AuthProvider (aba aberta sem token em memória) e o
// SessionRecoveryProvider (volta do foco depois de muito tempo parado). Se dois
// deles dispararem juntos, o segundo `/auth/refresh` chega com o cookie que o
// primeiro acabou de rotacionar — e o Supabase trata reuso de refresh token como
// vazamento, derrubando a sessão do usuário.
//
// Aqui a renovação é single-flight de verdade (uma promise compartilhada) e os
// interessados podem observar "tem renovação em andamento" para mostrar
// carregamento em vez de erro enquanto ela acontece.
type SessionRefreshListener = (active: boolean) => void;

let inFlight: Promise<unknown> | null = null;
let active = false;
const listeners = new Set<SessionRefreshListener>();

function notify(next: boolean) {
  active = next;
  listeners.forEach((listener) => {
    try {
      listener(next);
    } catch {
      // Um listener com defeito não pode derrubar a renovação da sessão.
    }
  });
}

/** Há renovação de sessão em andamento neste momento? */
export function isSessionRefreshActive(): boolean {
  return active;
}

/** Observa o começo/fim de uma renovação de sessão. */
export function subscribeSessionRefresh(listener: SessionRefreshListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Executa `work` uma única vez por vez. Chamadas concorrentes recebem a MESMA
 * promise (a primeira é quem de fato troca o refresh token).
 */
export function runSessionRefresh<T>(work: () => Promise<T>): Promise<T> {
  if (inFlight) return inFlight as Promise<T>;

  notify(true);
  const promise = (async () => {
    try {
      return await work();
    } finally {
      inFlight = null;
      notify(false);
    }
  })();

  inFlight = promise;
  return promise;
}

/** Só para testes: zera o estado do módulo entre casos. */
export function resetSessionRefreshForTests() {
  inFlight = null;
  active = false;
  listeners.clear();
}
