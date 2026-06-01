import { useState } from "react";
import { Trash2, Send, Settings2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../../ui/dialog";
import { getMediaUrl } from "../../../media";
import { settingsService } from "../../../services/settings.service";
import { SectionCard, SettingsInput } from "../_shared";

interface Props {
  companyId: string;
  groups: any[];
  canManageGroups: boolean;
  onReload: () => Promise<void> | void;
}

export function GroupsSection({ companyId, groups, canManageGroups, onReload }: Props) {
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [editingGroup, setEditingGroup] = useState<any>(null);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");

  const handleSaveGroup = async () => {
    if (!groupName) return;
    if (!companyId) return;
    try {
      if (editingGroup) {
        await settingsService.updateGroup(companyId, editingGroup.id, { name: groupName, description: groupDesc });
        toast.success("Grupo atualizado com sucesso");
      } else {
        await settingsService.createGroup(companyId, { name: groupName, description: groupDesc });
        toast.success("Grupo criado com sucesso");
      }
      setShowGroupModal(false);
      await onReload();
    } catch (error: any) {
      toast.error(error.message || "Erro ao salvar grupo");
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (!window.confirm("Tem certeza que deseja excluir este grupo?")) return;
    if (!companyId) return;
    try {
      await settingsService.deleteGroup(companyId, groupId);
      toast.success("Grupo excluído");
      await onReload();
    } catch (error: any) {
      toast.error(error.message || "Erro ao excluir grupo");
    }
  };

  if (!canManageGroups) return null;

  return (
    <SectionCard title="Grupos de Usuários" subtitle="Organize sua equipe em grupos para facilitar permissões e relatórios" delay={0.2}>
      <div className="space-y-4">
        <div className="flex justify-between items-center">
          <p className="text-sm text-muted-foreground">Crie grupos e adicione membros da equipe.</p>
          <Button
            onClick={() => {
              setEditingGroup(null);
              setGroupName("");
              setGroupDesc("");
              setShowGroupModal(true);
            }}
            variant="outline"
            className="border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
          >
            <Users className="w-4 h-4" />
            Novo Grupo
          </Button>
        </div>

        <div className="border border-border rounded-xl overflow-hidden bg-muted">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-card">
                <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Nome do Grupo</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Descrição</th>
                <th className="text-left px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Membros</th>
                <th className="text-right px-4 py-3 text-xs font-bold text-muted-foreground uppercase">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {groups.length === 0 ? (
                <tr className="bg-card">
                  <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground text-sm">
                    Nenhum grupo criado ainda.
                  </td>
                </tr>
              ) : (
                groups.map((group: any) => (
                  <tr key={group.id} className="bg-card">
                    <td className="px-4 py-3 font-bold text-foreground">{group.name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{group.description || "-"}</td>
                    <td className="px-4 py-3">
                      <div className="flex -space-x-2 overflow-hidden items-center">
                        {group.members?.slice(0, 5).map((m: any, idx: number) =>
                          m.avatar_url ? (
                            <img
                              key={idx}
                              src={getMediaUrl(m.avatar_url)}
                              alt={m.name}
                              title={m.name}
                              className="inline-block w-7 h-7 rounded-full ring-2 ring-card object-cover shrink-0"
                            />
                          ) : (
                            <div
                              key={idx}
                              className="inline-flex w-7 h-7 rounded-full ring-2 ring-card bg-primary-100 text-primary-700 items-center justify-center font-bold text-xs"
                              title={m.name}
                            >
                              {m.name ? m.name.charAt(0).toUpperCase() : "U"}
                            </div>
                          ),
                        )}
                        {group.members?.length > 5 && (
                          <div className="inline-flex w-7 h-7 rounded-full ring-2 ring-card bg-muted text-muted-foreground items-center justify-center font-bold text-xs">
                            +{group.members.length - 5}
                          </div>
                        )}
                        {(!group.members || group.members.length === 0) && (
                          <span className="text-muted-foreground text-xs py-1">Nenhum</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setEditingGroup(group);
                          setGroupName(group.name);
                          setGroupDesc(group.description || "");
                          setShowGroupModal(true);
                        }}
                        className="size-8 text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
                        title="Editar Grupo"
                      >
                        <Settings2 className="w-4 h-4" />
                      </Button>
                      {group.role_id?.startsWith("custom_") && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDeleteGroup(group.id)}
                          className="size-8 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft"
                          title="Excluir Grupo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog
        open={showGroupModal}
        onOpenChange={(next) => {
          if (!next) setShowGroupModal(false);
        }}
      >
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-md">
          <div className="px-6 py-4 border-b border-border pr-12">
            <DialogTitle className="font-bold text-foreground">{editingGroup ? "Editar Grupo" : "Novo Grupo"}</DialogTitle>
            <DialogDescription className="sr-only">Defina o nome e a descrição do grupo</DialogDescription>
          </div>
          <div className="p-6 space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase">Nome do Grupo</label>
              <SettingsInput
                value={groupName}
                onChange={setGroupName}
                placeholder="Ex: Corretores Centro"
                disabled={editingGroup && !editingGroup.role_id?.startsWith("custom_")}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-muted-foreground uppercase">Descrição</label>
              <SettingsInput value={groupDesc} onChange={setGroupDesc} placeholder="Opcional" />
            </div>
          </div>
          <div className="px-6 py-4 bg-muted border-t border-border flex justify-end gap-3">
            <Button variant="ghost" onClick={() => setShowGroupModal(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveGroup} disabled={!groupName}>
              <Send className="w-4 h-4" /> Salvar Grupo
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
}
