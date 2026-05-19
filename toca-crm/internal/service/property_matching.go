package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

// property_matching.go — Match Properties / Cruzamento Inteligente (#415).
//
// Resolve a pergunta "quais imóveis disponíveis batem com as preferências
// deste lead?" via score ponderado. Algoritmo isolado em função pura
// (`ScoreProperty`) pra ser testado sem mexer em rede; o método de
// serviço lá embaixo só orquestra (lookup do lead, fetch de properties,
// rankeamento).
//
// Pesos por critério (audit J02 #415 AC):
//   - Faixa de preço:  40
//   - Localização:     30
//   - Área (m²):       15
//   - Quartos:         15
//
// Quando o lead NÃO declarou um critério (ex.: sem preferred_location),
// o peso desse critério é redistribuído entre os outros — assim leads
// com preferências parciais não tiram nota baixa por omissão.

// MatchedProperty agrega um imóvel candidato + o score final + breakdown
// detalhado para o frontend explicar ao usuário por que o match foi bom
// ou ruim. Mantém PropertyClientResult inteiro (não enxuga) — o
// resumo/foto/preço vem direto pro card "Sugestões" sem segundo round-trip.
type MatchedProperty struct {
	Property clients.PropertyDTO `json:"property"`
	Score    float64             `json:"score"`     // 0..100, com 2 casas decimais
	Reasons  MatchBreakdown      `json:"reasons"`   // explicabilidade por critério
}

// MatchBreakdown — contribuição de cada dimensão para o score final.
// Soma esperada == Score quando todos os critérios tinham peso original.
// Quando o lead omite um critério, sua contribuição vira 0 e os outros
// pesos sobem proporcionalmente — o frontend pode renderizar isso em
// formato de barra ("Preço 35/40, Localização 25/30, …").
type MatchBreakdown struct {
	Price        float64 `json:"price"`        // 0..PriceWeight
	Location     float64 `json:"location"`     // 0..LocationWeight
	Area         float64 `json:"area"`         // 0..AreaWeight
	Bedrooms     float64 `json:"bedrooms"`     // 0..BedroomsWeight
	UsedWeights  Weights `json:"used_weights"` // pesos efetivos após redistribuição
}

// Weights — pesos por critério, configuráveis caso queiramos
// per-tenant no futuro. Constants abaixo seguem o critério do issue.
type Weights struct {
	Price    float64 `json:"price"`
	Location float64 `json:"location"`
	Area     float64 `json:"area"`
	Bedrooms float64 `json:"bedrooms"`
}

// DefaultMatchWeights — pesos do issue #415. Mantido como var (não
// const) para tests poderem comparar valores; soma == 100.
var DefaultMatchWeights = Weights{
	Price:    40,
	Location: 30,
	Area:     15,
	Bedrooms: 15,
}

// ScoreProperty é a função pura de matching. Recebe a preferência do
// lead e o imóvel candidato; devolve breakdown + score consolidado.
// Sem dependência em I/O — ideal para table-driven tests.
//
// Critério ausente no lead → o peso desse critério é redistribuído
// proporcionalmente entre os outros. Se TUDO está ausente, retorna
// score=0 (lead sem preferências, sem como rankear).
func ScoreProperty(li lead.LeadProperty, prop clients.PropertyDTO, weights Weights) MatchBreakdown {
	// 1. Decide quais critérios o lead expressou. Critério "ativo"
	//    quando há informação para comparar.
	hasPrice := li.PriceRange.Min > 0 || li.PriceRange.Max > 0
	hasLocation := strings.TrimSpace(li.PreferredLocation) != ""
	hasArea := (li.Features.AreaMin != nil && *li.Features.AreaMin > 0) ||
		(li.Features.AreaMax != nil && *li.Features.AreaMax > 0)
	hasBedrooms := li.Features.Bedrooms != nil && *li.Features.Bedrooms > 0

	// 2. Redistribui o peso de critérios ausentes entre os ativos.
	used := redistributeWeights(weights, hasPrice, hasLocation, hasArea, hasBedrooms)

	bk := MatchBreakdown{UsedWeights: used}

	// 3. Pontuação por critério (0..1 normalizado) × peso efetivo.
	if hasPrice {
		bk.Price = priceScore(li.PriceRange, propertyPrice(prop)) * used.Price
	}
	if hasLocation {
		bk.Location = locationScore(li.PreferredLocation, prop) * used.Location
	}
	if hasArea {
		bk.Area = areaScore(li.Features.AreaMin, li.Features.AreaMax, prop.AreaTotal) * used.Area
	}
	if hasBedrooms {
		bk.Bedrooms = bedroomsScore(*li.Features.Bedrooms, prop.Bedrooms) * used.Bedrooms
	}
	return bk
}

