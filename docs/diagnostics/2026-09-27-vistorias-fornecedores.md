# Fornecedores, manutenção e vistorias integradas à agenda

## Correções

- **404 ao cadastrar fornecedor:** o gateway não registrava `/api/v1/suppliers`, embora a API de operações já oferecesse o cadastro. Foram adicionados o caminho base e os subcaminhos (consulta, tipos de serviço e edição).
- **Perda do formulário após cadastro:** `/suppliers` era tratado como uma alteração desconhecida e disparava reconciliação global, incluindo permissões. O novo domínio de sincronização mantém o agendamento aberto ao salvar um profissional.
- **Contratos legíveis:** seleção e pesquisa em manutenção usam referência/data, nome do cliente e imóvel. O UUID permanece como valor enviado à API, sem aparecer como descrição da opção. A gestão do aluguel e o contrato abrem a mesma manutenção com vínculo preenchido.
- **Vistoriadores cadastrados:** contrato e as duas apresentações do aluguel reutilizam o formulário de agendamento. A seleção oferece profissionais ativos dos tipos Vistoria, Vistorias, Vistoriador e Vistoriadora; permite cadastro inline e carrega todas as páginas. O servidor valida empresa, tipo e atividade e obtém o nome do cadastro, sem confiar no nome enviado pelo navegador.
- **Agenda:** criação, atualização, conclusão, cancelamento e exclusão da vistoria gravam um evento com o estado completo junto da alteração, na mesma transação. A agenda mantém um compromisso com identidade determinística por empresa/vistoria, ignora versões antigas e usa o fuso informado pelo dispositivo. O organizador autenticado e o fornecedor vistoriador são campos separados.
- **Fonte de edição:** compromissos originados de vistoria mostram o profissional e um link para a seção de vistorias do contrato. Edição/exclusão direta na agenda são recusadas para evitar divergência. O evento acompanha alterações feitas em operações. A seção do contrato permite reagendar data/profissional e cancelar com confirmação, usando o mesmo registro.

## Validação

- Gateway: teste HTTP de cadastro, listagem, tipos e atualização passando pelo proxy.
- Frontend: 54 testes em 7 arquivos passaram (manutenção, fornecedores, rótulos, sincronização e agenda).
- Navegador Chromium: 6 cenários passaram, em 390 e 1440 px, com APIs simuladas. Incluem cadastro inline, filtragem por serviço, preservação após falha, reagendamento, cancelamento confirmado, envio correto dos vínculos, pesquisa por cliente e retorno da agenda ao contrato.
- Go: serviços/handlers/repositórios de operações e agenda, compilação dos servidores e testes do pacote de eventos passaram.
- PostgreSQL 17 local, em banco descartável: gravação atômica da vistoria/evento, rollback após falha no outbox, exclusão com isolamento de empresa; projeção da agenda com repetição, reagendamento, cancelamento, mensagem antiga e isolamento de empresa.
- TypeScript, verificações de qualidade, design system, fronteiras e classificação E2E passaram. Build de produção aprovado; JavaScript inicial de 344,5 KiB gzip, abaixo do limite de 400 KiB.
- Inventário de rotas/eventos e grafo Graphify atualizados.

## Operação e limites

A sincronização é assíncrona e usa o outbox existente e RabbitMQ. Publicar as novas versões de **gateway, toca-ops, toca-calendar e frontend** é necessário para que o ambiente em execução reflita a correção. A fila da agenda é `toca-calendar.inspection.calendar_changed`; o evento é `inspection.calendar_changed`. Não há migração de esquema nova: os vínculos ficam no JSON de metadados já existente.

Vistorias antigas entram na agenda quando forem atualizadas; não foi executado backfill. O término mostrado é estimado em uma hora, limitado ao fim do dia. O compromisso espelha o agendamento de operações e não implementa reserva de disponibilidade externa do prestador.

Não houve deploy, alteração nos dados da aplicação, envio real ao profissional ou teste de entrega pelo broker do ambiente em execução. A prova de persistência usou banco descartável; a prova de interface usou fixtures locais. Runtime frontend utilizado: Node 26.3.1, enquanto o projeto fixa Node 24.18.0.

Evidências resumidas: `docs/diagnostics/evidence/2026-09-27-vistorias-fornecedores/`.

## Máscaras e validações de prestadores

O formulário compartilhado de cadastro e edição, utilizado por manutenção e vistorias, aplica máscara de telefone fixo/celular com DDD e de CPF/CNPJ. Nome, serviço e ao menos um contato são obrigatórios; telefone e e-mail preenchidos precisam ser válidos. CPF/CNPJ permanece opcional, com validação dos dígitos verificadores quando preenchido. Os erros aparecem junto aos campos após interação ou envio, com identificação acessível e foco no primeiro erro.

A API repete a validação e normaliza telefone para `+55`, documento para dígitos e e-mail para minúsculas. A busca de duplicidade reconhece registros anteriores com máscaras e sem código de país. O teste real de banco revelou e permitiu corrigir o tratamento incorreto de `sql.ErrNoRows`, que impedia prosseguir quando nenhum duplicado existia. Registros legados inválidos precisam ser corrigidos ao editar; nenhum dado existente foi migrado.

Validação desta etapa: 26 testes frontend em três arquivos; seis cenários Chromium com APIs simuladas, em 390 e 1440 px; testes Go de modelo, serviços, handlers e repositórios; teste PostgreSQL em banco descartável para compatibilidade de contatos, ausência de registro e isolamento entre empresas. TypeScript, qualidade, design system e classificação E2E passaram. Não houve deploy; runtime Node permanece 26.3.1.
