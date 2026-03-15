import { useState } from "react";
import { 
  Search, 
  MoreVertical, 
  Send, 
  Paperclip, 
  Smile,
  Phone,
  Video,
  Info
} from "lucide-react";
import { initialConversations, Conversation } from "../data";
import { clsx } from "clsx";

export function Messages() {
  const [conversations] = useState<Conversation[]>(initialConversations);
  const [activeId, setActiveId] = useState<string>(conversations[0]?.id);
  const [messageText, setMessageText] = useState("");

  const activeConv = conversations.find(c => c.id === activeId);

  return (
    <div className="flex h-full bg-white dark:bg-slate-900 overflow-hidden border-t border-slate-200 dark:border-slate-700">
      {/* Sidebar - Conversation List */}
      <div className="w-full md:w-80 lg:w-96 flex-shrink-0 border-r border-slate-200 flex flex-col h-full bg-slate-50/50">
        <div className="p-4 border-b border-slate-200 bg-white">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input 
              type="text" 
              placeholder="Buscar mensagens..." 
              className="w-full pl-9 pr-4 py-2 bg-slate-100 border-transparent rounded-lg text-sm focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none transition-all"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {conversations.map((conv) => (
            <button
              key={conv.id}
              onClick={() => setActiveId(conv.id)}
              className={clsx(
                "w-full text-left p-4 flex items-start gap-3 border-b border-slate-100 transition-colors hover:bg-slate-50",
                activeId === conv.id ? "bg-indigo-50/50 hover:bg-indigo-50/80" : ""
              )}
            >
              <div className="relative">
                <img 
                  src={conv.avatar} 
                  alt={conv.contactName} 
                  className="w-12 h-12 rounded-full object-cover border border-slate-200"
                />
                <span className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 border-2 border-white rounded-full"></span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-baseline mb-0.5">
                  <h3 className="text-sm font-semibold text-slate-900 truncate">
                    {conv.contactName}
                  </h3>
                  <span className="text-xs text-slate-400 whitespace-nowrap ml-2">
                    {conv.time}
                  </span>
                </div>
                <p className={clsx(
                  "text-sm truncate",
                  conv.unread > 0 ? "font-medium text-slate-900" : "text-slate-500"
                )}>
                  {conv.lastMessage}
                </p>
                <div className="flex items-center mt-1">
                  <span className="text-[10px] uppercase font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                    {conv.propertyInterest}
                  </span>
                </div>
              </div>
              {conv.unread > 0 && (
                <div className="w-5 h-5 bg-indigo-600 rounded-full flex items-center justify-center text-[10px] font-bold text-white flex-shrink-0 mt-1">
                  {conv.unread}
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Main Chat Area */}
      {activeConv ? (
        <div className="flex-1 flex flex-col min-w-0 bg-[#f7f8f0] h-full relative">
          {/* Chat Header */}
          <div className="h-16 flex items-center justify-between px-6 border-b border-slate-200 bg-white shadow-sm z-10">
            <div className="flex items-center gap-3">
              <img 
                src={activeConv.avatar} 
                alt={activeConv.contactName} 
                className="w-10 h-10 rounded-full object-cover border border-slate-200"
              />
              <div>
                <h2 className="text-base font-semibold text-slate-900">{activeConv.contactName}</h2>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>
                  Online agora
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors">
                <Phone className="w-5 h-5" />
              </button>
              <button className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors">
                <Video className="w-5 h-5" />
              </button>
              <div className="w-px h-6 bg-slate-200 mx-1"></div>
              <button className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">
                <Info className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
            {activeConv.messages.map((msg) => {
              const isMe = msg.sender === 'me';
              return (
                <div key={msg.id} className={clsx("flex flex-col", isMe ? "items-end" : "items-start")}>
                  <div className={clsx(
                    "max-w-[75%] lg:max-w-[60%] px-4 py-2.5 rounded-2xl text-sm shadow-sm",
                    isMe 
                      ? "bg-indigo-600 text-white rounded-tr-sm" 
                      : "bg-white border border-slate-200 text-slate-800 rounded-tl-sm"
                  )}>
                    {msg.text}
                  </div>
                  <span className="text-[10px] text-slate-400 mt-1 px-1">
                    {msg.time}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Input Area */}
          <div className="p-4 bg-white border-t border-slate-200">
            <div className="flex items-end gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2 focus-within:ring-2 focus-within:ring-indigo-500 focus-within:border-transparent transition-all">
              <button className="p-2 text-slate-400 hover:text-slate-600 flex-shrink-0">
                <Paperclip className="w-5 h-5" />
              </button>
              <textarea 
                rows={1}
                placeholder="Digite sua mensagem..."
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="flex-1 bg-transparent border-0 focus:ring-0 resize-none py-2 px-1 text-sm text-slate-800 placeholder:text-slate-400 outline-none max-h-32"
                style={{ minHeight: '40px' }}
              />
              <button className="p-2 text-slate-400 hover:text-slate-600 flex-shrink-0">
                <Smile className="w-5 h-5" />
              </button>
              <button className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 flex-shrink-0 shadow-sm transition-colors">
                <Send className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center bg-slate-50">
          <p className="text-slate-500 text-sm">Selecione uma conversa para começar</p>
        </div>
      )}
    </div>
  );
}