// Total devolve a soma agregada do breakdown, arredondada para 2 casas
// decimais — útil para a UI mostrar "87,53 / 100".
func (b MatchBreakdown) Total() float64 {
	sum := b.Price + b.Location + b.Area + b.Bedrooms
	return math.Round(sum*100) / 100
}

// ---------------------------------------------------------------------------
// Helpers de scoring por critério — todos retornam 0..1, sem peso aplicado
// ---------------------------------------------------------------------------

// priceScore vale 1.0 quando o preço cai dentro da faixa do lead.
// Fora da faixa, decresce linearmente até 0 conforme a distância
// relativa (cap em 50% acima do max ou abaixo do min). Sem preço
// declarado pelo imóvel → 0 (não dá pra comparar).
func priceScore(r lead.PriceRange, propertyPrice float64) float64 {
	if propertyPrice <= 0 {
		return 0
	}
	min, max := r.Min, r.Max
	// Tolerar caso o lead só preenche um lado (ex.: max=500k, sem min).
	if min == 0 && max > 0 {
		// "até 500k" — qualquer preço <= max bate, acima decresce.
		if propertyPrice <= max {
			return 1
		}
		// Distância relativa: a partir de max, perdemos 1.0 quando o
		// preço dobra o max. tolerância 50%: > 1.5x cap em 0.
		overshoot := (propertyPrice - max) / max
		return math.Max(0, 1-overshoot/0.5)
	}
	if max == 0 && min > 0 {
		// "a partir de 300k" — bate quando price >= min.
		if propertyPrice >= min {
			return 1
		}
		undershoot := (min - propertyPrice) / min
		return math.Max(0, 1-undershoot/0.5)
	}
	// Faixa completa.
	if propertyPrice >= min && propertyPrice <= max {
		return 1
	}
	if propertyPrice < min {
		undershoot := (min - propertyPrice) / min
		return math.Max(0, 1-undershoot/0.5)
	}
	// propertyPrice > max
	overshoot := (propertyPrice - max) / max
	return math.Max(0, 1-overshoot/0.5)
}

// locationScore — match por substring (case-insensitive) no
// neighborhood, city ou street do imóvel. Heurística simples para v1;
// versões futuras podem fazer geocoding + raio em km.
//
// Lead preferred_location pode ter múltiplos termos separados por
// vírgula ou "/" ("Centro / Bela Vista"). Qualquer match conta como 1.0;
// match parcial (substring de uma palavra) conta como 0.7.
func locationScore(preferred string, prop clients.PropertyDTO) float64 {
	terms := splitLocationTerms(preferred)
	if len(terms) == 0 {
		return 0
	}
	haystack := strings.ToLower(strings.Join([]string{
		prop.Neighborhood, prop.City, prop.Street, prop.State,
	}, " "))
	best := 0.0
	for _, term := range terms {
		t := strings.ToLower(strings.TrimSpace(term))
		if t == "" {
			continue
		}
		if strings.Contains(haystack, t) {
			// match exato/contém substring inteira
			if best < 1.0 {
				best = 1.0
			}
			continue
		}
		// match por prefixo do termo (5+ chars) — pega "centr" matching "Centro"
		if len(t) >= 5 {
			for _, word := range strings.Fields(haystack) {
				if strings.HasPrefix(word, t[:5]) {
					if best < 0.7 {
						best = 0.7
					}
					break
				}
			}
		}
	}
	return best
}

