# Configurar pacotes — diagnóstico e proposta de UX

**Contexto:** gaveta “Configurar pacotes” da aba Documentos da esteira, no beta.
**Data:** 19/10/2026.

![Mockup da proposta](mockup.png)

## O que ainda trava

1. **Dois escopos concorrentes.** “Escopo para adicionar / selecionar” fica no topo, mas os cards de “Pacotes por escopo” têm o próprio escopo. O usuário precisa reconciliar duas fontes para saber onde está agindo.
2. **Todos os escopos abertos ao mesmo tempo.** A gaveta vira uma lista longa e repetitiva: três cards com o mesmo padrão, três botões primários “Aplicar” e o último card cortado pelo rodapé.
3. **Selecionado ≠ aplicado.** O select mostra “PF — Compra à Vista (5 docs)” como se o pacote já estivesse aplicado. Não há distinção entre o modelo escolhido (rascunho) e o pacote vigente.
4. **Ações destrutivas ao lado do Apply.** “Substituir pacote” e “Limpar checklist” ficam imediatamente abaixo do botão primário, sem separação nem contexto de impacto. O “Limpar” desabilitado fica quase invisível.
5. **Rodapé sem escopo.** “Selecionar docs” e “Adicionar documento” dependem do select lá em cima. Ao rolar até o rodapé, o usuário não sabe mais em qual parte está adicionando.
6. **Jargão e redundância.** “Escopo”, “modelo” e “pacote” se misturam; “0 itens”, “0 documentos” e “Nenhum item” repetem a mesma informação.
7. **Sem preview do pacote.** O select só diz “(5 docs)”, mas não quais documentos. A lista “Itens do checklist” mostra o checklist atual, não o conteúdo do pacote.
8. **Sobreposição.** O rodapé cobre o último card; falta padding inferior no corpo.
9. **Sem estado de pacote aplicado.** O backend não persiste qual template foi aplicado; o select mantém o valor e parece um estado que não existe.
10. **Hierarquia fraca.** Três CTAs primários iguais; o olho não sabe qual é o próximo passo.

## Proposta

### 1. Uma parte por vez

Substituir a lista de todos os escopos por **tabs/segmented control de partes** no topo:

- `Geral 0` · `Fernando Pessoa 1` · `André Figueira 1`;
- a parte ativa controla o detalhe abaixo e o rodapé;
- com muitas partes, as tabs rolam horizontalmente; “Geral” é uma parte.

### 2. Uma única fonte de escopo

Remover o bloco “Escopo para adicionar / selecionar”. A parte ativa das tabs é o escopo de **tudo** na gaveta:

- o detalhe mostra o checklist e o pacote daquela parte;
- o rodapé diz **“Adicionar em: Comprador — Fernando Pessoa”**;
- “Selecionar docs” e “Adicionar documento” usam essa parte, sem memória e sem select duplicado.

### 3. Separar estado atual de proposta

Dois blocos com papéis claros:

| Bloco | O que é | Ações |
|---|---|---|
| **Checklist atual** | o que existe hoje na parte, com status real | ver itens; nada destrutivo |
| **Aplicar um pacote** | uma proposta até o clique em aplicar | select + **preview dos documentos do pacote** + “Aplicar pacote” |

- O select começa em “Selecione um modelo…” ou mostra “Modelo selecionado” (rascunho), nunca “pacote aplicado”.
- O preview lista os documentos do pacote (ex.: RG/CNH, CPF, certidão, comprovante de residência, comprovante de renda).
- A nota “Aplicar complementa o checklist; não remove os itens atuais” deixa o efeito explícito.
- Depois de aplicar, o select volta ao placeholder ou vira “Aplicado agora”; a fonte de verdade continua sendo o checklist.

### 4. Ações avançadas separadas

“Substituir pacote” e “Limpar checklist” saem de perto do Apply e vão para uma área **“Ações avançadas”**, abaixo de um divisor:

- “Substituir pacote” explica que remove os itens atuais e aplica o novo modelo;
- “Limpar checklist” mostra a contagem e pede confirmação;
- ambos ficam desabilitados/ocultos quando não se aplicam.

### 5. Rodapé contextual e layout sem sobreposição

- Rodapé fixo com a parte explícita e os dois botões;
- corpo com padding inferior suficiente para o último card não ficar atrás do rodapé;
- um único CTA primário por tela: “Aplicar pacote” no bloco de pacote; “Adicionar documento” no rodapé.

## Antes → depois

| Hoje | Proposta |
|---|---|
| Escopo no topo + cards com escopo próprio | Tabs de parte no topo; uma fonte de escopo |
| Todos os escopos abertos | Uma parte por vez; troca por tabs |
| Select parece pacote aplicado | “Checklist atual” + “Modelo selecionado” (rascunho) + preview |
| Substituir/Limpar ao lado do Apply | “Ações avançadas” separadas, com impacto |
| Rodapé sem contexto | “Adicionar em [parte]” + botões |
| “Escopo” repetido | “Parte” para o contexto; “Pacote” para o template |
| “0 itens / 0 documentos / Nenhum item” | Um estado vazio claro: “Nenhum item. Aplique um pacote para começar.” |

## O que não muda

- **Aplicar pacote (append)**, **substituir** e **limpar** continuam existindo, com as mesmas regras e confirmações.
- **Selecionar docs** (picker) e **adicionar documento** continuam, agora com a parte explícita no rodapé.
- **Checklist atual**, status por item, contagem e multi-party/Geral permanecem.
- O backend não muda para esta versão; a persistência do **pacote aplicado** é um follow-up separado.

## Estados

- **Parte vazia:** “Nenhum item neste escopo. Aplique um pacote para começar.”; “Limpar/Substituir” desabilitados.
- **Parte com itens:** lista compacta + pacote; ações avançadas disponíveis.
- **Muitas partes:** tabs com scroll horizontal; contagem por parte.
- **Muitos itens:** lista com “Ver todos”/scroll; o resumo da parte mostra a contagem.
- **Pacote sem modelo selecionado:** preview vazio e “Aplicar” desabilitado.

## Decisão pendente

Para exibir **“Pacote aplicado: Locação padrão · 6 itens”** é preciso persistir no backend qual template foi aplicado por parte (e quando). Até lá, a gaveta deve mostrar o **checklist real** e tratar o select como rascunho — que é o que o mockup propõe.
