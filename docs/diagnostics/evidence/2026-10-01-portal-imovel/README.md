# Evidência — detalhe do imóvel no portal do cliente (release `50ce4d50`)

Pedido: "a visualização ainda está pobre. Considere as restrições de privacidade
como valor pretendido e avaliado para o coprador/locador, mas exiba detalhes
relevantes do imóvel: imagens com suporte a galeria, metragem, quartos,
características, endereço etc."

## Causa

O detalhe lia nomes de campo da ops (`media_images`, `thumbnail_url`,
`sale_price`, `rent_price`) que a projeção do portal (`portal.PropertySummary`)
não devolve. Resultado no beta: ícone de placeholder no lugar da foto, "Preço
sob consulta" mesmo com preço cadastrado, nenhuma característica, nenhuma
comodidade e nenhuma descrição. O imóvel do negócio também caía em "Imóvel não
encontrado" (corrigido antes, release `c4dc5c45`).

## O que foi medido

1. `projecao-no-beta.txt` — as colunas da projeção única
   (`propertySummaryColumns`, `toca-deal/internal/repositories/cross_postgres.go`)
   lidas do banco de beta para o imóvel `712ddc85-7980-4d80-be24-d13659605885`
   ("Casa Vitória Régia"): 5 imagens com legenda (Fachada / Piscina / Sala de
   estar / Cozinha / Suite principal), suítes 4, quartos 3, banheiros 3, vagas
   8, 300 m² total e útil, comodidades `["piscina"]`, descrição "Casa Vitória
   Régia", endereço Rua Vitória Régia, 152.

2. `bundle-publicado.txt` — a verificação roda contra o ARTEFATO PUBLICADO
   (`https://app-beta.suitee.com.br`, release `50ce4d50`) com a API mockada no
   navegador, provando que o bundle em produção traz a tela nova. Dois cenários,
   2/2 passando:
   - imóvel do negócio: contador `1/3`, miniatura "Ver foto 2: Piscina",
     `R$ 1.400.000` (e nunca "Preço sob consulta"), suítes, vagas, comodidade
     "Piscina", "Sobre o imóvel" e o endereço completo (o cliente é parte);
   - vitrine mascarada (sugestões): bairro/cidade/UF visíveis, endereço exato
     ausente e a explicação "Endereço completo liberado após agendar a visita.".

3. `depois-bundle-publicado-390x844.png` — captura da tela publicada em 390x844.
   As imagens aparecem quebradas porque o mock aponta para caminhos que só
   existem no ambiente isolado de e2e (`/e2e-fixtures/*.jpg`); o que a captura
   prova é o layout e os dados do cadastro (contador da galeria, legenda,
   endereço, preço "VENDA R$ 1.400.000", características e a seção
   "Características e lazer").

4. `spec-verificacao-bundle-publicado.spec.ts` — a spec usada no item 2.

## Regra de privacidade (valor avaliado, não CSS)

`portal.MaskPropertyPrivacy` zera `Address` nas leituras de VITRINE — `Search`
(sugestões do negócio) e `ListRecommendations` — para a lista de sugestões não
levar rua e número até o navegador. O endereço completo sai apenas no imóvel DO
negócio (`GetMyDealProperty` → `GetSummaryByIDService`), onde o cliente já é
parte e a visita está sendo combinada. Cobertura:
`toca-deal/internal/domain/portal/property_summary_test.go` (a máscara zera o
endereço e preserva características, áreas, preço, comodidades, descrição e
galeria) e o cenário de vitrine da spec acima.

## O que NÃO foi verificado

- Confirmação visual em aparelho iOS real: depende do usuário. A captura é do
  Chromium com viewport de celular.
- Fotos de chamados/manutenção do portal continuam sem dado no beta para
  verificação ponta a ponta (a ops assina URLs de 15 min; nenhum ticket com
  anexo no tenant observado).
