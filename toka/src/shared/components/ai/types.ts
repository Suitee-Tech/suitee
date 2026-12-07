import type { A2UISurfaceEnvelope, RevealablePII, ToolEvent } from "../../services/ai.service";
import type { SuiteeAction } from "./ActionCard";

export type RetryPayload =
  | { kind: "prompt"; text: string }
  | { kind: "action"; action: SuiteeAction; inputs: Record<string, unknown> };

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  streaming?: boolean;
  status?: "ok" | "error" | "interrupted";
  retryPayload?: RetryPayload;
  toolTraces?: ToolEvent[];
  revealablePii?: RevealablePII[];
  a2uiEnvelopes?: A2UISurfaceEnvelope[];
}

export type AIChatUser =
  | {
      email?: string;
      firstname?: string;
      lastname?: string;
      fullname?: string;
      avatar_url?: string;
      current_company_id?: string;
    }
  | null
  | undefined;

let msgSeq = 0;

/** Gera identificador único monotônico para evitar colisão de keys/surfaces no mesmo ms. */
export function nextChatMessageId(prefix = "msg"): string {
  msgSeq += 1;
  return `${prefix}_${Date.now()}_${msgSeq}`;
}
