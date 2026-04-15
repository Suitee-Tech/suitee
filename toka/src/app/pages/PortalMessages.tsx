import { useEffect, useState } from "react";
import { portalService } from "../services/portal.service";
import api from "../services/api";

type Channel = {
  id: string;
  participants: string[];
};

type Message = {
  id: string;
  sender_id: string;
  content: string;
  created_at: string;
};

export function PortalMessages() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [activeChannel, setActiveChannel] = useState<Channel | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");

  useEffect(() => {
    const fetchChannels = async () => {
      try {
        const res = await api.get('/api/v1/client-portal/channels');
        const list = res.data?.data || [];
        setChannels(list);
        if (list.length > 0) setActiveChannel(list[0]);
      } catch (err) {
        console.error(err);
      }
    };
    fetchChannels();
  }, []);

  useEffect(() => {
    if (activeChannel) {
      const fetchMessages = async () => {
        try {
          const res = await api.get(`/api/v1/channels/${activeChannel.id}/messages`);
          setMessages(res.data?.data || []);
        } catch (err) {
          console.error(err);
        }
      };
      fetchMessages();
      // WebSocket subscription would go here
    }
  }, [activeChannel]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !activeChannel) return;
    try {
      await api.post(`/api/v1/channels/${activeChannel.id}/messages`, { content: input });
      setInput("");
      // Refresh messages
      const res = await api.get(`/api/v1/channels/${activeChannel.id}/messages`);
      setMessages(res.data?.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="max-w-lg mx-auto bg-[#fafafa] min-h-screen pb-20 flex flex-col">
      <header className="px-5 pt-8 pb-4 border-b bg-white">
        <h1 className="text-[22px] font-bold text-slate-800 tracking-tight">Mensagens</h1>
        <div className="flex gap-2 mt-2 overflow-x-auto">
          {channels.map(c => (
            <button 
              key={c.id} 
              onClick={() => setActiveChannel(c)}
              className={`px-3 py-1 rounded-full text-xs font-bold border ${activeChannel?.id === c.id ? 'bg-emerald-500 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'}`}
            >
              Canal {c.id.slice(0, 4)}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 px-5 py-4 overflow-y-auto space-y-4">
        {messages.map((m) => (
          <div key={m.id} className="flex flex-col">
            <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-[14px] leading-relaxed ${m.sender_id === 'me' ? 'self-end bg-emerald-500 text-white rounded-tr-sm' : 'self-start bg-white border border-slate-100 text-slate-800 rounded-tl-sm'}`}>
              {m.content}
            </div>
            <span className={`text-[10px] mt-1 text-slate-400 ${m.sender_id === 'me' ? 'self-end' : 'self-start'}`}>
              {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        ))}
      </div>

      <div className="px-5 pb-6">
        <form onSubmit={sendMessage} className="flex items-center gap-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Digite sua mensagem..."
            className="flex-1 h-12 rounded-full border border-slate-200 px-4 text-sm outline-none bg-white"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            className="w-12 h-12 rounded-full bg-emerald-500 text-white font-semibold disabled:opacity-50"
          >
            →
          </button>
        </form>
      </div>
    </div>
  );
}