// areaScore — 1.0 quando a área cai dentro do range; decresce com
// distância relativa. Tolera campos parcialmente preenchidos.
func areaScore(minPtr, maxPtr *float64, propArea float64) float64 {
	if propArea <= 0 {
		return 0
	}
	var min, max float64
	if minPtr != nil {
		min = *minPtr
	}
	if maxPtr != nil {
		max = *maxPtr
	}
	switch {
	case min > 0 && max > 0:
		if propArea >= min && propArea <= max {
			return 1
		}
		if propArea < min {
			return math.Max(0, 1-(min-propArea)/min/0.5)
		}
		return math.Max(0, 1-(propArea-max)/max/0.5)
	case max > 0:
		if propArea <= max {
			return 1
		}
		return math.Max(0, 1-(propArea-max)/max/0.5)
	case min > 0:
		if propArea >= min {
			return 1
		}
		return math.Max(0, 1-(min-propArea)/min/0.5)
	}
	return 0
}

// bedroomsScore — convenção "lead.Bedrooms" é o MÍNIMO desejado. 1.0
// se o imóvel tem >= esse número; decresce em 0.5 por quarto faltante.
func bedroomsScore(leadMinBedrooms, propBedrooms int) float64 {
	if propBedrooms <= 0 {
		return 0
	}
	if propBedrooms >= leadMinBedrooms {
		// Pequena penalidade quando o imóvel é grande demais (ex.: lead
		// quer 2, imóvel tem 5 — sobre-dimensionado custa). Levíssimo.
		extra := float64(propBedrooms - leadMinBedrooms)
		if extra <= 1 {
			return 1
		}
		// 2 quartos a mais → 0.85; 3+ a mais → 0.7 minimum.
		penalty := math.Min(0.3, (extra-1)*0.15)
		return 1 - penalty
	}
	gap := float64(leadMinBedrooms - propBedrooms)
	return math.Max(0, 1-gap*0.5)
}

// redistributeWeights — se o lead omite critérios, os pesos restantes
// sobem proporcionalmente para manter a soma == 100. Evita penalizar
// leads com preferências parciais.
func redistributeWeights(base Weights, hasPrice, hasLocation, hasArea, hasBedrooms bool) Weights {
	total := 0.0
	active := Weights{}
	if hasPrice {
		active.Price = base.Price
		total += base.Price
	}
	if hasLocation {
		active.Location = base.Location
		total += base.Location
	}
	if hasArea {
		active.Area = base.Area
		total += base.Area
	}
	if hasBedrooms {
		active.Bedrooms = base.Bedrooms
		total += base.Bedrooms
	}
	if total == 0 {
		return Weights{} // sem critério: tudo zero
	}
	// Multiplicador para chegar em 100.
	mult := 100.0 / total
	active.Price *= mult
	active.Location *= mult
	active.Area *= mult
	active.Bedrooms *= mult
	return active
}

// propertyPrice — extrai o valor "que importa pro match" do PropertyDTO.
// Se for venda usa sale_price.current_amount; locação usa rent_price.
func propertyPrice(p clients.PropertyDTO) float64 {
	if p.SalePrice > 0 {
		return p.SalePrice
	}
	return p.RentPrice
}

