import { MessageSquare } from 'lucide-react';
import { Button } from '../../../../shared/ui/button';
import type { Channel } from '../../hooks/usePortalChannels';

interface PortalEmptyChatProps {
  channels: Channel[];
  onShowChannels: () => void;
  onOpenContact: () => void;
}

export function PortalEmptyChat({ channels, onShowChannels, onOpenContact }: PortalEmptyChatProps) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-primary-50 text-primary-500">
        <MessageSquare className="size-8" />
      </div>
      <h2 className="text-lg font-bold text-foreground">Suas conversas</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Selecione uma conversa para falar com a imobiliária e acompanhar seu atendimento.
      </p>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          onShowChannels();
          if (!channels.length) onOpenContact();
        }}
        className="mt-5 w-full min-h-11 inline-flex items-center justify-center rounded-xl md:hidden"
      >
        {channels.length ? 'Ver conversas' : 'Falar com a imobiliária'}
      </Button>
    </div>
  );
}
