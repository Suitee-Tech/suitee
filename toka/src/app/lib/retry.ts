/**
 * Tenta executar `fn` com retry e backoff exponencial.
 *
 * Pensado para endpoints que podem falhar transitoriamente (rede, 5xx, rate-limit) mas
 * cujo resultado é necessário para o UX (ex.: lista de corretores). Não tenta novamente em
 * erros HTTP 4xx (a request está errada — retry não muda nada).
 *
 * @example
 * const data = await retry(() => brokerService.getAll(), { attempts: 3, baseDelayMs: 500 });
 */
export interface RetryOptions {
  /** Quantas tentativas no total (incluindo a primeira). Default: 3. */
  attempts?: number;
  /** Delay base em ms para o backoff. Multiplica por 2 a cada tentativa. Default: 500. */
  baseDelayMs?: number;
  /** Predicado opcional para decidir se um erro deve ser retentado. Por padrão, retenta
   *  erros de rede e respostas 5xx; não retenta 4xx (request inválida). */
  shouldRetry?: (err: unknown) => boolean;
  /** Callback opcional chamado antes de cada nova tentativa. Útil para logs/telemetria. */
  onRetry?: (attempt: number, err: unknown) => void;
}

export async function retry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const attempts = opts.attempts ?? 3;
  const baseDelayMs = opts.baseDelayMs ?? 500;
  const shouldRetry = opts.shouldRetry ?? defaultShouldRetry;

  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const isLast = i === attempts - 1;
      if (isLast || !shouldRetry(err)) {
        throw err;
      }
      opts.onRetry?.(i + 1, err);
      // Backoff exponencial: baseDelay, 2× baseDelay, 4× baseDelay, ...
      const delay = baseDelayMs * Math.pow(2, i);
      await sleep(delay);
    }
  }
  // Inalcançável (o loop sempre retorna ou lança), mas o TS exige
  throw lastError;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultShouldRetry(err: unknown): boolean {
  const e = err as { response?: { status?: number }; code?: string };
  // Sem `response` → erro de rede / CORS / aborto. Vale a pena tentar de novo.
  if (!e?.response) return true;
  const status = e.response.status;
  // 5xx (servidor) e 429 (rate-limit) → transitório, retenta. 4xx (cliente) → falha definitiva.
  if (status === 429) return true;
  if (status && status >= 500 && status < 600) return true;
  return false;
}
