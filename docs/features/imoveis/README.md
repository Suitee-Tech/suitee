# Imóveis & Captações — BDD

Cadastro e gestão do portfólio de imóveis (estoque) e o pipeline dedicado de
captação (relação proprietário → imóvel publicado).

## Compatibilidade com imóveis legados

Registros antigos podem retornar `media: {}` ou omitir `media.images`,
`media.videos` e outras coleções opcionais. O mapper do frontend normaliza
essas formas para arrays vazios antes da renderização. A listagem em
`/imoveis` não deve executar `.map()` diretamente sobre campos opcionais;
testes de regressão cobrem payloads legados e modernos.

## Rotas cobertas

- `/imoveis` — listagem geral do estoque com filtros por status.
  → [properties-list.feature](./properties-list.feature)
- `/imoveis/:id` — detalhe completo do imóvel (galeria, financeiro, performance).
  → [property-detail.feature](./property-detail.feature)
- `/captacoes` — pipeline de captação (kanban e lista).
  → [captacoes.feature](./captacoes.feature)

## Permissões relevantes

- `properties:read`, `properties:write`, `properties:delete`.
  (P1/A7: `properties:publish` foi removida — publicar é o campo
  `publication_status` gravado pelo update de imóvel, guardado por
  `properties:write`. No detalhe do imóvel, o popover de status tem o switch
  **Publicar no site**; mudar para **Anunciado** também publica no site.)
- `properties:capture` (referenciada na rota `/captacoes`).
- `documents:read/write` para a aba de documentação.
- `deals:read` para a sidebar de negócios vinculados.

## Integrações relevantes

- **Supabase Storage** — imagens e vídeos do imóvel.
- **Portais externos** — publicação automática quando status = "Anunciado".
- **Geocoding / mapas** — coordenadas do imóvel para o mapa.
- **CRM** — leads interessados aparecem na sidebar.

## Backlog documental para drill-down

Os itens abaixo pedem cenários BDD mais detalhados; não constituem, por si
só, prova de que a funcionalidade esteja ausente do produto.

- Detalhar passos por cenário (mensagens, validações, payloads).
- Wizard de captação completo (`CaptacaoWizard`) com todos os passos.
- Cenários de publicação multi-portal e desfazer publicação.
- Cenários de performance web (visualizações, leads gerados, conversão).
- Cenários de mídia (ordenação, capa, vídeo, tour 360).
