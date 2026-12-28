import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { portalService } from '../services/portal.service';
import { notifyApiError } from "../../../shared/services/errorToast";

export interface PortalContactTarget { leadId?: string; dealId?: string; preferDirect?: boolean }

/** Every contact entry opens a persisted conversation, or the contact chooser. */
export function usePortalContact() {
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const openContact = async ({ leadId, dealId, preferDirect }: PortalContactTarget = {}) => {
    if (opening) return;
    if (!leadId && !dealId) {
      navigate("/portal/mensagens?contact=1");
      return;
    }
    setOpening(true);
    try {
      let channelId: string | undefined;
      if (leadId) {
        channelId = (await portalService.openDirectChannel(leadId)).channel_id;
      } else if (preferDirect && dealId) {
        const res = await portalService.openDealBrokerChannel(dealId);
        channelId = res.channel_id || res.id;
      } else {
        channelId = (await portalService.openDealChannel(dealId!)).id;
      }
      if (!channelId) throw new Error('A conversa não foi disponibilizada. Tente novamente.');
      const channelPath = "/portal/mensagens?channel=" + encodeURIComponent(channelId);
      navigate(channelPath);
      return channelId;
    } catch (error: unknown) {
      notifyApiError(error, { context: "Abrir conversa" });
    } finally {
      setOpening(false);
    }
  };
  return { openContact, opening };
}
