import { clsx } from "clsx";
import { Search as SearchIcon, X } from "lucide-react";
import { NativeSelect } from "../../../../shared/ui/native-select";

export interface PropertySearchFiltersProps {
  query: string;
  onQueryChange: (value: string) => void;
  propertyType: string;
  onPropertyTypeChange: (value: string) => void;
  cityFilter: string;
  onCityFilterChange: (value: string) => void;
  maxPrice: string;
  onMaxPriceChange: (value: string) => void;
  listingType: "rent" | "sale";
  onListingTypeChange: (value: "rent" | "sale") => void;
  hasLocalFilters: boolean;
  onClearLocalFilters: () => void;
  dealId: string | undefined;
}

export function PropertySearchFilters({
  query,
  onQueryChange,
  propertyType,
  onPropertyTypeChange,
  cityFilter,
  onCityFilterChange,
  maxPrice,
  onMaxPriceChange,
  listingType,
  onListingTypeChange,
  hasLocalFilters,
  onClearLocalFilters,
  dealId,
}: PropertySearchFiltersProps) {
  return (
    <>
      <div className="mt-5 max-w-2xl">
        <label htmlFor="portal-property-search" className="sr-only">Buscar imóveis</label>
        <div className="relative">
          <SearchIcon className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            id="portal-property-search"
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={dealId ? "Buscar pelo nome do imóvel" : "Buscar por imóvel, bairro ou cidade"}
            autoComplete="off"
            className="h-12 w-full rounded-2xl border border-border bg-card pl-11 pr-11 text-sm text-foreground shadow-sm outline-none transition focus:border-primary-500 focus:ring-4 focus:ring-primary-500/10"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange("")}
              className="absolute right-2 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              aria-label="Limpar busca"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex max-w-3xl flex-wrap items-end gap-2">
        <label className="sr-only" htmlFor="portal-filter-type">Tipo de imóvel</label>
        <NativeSelect
          id="portal-filter-type"
          value={propertyType}
          onChange={(event) => onPropertyTypeChange(event.target.value)}
          className="h-10 rounded-xl border border-border bg-card px-3 py-0 text-xs font-semibold text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
          style={{ lineHeight: "2.5rem" }}
        >
          <option value="">Todos os tipos</option>
          <option value="apartment">Apartamento</option>
          <option value="house">Casa</option>
          <option value="land">Terreno</option>
          <option value="commercial">Comercial</option>
        </NativeSelect>
        <label className="sr-only" htmlFor="portal-filter-city">Cidade ou bairro</label>
        <input
          id="portal-filter-city"
          value={cityFilter}
          onChange={(event) => onCityFilterChange(event.target.value)}
          placeholder="Cidade ou bairro"
          className="h-10 min-w-[150px] rounded-xl border border-border bg-card px-3 text-xs text-foreground shadow-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
        />
        <label className="sr-only" htmlFor="portal-filter-max">Preço máximo</label>
        <input
          id="portal-filter-max"
          value={maxPrice}
          onChange={(event) => onMaxPriceChange(event.target.value.replace(/[^\d]/g, ""))}
          inputMode="numeric"
          placeholder="Preço máximo"
          className="h-10 w-32 rounded-xl border border-border bg-card px-3 text-xs text-foreground shadow-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
        />
        {hasLocalFilters ? (
          <button
            type="button"
            onClick={onClearLocalFilters}
            className="h-10 rounded-xl px-3 text-xs font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Limpar filtros
          </button>
        ) : null}
      </div>

      {dealId && (
        <div className="mt-4 inline-flex rounded-full border border-border bg-card p-1 shadow-sm" role="group" aria-label="Finalidade do imóvel">
          {([{ value: "rent", label: "Para alugar" }, { value: "sale", label: "Para comprar" }] as const).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => onListingTypeChange(option.value)}
              aria-pressed={listingType === option.value}
              className={clsx(
                "rounded-full px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500",
                listingType === option.value
                  ? "bg-foreground text-background shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
