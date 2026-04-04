import { useDrag, useDrop } from "react-dnd";
import { motion, AnimatePresence } from "motion/react";
import { useNavigate } from "react-router";
import { 
  MoreHorizontal, 
  MessageCircle, 
  Phone, 
  Calendar,
  Wallet,
  Building2,
  Clock,
  Edit2,
  Mail,
  User,
  ShoppingBag,
  Key,
  Home
} from "lucide-react";
import { Lead, LeadStatus } from "../data";
import { useCRM } from "../context/CRMContext";

interface BoardViewProps {
  leads: Lead[];
  onMoveLead: (id: string, newStatus: LeadStatus) => void;
}

const getLeadTypeDetails = (type?: string) => {
  switch (type) {
    case 'captacao': return { label: 'Captação', icon: Building2, color: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'compra_venda': return { label: 'Compra e Venda', icon: ShoppingBag, color: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'locacao': return { label: 'Locação', icon: Key, color: 'bg-purple-50 text-purple-700 border-purple-200' };
    default: return { label: 'Geral', icon: Home, color: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
};

const ItemTypes = {
  CARD: "card",
};

const COLUMNS: { id: LeadStatus; label: string; color: string; border: string; bg: string }[] = [
  { id: "Novo", label: "Novo Lead", color: "text-primary-700", bg: "bg-primary-100", border: "border-primary-200" },
  { id: "Em Atendimento", label: "Em Atendimento", color: "text-primary-700", bg: "bg-primary-100", border: "border-primary-200" },
  { id: "Qualificado", label: "Qualificado", color: "text-cyan-700", bg: "bg-cyan-100", border: "border-cyan-200" },
  { id: "Visita Agendada", label: "Visita Agendada", color: "text-purple-700", bg: "bg-purple-100", border: "border-purple-200" },
  { id: "Em Negociação", label: "Em Negociação", color: "text-amber-700", bg: "bg-amber-100", border: "border-amber-200" },
  { id: "Proposta Enviada", label: "Proposta Enviada", color: "text-orange-700", bg: "bg-orange-100", border: "border-orange-200" },
  { id: "Convertido", label: "Convertido", color: "text-emerald-700", bg: "bg-emerald-100", border: "border-emerald-200" },
  { id: "Perdido", label: "Perdido", color: "text-rose-700", bg: "bg-rose-100", border: "border-rose-200" },
];

export function BoardView({ leads, onMoveLead }: BoardViewProps) {
  return (
    <div className="flex gap-6 h-full overflow-x-auto pb-4 custom-scrollbar">
      {COLUMNS.map((col) => (
        <Column 
          key={col.id} 
          column={col} 
          leads={leads.filter((l) => l.status === col.id)} 
          onDropCard={(id: string) => onMoveLead(id, col.id)}
        />
      ))}
    </div>
  );
}

function Column({ column, leads, onDropCard }: any) {
  const [{ isOver }, dropRef] = useDrop(() => ({
    accept: ItemTypes.CARD,
    drop: (item: { id: string }) => onDropCard(item.id),
    collect: (monitor) => ({
      isOver: !!monitor.isOver(),
    }),
  }));

  const totalBudget = leads.reduce((acc: number, l: Lead) => acc + l.budget, 0);
  const formattedBudget = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(totalBudget);

  return (
    <div 
      ref={dropRef as unknown as React.Ref<HTMLDivElement>}
      className={`flex flex-col flex-shrink-0 w-80 bg-slate-100/50 rounded-xl border-2 border-dashed transition-colors
        ${isOver ? "border-primary-400 bg-primary-50/50" : "border-slate-200 bg-slate-100/50"}`}
    >
      <div className={`flex items-center justify-between p-4 border-b border-slate-200/60 rounded-t-xl bg-slate-50`}>
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${column.bg} ring-2 ring-white`}></span>
          <h3 className="font-semibold text-slate-800">{column.label}</h3>
          <span className="flex items-center justify-center bg-slate-200 text-slate-600 text-xs font-medium w-6 h-6 rounded-full ml-1">
            {leads.length}
          </span>
        </div>
        <button className="text-slate-400 hover:text-slate-600">
          <MoreHorizontal className="w-5 h-5" />
        </button>
      </div>
      
      <div className="px-4 py-2 flex items-center justify-between text-xs text-slate-500 font-medium border-b border-slate-200/50 bg-slate-50/50">
        <span>VGV Previsto:</span>
        <span className="text-slate-700">{formattedBudget}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <AnimatePresence>
          {leads.map((lead: Lead) => (
            <Card key={lead.id} lead={lead} column={column} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Card({ lead, column }: { lead: Lead; column: any }) {
  const navigate = useNavigate();
  const { agents } = useCRM();
  const [{ isDragging }, dragRef] = useDrag(() => ({
    type: ItemTypes.CARD,
    item: { id: lead.id },
    collect: (monitor) => ({
      isDragging: !!monitor.isDragging(),
    }),
  }));

  const formattedValue = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(lead.budget);

  const assignedAgent = agents.find(a => a.id === lead.agentId);
  const leadTypeDetails = getLeadTypeDetails(lead.leadType);
  const TypeIcon = leadTypeDetails.icon;

  return (
    <motion.div
      layout
      layoutId={lead.id}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      ref={dragRef as unknown as React.Ref<HTMLDivElement>}
      className={`group bg-white p-4 rounded-xl border shadow-sm cursor-grab active:cursor-grabbing hover:shadow-md transition-shadow
        ${isDragging ? "opacity-40" : "opacity-100"} 
        ${column.border}`}
    >
      <div 
        className="flex justify-between items-start mb-3 cursor-pointer"
        onClick={(e) => { e.stopPropagation(); navigate(`/leads/${lead.id}`); }}
      >
        <div className="flex items-center gap-3">
          <img 
            src={lead.avatar} 
            alt={lead.name} 
            className="w-10 h-10 rounded-full object-cover border border-slate-200"
          />
          <div>
            <h4 className="text-sm font-semibold text-slate-900 group-hover:text-primary-600 transition-colors flex items-center gap-2">
              {lead.name}
            </h4>
            <div className="flex items-center text-xs text-slate-500 mt-0.5 gap-2">
              <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${leadTypeDetails.color}`}>
                <TypeIcon className="w-2.5 h-2.5 mr-1" />
                {leadTypeDetails.label}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-2 mb-4">
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center text-slate-600 truncate max-w-[70%]">
            <Building2 className="w-4 h-4 mr-2 text-slate-400 shrink-0" />
            <span className="truncate">{lead.property}</span>
          </div>
          {assignedAgent && (
            assignedAgent.avatar ? (
              <img 
                src={assignedAgent.avatar} 
                alt={assignedAgent.name} 
                title={`Atribuído a ${assignedAgent.name}`}
                className="shrink-0 w-6 h-6 rounded-full object-cover border border-slate-200"
              />
            ) : (
              <div className="flex items-center justify-center shrink-0 w-6 h-6 rounded-full bg-primary-100 text-primary-700 font-bold text-[10px]" title={`Atribuído a ${assignedAgent.name}`}>
                {assignedAgent.name.charAt(0)}
              </div>
            )
          )}
        </div>
        <div className="flex items-center text-sm font-medium text-slate-800">
          <Wallet className="w-4 h-4 mr-2 text-primary-400" />
          <span>{formattedValue}</span>
        </div>
      </div>

      <div className="flex items-center justify-between pt-3 border-t border-slate-100">
        <div className="flex items-center gap-1.5">
          <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider ${column.bg} ${column.color}`}>
            {lead.status}
          </span>
        </div>
        
        <div className="flex gap-1">
          <button 
            title="WhatsApp"
            onClick={(e) => { e.stopPropagation(); window.open(`https://wa.me/${lead.phone.replace(/\D/g, '')}`, '_blank'); }}
            className="p-1.5 text-slate-400 hover:text-[#25D366] hover:bg-[#25D366]/10 rounded-md transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
          </button>
          <button 
            title="Enviar E-mail"
            onClick={(e) => { e.stopPropagation(); window.location.href = `mailto:${lead.email}`; }}
            className="p-1.5 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-md transition-colors"
          >
            <Mail className="w-4 h-4" />
          </button>
          <button 
            title="Editar Lead"
            onClick={(e) => { e.stopPropagation(); navigate(`/leads/${lead.id}`); }}
            className="p-1.5 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-md transition-colors"
          >
            <Edit2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
