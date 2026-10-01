# Evidência — detalhe do imóvel no portal do cliente (release `97c13cc5`)

Pedidos cobertos aqui:

1. "a visualização ainda está pobre. Considere as restrições de privacidade como
   valor pretendido e avaliado para o coprador/locador, mas exiba detalhes
   relevantes do imóvel: imagens com suporte a galeria, metragem, quartos,
   características, endereço etc."
2. "Está exibindo valor de venda que não pedi e pode melhorar a UX do carrossel."

## Causa (pedido 1)

O detalhe lia nomes de campo da ops (`media_images`, `thumbnail_url`,
`sale_price`, `rent_price`) que a projeção do portal (`portal.PropertySummary`)
não devolve. Resultado no beta: ícone de placeholder no lugar da foto, nenhuma
característica, nenhuma comodidade e nenhuma descrição. O imóvel do negócio
também caía em "Imóvel não encontrado" (corrigido antes, release `c4dc5c45`).

## O que foi medido

1. `projecao-no-beta.txt` — as colunas da projeção única
   (`propertySummaryColumns`, `toca-deal/internal/repositories/cross_postgres.go`)
   lidas do banco de beta para o imóvel `712ddc85-7980-4d80-be24-d13659605885`
   ("Casa Vitória Régia"): 5 imagens com legenda (Fachada / Piscina / Sala de
   estar / Cozinha / Suite principal), suítes 4, quartos 3, banheiros 3, vagas
   8, 300 m² total e útil, comodidades `["piscina"]`, descrição "Casa Vitória
   Régia", endereço Rua Vitória Régia, 152.

2. `bundle-publicado.txt` — a verificação roda contra o ARTEFATO PUBLICADO
   (`https://app-beta.suitee.com.br`, release `97c13cc5`) com a API mockada no
   navegador, provando que o bundle em produção traz a tela nova. Três cenários,
   3/3 passando:
   - imóvel do negócio: contador `1/3`, suítes, vagas, "Sobre o imóvel", endereço
     completo (o cliente é parte) e **nenhum preço** na tela — o cadastro do
     mock tem `R$ 1.400.000` e a asserção é `R$` ausente;
   - miniatura clicável (foto 3 → `3/3` e legenda "Sala de estar") e tela cheia
     do visualizador (abre cobrindo a viewport, fecha sem resíduo);
   - vitrine mascarada (sugestões): bairro/cidade/UF visíveis, endereço exato
     ausente e a explicação "Endereço completo liberado após agendar a visita.".

3. `depois-bundle-publicado-390x844.png` — tela publicada em viewport de celular:
   galeria com contador `1/3`, legenda, botão "Ampliar", faixa de miniaturas
   visível abaixo da foto (antes ficava cortada pelo `overflow-hidden` da caixa)
   e nenhum valor de venda.

4. `tela-cheia-bundle-publicado-390x844.png` — tela cheia do visualizador:
   fundo preto cobrindo a viewport, contador `3/3`, botão fechar, setas, legenda
   da foto atual e trilha de pontos.

5. `spec-verificacao-bundle-publicado.spec.ts` — a spec usada nos itens 2–4.
   As imagens aparecem quebradas nas capturas porque o mock aponta para caminhos
   que só existem no ambiente isolado de e2e (`/e2e-fixtures/*.jpg`); o que as
   capturas provam é o layout, os dados do cadastro e a ausência de preço.

## Decisões de produto registradas

- **Sem valor de anúncio no detalhe do portal.** O cadastro tem preço, mas quem
  conduz valor é a negociação; o número que vale para o cliente é o do negócio
  (tela de acompanhamento). Exibir o preço de anúncio ali abria divergência. O
  preço continua na vitrine/busca, onde comparar é o objetivo. (Regra em
  `docs/product/design/Suitee_Design_System_v1.md`.)
- **Privacidade como valor pretendido, não CSS.** `portal.MaskPropertyPrivacy`
  zera `Address` nas leituras de vitrine — `Search` (sugestões do negócio) e
  `ListRecommendations` — para a lista não levar rua e número ao navegador. O
  endereço completo sai apenas no imóvel DO negócio (`GetMyDealProperty` →
  `GetSummaryByIDService`). Cobertura:
  `toca-deal/internal/domain/portal/property_summary_test.go` e o cenário de
  vitrine da spec acima.
- **Galeria navegável e ampliável.** Toda foto é alcançável por arraste, seta,
  miniatura/ponto e tela cheia; a caixa da foto e a faixa de miniaturas são
  elementos separados (a altura fixa vale só para a foto). Cobertura:
  `PropertyGallery.test.tsx` (6 testes) e `e2e/portal-deal-tracking.spec.ts`
  (miniatura clicável + tela cheia cobrindo a viewport).

## Defeito encontrado e corrigido na própria entrega

O visualizador de tela cheia abria menor que a viewport: a animação de
zoom/fade padrão do `Dialog` escalava a caixa e a página aparecia em volta e por
baixo durante a abertura. O e2e da tela cheia passou a exigir que a janela cubra
a viewport — com o defeito ele falha (386 px de largura para 390 px), com a
correção passa. Evidência: medição no bundle publicado antes/depois (o print
`tela-cheia-...png` é o depois).

## O que NÃO foi verificado

- Confirmação visual em aparelho iOS real: depende do usuário. As capturas são do
  Chromium com viewport de celular.
- Fotos de chamados/manutenção do portal continuam sem dado no beta para
  verificação ponta a ponta (a ops assina URLs de 15 min; nenhum ticket com
  anexo no tenant observado).
- A lista de busca do portal continua mostrando o preço de anúncio (decisão
  acima). Se a intenção for remover preço de toda a superfície do portal, é um
  ajuste adicional.
