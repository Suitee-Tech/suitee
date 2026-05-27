import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { gatewayStatusService } from '../../services/gatewayStatus.service';

interface GatewayStatusBannerProps {
 className?: string;
}

/**
 * GatewayStatusBanner — exibe um aviso amarelo quando o gateway de
 * pagamento está em MANUAL mode (feature flag FINANCIAL_GATEWAY_DISABLED
 * ativa OU PAYMENT_GATEWAY_API_KEY ausente). Silencioso quando GATEWAY.
 *
 * Usado em Finance.tsx e EsteiraDealDetails (aba Financeiro) para que o
 * operador saiba antes de emitir uma cobrança que nenhum checkout será
 * gerado e o pagamento precisará ser registrado manualmente via
 * "Marcar Paga" / reconcile.
 */
export function GatewayStatusBanner({ className }: GatewayStatusBannerProps) {
 const { data } = useQuery({
 queryKey: ['financial', 'gateway-status'],
 queryFn: () => gatewayStatusService.get(),
 staleTime: 60_000,
 refetchOnWindowFocus: false,
 });

 if (!data || data.mode !== 'MANUAL') return null;

 return (
 <div
 className={`bg-status-warning-soft border border-status-warning/30 rounded-xl px-4 py-3 flex items-start gap-3 ${className ?? ''}`}
 role="status"
 aria-live="polite"
 >
 <AlertTriangle className="w-5 h-5 text-status-warning flex-shrink-0 mt-0.5" strokeWidth={1.75} />
 <div className="flex-1">
 <p className="font-bold text-status-warning text-sm">Modo manual ativo</p>
 <p className="text-xs text-muted-foreground mt-0.5">{data.message}</p>
 </div>
 </div>
 );
}
