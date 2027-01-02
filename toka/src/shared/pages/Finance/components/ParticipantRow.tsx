import { X, Users } from "lucide-react";
import { Button } from "../../../ui/button";
import { formatCurrency } from "../presentation";
import { COMMISSION_BROKER_ROLE_OPTIONS } from "../formatters";
import { NativeSelect } from "../../../ui/native-select";

export function ParticipantRow({
  id,
  role,
  name,
  brokerId,
  percent,
  totalVal,
  brokers,
  handleParticipantBrokerChange,
  handleParticipantRoleChange,
  handleParticipantPercentChange,
  handleRemoveParticipant,
}: {
  id: number;
  role: string;
  name: string;
  brokerId?: string;
  percent: number;
  totalVal: number;
  brokers: Array<{ id: string; name: string }>;
  handleParticipantBrokerChange: (id: number, brokerId: string) => void;
  handleParticipantRoleChange: (id: number, role: string) => void;
  handleParticipantPercentChange: (id: number, newPercent: string) => void;
  handleRemoveParticipant: (id: number) => void;
}) {
  const calculatedValue = totalVal * (percent / 100);
  return (
    <div className="flex items-center gap-3 bg-card p-3 rounded-xl border border-border group hover:border-border transition-colors">
      <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0">
        <Users className="w-4 h-4 text-muted-foreground" />
      </div>
      <div className="flex-1 min-w-0">
        <NativeSelect
          value={brokerId || ""}
          onChange={(event) => handleParticipantBrokerChange(id, event.target.value)}
          className="w-full px-0 py-0 bg-transparent border-none text-sm font-medium text-foreground focus:outline-none focus:ring-0 cursor-pointer"
        >
          <option value="">Selecione um corretor...</option>
          {brokerId && !brokers.some((broker) => broker.id === brokerId) && (
            <option value={brokerId}>{name || brokerId}</option>
          )}
          {brokers.map((broker) => (
            <option key={broker.id} value={broker.id}>
              {broker.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          value={role}
          onChange={(event) => handleParticipantRoleChange(id, event.target.value)}
          aria-label="Papel financeiro"
          className="mt-0.5 w-full bg-transparent border-none p-0 text-micro font-medium text-muted-foreground uppercase tracking-wider focus:outline-none focus:ring-0 cursor-pointer"
        >
          {COMMISSION_BROKER_ROLE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <div className="relative w-20">
          <input
            type="number"
            value={percent}
            onChange={(e) => handleParticipantPercentChange(id, e.target.value)}
            className="w-full pl-2 pr-6 py-1.5 bg-muted border border-border rounded-lg text-sm text-center font-medium focus:outline-none focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600"
          />
          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-medium">
            %
          </span>
        </div>
        <div className="w-28 text-right">
          <p className="text-sm font-bold text-foreground">{formatCurrency(calculatedValue)}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => handleRemoveParticipant(id)}
          className="size-7 text-muted-foreground/60 hover:text-status-critical hover:bg-status-critical-soft focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
          title="Remover parte"
          aria-label="Remover parte"
        >
          <X className="w-3.5 h-3.5" />
        </Button>
      </div>
    </div>
  );
}
