/**
 * Decide o que fazer quando o stream do chat termina.
 *
 * Existe porque o stream pode fechar de três formas diferentes, e só duas delas
 * são conclusões: `done`, `error` e — a que causava o problema — **nada**. Nesse
 * último caso o backend perdeu a conexão no meio (ferramenta MCP falhando, por
 * exemplo) e o leitor do SSE resolve como se tivesse acabado.
 *
 * O sintoma que isso produzia: o modelo já tinha mandado o preâmbulo ("Vou
 * buscar as cobranças em atraso..."), o que marca a resposta como "tem
 * conteúdo", e então a conexão caía. O caminho de erro do componente só
 * disparava quando NENHUM conteúdo chegava, então a tela ficava com a resposta
 * truncada — ou com a bolha "Analisando..." parada — sem nenhuma indicação de
 * que algo tinha falhado.
 */
export type ChatStreamOutcome =
  /** Terminou de verdade: `done` chegou (com ou sem conteúdo). */
  | "concluido"
  /** Terminou com `error`: a mensagem do erro já foi mostrada. */
  | "erro-declarado"
  /** O usuário (ou o watchdog) abortou: interrupção já tratada. */
  | "interrompido"
  /** Fechou sem `done` nem `error` e sem nenhum conteúdo: vale reconectar. */
  | "reconectar"
  /** Fechou sem `done` nem `error`, mas com conteúdo parcial: avisar. */
  | "resposta-incompleta";

export interface ChatStreamState {
  /** Chegou evento `done`. */
  conclusaoRecebida: boolean;
  /** Chegou evento `error`. */
  erroRecebido: boolean;
  /** O abort partiu do watchdog de inatividade (não do usuário). */
  abortadoPorWatchdog: boolean;
  /** Algum conteúdo do assistente foi renderizado. */
  temConteudo: boolean;
}

export function decidirDesfechoDoStream(estado: ChatStreamState): ChatStreamOutcome {
  const { conclusaoRecebida, erroRecebido, abortadoPorWatchdog, temConteudo } = estado;

  if (erroRecebido) return "erro-declarado";
  if (conclusaoRecebida) return "concluido";

  // Sem `done` e sem `error`: a conexão morreu no meio.
  //
  // O watchdog é uma interrupção deliberada nossa, não uma queda: ele já segue
  // para a reconexão pelo caminho normal e não deve ser reportado como falha.
  if (abortadoPorWatchdog) return "interrompido";

  return temConteudo ? "resposta-incompleta" : "reconectar";
}
