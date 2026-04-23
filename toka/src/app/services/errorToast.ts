import { toast } from 'sonner';

interface NotifyOptions {
  context: string;
  silent?: boolean;
}

export function notifyApiError(err: unknown, opts: NotifyOptions): void {
  const anyErr = err as any;
  const status = anyErr?.response?.status as number | undefined;

  // 401 is handled by the axios refresh interceptor; avoid duplicate toasts.
  if (status === 401) return;

  const message =
    anyErr?.response?.data?.error ??
    anyErr?.response?.data?.message ??
    anyErr?.message ??
    'Erro desconhecido';

  if (!opts.silent) {
    toast.error(`${opts.context}: ${message}`);
  }

  if (status !== 404) {
    console.error(`[${opts.context}]`, status ?? '', err);
  }
}
