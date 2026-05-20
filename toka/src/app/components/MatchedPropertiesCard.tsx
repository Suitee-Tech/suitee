import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Sparkles, BedDouble, Maximize2, MapPin, ExternalLink, Loader2, AlertTriangle } from "lucide-react";
import { clsx } from "clsx";
import { formatCurrencyBRL0 } from "../utils/format";
import { leadService, type MatchedProperty } from "../services/lead.service";

// MatchedPropertiesCard — Issue #415. Renderiza sidebar "Sugestões para
// esse cliente" no LeadDetails. Backend (toca-crm) faz o scoring com
// pesos do issue (preço 40, localização 30, área 15, quartos 15) e devolve
// o top-N rankeado. Aqui só listamos com a explicabilidade resumida.
//
// Estados explícitos para o usuário entender o que está acontecendo:
//   - loading: spinner enquanto fetch dura
//   - error 422 (lead sem preferências): empty state "complete o cadastro"
//   - error 500: empty state com retry
//   - sem matches: empty state "nenhuma sugestão relevante hoje"
//   - matches: lista com cards clicáveis

interface MatchedPropertiesCardProps {
  leadId: string;
  /** Quando o card é renderizado em modo compacto (sidebar), passe true.
      Limita altura e número de itens visíveis sem scroll. */
  compact?: boolean;
}

export function MatchedPropertiesCard({ leadId, compact = true }: MatchedPropertiesCardProps) {
  const [data, setData] = useState<MatchedProperty[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ kind: "no_preferences" | "server" | "other"; detail?: string } | null>(null);

  const fetchMatches = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await leadService.getMatchedProperties(leadId, compact ? 5 : 20);
      setData(res);
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 422) {
        setError({ kind: "no_preferences" });
      } else if (status === 500) {
        setError({ kind: "server", detail: err?.response?.data?.message });
      } else {
        setError({ kind: "other", detail: err?.message });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchMatches();
    // Apenas refetch quando o leadId muda; cada lead tem seu próprio
    // conjunto de sugestões.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  return (
    <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
      <header className="px-5 py-3 border-b border-border flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
          <h3 className="text-label font-bold text-foreground uppercase tracking-wide truncate">
            Sugestões para esse cliente
          </h3>
        </div>
        {!loading && data && data.length > 0 && (
          <span className="text-caption text-muted-foreground tabular-nums">
            {data.length} match{data.length === 1 ? "" : "es"}
          </span>
        )}
      </header>

      <div className="p-5 space-y-3">
        {loading && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Cruzando preferências com o portfólio…
          </div>
        )}

        {!loading && error?.kind === "no_preferences" && (
          <div className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm">
            <div className="flex items-start gap-2 text-foreground">
              <AlertTriangle className="w-4 h-4 mt-0.5 text-status-warning shrink-0" />
              <div>
                <p className="font-bold">Cadastro incompleto</p>
                <p className="text-caption text-muted-foreground mt-0.5">
                  Preencha faixa de preço, localização ou dormitórios no <strong>Perfil</strong> do cliente para gerar sugestões.
                </p>
              </div>
            </div>
          </div>
        )}

        {!loading && error && error.kind !== "no_preferences" && (
          <div className="rounded-xl border border-status-critical/30 bg-status-critical-soft p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold text-status-critical">Erro ao buscar sugestões</p>
                {error.detail && <p className="text-caption text-status-critical/85 mt-0.5">{error.detail}</p>}
              </div>
              <button
                onClick={fetchMatches}
                className="text-caption font-bold text-status-critical underline-offset-2 hover:underline shrink-0"
              >
                Tentar de novo
              </button>
            </div>
          </div>
        )}

        {!loading && !error && data && data.length === 0 && (
          <div className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm text-center text-muted-foreground">
            Nenhum imóvel no portfólio bate com as preferências desse cliente hoje.
          </div>
        )}

        {!loading && !error && data && data.length > 0 && (
          <ul className="space-y-2">
            {data.map((m) => (
              <MatchCardItem key={m.property.id} match={m} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

// Cada item do match: thumb + título + endereço + R$ + score com tooltip
// explicando o breakdown. Link envolvendo o card todo → /imoveis/:id.
function MatchCardItem({ match }: { match: MatchedProperty }) {
  const p = match.property;
  const price = p.listing_type === "rent" ? p.rent_price ?? 0 : p.sale_price ?? 0;
  const scoreColor =
    match.score >= 80
      ? "bg-status-ok text-white"
      : match.score >= 60
        ? "bg-status-warning text-white"
        : "bg-status-critical/60 text-white";

  const breakdown = `Preço ${match.reasons.price.toFixed(0)}/${match.reasons.used_weights.price.toFixed(0)} • Loc ${match.reasons.location.toFixed(0)}/${match.reasons.used_weights.location.toFixed(0)} • Área ${match.reasons.area.toFixed(0)}/${match.reasons.used_weights.area.toFixed(0)} • Quartos ${match.reasons.bedrooms.toFixed(0)}/${match.reasons.used_weights.bedrooms.toFixed(0)}`;

  return (
    <li>
      <Link
        to={`/imoveis/${p.id}`}
        className="flex gap-3 p-3 rounded-xl border border-border hover:border-primary/40 hover:bg-muted/40 transition-colors group"
        title={breakdown}
      >
        {/* Thumbnail */}
        {p.thumbnail_url ? (
          <img
            src={p.thumbnail_url}
            alt={p.title}
            className="w-16 h-16 rounded-lg object-cover border border-border shrink-0"
            loading="lazy"
          />
        ) : (
          <div className="w-16 h-16 rounded-lg bg-muted border border-border shrink-0 flex items-center justify-center text-muted-foreground">
            <Sparkles className="w-5 h-5" />
          </div>
        )}

        {/* Info */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h4 className="text-sm font-bold text-foreground line-clamp-1 group-hover:text-primary transition-colors">
              {p.title}
            </h4>
            <span
              className={clsx(
                "shrink-0 text-micro font-bold px-1.5 py-0.5 rounded tabular-nums",
                scoreColor,
              )}
              aria-label={`Compatibilidade ${match.score.toFixed(0)}%`}
            >
              {match.score.toFixed(0)}%
            </span>
          </div>
          <p className="text-caption text-muted-foreground flex items-center gap-1 mt-0.5 line-clamp-1">
            <MapPin className="w-3 h-3" aria-hidden="true" />
            {[p.neighborhood, p.city].filter(Boolean).join(", ") || "Endereço não informado"}
          </p>
          <div className="flex items-center justify-between mt-1.5 gap-2">
            <span className="text-sm font-bold text-foreground tabular-nums">
              {price > 0 ? formatCurrencyBRL0(price) : "Preço sob consulta"}
            </span>
            <span className="text-micro text-muted-foreground flex items-center gap-2 shrink-0">
              {typeof p.bedrooms === "number" && p.bedrooms > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <BedDouble className="w-3 h-3" /> {p.bedrooms}
                </span>
              )}
              {typeof p.area_total === "number" && p.area_total > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <Maximize2 className="w-3 h-3" /> {p.area_total}m²
                </span>
              )}
            </span>
          </div>
        </div>

        {/* Affordance de "abre detalhes" — só visível no hover */}
        <ExternalLink className="w-4 h-4 text-muted-foreground opacity-0 group-hover:opacity-60 shrink-0 self-center transition-opacity" />
      </Link>
    </li>
  );
}
