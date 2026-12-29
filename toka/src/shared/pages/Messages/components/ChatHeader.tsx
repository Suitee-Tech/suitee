import {
  Phone,
  Video,
  Info,
  UserPlus,
  X,
  Users,
  Hash,
  ChevronLeft,
  Loader2,
} from "lucide-react";
import { clsx } from "clsx";
import type { Channel, ChannelType } from "../../../services/message.service";
import { getMediaUrl } from "../../../media";
import { Avatar, AvatarImage, AvatarFallback } from "../../../ui/avatar";
import { Button } from "../../../ui/button";
import { CHANNEL_TYPE_META, avatarColor, getInitials } from "../presentation";
import { formatCount } from "../../../utils/format";

interface ChatHeaderProps {
  activeChannel: Channel;
  channelDisplayName: string;
  activeChannelAvatar: string | undefined;
  showDetails: boolean;
  setShowDetails: (value: boolean) => void;
  setActiveChannelId: (id: string | null) => void;

  isAddingParticipant: boolean;
  setIsAddingParticipant: (value: boolean) => void;
  participantSearch: string;
  setParticipantSearch: (value: string) => void;
  participantResults: Array<{ id: string; name: string; type: string; avatar_url?: string }>;
  isSearchingParticipants: boolean;
  participantSearchRef: React.RefObject<HTMLInputElement | null>;
  handleAddParticipant: (id: string) => void | Promise<void>;
  resolveParticipantAvatar: (id: string, fallbackUrl?: string) => string | undefined;
  setParticipantResults: (results: Array<{ id: string; name: string; type: string; avatar_url?: string }>) => void;
}

