import {
  X,
  Hash,
  Users,
  Lock,
  Pin,
  PinOff,
  Bell,
  BellOff,
  Archive,
  Trash2,
  ExternalLink,
} from "lucide-react";
import { clsx } from "clsx";
import { motion } from "motion/react";
import type { Channel, Participant } from "../../../services/message.service";
import { getMediaUrl } from "../../../media";
import { Avatar, AvatarImage, AvatarFallback } from "../../../ui/avatar";
import { Button } from "../../../ui/button";
import { CHANNEL_TYPE_META, avatarColor, getInitials } from "../presentation";
import { safeExternalUrl } from "../../../utils/sanitizeHtmlUrl";

interface ChannelDetailsPanelProps {
  activeChannel: Channel;
  channelDisplayName: string;
  activeChannelAvatar: string | undefined;
  userId: string;
  showDetails: boolean;
  setShowDetails: (value: boolean) => void;
  resolveParticipantName: (id: string, name?: string) => string;
  resolveParticipantAvatar: (id: string, fallbackUrl?: string) => string | undefined;
  handleToggleMuteChannel: () => void;
  handleTogglePinChannel: () => void;
  handleArchiveChannel: () => void;
  handleRemoveParticipant: (participantId: string) => void;
  handleCloseChannel: () => void;
}

