import { useState, useEffect, useRef } from "react";
import { 
  Search, 
  MoreVertical, 
  Send, 
  Paperclip, 
  Smile,
  Phone,
  Video,
  Info,
  Plus,
  UserPlus,
  X,
  Trash2,
  Lock,
  File
} from "lucide-react";
import { clsx } from "clsx";
import { messageService, Channel, Message } from "../services/message.service";
import { leadService, ApiLead } from "../services/lead.service";
import { brokerService, BrokerDTO } from "../services/broker.service";
import { useAuth } from "../context/AuthContext";
import { toast } from "sonner";

export function Messages() {
  const { user } = useAuth();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [messageText, setMessageText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newChannelName, setNewChannelName] = useState("");
  const [channelType, setChannelType] = useState<'direct' | 'group' | 'lead' | 'deal'>('direct');
  
  // Participant search state
  const [isAddingParticipant, setIsAddingParticipant] = useState(false);
  const [participantSearch, setParticipantSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Array<{id: string, name: string, type: string}>>([]);
  const [isSearching, setIsSearching] = useState(false);
  
  // UX States
  const [showDetails, setShowDetails] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const EMOJIS = ["😀", "😂", "🥰", "😎", "🤔", "👍", "🙌", "👏", "🔥", "✨", "💯", "🎉"];

  const activeChannel = channels.find(c => c.id === activeChannelId);

  const fetchChannels = async () => {
    try {
      const data = await messageService.listChannels();
      setChannels(data || []);
      if (!activeChannelId && data && data.length > 0) {
        setActiveChannelId(data[0].id);
      }
    } catch (error) {
      console.error("Erro ao carregar canais:", error);
    }
  };

  const fetchMessages = async (channelId: string) => {
    try {
      const data = await messageService.getMessages(channelId, 100, 0);
      setMessages(data?.messages?.reverse() || []); // reverse if they come descending
    } catch (error) {
      console.error("Erro ao carregar mensagens:", error);
    }
  };

  useEffect(() => {
    fetchChannels();
    // Poll for new channels
    const interval = setInterval(fetchChannels, 10000);
    return () => clearInterval(interval);
  }, []);

  const handleRemoveParticipant = async (participantId: string) => {
    if (!activeChannelId) return;
    try {
      await messageService.removeParticipant(activeChannelId, participantId);
      await fetchChannels();
      toast.success("Participante removido!");
    } catch (error) {
      console.error("Erro ao remover:", error);
      toast.error("Erro ao remover participante");
    }
  };

  const handleCloseChannel = async () => {
    if (!activeChannelId) return;
    try {
      await messageService.updateStatus(activeChannelId, { status: 'closed' });
      await fetchChannels();
      setShowDetails(false);
      toast.success("Canal encerrado!");
    } catch (error) {
      console.error("Erro ao encerrar:", error);
      toast.error("Erro ao encerrar canal");
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeChannelId) return;

    // Simulate file upload by sending a formatted text message
    const simulatedMessage = `📎 Arquivo enviado: ${file.name}`;
    messageService.sendMessage(activeChannelId, { content: simulatedMessage })
      .then(() => {
        fetchMessages(activeChannelId);
        toast.success("Arquivo enviado!");
      })
      .catch(() => toast.error("Erro ao enviar arquivo"));
      
    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  useEffect(() => {
    if (activeChannelId) {
      fetchMessages(activeChannelId);
      // Poll for new messages in active channel (real-time sync)
      const interval = setInterval(() => fetchMessages(activeChannelId), 3000);
      return () => clearInterval(interval);
    }
  }, [activeChannelId]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Handle participant search
  useEffect(() => {
    if (!participantSearch.trim()) {
      setSearchResults([]);
      return;
    }

    const searchTimer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const results: Array<{id: string, name: string, type: string}> = [];
        
        // Search leads
        try {
          const leadsData = await leadService.getAll({ 
            search: participantSearch, 
            limit: 5 
          });
          if (leadsData && leadsData.data) {
            results.push(...leadsData.data.map(l => ({
              id: l.id,
              name: l.name,
              type: l.is_client ? 'Cliente' : 'Lead'
            })));
          }
        } catch (e) { console.error("Error searching leads", e); }
        
        // Search brokers
        try {
          const brokersResponse = await brokerService.getAll();
          const brokers = brokersResponse.data?.data || [];
          const filteredBrokers = brokers
            .filter(b => b.name.toLowerCase().includes(participantSearch.toLowerCase()))
            .slice(0, 5);
            
          results.push(...filteredBrokers.map(b => ({
            id: b.id,
            name: b.name,
            type: 'Corretor'
          })));
        } catch (e) { console.error("Error searching brokers", e); }
        
        setSearchResults(results);
      } catch (error) {
        console.error("Erro na busca:", error);
      } finally {
        setIsSearching(false);
      }
    }, 500);

    return () => clearTimeout(searchTimer);
  }, [participantSearch]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const handleSendMessage = async () => {
    if (!messageText.trim() || !activeChannelId) return;

    const tempText = messageText;
    setMessageText("");

    // Optimistic UI update could go here

    try {
      await messageService.sendMessage(activeChannelId, { content: tempText });
      fetchMessages(activeChannelId);
    } catch (error) {
      console.error("Erro ao enviar mensagem:", error);
      toast.error("Erro ao enviar mensagem");
      setMessageText(tempText); // revert
    }
  };

  const handleCreateChannel = async () => {
    if (!newChannelName.trim()) return;
    setIsLoading(true);
    try {
      const newChannel = await messageService.createChannel({
        name: newChannelName,
        type: channelType,
      });
      setNewChannelName("");
      setIsCreating(false);
      await fetchChannels();
      setActiveChannelId(newChannel.id);
      toast.success("Canal criado com sucesso!");
    } catch (error) {
      console.error("Erro ao criar canal:", error);
      toast.error("Erro ao criar canal");
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddParticipant = async (participantId: string) => {
    if (!participantId || !activeChannelId) return;
    try {
      await messageService.addParticipant(activeChannelId, { participant_id: participantId });
      setParticipantSearch("");
      setSearchResults([]);
      setIsAddingParticipant(false);
      await fetchChannels(); // Refresh to get updated participants list
      toast.success("Participante adicionado com sucesso!");
    } catch (error) {
      console.error("Erro ao adicionar participante:", error);
      toast.error("Erro ao adicionar participante");
    }
  };

  return (
    <div className="flex h-full bg-white dark:bg-slate-900 overflow-hidden border-t border-slate-200 dark:border-slate-700">
      {/* Sidebar - Conversation List */}
      <div className="w-full md:w-80 lg:w-96 flex-shrink-0 border-r border-slate-200 flex flex-col h-full bg-slate-50/50">
        <div className="p-4 border-b border-slate-200 bg-white flex flex-col gap-3">
          <div className="flex justify-between items-center">
            <h2 className="font-semibold text-slate-800">Mensagens</h2>
            <button 
              onClick={() => setIsCreating(!isCreating)}
              className="p-1.5 bg-indigo-50 text-indigo-600 rounded hover:bg-indigo-100 transition-colors"
              title="Novo Canal"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {isCreating && (
            <div className="flex flex-col gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <input
                type="text"
                placeholder="Nome do canal..."
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              />
              <select
                value={channelType}
                onChange={(e) => setChannelType(e.target.value as any)}
                className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              >
                <option value="direct">Direto</option>
                <option value="group">Grupo</option>
                <option value="lead">Lead</option>
                <option value="deal">Negócio</option>
              </select>
              <button 
                onClick={handleCreateChannel}
                disabled={isLoading || !newChannelName.trim()}
                className="w-full px-3 py-1.5 bg-indigo-600 text-white text-sm rounded-md hover:bg-indigo-700 disabled:opacity-50"
              >
                Criar
              </button>
            </div>
          )}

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
          {channels.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">Nenhum canal encontrado.</div>
          ) : (
            channels.map((channel) => (
              <button
                key={channel.id}
                onClick={() => setActiveChannelId(channel.id)}
                className={clsx(
                  "w-full text-left p-4 flex items-start gap-3 border-b border-slate-100 transition-colors hover:bg-slate-50",
                  activeChannelId === channel.id ? "bg-indigo-50/50 hover:bg-indigo-50/80" : ""
                )}
              >
                <div className="relative">
                  <div className="w-12 h-12 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-lg border border-slate-200">
                    {channel.name.charAt(0).toUpperCase()}
                  </div>
                  <span className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 border-2 border-white rounded-full"></span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-baseline mb-0.5">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">
                      {channel.name}
                    </h3>
                    <span className="text-xs text-slate-400 whitespace-nowrap ml-2">
                      {new Date(channel.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-sm truncate text-slate-500">
                    {channel.last_message?.content || "Nenhuma mensagem"}
                  </p>
                  <div className="flex items-center mt-1">
                    <span className="text-[10px] uppercase font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                      {channel.type}
                    </span>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main Chat Area */}
      {activeChannel ? (
        <div className="flex-1 flex flex-col min-w-0 bg-[#f7f8f0] h-full relative">
          {/* Chat Header */}
          <div className="h-16 flex items-center justify-between px-6 border-b border-slate-200 bg-white shadow-sm z-10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-lg border border-slate-200">
                {activeChannel.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">{activeChannel.name}</h2>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full"></span>
                  {activeChannel.participants?.length || 1} participante(s)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 relative">
              {isAddingParticipant ? (
                <div className="flex items-center gap-2 mr-2">
                  <div className="relative">
                    <input
                      type="text"
                      placeholder="Buscar por nome..."
                      value={participantSearch}
                      onChange={(e) => setParticipantSearch(e.target.value)}
                      className="px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:ring-2 focus:ring-indigo-500 outline-none w-48"
                      autoFocus
                    />
                    
                    {/* Search Results Dropdown */}
                    {(participantSearch.trim().length > 0) && (
                      <div className="absolute top-full right-0 mt-1 w-64 bg-white rounded-md shadow-lg border border-slate-200 z-50 overflow-hidden">
                        {isSearching ? (
                          <div className="p-3 text-center text-sm text-slate-500">Buscando...</div>
                        ) : searchResults.length > 0 ? (
                          <ul className="max-h-60 overflow-y-auto">
                            {searchResults.map(result => (
                              <li key={result.id}>
                                <button
                                  onClick={() => handleAddParticipant(result.id)}
                                  className="w-full text-left px-4 py-2 hover:bg-slate-50 flex flex-col transition-colors border-b border-slate-100 last:border-0"
                                >
                                  <span className="text-sm font-medium text-slate-900">{result.name}</span>
                                  <span className="text-xs text-slate-500">{result.type}</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="p-3 text-center text-sm text-slate-500">Nenhum resultado encontrado.</div>
                        )}
                      </div>
                    )}
                  </div>
                  
                  <button 
                    onClick={() => {
                      setIsAddingParticipant(false);
                      setParticipantSearch("");
                      setSearchResults([]);
                    }}
                    className="px-2 py-1.5 bg-slate-100 text-slate-700 text-sm rounded-md hover:bg-slate-200 transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button 
                  onClick={() => setIsAddingParticipant(true)}
                  className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                  title="Adicionar Participante"
                >
                  <UserPlus className="w-5 h-5" />
                </button>
              )}
              <div className="w-px h-6 bg-slate-200 mx-1"></div>
              <button className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors">
                <Phone className="w-5 h-5" />
              </button>
              <button className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors">
                <Video className="w-5 h-5" />
              </button>
              <div className="w-px h-6 bg-slate-200 mx-1"></div>
              <button 
                onClick={() => setShowDetails(!showDetails)}
                className={clsx(
                  "p-2 rounded-lg transition-colors",
                  showDetails ? "text-indigo-600 bg-indigo-50" : "text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                )}
                title="Detalhes do Canal"
              >
                <Info className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
            {messages.length === 0 ? (
              <div className="text-center text-sm text-slate-500 mt-10">Sem mensagens neste canal. Envie uma!</div>
            ) : (
              messages.map((msg) => {
                const isMe = msg.sender_id === user?.id;
                return (
                  <div key={msg.id} className={clsx("flex flex-col", isMe ? "items-end" : "items-start")}>
                    <div className={clsx(
                      "max-w-[75%] lg:max-w-[60%] px-4 py-2.5 rounded-2xl text-sm shadow-sm",
                      isMe 
                        ? "bg-indigo-600 text-white rounded-tr-sm" 
                        : "bg-white border border-slate-200 text-slate-800 rounded-tl-sm"
                    )}>
                      {!isMe && (
                        <div className="text-xs font-semibold text-indigo-600 mb-1">
                          {msg.sender_name && msg.sender_name !== msg.sender_id 
                            ? msg.sender_name 
                            : 'Usuário do Sistema'}
                        </div>
                      )}
                      {msg.content}
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1 px-1">
                      {new Date(msg.sent_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Area */}
          <div className="p-4 bg-white border-t border-slate-200">
            {activeChannel.status === 'closed' ? (
              <div className="flex items-center justify-center p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-500 text-sm">
                <Lock className="w-4 h-4 mr-2" /> Este canal foi encerrado.
              </div>
            ) : (
              <div className="flex items-end gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2 focus-within:ring-2 focus-within:ring-indigo-500 focus-within:border-transparent transition-all relative">
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  className="hidden" 
                  onChange={handleFileUpload} 
                />
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 text-slate-400 hover:text-slate-600 flex-shrink-0"
                  title="Anexar arquivo"
                >
                  <Paperclip className="w-5 h-5" />
                </button>
                <textarea 
                  rows={1}
                  placeholder="Digite sua mensagem..."
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  className="flex-1 bg-transparent border-0 focus:ring-0 resize-none py-2 px-1 text-sm text-slate-800 placeholder:text-slate-400 outline-none max-h-32"
                  style={{ minHeight: '40px' }}
                />
                
                <div className="relative">
                  <button 
                    onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                    className="p-2 text-slate-400 hover:text-slate-600 flex-shrink-0"
                  >
                    <Smile className="w-5 h-5" />
                  </button>
                  
                  {showEmojiPicker && (
                    <div className="absolute bottom-full right-0 mb-2 p-2 bg-white border border-slate-200 shadow-xl rounded-lg grid grid-cols-4 gap-2 w-48 z-50">
                      {EMOJIS.map(emoji => (
                        <button
                          key={emoji}
                          onClick={() => {
                            setMessageText(prev => prev + emoji);
                            setShowEmojiPicker(false);
                          }}
                          className="text-xl hover:bg-slate-100 p-1 rounded transition-colors"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                
                <button 
                  onClick={handleSendMessage}
                  disabled={!messageText.trim()}
                  className="p-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 flex-shrink-0 shadow-sm transition-colors"
                >
                  <Send className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center bg-slate-50">
          <p className="text-slate-500 text-sm">Selecione ou crie um canal para começar</p>
        </div>
      )}

      {/* Channel Details Sidebar */}
      {activeChannel && showDetails && (
        <div className="w-80 border-l border-slate-200 bg-white flex flex-col h-full shadow-xl z-20">
          <div className="h-16 flex items-center justify-between px-6 border-b border-slate-200">
            <h3 className="font-semibold text-slate-800">Detalhes do Canal</h3>
            <button 
              onClick={() => setShowDetails(false)}
              className="p-1.5 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          
          <div className="flex-1 overflow-y-auto p-6">
            <div className="flex flex-col items-center mb-8">
              <div className="w-20 h-20 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-3xl mb-3 shadow-sm border border-indigo-200">
                {activeChannel.name.charAt(0).toUpperCase()}
              </div>
              <h4 className="text-lg font-bold text-slate-900">{activeChannel.name}</h4>
              <span className="px-2.5 py-0.5 mt-1 bg-slate-100 text-slate-600 text-xs font-medium rounded-full uppercase">
                {activeChannel.type}
              </span>
            </div>

            <div className="mb-6">
              <h5 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Participantes ({activeChannel.participants?.length || 0})</h5>
              <div className="space-y-3">
                {activeChannel.participants?.map(p => (
                  <div key={p} className="flex items-center justify-between group">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-xs font-bold">
                        {p.substring(0, 2).toUpperCase()}
                      </div>
                      <span className="text-sm font-medium text-slate-700 truncate max-w-[120px]" title={p}>
                        {p}
                      </span>
                    </div>
                    {/* Allow removing others (in a real app, check permissions) */}
                    {p !== user?.id && activeChannel.status !== 'closed' && (
                      <button 
                        onClick={() => handleRemoveParticipant(p)}
                        className="text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all p-1"
                        title="Remover"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {activeChannel.status !== 'closed' && (
              <div className="pt-6 border-t border-slate-100 mt-auto">
                <button 
                  onClick={handleCloseChannel}
                  className="w-full py-2.5 px-4 bg-red-50 hover:bg-red-100 text-red-600 text-sm font-medium rounded-lg transition-colors flex items-center justify-center"
                >
                  <Lock className="w-4 h-4 mr-2" /> Encerrar Canal
                </button>
                <p className="text-xs text-slate-400 mt-2 text-center">
                  Canais encerrados não podem receber novas mensagens.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
