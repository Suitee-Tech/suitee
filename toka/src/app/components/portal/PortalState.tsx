import { ReactNode } from "react";
import { AlertCircle, Loader2, LucideIcon } from "lucide-react";
import { Skeleton } from "../ui/skeleton";

/**
 * Portal-specific state primitives. Mobile-first, consistent radius/spacing,
 * and tuned for the portal's lighter chrome (no admin sidebar, bottom nav).
 *
 * - PortalLoading: skeleton placeholder for full-page loads.
 * - PortalEmpty: zero-state with optional CTA.
 * - PortalError: recoverable error with a Tentar novamente button.
 * - PortalSection: card-shaped section wrapper used by content blocks.
 */

interface PortalLoadingProps {
 /** Number of skeleton blocks to render. Defaults to 3. */
 rows?: number;
 /** Show a top header skeleton. Defaults to true. */
 header?: boolean;
 className?: string;
}

export function PortalLoading({ rows = 3, header = true, className = "" }: PortalLoadingProps) {
 return (
 <div className={`px-4 pt-4 pb-24 space-y-3 ${className}`} aria-busy="true" aria-live="polite">
 {header && (
 <div className="space-y-2">
 <Skeleton className="h-5 w-40" />
 <Skeleton className="h-4 w-64" />
 </div>
 )}
 {Array.from({ length: rows }).map((_, idx) => (
 <Skeleton key={idx} className="h-24 rounded-2xl w-full" />
 ))}
 </div>
 );
}

interface PortalEmptyProps {
 icon: LucideIcon;
 title: string;
 description?: string;
 action?: ReactNode;
 className?: string;
}

export function PortalEmpty({ icon: Icon, title, description, action, className = "" }: PortalEmptyProps) {
 return (
 <div
 className={`flex flex-col items-center justify-center text-center px-6 py-10 bg-white rounded-2xl border border-slate-100 shadow-sm ${className}`}
 >
 <div className="w-14 h-14 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center mb-4">
 <Icon className="w-6 h-6 text-slate-400" strokeWidth={1.5} />
 </div>
 <h3 className="text-[15px] font-semibold text-slate-800">{title}</h3>
 {description && <p className="text-[13px] text-slate-500 mt-1 max-w-xs">{description}</p>}
 {action && <div className="mt-5">{action}</div>}
 </div>
 );
}

interface PortalErrorProps {
 title?: string;
 description?: string;
 onRetry?: () => void;
 retryLabel?: string;
 className?: string;
}

export function PortalError({
 title = "Não foi possível carregar",
 description = "Houve um erro ao buscar suas informações. Tente novamente em instantes.",
 onRetry,
 retryLabel = "Tentar novamente",
 className = "",
}: PortalErrorProps) {
 return (
 <div
 role="alert"
 className={`flex flex-col items-center justify-center text-center px-6 py-10 bg-white rounded-2xl border border-red-100 shadow-sm ${className}`}
 >
 <div className="w-14 h-14 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mb-4">
 <AlertCircle className="w-6 h-6 text-red-500" strokeWidth={1.5} />
 </div>
 <h3 className="text-[15px] font-semibold text-slate-800">{title}</h3>
 <p className="text-[13px] text-slate-500 mt-1 max-w-xs">{description}</p>
 {onRetry && (
 <button
 type="button"
 onClick={onRetry}
 className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-[13px] font-semibold hover:bg-slate-800 transition-colors"
 >
 <Loader2 className="w-3.5 h-3.5" aria-hidden="true" />
 {retryLabel}
 </button>
 )}
 </div>
 );
}

interface PortalSectionProps {
 title?: string;
 subtitle?: string;
 action?: ReactNode;
 children: ReactNode;
 className?: string;
}

export function PortalSection({ title, subtitle, action, children, className = "" }: PortalSectionProps) {
 return (
 <section className={`bg-white rounded-2xl border border-slate-100 shadow-sm ${className}`}>
 {(title || action) && (
 <header className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-100">
 <div className="min-w-0">
 {title && <h2 className="text-[14px] font-bold text-slate-800">{title}</h2>}
 {subtitle && <p className="text-[12px] text-slate-500 mt-0.5">{subtitle}</p>}
 </div>
 {action && <div className="shrink-0">{action}</div>}
 </header>
 )}
 <div className="p-4">{children}</div>
 </section>
 );
}
