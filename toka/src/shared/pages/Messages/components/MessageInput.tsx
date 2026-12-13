import { Link } from "react-router";
import { useEffect, useState } from "react";
import {
  Send,
  Paperclip,
  Smile,
  X,
  Lock,
  Reply,
  Check,
  File as FileIcon,
  Edit3,
  LayoutTemplate,
  AlertTriangle,
} from "lucide-react";
import { clsx } from "clsx";
import { motion, AnimatePresence } from "motion/react";
import type { Channel, Message, MessageTemplate } from "../../../services/message.service";
import { Button } from "../../../ui/button";
import { EMOJI_CATEGORIES, formatFileSize } from "../presentation";

function AttachmentImagePreview({ file }: { file: File }) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!objectUrl) return null;
  return <img src={objectUrl} alt="preview" className="w-full h-full object-cover" />;
}

interface MessageInputProps {
  activeChannel: Channel;
  messageText: string;
  setMessageText: (text: string) => void;
  replyTo: Message | null;
  setReplyTo: (msg: Message | null) => void;
  editingMessage: Message | null;
  setEditingMessage: (msg: Message | null) => void;
  attachments: File[];
  removeAttachment: (index: number) => void;
  isSending: boolean;
  showTemplates: boolean;
  setShowTemplates: (value: boolean) => void;
  templates: MessageTemplate[];
  handleTemplateSelect: (template: MessageTemplate) => void;
  showEmojiPicker: boolean;
  setShowEmojiPicker: (value: boolean) => void;
  emojiCategory: number;
  setEmojiCategory: (index: number) => void;
  autocomplete: {
    type: "mention" | "hashtag" | "command" | null;
    query: string;
    position: number;
    results: any[];
  };
  handleAutocompleteSelect: (id: string, name: string) => void;
  handleTyping: () => void;
  handleSendMessage: () => void;
  handleEditMessage: () => void;
  handleFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  emojiPickerRef: React.RefObject<HTMLDivElement | null>;
}