// splitLocationTerms separa "Centro / Bela Vista, Pinheiros" em
// ["Centro", "Bela Vista", "Pinheiros"]. Tolera múltiplos separadores.
func splitLocationTerms(raw string) []string {
	r := strings.NewReplacer("/", ",", ";", ",", "|", ",")
	parts := strings.Split(r.Replace(raw), ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}

// ---------------------------------------------------------------------------
// Service-level orchestration
// ---------------------------------------------------------------------------

// propertyLookup é a interface mínima que MatchProperties precisa do
// CoreClient — definida local para destacar nas dependências e facilitar
// mock em testes.
type propertyLookup interface {
	SearchProperties(ctx context.Context, filter clients.PropertyFilterDTO) ([]clients.PropertyDTO, error)
}

// ErrLeadHasNoPreferences sinaliza que o lead não tem property_interest
// suficiente pra rodar matching. Handler responde 422 — o admin precisa
// completar o cadastro antes de pedir sugestões.
var ErrLeadHasNoPreferences = errors.New("lead has no property_interest preferences to match against")

// MatchProperties busca imóveis e rankeia por compatibilidade com as
// preferências do lead. Limite (default 10) controla quantos top
// matches retornar. Aplica filtro server-side por listing_type (sale vs
// rent) inferido do role do lead, evitando trazer locações pra um
// comprador (ou vice-versa).
func (s *LeadService) MatchProperties(ctx context.Context, tenantID, leadID string, limit int) ([]MatchedProperty, error) {
	if s.propertyClient == nil {
		return nil, errors.New("property lookup client not configured")
	}
	if limit <= 0 || limit > 100 {
		limit = 10
	}

	l, err := s.repo.GetByID(ctx, leadID)
	if err != nil {
		return nil, fmt.Errorf("lead lookup: %w", err)
	}
	if l == nil {
		return nil, errors.New("lead not found")
	}
	// O repo é tenant-agnostic na assinatura (legado); validamos
	// manualmente aqui para impedir cross-tenant lookup. Sem isso, um
	// admin de tenant A poderia pedir match-properties de um lead do
	// tenant B passando o id.
	if l.TenantID != "" && tenantID != "" && l.TenantID != tenantID {
		return nil, errors.New("lead not found")
	}

	pref := l.PropertyInterest
	if pref == nil || !hasAnyPreference(*pref) {
		return nil, ErrLeadHasNoPreferences
	}

	// Filtro pro CoreClient: pega só imóveis disponíveis (não vendidos/
	// alugados/inativos) + listing_type compatível com o role do lead.
	filter := clients.PropertyFilterDTO{
		TenantID:    tenantID,
		ListingType: listingTypeForLead(l.Role),
		Limit:       200, // teto razoável para o pool de candidatos
	}
	// Hint de filtro por preço — pode reduzir o pool antes de scoring.
	// Tolera caso só um lado está preenchido.
	if pref.PriceRange.Min > 0 {
		min := pref.PriceRange.Min * 0.7 // 30% abaixo do mínimo declarado entram (downgrade tolerável)
		filter.MinPrice = &min
	}
	if pref.PriceRange.Max > 0 {
		max := pref.PriceRange.Max * 1.3 // 30% acima do máximo declarado entram (upgrade tolerável)
		filter.MaxPrice = &max
	}

	candidates, err := s.propertyClient.SearchProperties(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("property lookup: %w", err)
	}

	scored := make([]MatchedProperty, 0, len(candidates))
	for _, p := range candidates {
		bk := ScoreProperty(*pref, p, DefaultMatchWeights)
		total := bk.Total()
		// Cut-off: descartamos matches < 30. Caller pode mostrar
		// "nenhum match relevante" quando o array vier vazio.
		if total < 30 {
			continue
		}
		scored = append(scored, MatchedProperty{
			Property: p,
			Score:    total,
			Reasons:  bk,
		})
	}

	// Ordenação desc por score; quebra de empate por preço ASC quando
	// limit corta — o mais "barato dentro do match" ganha empate.
	sort.SliceStable(scored, func(i, j int) bool {
		if scored[i].Score != scored[j].Score {
			return scored[i].Score > scored[j].Score
		}
		return propertyPrice(scored[i].Property) < propertyPrice(scored[j].Property)
	})

	if len(scored) > limit {
		scored = scored[:limit]
	}
	return scored, nil
}

// hasAnyPreference responde "vale a pena tentar matching?". Critério:
// pelo menos um dos 4 critérios do score está preenchido.
func hasAnyPreference(p lead.LeadProperty) bool {
	if p.PriceRange.Min > 0 || p.PriceRange.Max > 0 {
		return true
	}
	if strings.TrimSpace(p.PreferredLocation) != "" {
		return true
	}
	if p.Features.AreaMin != nil && *p.Features.AreaMin > 0 {
		return true
	}
	if p.Features.AreaMax != nil && *p.Features.AreaMax > 0 {
		return true
	}
	if p.Features.Bedrooms != nil && *p.Features.Bedrooms > 0 {
		return true
	}
	return false
}

// listingTypeForLead infere "sale" vs "rent" a partir do role do
// lead. Quando o role não dá pista (lead genérico), volta "" — o filtro
// fica neutro e o backend devolve ambos os tipos.
func listingTypeForLead(role lead.ClientRole) string {
	switch role {
	case lead.ClientRoleTenant:
		return "rent"
	case lead.ClientRoleBuyer:
		return "sale"
	default:
		return ""
	}
}
