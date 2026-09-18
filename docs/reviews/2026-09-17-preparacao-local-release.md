# Preparação local para release — 17/09/2026

**Escopo autorizado:** somente preparação local. Esta etapa não publica imagens, não executa SSH, não migra bancos remotos e não promove release.

Complementa a [execução das melhorias](2026-09-16-execucao-melhorias.md), que contém as provas anteriores das jornadas reais de visita e financeiro.

## Homologação de UX

A nova [suíte de navegador](../../toka/e2e/calendar-portal-ux.spec.ts) usa as páginas reais `/agenda` e `/portal`, com dados sintéticos e respostas HTTP interceptadas. Está no grupo obrigatório `ciCritical`; a configuração isolada impede acesso à infraestrutura externa e rejeita mutações não previstas.

São três cenários, repetidos em Chromium nas larguras de 1.280 e 390 px:

1. Agenda com teclado: abertura, contenção de Tab, popover, Escape na camada superior, expansão/recolhimento e retorno do foco ao acionador.
2. Edição de solicitação do portal: erro 500 com código de suporte, preservação do título, botão novamente disponível e nova tentativa com o mesmo payload até sucesso.
3. Cancelamento de visita confirmada: imóvel, data/horário e efeito na agenda visíveis; “Manter visita” sem requisição; falha de cancelamento preserva o diálogo e permite recuperação.

A inspeção encontrou e corrigiu dois problemas: detalhes e edição da agenda abriam simultaneamente como modais; a confirmação controlada não restaurava foco porque não utiliza um Trigger da primitiva. Agora apenas um painel da agenda fica ativo e [ConfirmDialog](../../toka/src/shared/components/ConfirmDialog.tsx) captura e restaura o acionador conectado.

A página do portal também montava um segundo Toaster, duplicando os avisos. Foi mantido o Toaster global, com afastamento mobile acima do rodapé/navegação; os testes exigem um aviso único e seu retângulo inteiro visível.

Os rótulos dos dez campos da agenda estão associados aos controles por IDs únicos; a entrada manual e a remoção de imóvel recebem nomes acessíveis. [PropertyPicker](../../toka/src/shared/components/PropertyPicker.tsx) aceita ID opcional no acionador.

O build isolado também preservava um import de Google Fonts após o pipeline CSS. O plugin de E2E agora remove esse import dos assets finais, preservando a contenção de rede; a configuração de produção permanece separada.

**Resultado:** seis cenários passaram na rodada final, sem erros de runtime não tratados ou requisições externas registradas pelo servidor de contenção. Capturas desktop/mobile foram inspecionadas. TypeScript, fronteiras de features, classificação E2E e 14 regressões focadas dos componentes e consumidores da confirmação passaram. A prova em viewport mobile não equivale a homologação em aparelho real, Safari, leitor de tela ou teclado virtual. As APIs simuladas verificam interação e recuperação da UI; não repetem a prova de persistência entre serviços.

## Processo de release

`make test-deployment` encontrou divergência entre a versão fixada do pacote Supabase CLI (`2.110.0`) e as referências antigas (`2.107.0`) da imagem, label, gate, teste e guia. Foram alinhadas à versão já fixada, mantendo o lockfile e a verificação de digest da receita.

Após a correção, passaram:

- Testes de release, incluindo validação do manifesto, promoção controlada e rollback.
- Gate de migração: 33 cenários.
- Pipeline por ambiente: 9 cenários.
- Wrapper de envio: 7 cenários, incluindo bloqueio de worktree alterado.
- `make check-compose`: estrutura válida em local, test, beta e prod, com variáveis sintéticas.
- Build real de uma imagem exclusiva de QA da CLI; execução `--version` com `--network none` retornou `2.110.0`. Nenhum segredo foi passado à imagem ou ao container.

Os testes de release usam comandos e infraestrutura simulados. Não demonstram conectividade ou credenciais do destino.

## Roteiro para uma futura publicação

O [fluxo normal do projeto](../development/build-test-deploy.md) exige snapshot Git imutável. O worktree desta entrega ainda contém alterações não commitadas; o wrapper recusa esse estado e envia somente `git archive HEAD`. Portanto, esta preparação não deve ser descrita como uma release publicável pelo SHA atual.

Quando houver uma solicitação de publicação:

1. Revisar o diff completo, documentação e migration `20260916180000_calendar_agent_day_reservations.sql`; definir ambiente de destino e consolidar o código em commit.
2. Executar os gates do projeto e publicar as imagens correspondentes ao SHA completo pelo fluxo existente.
3. Usar `make deploy ENV=beta` ou `make deploy ENV=prod`, conforme o destino escolhido. O primeiro preflight faz dry-run de migração; eventual aprovação de migração deve ser explícita para o SHA exato e fornecida ao comando, nunca persistida no arquivo de ambiente.
4. Conferir alvo/roles do banco, ledger/checksums e o plano de migração antes de aplicar. Não executar a migration isoladamente para contornar o gate.
5. Fazer smoke no destino com solicitar → confirmar → reagendar → cancelar visita, falha de gravação recuperável e atualização imediata do portal; conferir CORS/request ID, release dos diagnósticos e carregamento das regras Prometheus.
6. Homologar provedor externo de assinatura, leitor de tela, Safari/aparelho real e comportamento do teclado virtual, que continuam fora desta preparação local.

Para reproduzir os testes locais de UX, a partir de `toka/`:

```sh
node scripts/check-e2e-classification.mjs
./node_modules/.bin/playwright test --config=playwright.ci.config.ts calendar-portal-ux.spec.ts --workers=1
```

O runner inicia e encerra seus próprios servidores isolados; não reutiliza a stack da aplicação em uso.

## Graphify e documentação

Atualização AST concluída: 21.024 nós, 49.706 arestas e 1.072 comunidades, sem chamadas a modelos externos. `graph.json` e `GRAPH_REPORT.md` foram atualizados. O HTML não foi regenerado porque o grafo ultrapassa o limite de 5.000 nós; os 30 arquivos de dados/JSON sem nós continuam reportados pelo extrator.

Validação documental passou: 137 Markdown, 619 rotas, 136 vínculos de eventos e 198 links legados no baseline. O grafo orienta relações de código; a documentação acima registra os limites da evidência operacional.

## Reavaliação posterior

O [novo diagnóstico de 17/09/2026](2026-09-17-novo-diagnostico.md) revalidou a UX e identificou cinco prioridades naquele estado do código, incluindo integridade de eventos de assinatura, concorrência na agenda e reconciliação entre serviços. Os testes de preparação acima não eliminam esses achados; a rodada posterior de correções e suas novas provas estão registradas abaixo.

## Implementação posterior ao diagnóstico

As cinco prioridades do diagnóstico foram tratadas na [rodada de correções de 17/09/2026](2026-09-17-correcao-novo-diagnostico.md), com comportamento, recuperação e evidências separados das validações históricas acima.