export function MessageInput({
  activeChannel,
  messageText,
  setMessageText,
  replyTo,
  setReplyTo,
  editingMessage,
  setEditingMessage,
  attachments,
  removeAttachment,
  isSending,
  showTemplates,
  setShowTemplates,
  templates,
  handleTemplateSelect,
  showEmojiPicker,
  setShowEmojiPicker,
  emojiCategory,
  setEmojiCategory,
  autocomplete,
  handleAutocompleteSelect,
  handleTyping,
  handleSendMessage,
  handleEditMessage,
  handleFileUpload,
  textareaRef,
  fileInputRef,
  emojiPickerRef,
}: MessageInputProps) {
  if (activeChannel.status === "closed" || activeChannel.status === "archived") {
    return (
      <div className="flex-none px-2 sm:px-4 md:px-6 py-2 sm:py-3 bg-card border-t border-border">
        <div className="flex items-center justify-center p-3 bg-muted border border-border rounded-xl text-muted-foreground text-sm">
          <Lock className="w-4 h-4 mr-2" />
          {activeChannel.status === "closed" ? "Canal encerrado" : "Canal arquivado"}
        </div>
      </div>
    );
  }

  if (
    activeChannel.type === "whatsapp" &&
    activeChannel.external_provider === "openwa" &&
    activeChannel.session_status &&
    activeChannel.session_status.toUpperCase() !== "CONNECTED"
  ) {
    return (
      <div className="flex-none px-2 sm:px-4 md:px-6 py-2 sm:py-3 bg-card border-t border-border">
        <div className="flex items-center gap-2 p-3 bg-status-warning/5 border border-status-warning/30 rounded-xl text-sm text-status-warning">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Sessão WhatsApp desconectada — a mensagem não será entregue.{" "}
            <Link to="/configuracoes?tab=integrations" className="underline font-medium hover:opacity-80">
              Reconectar em Configurações
            </Link>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-none px-2 sm:px-4 md:px-6 py-2 sm:py-3 bg-card border-t border-border">
      <AnimatePresence>
        {(replyTo || editingMessage) && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="flex items-center gap-3 px-3 py-2 mb-2 bg-muted rounded-lg border-l-[3px] border-l-primary-500">
              {editingMessage ? <Edit3 className="w-4 h-4 text-primary-500 flex-shrink-0" /> : <Reply className="w-4 h-4 text-primary-500 flex-shrink-0" />}
              <div className="flex-1 min-w-0">
                <div className="text-caption font-bold text-primary-600 dark:text-primary-400">{editingMessage ? "Editando mensagem" : replyTo?.sender_name}</div>
                <div className="text-xs text-muted-foreground truncate">{editingMessage?.content || replyTo?.content}</div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  setReplyTo(null);
                  setEditingMessage(null);
                  setMessageText("");
                }}
                className="size-7 text-muted-foreground"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {attachments.length > 0 && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden mb-2">
            <div className="flex flex-wrap gap-2 px-1">
              {attachments.map((file, idx) => (
                <div key={`${file.name}-${file.size}-${file.lastModified}-${idx}`} className="relative group flex items-center gap-2 px-3 py-2 bg-muted rounded-lg border border-border max-w-xs">
                  {file.type.startsWith("image/") ? (
                    <div className="w-8 h-8 rounded bg-muted overflow-hidden flex-shrink-0">
                      <AttachmentImagePreview file={file} />
                    </div>
                  ) : (
                    <FileIcon className="w-5 h-5 text-primary-500 flex-shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-caption font-medium text-foreground truncate">{file.name}</p>
                    <p className="text-micro text-muted-foreground">{formatFileSize(file.size)}</p>
                  </div>
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={() => removeAttachment(idx)}
                    className="absolute -top-1.5 -right-1.5 size-5 rounded-full text-muted-foreground opacity-0 shadow-sm transition-opacity hover:text-status-critical group-hover:opacity-100"
                  >
                    <X className="w-3 h-3" />
                  </Button>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex items-end gap-1 md:gap-2 bg-muted border border-border rounded-2xl px-2 py-1.5 focus-within:ring-2 focus-within:ring-primary-500 focus-within:border-transparent transition-all">
        <input type="file" multiple ref={fileInputRef} className="hidden" onChange={handleFileUpload} />
        <Button variant="ghost" size="icon" onClick={() => fileInputRef.current?.click()} className="size-9 shrink-0 text-muted-foreground hover:text-primary" title="Anexar arquivo">
          <Paperclip className="w-5 h-5" />
        </Button>

        <AnimatePresence>
          {autocomplete.type && autocomplete.results.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="absolute bottom-full left-4 mb-2 bg-card rounded-xl shadow-xl border border-border w-64 max-h-60 overflow-y-auto z-50"
            >
              <div className="p-2 border-b border-border bg-muted /50">
                <span className="text-xs font-semibold text-muted-foreground uppercase">
                  {autocomplete.type === "mention" ? "Mencionar Usuário" : autocomplete.type === "hashtag" ? "Tags Populares" : "Comandos"}
                </span>
              </div>
              <ul className="p-1">
                {autocomplete.results.map((result) => (
                  <li key={result.id}>
                    <button
                      onClick={() => handleAutocompleteSelect(result.id, result.name)}
                      className="w-full text-left px-3 py-2 text-sm text-foreground hover:bg-primary-50 hover:text-primary-600 dark:hover:text-primary-400 rounded-lg flex items-center justify-between transition-colors"
                    >
                      <span className="font-medium">
                        {autocomplete.type === "mention" ? "@" : autocomplete.type === "hashtag" ? "#" : ""}
                        {result.name}
                      </span>
                      {result.desc && <span className="text-xs text-muted-foreground">{result.desc}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>

        <textarea
          ref={textareaRef}
          rows={1}
          placeholder="Digite sua mensagem..."
          value={messageText}
          onChange={(e) => {
            setMessageText(e.target.value);
            handleTyping();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              editingMessage ? handleEditMessage() : handleSendMessage();
            }
            if (e.key === "Escape") {
              setReplyTo(null);
              setEditingMessage(null);
              setMessageText("");
            }
          }}
          className="flex-1 bg-transparent border-0 focus:ring-0 resize-none py-2 px-1 text-sm text-foreground placeholder:text-muted-foreground dark:placeholder:text-muted-foreground outline-none"
          style={{ minHeight: "40px", maxHeight: "160px" }}
        />

        <div className="w-px h-6 bg-border mx-1 self-center hidden md:block" />

        <div className="relative hidden md:block">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShowTemplates(!showTemplates)}
            className={clsx("size-9 shrink-0", showTemplates ? "bg-primary/10 text-primary" : "text-muted-foreground")}
            title="Templates de Mensagem"
          >
            <LayoutTemplate className="w-5 h-5" />
          </Button>

          <AnimatePresence>
            {showTemplates && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="absolute bottom-full right-0 mb-2 w-[320px] bg-card border border-border shadow-2xl rounded-xl z-50 overflow-hidden"
              >
                <div className="px-3 py-2 border-b border-border bg-muted /50">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Templates Rápidos</span>
                </div>
                <div className="max-h-[250px] overflow-y-auto p-2 space-y-1">
                  {templates.map((t) => (
                    <button key={t.id} onClick={() => handleTemplateSelect(t)} className="w-full text-left p-2 rounded-lg hover:bg-muted transition-colors">
                      <div className="text-sm font-medium text-foreground mb-0.5">{t.name}</div>
                      <div className="text-caption text-muted-foreground line-clamp-2 leading-relaxed">{t.content}</div>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="relative" ref={emojiPickerRef}>
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => {
              e.stopPropagation();
              setShowEmojiPicker(!showEmojiPicker);
            }}
            aria-label="Emojis"
            aria-expanded={showEmojiPicker}
            className={clsx("size-9 shrink-0", showEmojiPicker ? "text-primary" : "text-muted-foreground")}
          >
            <Smile className="w-5 h-5" />
          </Button>

          <AnimatePresence>
            {showEmojiPicker && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="absolute bottom-full right-0 mb-2 w-[320px] bg-card border border-border shadow-2xl rounded-2xl z-50 overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex border-b border-border px-2 pt-2">
                  {EMOJI_CATEGORIES.map((cat, i) => (
                    <button
                      key={i}
                      onClick={() => setEmojiCategory(i)}
                      className={clsx(
                        "px-2.5 py-1.5 text-caption font-semibold rounded-t-lg transition-colors",
                        emojiCategory === i
                          ? "bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <div className="p-3 grid grid-cols-8 gap-1 max-h-[200px] overflow-y-auto">
                  {EMOJI_CATEGORIES[emojiCategory].emojis.map((emoji) => (
                    <button
                      key={emoji}
                      onClick={() => {
                        setMessageText(`${messageText}${emoji}`);
                        textareaRef.current?.focus();
                      }}
                      className="w-8 h-8 flex items-center justify-center text-lg hover:bg-muted rounded-lg transition-colors"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <Button
          size="icon"
          onClick={editingMessage ? handleEditMessage : handleSendMessage}
          disabled={editingMessage ? !messageText.trim() : !messageText.trim() && attachments.length === 0}
          loading={isSending}
          className="shrink-0"
          aria-label={editingMessage ? "Salvar edição" : "Enviar mensagem"}
        >
          {editingMessage ? <Check className="w-5 h-5" /> : <Send className="w-5 h-5" />}
        </Button>
      </div>
    </div>
  );
}
