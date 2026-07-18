import type { ChangeEvent, Dispatch, RefObject, SetStateAction } from "react";
import {
  ArrowDown,
  Check,
  CheckCheck,
  ChevronLeft,
  Edit3,
  File as FileIcon,
  Hash,
  Info,
  LayoutTemplate,
  Loader2,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Phone,
  Pin,
  Reply,
  Send,
  Smile,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { clsx } from "clsx";

import { getMediaUrl } from "../../media";
import { getImgproxyUrl } from "../../services/imgproxy";
import type { Attachment, Channel, Message, MessageTemplate } from "../../services/message.service";
import { Avatar, AvatarFallback, AvatarImage } from "../../ui/avatar";
import { Button } from "../../ui/button";
import {
  CHANNEL_TYPE_META,
  EMOJI_CATEGORIES,
  QUICK_REACTIONS,
  avatarColor,
  formatDateSeparator,
  formatFileSize,
  formatMessageTime,
  getInitials,
} from "./presentation";

export type MessageTimelineItem =
  | { type: "date"; date: string }
  | { type: "message"; msg: Message };

export interface MessageContextMenuState {
  msg: Message;
  x: number;
  y: number;
}

export interface MessageAutocompleteState {
  type: "mention" | "hashtag" | "command" | null;
  query: string;
  position: number;
  results: any[];
}

export interface ParticipantSearchResult {
  id: string;
  name: string;
  type: string;
  avatar_url?: string;
}

interface ConversationThreadProps {
  activeChannel: Channel;
  setActiveChannelId: (id: string | null) => void;
  resolveParticipantAvatar: (id: string, fallbackUrl?: string) => string | undefined;
  resolveParticipantName: (id: string, name?: string) => string;
  isAddingParticipant: boolean;
  setIsAddingParticipant: (value: boolean) => void;
  participantSearch: string;
  setParticipantSearch: (value: string) => void;
  participantResults: ParticipantSearchResult[];
  setParticipantResults: (results: ParticipantSearchResult[]) => void;
  isSearchingParticipants: boolean;
  handleAddParticipant: (id: string) => void | Promise<void>;
  showDetails: boolean;
  setShowDetails: (value: boolean) => void;
  messagesContainerRef: RefObject<HTMLDivElement | null>;
  handleScroll: () => void;
  messages: Message[];
  messagesWithDates: MessageTimelineItem[];
  userId: string;
  setContextMenu: Dispatch<SetStateAction<MessageContextMenuState | null>>;
  openAttachment: (attachment: Attachment) => void;
  resolveAttachmentUrl: (attachment: Attachment) => string;
  handleReaction: (message: Message, emoji: string) => void | Promise<void>;
  startReply: (message: Message) => void;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  typingUsers: Record<string, { userId: string; senderName: string; timeoutId: NodeJS.Timeout }>;
  showScrollButton: boolean;
  scrollToBottom: () => void;
  replyTo: Message | null;
  setReplyTo: (message: Message | null) => void;
  editingMessage: Message | null;
  setEditingMessage: (message: Message | null) => void;
  messageText: string;
  setMessageText: Dispatch<SetStateAction<string>>;
  attachments: File[];
  removeAttachment: (index: number) => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
  handleFileUpload: (event: ChangeEvent<HTMLInputElement>) => void | Promise<void>;
  autocomplete: MessageAutocompleteState;
  handleAutocompleteSelect: (id: string, name: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  handleTyping: () => void;
  handleEditMessage: () => void | Promise<void>;
  handleSendMessage: () => void | Promise<void>;
  showTemplates: boolean;
  setShowTemplates: (value: boolean) => void;
  templates: MessageTemplate[];
  handleTemplateSelect: (template: MessageTemplate) => void;
  showEmojiPicker: boolean;
  setShowEmojiPicker: (value: boolean) => void;
  emojiCategory: number;
  setEmojiCategory: (value: number) => void;
  isSending: boolean;
}

export function ConversationThread({
  activeChannel,
  setActiveChannelId,
  resolveParticipantAvatar,
  resolveParticipantName,
  isAddingParticipant,
  setIsAddingParticipant,
  participantSearch,
  setParticipantSearch,
  participantResults,
  setParticipantResults,
  isSearchingParticipants,
  handleAddParticipant,
  showDetails,
  setShowDetails,
  messagesContainerRef,
  handleScroll,
  messages,
  messagesWithDates,
  userId,
  setContextMenu,
  openAttachment,
  resolveAttachmentUrl,
  handleReaction,
  startReply,
  messagesEndRef,
  typingUsers,
  showScrollButton,
  scrollToBottom,
  replyTo,
  setReplyTo,
  editingMessage,
  setEditingMessage,
  messageText,
  setMessageText,
  attachments,
  removeAttachment,
  fileInputRef,
  handleFileUpload,
  autocomplete,
  handleAutocompleteSelect,
  textareaRef,
  handleTyping,
  handleEditMessage,
  handleSendMessage,
  showTemplates,
  setShowTemplates,
  templates,
  handleTemplateSelect,
  showEmojiPicker,
  setShowEmojiPicker,
  emojiCategory,
  setEmojiCategory,
  isSending,
}: ConversationThreadProps) {
  return (
        <div className="flex-1 flex flex-col min-w-0 bg-muted h-full relative">
          <div className="flex-none h-[60px] sm:h-[68px] flex items-center justify-between px-2 sm:px-3 md:px-5 border-b border-border bg-card z-10">
            <div className="flex items-center gap-2 md:gap-3 min-w-0">
              <Button variant="ghost" size="icon" onClick={() => setActiveChannelId(null)} className="md:hidden -ml-1 size-9 shrink-0 text-muted-foreground">
                <ChevronLeft className="w-6 h-6" />
              </Button>
              {activeChannel.type === "direct" ? (
                <Avatar className="w-10 h-10 flex-shrink-0">
                  {resolveParticipantAvatar(activeChannel.name, activeChannel.avatar_url) && (
                    <AvatarImage src={getMediaUrl(resolveParticipantAvatar(activeChannel.name, activeChannel.avatar_url)!)} alt="Avatar" />
                  )}
                  <AvatarFallback className={clsx("text-white font-bold text-sm", avatarColor(activeChannel.id))}>
                    {getInitials(activeChannel.type === "direct" ? resolveParticipantName(activeChannel.name, activeChannel.name) : activeChannel.name)}
                  </AvatarFallback>
                </Avatar>
        
  );
}

