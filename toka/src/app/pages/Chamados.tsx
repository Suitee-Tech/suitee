import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { ticketService, type Ticket } from "../services/ticket.service";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../components/ui/table";
import { useWsSubscription } from "../hooks/useWsSubscription";

const statusLabel: Record<string, string> = {
  open: "Aberto",
  assigned: "Atribuído",
  in_progress: "Em andamento",
  awaiting_client: "Aguardando cliente",
  resolved: "Resolvido",
  closed: "Fechado",
};

function badgeVariantForPriority(priority: string): "default" | "secondary" | "destructive" | "outline" {
  if (priority === "urgent") return "destructive";
  if (priority === "high") return "default";
  if (priority === "medium") return "secondary";
  return "outline";
}

export default function Chamados() {
  const { user } = useAuth();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [status, setStatus] = useState<string>("");
  const [type, setType] = useState<string>("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [comment, setComment] = useState("");

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await ticketService.list({ status: status || undefined, type: type || undefined });
      setTickets(res.data.data || []);
      if (selected) {
        const latest = await ticketService.getById(selected.id);
        setSelected(latest.data.data);
      }
    } finally {
      setIsLoading(false);
    }
  }, [status, type, selected]);

  useEffect(() => {
    load();
  }, [load]);

  useWsSubscription("ticket_update", () => {
    load();
  });
  useWsSubscription("ticket_comment", () => {
    load();
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tickets;
    return tickets.filter((t) => (t.subject || "").toLowerCase().includes(q) || (t.category || "").toLowerCase().includes(q) || (t.description || "").toLowerCase().includes(q));
  }, [tickets, search]);

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const t of tickets) out[t.status] = (out[t.status] || 0) + 1;
    return out;
  }, [tickets]);

  const onSelect = async (t: Ticket) => {
    const res = await ticketService.getById(t.id);
    setSelected(res.data.data);
  };

  const onAssignToMe = async () => {
    if (!selected || !user?.id) return;
    await ticketService.assign(selected.id, user.id, user.name);
    await load();
  };

  const onStatusChange = async (next: string) => {
    if (!selected) return;
    await ticketService.updateStatus(selected.id, next);
    await load();
  };

  const onAddComment = async () => {
    if (!selected || !user?.id || !comment.trim()) return;
    await ticketService.addComment(selected.id, { author_id: user.id, author_name: user.name, author_type: "operator", content: comment.trim() });
    setComment("");
    await load();
  };

  return (
    <div className="p-6">
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold">Chamados</h1>
          <p className="text-sm text-slate-500 mt-1">Acompanhe e responda chamados do portal em tempo real.</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 rounded-md border border-slate-200 px-3 text-sm bg-white">
            <option value="">Todos</option>
            <option value="open">Aberto ({counts.open || 0})</option>
            <option value="assigned">Atribuído ({counts.assigned || 0})</option>
            <option value="in_progress">Em andamento ({counts.in_progress || 0})</option>
            <option value="awaiting_client">Aguardando cliente ({counts.awaiting_client || 0})</option>
            <option value="resolved">Resolvido ({counts.resolved || 0})</option>
            <option value="closed">Fechado ({counts.closed || 0})</option>
          </select>
          <select value={type} onChange={(e) => setType(e.target.value)} className="h-10 rounded-md border border-slate-200 px-3 text-sm bg-white">
            <option value="">Tipos</option>
            <option value="support">Suporte</option>
            <option value="maintenance">Manutenção</option>
            <option value="billing">Financeiro</option>
            <option value="documentation">Documentação</option>
            <option value="general">Geral</option>
          </select>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar..." className="w-56" />
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 xl:col-span-7 bg-white rounded-lg shadow border overflow-hidden">
          {isLoading ? (
            <div className="p-8 text-center text-gray-500">Carregando...</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-gray-500">Nenhum chamado encontrado.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Assunto</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Prioridade</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((t) => (
                  <TableRow key={t.id} className="cursor-pointer" onClick={() => onSelect(t)}>
                    <TableCell className="font-medium">
                      <div className="flex flex-col">
                        <span>{t.subject}</span>
                        <span className="text-xs text-slate-500">{t.category}</span>
                      </div>
                    </TableCell>
                    <TableCell>{t.type}</TableCell>
                    <TableCell>
                      <Badge variant={badgeVariantForPriority(t.priority)}>{t.priority}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{statusLabel[t.status] || t.status}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        <div className="col-span-12 xl:col-span-5 bg-white rounded-lg shadow border p-4">
          {!selected ? (
            <div className="text-sm text-slate-500">Selecione um chamado para ver detalhes.</div>
          ) : (
            <div className="flex flex-col h-full">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-lg font-semibold">{selected.subject}</div>
                  <div className="text-sm text-slate-500 mt-1">{selected.category} · {selected.type}</div>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <Badge variant={badgeVariantForPriority(selected.priority)}>{selected.priority}</Badge>
                  <Badge variant="outline">{statusLabel[selected.status] || selected.status}</Badge>
                </div>
              </div>

              <div className="mt-3 text-sm text-slate-700 whitespace-pre-wrap">{selected.description || "-"}</div>

              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={onAssignToMe} disabled={!user?.id}>
                  Atribuir a mim
                </Button>
                <Button size="sm" variant="outline" onClick={() => onStatusChange("in_progress")}>
                  Iniciar
                </Button>
                <Button size="sm" variant="outline" onClick={() => onStatusChange("awaiting_client")}>
                  Solicitar info
                </Button>
                <Button size="sm" variant="outline" onClick={() => onStatusChange("resolved")}>
                  Resolver
                </Button>
                <Button size="sm" variant="outline" onClick={() => onStatusChange("closed")}>
                  Fechar
                </Button>
              </div>

              <div className="mt-4 border-t pt-4 flex-1 overflow-auto">
                <div className="text-sm font-semibold mb-2">Comentários</div>
                <div className="space-y-3">
                  {(selected.comments || []).map((c) => (
                    <div key={c.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                      <div className="flex items-center justify-between">
                        <div className="text-sm font-semibold">{c.author_name || c.author_id}</div>
                        <div className="text-xs text-slate-500">{new Date(c.created_at).toLocaleString("pt-BR")}</div>
                      </div>
                      <div className="mt-2 text-sm text-slate-700 whitespace-pre-wrap">{c.content}</div>
                    </div>
                  ))}
                  {(selected.comments || []).length === 0 && <div className="text-sm text-slate-500">Nenhum comentário.</div>}
                </div>
              </div>

              <div className="mt-4 flex gap-2">
                <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Escreva uma resposta..." />
                <Button onClick={onAddComment} disabled={!comment.trim() || !user?.id}>
                  Enviar
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
