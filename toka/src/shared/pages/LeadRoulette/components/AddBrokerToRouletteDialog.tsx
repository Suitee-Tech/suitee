import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search, Settings, UserPlus, Users } from "lucide-react";
import { Button } from "../../../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../../ui/dialog";
import { MediaImage } from "../../../components/MediaImage";

export interface AddRouletteBrokerOption {
  id: string;
  name: string;
  avatar: string;
  status: "online" | "paused";
  role: string;
  region: string;
  specialty: string[];
}

interface AddBrokerToRouletteDialogProps {
  open: boolean;
  onClose: () => void;
  brokers: AddRouletteBrokerOption[];
  roleLabel: (role: string) => string;
  canSyncBrokers: boolean;
  syncingBrokers: boolean;
  onSyncBrokers: () => void | Promise<void>;
  onAddBrokers: (brokerIds: string[]) => void;
  onConfigureBroker: (brokerId: string) => void;
  onManageTeam: () => void;
}

/**
 * Permite ao administrador escolher quais corretores/membros pausados entrarão
 * na fila ativa da roleta, em vez de abrir apenas o primeiro item pausado.
 */
export function AddBrokerToRouletteDialog({
  open,
  onClose,
  brokers,
  roleLabel,
  canSyncBrokers,
  syncingBrokers,
  onSyncBrokers,
  onAddBrokers,
  onConfigureBroker,
  onManageTeam,
}: AddBrokerToRouletteDialogProps) {
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const pausedBrokers = useMemo(() => {
    const list = brokers.filter((b) => b.status === "paused");
    return list.sort((a, b) => {
      const aIsCorretor = a.role.toLowerCase() === "corretor" ? 0 : 1;
      const bIsCorretor = b.role.toLowerCase() === "corretor" ? 0 : 1;
      if (aIsCorretor !== bIsCorretor) return aIsCorretor - bIsCorretor;
      return a.name.localeCompare(b.name);
    });
  }, [brokers]);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setSelectedIds([]);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pausedBrokers;
    return pausedBrokers.filter((b) => {
      const text = `${b.name} ${roleLabel(b.role)} ${b.role} ${b.region} ${b.specialty.join(" ")}`.toLowerCase();
      return text.includes(q);
    });
  }, [pausedBrokers, roleLabel, search]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const corretorIds = useMemo(
    () => pausedBrokers.filter((b) => b.role.toLowerCase() === "corretor").map((b) => b.id),
    [pausedBrokers],
  );

  const handleConfirm = () => {
    if (selectedIds.length === 0) return;
    onAddBrokers(selectedIds);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-primary-600" aria-hidden="true" />
            Adicionar Corretor à Roleta
          </DialogTitle>
          <DialogDescription>
            Selecione os membros da equipe disponíveis para ativar na fila de distribuição da roleta.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar corretor por nome ou papel..."
                aria-label="Buscar corretor disponível para a roleta"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-border text-sm bg-card outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
              />
            </div>
            {canSyncBrokers && (
              <Button type="button" variant="outline" size="sm" onClick={() => void onSyncBrokers()} disabled={syncingBrokers}>
                <RefreshCw className={`w-4 h-4 ${syncingBrokers ? "animate-spin" : ""}`} aria-hidden="true" />
                {syncingBrokers ? "Sincronizando..." : "Sincronizar equipe"}
              </Button>
            )}
          </div>

          {pausedBrokers.length > 0 && (
            <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
              <span>{pausedBrokers.length} membro(s) disponíveis fora da fila ativa</span>
              {corretorIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(corretorIds)}
                  className="font-bold text-primary-600 hover:text-primary-700"
                >
                  Selecionar corretores ({corretorIds.length})
                </button>
              )}
            </div>
          )}

          <div className="max-h-72 overflow-y-auto rounded-xl border border-border divide-y divide-border bg-card">
            {filtered.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <Users className="w-8 h-8 text-muted-foreground mx-auto opacity-60" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">
                  {pausedBrokers.length === 0
                    ? "Todos os membros sincronizados já estão ativos na roleta."
                    : "Nenhum corretor encontrado para o filtro informado."}
                </p>
                <Button type="button" variant="outline" size="sm" onClick={() => { onClose(); onManageTeam(); }}>
                  Gerenciar equipe em Configurações
                </Button>
              </div>
            ) : (
              filtered.map((broker) => {
                const checked = selectedIds.includes(broker.id);
                return (
                  <div key={broker.id} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/60 transition-colors">
                    <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleId(broker.id)}
                        aria-label={`Selecionar ${broker.name}`}
                        className="rounded border-border text-primary-600 focus:ring-primary-600 shrink-0"
                      />
                      {broker.avatar ? (
                        <div className="w-9 h-9 rounded-full overflow-hidden border border-border shrink-0">
                          <MediaImage src={broker.avatar} alt={broker.name} className="w-full h-full object-cover" />
                        </div>
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center font-bold text-xs shrink-0">
                          {broker.name.split(" ").map((n) => n[0]).join("").slice(0, 2)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-foreground truncate">{broker.name}</span>
                          <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground text-xs font-medium shrink-0">
                            {roleLabel(broker.role)}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {broker.region || "Todas as regiões"}
                        </p>
                      </div>
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-8 shrink-0"
                      aria-label={`Configurar ${broker.name}`}
                      title="Configurar capacidade"
                      onClick={() => {
                        onClose();
                        onConfigureBroker(broker.id);
                      }}
                    >
                      <Settings className="w-4 h-4" />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleConfirm} disabled={selectedIds.length === 0}>
            {selectedIds.length > 0 ? `Adicionar à roleta (${selectedIds.length})` : "Adicionar à roleta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
