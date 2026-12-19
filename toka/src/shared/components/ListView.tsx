import { useMemo } from "react";
import { MoreVertical, Mail, Phone, ExternalLink, Calendar, MessageCircle, ArrowUpRight } from "lucide-react";
import { useNavigate } from "react-router";
import { Lead, resolvePropertyDisplay } from "../data";
import type { Agent } from "../types/agent";
import { usePropertiesContext } from "../context/PropertiesContext";
import { Avatar, AvatarImage, AvatarFallback } from "../ui/avatar";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { getAvatarThumbUrl } from "../media";
import { formatPhoneBR } from "../utils/masks";
import { LeadAssigneePicker } from "./LeadAssigneePicker";
import { formatLeadDate, formatLeadEmail, formatLeadInterest, formatLeadValue, isInternalPlaceholderEmail } from "../lib/leads/format";
import { buildWhatsAppHref, getLeadTypeDetails } from "../lib/leads/labels";
import { SharedBadge } from "./SharedBadge";
import { ResponsiveTable } from "../ui/responsive-table";

interface ListViewProps {
 leads: Lead[];
 agents: Agent[];
 user?: any;
 canAssign?: boolean;
 onAssignLead: (leadId: string, agentId: string) => void;
}

export function ListView({ leads, agents, user, canAssign, onAssignLead }: ListViewProps) {
 const navigate = useNavigate();
 const { properties } = usePropertiesContext();
 const agentById = useMemo(() => {
  const m: Record<string, Agent> = {};
  for (const a of agents) {
   if (a?.id) m[a.id] = a;
  }
  return m;
 }, [agents]);

 return (
 <div className="bg-card rounded-xl shadow-sm border border-border overflow-hidden h-full flex flex-col">
 <ResponsiveTable<Lead>
   data={leads}
   caption="Lista de leads"
   getRowKey={(lead) => lead.id}
   onRowClick={(lead) => navigate(`/leads/${lead.id}`)}
   empty={<div className="p-8 text-center text-sm text-muted-foreground">Nenhum lead encontrado</div>}
   columns={[
     {
       key: "lead",
       header: "Lead",
       cell: (lead) => {
         const { label, icon: Icon, color } = getLeadTypeDetails(lead.leadType);
         return (
           <div className="flex items-center gap-3">
             <Avatar className="w-10 h-10 border border-border">
               {lead.avatar ? <AvatarImage src={getAvatarThumbUrl(lead.avatar, 80)} alt={lead.name} /> : null}
               <AvatarFallback>{lead.name.charAt(0).toUpperCase()}</AvatarFallback>
             </Avatar>
             <div>
               <div className="font-semibold text-foreground group-hover:text-primary-600 transition-colors flex items-center gap-2 whitespace-nowrap">
                 {lead.name}
                 <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-micro font-bold uppercase tracking-wider border ${color}`}>
                   <Icon className="w-3 h-3 mr-1" />
                   {label}
                 </span>
               </div>
               <div className="text-xs text-muted-foreground mt-0.5">Ref: {lead.displayId || lead.id.substring(0, 8)}</div>
               {lead.sharedFrom && (
                 <div className="mt-1">
                   <SharedBadge companyName={lead.sharedFrom.companyName} />
                 </div>
               )}
             </div>
           </div>
         );
       },
     },
     {
       key: "responsavel",
       header: "Responsável",
       cell: (lead) => {
         const agent = lead.agentId ? agentById[lead.agentId] : undefined;
         const assignedAgent = agent || (lead.agentId === user?.id ? { id: user.id, name: user.fullname || `${user.firstname || ''} ${user.lastname || ''}`.trim() || 'Você', role: user.role || 'Corretor', avatar: user.avatar_url || '' } : undefined);
         return assignedAgent ? (
           <div className="flex items-center gap-2 whitespace-nowrap">
             <div role="presentation" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
               <LeadAssigneePicker agents={agents} value={lead.agentId || ""} disabled={!canAssign} onChange={(next) => onAssignLead(lead.id, next)} />
             </div>
             <span className="text-sm text-foreground font-medium">{assignedAgent.name}</span>
           </div>
         ) : (
           <div role="presentation" className="flex items-center gap-2 whitespace-nowrap" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
             <LeadAssigneePicker agents={agents} value={lead.agentId || ""} disabled={!canAssign} onChange={(next) => onAssignLead(lead.id, next)} />
             <span className="text-xs text-muted-foreground italic">Não atribuído</span>
           </div>
         );
       },
     },
     {
       key: "contato",
       header: "Contato",
       cell: (lead) => {
         const isPlaceholderEmail = isInternalPlaceholderEmail(lead.email);
         const displayEmail = formatLeadEmail(lead.email);
         return (
           <div role="presentation" className="flex flex-col gap-1 max-w-[230px]" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
             <div
               className={
                 isPlaceholderEmail || !lead.email
                   ? "flex items-center text-sm text-muted-foreground italic"
                   : "flex items-center text-sm text-muted-foreground hover:text-primary-600 cursor-pointer"
               }
               title={isPlaceholderEmail ? "E-mail não informado (contato via WhatsApp)" : lead.email}
             >
               <Mail className="w-3.5 h-3.5 mr-2 shrink-0 text-muted-foreground" />
               <span className="truncate">{displayEmail}</span>
             </div>
             <div className="flex items-center text-sm text-muted-foreground hover:text-primary-600 cursor-pointer whitespace-nowrap">
               <Phone className="w-3.5 h-3.5 mr-2 shrink-0 text-muted-foreground" />
               {formatPhoneBR(lead.phone)}
             </div>
           </div>
         );
       },
     },
     {
       key: "interesse",
       header: "Interesse (Imóvel)",
       cell: (lead) => {
         const interest = formatLeadInterest(resolvePropertyDisplay(lead.property, properties), lead.leadType, lead.budget);
         return (
           <div className={`flex items-center max-w-[220px] text-sm ${interest.isPlaceholder ? "text-muted-foreground font-normal" : "text-foreground font-medium"}`} title={interest.text}>
             <span className="truncate">{interest.text}</span>
             {!interest.isPlaceholder && (
               <ExternalLink className="w-3.5 h-3.5 ml-2 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
             )}
           </div>
         );
       },
     },
     {
       key: "valor",
       header: "Valor do negócio",
       cell: (lead) => {
         const formatted = formatLeadValue(lead.budget, lead.leadType);
         return (
           <div className={`text-sm whitespace-nowrap ${formatted === "—" ? "text-muted-foreground font-normal" : "font-semibold text-foreground"}`}>
             {formatted}
           </div>
         );
       },
     },
     {
       key: "status",
       header: "Status",
       cell: (lead) => (
         <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium border whitespace-nowrap
           ${lead.status === 'Novo' ? 'bg-primary-50 text-primary-700 border-primary-200' :
           lead.status === 'Em Atendimento' ? 'bg-primary-50 text-primary-700 border-primary-200' :
           lead.status === 'Qualificado' ? 'bg-cyan-50 text-cyan-700 border-cyan-200' :
           lead.status === 'Visita Agendada' ? 'bg-stage-contract/10 text-stage-contract border-stage-contract/30' :
           lead.status === 'Em Negociação' ? 'bg-status-warning-soft text-status-warning border-status-warning/30' :
           lead.status === 'Proposta Enviada' ? 'bg-orange-50 text-orange-700 border-orange-200' :
           lead.status === 'Convertido' ? 'bg-status-ok-soft text-status-ok border-status-ok/30' :
           'bg-status-critical-soft text-status-critical border-status-critical/30'}`}>
           <span className={`w-1.5 h-1.5 rounded-full mr-1.5
             ${lead.status === 'Novo' ? 'bg-primary-500' :
             lead.status === 'Em Atendimento' ? 'bg-primary-500' :
             lead.status === 'Qualificado' ? 'bg-cyan-500' :
             lead.status === 'Visita Agendada' ? 'bg-stage-contract' :
             lead.status === 'Em Negociação' ? 'bg-status-warning' :
             lead.status === 'Proposta Enviada' ? 'bg-orange-500' :
             lead.status === 'Convertido' ? 'bg-status-ok' :
             'bg-status-critical'}`}></span>
           {lead.status}
         </span>
       ),
     },
     {
       key: "data",
       header: "Data",
       cell: (lead) => (
         <div className="flex items-center text-sm text-muted-foreground whitespace-nowrap">
           <Calendar className="w-4 h-4 mr-2 text-muted-foreground" />
           {formatLeadDate(lead.date, "short")}
         </div>
       ),
     },
     {
       key: "acoes",
       header: <span className="text-right block">Ações</span>,
       className: "text-right",
       cell: (lead) => {
         const waHref = buildWhatsAppHref(lead.phone);
         return (
           <div role="presentation" className="flex justify-end" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
             <DropdownMenu>
               <DropdownMenuTrigger asChild>
                 <Button
                   type="button"
                   variant="ghost"
                   size="icon"
                   aria-label={`Ações de ${lead.name}`}
                   className="size-9 text-muted-foreground"
                 >
                   <MoreVertical className="w-5 h-5" aria-hidden="true" />
                 </Button>
               </DropdownMenuTrigger>
               <DropdownMenuContent align="end">
                 <DropdownMenuItem onClick={() => navigate(`/leads/${lead.id}`)}>
                   <ArrowUpRight className="w-4 h-4 mr-2" />
                   Abrir ficha
                 </DropdownMenuItem>
                 {waHref && (
                   <DropdownMenuItem onClick={() => window.open(waHref, "_blank", "noopener,noreferrer")}>
                     <MessageCircle className="w-4 h-4 mr-2" />
                     Conversar no WhatsApp
                   </DropdownMenuItem>
                 )}
               </DropdownMenuContent>
             </DropdownMenu>
           </div>
         );
       },
     },
   ]}
 />

 <div className="mt-auto px-6 py-3.5 border-t border-border bg-muted flex items-center justify-between">
 <span className="text-sm text-muted-foreground">
 Exibindo <span className="font-medium text-foreground">{leads.length}</span> {leads.length === 1 ? "lead" : "leads"}
 </span>
 </div>
 </div>
 );
}