export function ChatHeader({
  activeChannel,
  channelDisplayName,
  activeChannelAvatar,
  showDetails,
  setShowDetails,
  setActiveChannelId,
  isAddingParticipant,
  setIsAddingParticipant,
  participantSearch,
  setParticipantSearch,
  participantResults,
  isSearchingParticipants,
  participantSearchRef,
  handleAddParticipant,
  resolveParticipantAvatar,
  setParticipantResults,
}: ChatHeaderProps) {
  return (
    <div className="flex-none h-[60px] sm:h-[68px] flex items-center justify-between px-2 sm:px-3 md:px-5 border-b border-border bg-card z-10">
      <div className="flex items-center gap-2 md:gap-3 min-w-0">
        <Button variant="ghost" size="icon" onClick={() => setActiveChannelId(null)} className="md:hidden -ml-1 size-9 shrink-0 text-muted-foreground">
          <ChevronLeft className="w-6 h-6" />
        </Button>
        {activeChannel.type === "direct" ? (
          <Avatar className="w-10 h-10 flex-shrink-0">
            {activeChannelAvatar && (
              <AvatarImage src={getMediaUrl(activeChannelAvatar!)} alt="Avatar" />
            )}
            <AvatarFallback className={clsx("text-white font-bold text-sm", avatarColor(activeChannel.id))}>
              {getInitials(channelDisplayName)}
            </AvatarFallback>
          </Avatar>
        ) : activeChannel.type === "whatsapp" ? (
          <div className="w-10 h-10 rounded-full flex items-center justify-center bg-[#25D366]/15 text-[#25D366] flex-shrink-0">
            {(() => {
              const Icon = CHANNEL_TYPE_META["whatsapp"]?.icon;
              return <Icon className="w-5 h-5" />;
            })()}
          </div>
        ) : (
          <div className={clsx("w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm flex-shrink-0", avatarColor(activeChannel.id))}>
            {(() => {
              const Icon = CHANNEL_TYPE_META[activeChannel.type]?.icon || Hash;
              return <Icon className="w-5 h-5" />;
            })()}
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-foreground dark:text-white truncate">{channelDisplayName}</h2>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5 truncate">
            <span
              className={clsx(
                "px-1.5 py-0.5 rounded text-micro font-semibold flex-shrink-0",
                CHANNEL_TYPE_META[activeChannel.type]?.color || "text-muted-foreground bg-muted",
              )}
            >
              {CHANNEL_TYPE_META[activeChannel.type]?.label || activeChannel.type}
            </span>
            <span className="text-muted-foreground/60 flex-shrink-0">|</span>
            {activeChannel.type === "whatsapp" && activeChannel.external_phone ? (
              <span className="truncate font-mono text-caption">
                {activeChannel.external_phone.startsWith("+")
                  ? activeChannel.external_phone
                  : `+${activeChannel.external_phone}`}
              </span>
            ) : (
              <>
                <Users className="w-3 h-3 flex-shrink-0" />
                <span className="truncate">
                  <span className="hidden sm:inline">{formatCount(activeChannel.participants?.length || 1, "participante", "participantes")}</span>
                  <span className="sm:hidden">{activeChannel.participants?.length || 1}</span>
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1">
        {isAddingParticipant ? (
          <div className="flex items-center gap-2 mr-1">
            <div className="relative">
              <input
                type="text"
                placeholder="Buscar por nome..."
                value={participantSearch}
                onChange={(e) => setParticipantSearch(e.target.value)}
                className="px-3 py-1.5 text-sm border border-border rounded-lg bg-card text-foreground focus:ring-2 focus:ring-primary-500 outline-none w-52"
                ref={participantSearchRef}
                aria-label="Buscar participante por nome"
              />
              {participantSearch.trim() && (
                <div className="absolute top-full right-0 mt-1 w-64 bg-card rounded-lg shadow-xl border border-border z-50 overflow-hidden">
                  {isSearchingParticipants ? (
                    <div className="p-3 text-center text-sm text-muted-foreground">
                      <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                    </div>
                  ) : participantResults.length > 0 ? (
                    <ul className="max-h-60 overflow-y-auto">
                      {participantResults.map((r) => (
                        <li key={r.id}>
                          <button onClick={() => handleAddParticipant(r.id)} className="w-full text-left px-4 py-2.5 hover:bg-muted flex items-center gap-3 transition-colors">
                            <Avatar className="w-8 h-8">
                              {resolveParticipantAvatar(r.id, r.avatar_url) && <AvatarImage src={getMediaUrl(resolveParticipantAvatar(r.id, r.avatar_url)!)} alt="Avatar" />}
                              <AvatarFallback className={clsx("text-white text-xs font-bold", avatarColor(r.id))}>{getInitials(r.name)}</AvatarFallback>
                            </Avatar>
                            <div>
                              <div className="text-sm font-medium text-foreground dark:text-white">{r.name}</div>
                              <div className="text-caption text-muted-foreground">{r.type}</div>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="p-3 text-center text-sm text-muted-foreground">Nenhum resultado</div>
                  )}
                </div>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setIsAddingParticipant(false);
                setParticipantSearch("");
                setParticipantResults([]);
              }}
              className="size-8 text-muted-foreground"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="icon" onClick={() => setIsAddingParticipant(true)} className="size-9 text-muted-foreground hover:text-primary hover:bg-primary/10" title="Adicionar Participante">
            <UserPlus className="w-[18px] h-[18px]" />
          </Button>
        )}
        <Button variant="ghost" size="icon" className="hidden size-9 text-muted-foreground hover:text-primary hover:bg-primary/10 sm:flex" title="Chamada de voz">
          <Phone className="w-[18px] h-[18px]" />
        </Button>
        <Button variant="ghost" size="icon" className="hidden size-9 text-muted-foreground hover:text-primary hover:bg-primary/10 sm:flex" title="Chamada de vídeo">
          <Video className="w-[18px] h-[18px]" />
        </Button>
        <div className="w-px h-5 bg-muted mx-0.5" />
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setShowDetails(!showDetails)}
          className={clsx("size-9", showDetails ? "bg-primary/10 text-primary" : "text-muted-foreground")}
          title="Detalhes do Canal"
        >
          <Info className="w-[18px] h-[18px]" />
        </Button>
      </div>
    </div>
  );
}
