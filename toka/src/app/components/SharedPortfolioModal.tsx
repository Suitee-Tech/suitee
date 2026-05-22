import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Bath,
  Bed,
  Building2,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Square,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./ui/sheet";
import { Button } from "./ui/button";
import { EmptyState } from "./ui/EmptyState";
import { PropertyMap } from "./PropertyMap";
import { partnershipService } from "../services/partnership.service";
import { mapPropertyDtoToProperty } from "../lib/properties/mappers";
import type { Property } from "../data";
import { formatPropertyAddress } from "../data";

/**
 * Phase 6 — visão do portfólio compartilhado por um parceiro.
 *
 * Chama GET /partnerships/:id/shared-portfolio. O backend já aplica a
 * projeção de privacidade (dados do proprietário removidos, endereço
 * reduzido ao bairro, lat/long arredondados a 2 casas) — aqui apenas
 * exibimos a lista + um mapa com pinos aproximados.
 */

const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

interface SharedPortfolioModalProps {
  partnershipId: string;
  partnerName: string;
  onClose: () => void;
}

export function SharedPortfolioModal({ partnershipId, partnerName, onClose }: SharedPortfolioModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [properties, setProperties] = useState<Property[]>([]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const dtos = await partnershipService.getSharedPortfolio(partnershipId);
      setProperties(Array.isArray(dtos) ? dtos.map(mapPropertyDtoToProperty) : []);
    } catch (err: any) {
      setError(err?.response?.data?.message ?? "Não foi possível carregar o portfólio compartilhado.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnershipId]);

  const hasProperties = properties.length > 0;
  const located = useMemo(
    () =>
      properties.filter((p) => {
        const lat = parseFloat(String(p.address?.latitude ?? ""));
        const lng = parseFloat(String(p.address?.longitude ?? ""));
        return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
      }),
    [properties],
  );

  return (
    <Sheet open onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl flex flex-col">
        <div className="bg-card px-6 py-4 border-b border-border flex items-center gap-3 flex-shrink-0 pr-12">
          <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <SheetTitle className="text-lg font-bold text-foreground">Portfólio Compartilhado</SheetTitle>
            <SheetDescription className="text-sm truncate">{partnerName}</SheetDescription>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Aviso de privacidade */}
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-primary-50 border border-primary-100">
            <ShieldCheck className="w-4 h-4 text-primary-700 shrink-0 mt-0.5" />
            <p className="text-xs text-primary-900 leading-relaxed">
              Por privacidade, os dados do proprietário foram ocultados e a localização é aproximada
              (apenas bairro). Para negociar, entre em contato com a imobiliária parceira.
            </p>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin mb-3" />
              <p className="text-sm">Carregando portfólio compartilhado…</p>
            </div>
          ) : error ? (
            <EmptyState
              icon={AlertCircle}
              title="Não foi possível carregar"
              message={error}
              className="border-none bg-transparent"
              action={
                <Button onClick={load}>
                  <RefreshCw className="w-4 h-4" /> Tentar novamente
                </Button>
              }
            />
          ) : !hasProperties ? (
            <EmptyState
              icon={Building2}
              title="Nenhum imóvel compartilhado"
              message="Este parceiro ainda não compartilhou imóveis no portfólio."
              className="border-none bg-transparent"
            />
          ) : (
            <>
              {/* Mapa de pinos aproximados */}
              {located.length > 0 && (
                <PropertyMap properties={properties} height={300} />
              )}

              {/* Lista de imóveis compartilhados */}
              <div>
                <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3">
                  {properties.length} {properties.length === 1 ? "imóvel compartilhado" : "imóveis compartilhados"}
                </h3>
                <ul className="space-y-3">
                  {properties.map((property) => (
                    <li
                      key={property.id}
                      className="flex gap-3 p-3 rounded-xl border border-border bg-background/50"
                    >
                      <div className="w-24 h-20 rounded-lg overflow-hidden bg-muted shrink-0">
                        {property.image ? (
                          <img
                            src={property.image}
                            alt={property.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-muted-foreground/50">
                            <Building2 className="w-6 h-6" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-foreground truncate">{property.title}</p>
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span className="truncate">{formatPropertyAddress(property.address)}</span>
                        </p>
                        <div className="flex items-center gap-3 mt-1.5 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Bed className="w-3.5 h-3.5" /> {property.beds}
                          </span>
                          <span className="flex items-center gap-1">
                            <Bath className="w-3.5 h-3.5" /> {property.baths}
                          </span>
                          <span className="flex items-center gap-1">
                            <Square className="w-3.5 h-3.5" /> {property.area}m²
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-foreground">{BRL.format(property.price || 0)}</p>
                        <span className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-muted text-muted-foreground">
                          {property.type}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>

        <div className="border-t border-border p-4 flex bg-muted flex-shrink-0">
          <Button variant="outline" onClick={onClose} className="flex-1">Fechar</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