export function ChannelDetailsPanel({
  activeChannel,
  channelDisplayName,
  activeChannelAvatar,
  userId,
  showDetails,
  setShowDetails,
  resolveParticipantName,
  resolveParticipantAvatar,
  handleToggleMuteChannel,
  handleTogglePinChannel,
  handleArchiveChannel,
  handleRemoveParticipant,
  handleCloseChannel,
}: ChannelDetailsPanelProps) {
  if (!showDetails) return null;

  return (
    <motion.div
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: 320, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="absolute md:relative right-0 z-50 flex-shrink-0 border-l border-border bg-card flex flex-col h-full overflow-hidden shadow-2xl md:shadow-none"
      style={{ maxWidth: "100vw" }}
    >
      <div className="h-[68px] flex items-center justify-between px-5 border-b border-border ">
        <h3 className="font-bold text-foreground dark:text-white text-sm">Detalhes</h3>
        <Button variant="ghost" size="icon" onClick={() => setShowDetails(false)} className="size-8 text-muted-foreground">
          <X className="w-4 h-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="px-5 py-6 flex flex-col items-center text-center border-b border-border ">
          <div className={clsx("w-20 h-20 rounded-2xl flex items-center justify-center text-white font-bold text-2xl mb-3", avatarColor(activeChannel.id))}>
            {activeChannel.type === "direct" ? (
              activeChannelAvatar ? (
                <img
                  src={getMediaUrl(activeChannelAvatar!)}
                  alt="Avatar"
                  className="w-full h-full object-cover rounded-full shrink-0"
                />
              ) : (
                getInitials(channelDisplayName)
              )
            ) : (
              (() => {
                const I = CHANNEL_TYPE_META[activeChannel.type]?.icon || Hash;
                return <I className="w-8 h-8" />;
              })()
            )}
          </div>
          <h4 className="text-base font-bold text-foreground dark:text-white">
            {channelDisplayName}
          </h4>
          {activeChannel.description && <p className="text-xs text-muted-foreground mt-1">{activeChannel.description}</p>}
          <div className="flex items-center gap-2 mt-3">
            <span className={clsx("px-2 py-1 rounded-md text-micro font-semibold", CHANNEL_TYPE_META[activeChannel.type]?.color)}>
              {CHANNEL_TYPE_META[activeChannel.type]?.label}
            </span>
            <span
              className={clsx(
                "px-2 py-1 rounded-md text-micro font-semibold",
                activeChannel.status === "open" ? "bg-status-ok-soft text-status-ok" : "bg-muted text-muted-foreground",
              )}
            >
              {activeChannel.status === "open" ? "Ativo" : activeChannel.status === "archived" ? "Arquivado" : "Encerrado"}
            </span>
          </div>
        </div>

        <div className="px-5 py-4 border-b border-border grid grid-cols-3 gap-2">
          <Button variant="ghost" onClick={handleToggleMuteChannel} className="h-auto flex-col gap-1.5 py-2">
            {activeChannel.is_muted ? <Bell className="w-4 h-4 text-muted-foreground" /> : <BellOff className="w-4 h-4 text-muted-foreground" />}
            <span className="text-micro font-medium text-muted-foreground">{activeChannel.is_muted ? "Ativar" : "Silenciar"}</span>
          </Button>
          <Button variant="ghost" onClick={handleTogglePinChannel} className="h-auto flex-col gap-1.5 py-2">
            {activeChannel.is_pinned ? <PinOff className="w-4 h-4 text-status-warning" /> : <Pin className="w-4 h-4 text-muted-foreground" />}
            <span className="text-micro font-medium text-muted-foreground">{activeChannel.is_pinned ? "Desafixar" : "Fixar"}</span>
          </Button>
          <Button variant="ghost" onClick={handleArchiveChannel} className="h-auto flex-col gap-1.5 py-2">
            <Archive className="w-4 h-4 text-muted-foreground" />
            <span className="text-micro font-medium text-muted-foreground">Arquivar</span>
          </Button>
        </div>

        <div className="px-5 py-4">
          <h5 className="text-caption font-bold text-muted-foreground uppercase tracking-wider mb-3">
            Participantes ({activeChannel.participants?.length || 0})
          </h5>
          <div className="space-y-2">
            {activeChannel.participants?.map((p) => {
              const participant = typeof p === "string" ? { id: p, name: p, role: "member" as const, joined_at: "" } : p;
              const pId = participant.id;
              const fallbackName = typeof p === "string" ? pId : participant.name;
              const pName = resolveParticipantName(pId, fallbackName);
              const pRole = participant.role;
              const pEntityType = (participant as Participant).entity_type;

              return (
                <div key={pId} className="flex items-center justify-between group py-1">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="w-9 h-9 flex-shrink-0">
                      {resolveParticipantAvatar(pId, (participant as any).avatar_url) && (
                        <AvatarImage src={getMediaUrl(resolveParticipantAvatar(pId, (participant as any).avatar_url)!)} alt="Avatar" />
                      )}
                      <AvatarFallback className={clsx("text-white text-xs font-bold", avatarColor(pId))}>{getInitials(pName)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-foreground truncate">{pName}</div>
                      <div className="flex items-center gap-1.5">
                        {pRole === "admin" && (
                          <span className="text-caption font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-900/30 px-1.5 py-0.5 rounded">
                            Admin
                          </span>
                        )}
                        {pEntityType && <span className="text-micro text-muted-foreground capitalize">{pEntityType}</span>}
                      </div>
                    </div>
                  </div>
                  {pId !== userId && activeChannel.status === "open" && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleRemoveParticipant(pId)}
                      className="size-7 text-muted-foreground/60 opacity-0 transition-all hover:text-status-critical group-hover:opacity-100"
                      title="Remover"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Channel Info Panel (deal) */}
        {activeChannel.type === "deal" && (
          <ChannelInfoSection
            title="Informações do Negócio"
            sections={activeChannel.info?.sections}
            linkColorClass="bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/30"
            emptyText="As informações do negócio serão carregadas automaticamente."
            linkLabel={(link) =>
              link.startsWith("/esteira/deals/")
                ? "Abrir negócio"
                : link.startsWith("/imoveis/")
                  ? "Ver imóvel"
                  : link.startsWith("/leads/")
                    ? "Ver lead"
                    : "Abrir"
            }
          />
        )}

        {/* WhatsApp Lead Info Panel */}
        {activeChannel.type === "whatsapp" && (
          <ChannelInfoSection
            title="Lead WhatsApp"
            sections={activeChannel.info?.sections}
            linkColorClass="bg-status-ok-soft text-status-ok hover:bg-status-ok-soft/80"
            emptyText="As informações do lead serão carregadas automaticamente."
            linkLabel={(link) => (link.startsWith("/leads/") ? "Ver lead" : "Abrir")}
          />
        )}

        {activeChannel.status === "open" && (
          <div className="px-5 py-4 border-t border-border ">
            <Button
              variant="ghost"
              onClick={handleCloseChannel}
              className="w-full bg-status-critical-soft text-status-critical hover:bg-status-critical-soft hover:text-status-critical"
            >
              <Lock className="w-4 h-4" /> Encerrar Canal
            </Button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

interface ChannelInfoSectionProps {
  title: string;
  sections: any[] | undefined;
  linkColorClass: string;
  emptyText: string;
  linkLabel: (link: string) => string;
}

function ChannelInfoSection({ title, sections, linkColorClass, emptyText, linkLabel }: ChannelInfoSectionProps) {
  return (
    <div className="px-5 py-4 border-b border-border">
      <h5 className="text-caption font-bold text-muted-foreground uppercase tracking-wider mb-3">{title}</h5>
      {sections?.length ? (
        <div className="space-y-3">
          {sections.map((section, si) => (
            <div key={si}>
              {section.label && (
                <h6 className="text-micro font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
                  {section.label}
                </h6>
              )}
              <div className="space-y-1.5">
                {section.items.map((item: any, ii: number) => (
                  <div key={ii} className="flex items-center justify-between gap-2 py-0.5">
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-medium text-foreground truncate">{item.label}</div>
                      {item.value && (
                        <div className="text-micro text-muted-foreground truncate mt-0.5">{item.value}</div>
                      )}
                    </div>
                    {item.link && safeExternalUrl(item.link) && (
                      <a
                        href={safeExternalUrl(item.link)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={clsx("shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md text-micro font-medium transition-colors", linkColorClass)}
                      >
                        {linkLabel(item.link)}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground italic">{emptyText}</p>
      )}
    </div>
  );
}
