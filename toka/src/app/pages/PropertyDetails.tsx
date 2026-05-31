import { useState, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router";
import {
 ArrowLeft,
 MapPin,
 Bed,
 Bath,
 Square,
 Share,
 Heart,
 Image as ImageIcon,
 ChevronRight,
 ChevronDown,
 FileText,
 Clock,
 Car,
 Home,
 Shield,
 Save,
 X,
 Briefcase,
 ChevronsUpDown,
 Check,
 Plus,
 Trash2,
 Handshake,
 ExternalLink
} from "lucide-react";
import { PropertyStatus, Property, formatPropertyAddress } from "../data";
import { clsx } from "clsx";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../components/ui/command";
import { EmptyState } from "../components/ui/EmptyState";
import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import { Avatar, AvatarImage, AvatarFallback } from "../components/ui/avatar";
import { useAuth } from "../context/AuthContext";
import React from "react";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, type CarouselApi } from "../components/ui/carousel";
import { getImgproxyUrl } from "../services/imgproxy";
import { toGatewayUrl } from "../services/api";
import { getVideoEmbedUrl } from "../services/video-platform";
import { getAvatarThumbUrl } from "../lib/media";

import { Can } from "../../lib/permissions/Can";
import { usePermissionsContext } from "../../lib/permissions/PermissionsContext";
import { SharedBadge } from "../components/SharedBadge";
import { EsteiraDealModal } from "../components/EsteiraDealModal";

const getStatusColor = (status: PropertyStatus) => {
 switch (status) {
 case 'Em Captação': return 'bg-stage-contract/90 text-white';
 case 'Em Portfólio': return 'bg-primary-500/90 text-white';
 case 'Anunciado': return 'bg-primary-500/90 text-white';
 case 'Em Atendimento': return 'bg-cyan-500/90 text-white';
 case 'Em Negociação': return 'bg-status-warning/90 text-white';
 case 'Em Proposta': return 'bg-orange-500/90 text-white';
 case 'Em Análise': return 'bg-yellow-500/90 text-white';
 case 'Em Contrato': return 'bg-status-ok/90 text-white';
 case 'Alugado': return 'bg-status-ok/90 text-white';
 case 'Vendido': return 'bg-status-critical/90 text-white';
 case 'Em Administração': return 'bg-teal-600/90 text-white';
 case 'Em Rescisão': return 'bg-status-critical/90 text-white';
 case 'Disponível': return 'bg-status-ok/90 text-white';
 case 'Inativo': return 'bg-muted-foreground/50/90 text-white';
 default: return 'bg-muted-foreground/50/90 text-white';
 }
};

const statuses: PropertyStatus[] = [
 'Em Captação', 'Em Portfólio', 'Anunciado', 'Em Atendimento',
 'Em Negociação', 'Em Proposta', 'Em Análise', 'Em Contrato',
 'Alugado', 'Vendido', 'Em Administração', 'Em Rescisão',
 'Disponível', 'Inativo'
];

import { useAuditLogContext } from "../context/AuditLogContext";
import { useAgentsContext } from "../context/AgentsContext";
import { useEsteiraDealsContext } from "../context/EsteiraDealsContext";
import { useLeadsContext } from "../context/LeadsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import { formatCurrencyBRL0, formatMoneyBR0, parseMoneyBR0 } from "../utils/format";
import { formatCep, parseCep } from "../utils/masks";
import { useQuery } from "@tanstack/react-query";
import { propertyService, type PropertyDTO } from "../services/property.service";
import { unwrapApiData } from "../services/api";
import { mapPropertyDtoToProperty } from "../lib/properties/mappers";
import { useForm } from "react-hook-form";
import { useRef } from "react";
import { PropertyMediaSection } from "../components/PropertyMediaSection";
import { toast } from "sonner";

export function PropertyDetails() {
 const { id } = useParams();
 const navigate = useNavigate();
 const { properties, updateProperty, updatePropertyStatus } = usePropertiesContext();
 const { leads } = useLeadsContext();
 const { deals } = useEsteiraDealsContext();
 const { agents } = useAgentsContext();
 const { auditLog } = useAuditLogContext();
 const { user } = useAuth();
 const { can } = usePermissionsContext();

 // Onda 9 — fluxo "Iniciar negócio" para imóvel compartilhado (co-corretagem).
 const [isCreatingDeal, setIsCreatingDeal] = useState(false);

 // Phase 4.3 — deals tied to this property (any stage). Used for the
 // "Negócios em andamento" card. Filtering via the in-memory CRM state
 // (already loaded for the kanban) avoids an extra request; future
 // refactor can use dealService.list({ property_id }) directly.
 const propertyDeals = React.useMemo(() => {
   if (!id) return [];
   return deals.filter(d => d.propertyId === id);
 }, [deals, id]);

 const fromContext = React.useMemo(() => properties.find(p => p.id === id), [properties, id]);

 // Phase 7.0 — fallback fetch. CRM context is loaded once per session and
 // doesn't include properties created mid-session (e.g. via the captação
 // wizard). When the requested id isn't in the in-memory list, fetch
 // directly via the service so the page renders correctly. The query is
 // scoped (`enabled: !fromContext && !!id`) so we only pay the network
 // cost on the cache-miss path.
 const fallbackQuery = useQuery({
   queryKey: ["property-fallback", id],
   queryFn: async () => {
     if (!id) return null;
     const res = await propertyService.getById(id);
     const dto = unwrapApiData<PropertyDTO>(res);
     return mapPropertyDtoToProperty(dto);
   },
   enabled: !!id && !fromContext,
   staleTime: 30_000,
 });

 const originalProperty = fromContext ?? fallbackQuery.data ?? null;

 const [isEditing, setIsEditing] = useState(false);
 const [property, setProperty] = useState<Property | null>(originalProperty || null);
 const [activeTab, setActiveTab] = useState<'details' | 'documents' | 'timeline' | 'financial'>('details');
 const [showStatusDropdown, setShowStatusDropdown] = useState(false);
 const [carouselApi, setCarouselApi] = useState<CarouselApi | undefined>(undefined);
 const [currentSlide, setCurrentSlide] = useState(0);

 useEffect(() => {
 if (!carouselApi) return;
 setCurrentSlide(carouselApi.selectedScrollSnap());
 const onSelect = () => setCurrentSlide(carouselApi.selectedScrollSnap());
 carouselApi.on("select", onSelect);
 return () => { carouselApi.off("select", onSelect); };
 }, [carouselApi]);

 const [openOwnerCombobox, setOpenOwnerCombobox] = useState<Record<string, boolean>>({});
 const [openBrokerCombobox, setOpenBrokerCombobox] = useState<Record<string, boolean>>({});

 // Sync if context updates
 useEffect(() => {
 if (originalProperty && !isEditing) {
 setProperty(originalProperty);
 }
 }, [originalProperty, isEditing]);

 // ─── Phase 9 — Mídia: form scoped + pending refs ──────────────────────────
 // PropertyDetails usa state local em vez de react-hook-form para o form
 // principal, mas PropertyMediaSection precisa de control/register/watch/
 // setValue do RHF. Criamos um form *só para mídia* sincronizado com
 // `property.images/videos` em ambas as direções.
 const mediaForm = useForm<{ images: any[]; videos: any[] }>({
 defaultValues: { images: property?.images ?? [], videos: property?.videos ?? [] },
 });

 // Reset quando a property muda de id (navegação entre imóveis).
 useEffect(() => {
 if (property?.id) {
 mediaForm.reset({ images: property.images ?? [], videos: property.videos ?? [] });
 }
  // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [property?.id]);

 // Sync form → state durante edição (form é source of truth).
 const watchedImages = mediaForm.watch("images");
 const watchedVideos = mediaForm.watch("videos");
 useEffect(() => {
 if (!isEditing) return;
 setProperty(prev => {
 if (!prev) return prev;
 // Evita ciclo: só atualiza se realmente mudou.
 if (prev.images === watchedImages && prev.videos === watchedVideos) return prev;
 return { ...prev, images: watchedImages, videos: watchedVideos };
 });
 }, [watchedImages, watchedVideos, isEditing]);

 // pendingFilesRef + pendingDeletesRef — mesmo padrão de PropertyModal.
 const pendingFilesRef = useRef<Map<string, File>>(new Map());
 const pendingDeletesRef = useRef<string[]>([]);

 const displayAgents = React.useMemo(() => {
 const currentAgents = Array.isArray(agents) ? [...agents] : [];
 if (user && !currentAgents.some(a => a.id === user.id || (a as any).email === user.email)) {
 currentAgents.push({
 id: user.id,
 name: user.fullname || `${user.firstname || ''} ${user.lastname || ''}`.trim() || 'Você',
 role: user.role || user.permission || 'Corretor',
 avatar: user.avatar_url || ''
 });
 }
 return currentAgents;
 }, [agents, user]);

 const interestedLeads = React.useMemo(() => property ? leads.filter(l => l.property === property.id || l.property === property.title) : [], [leads, property]);
 const formatCurrency = React.useCallback((val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(val), []);

 // Distinguish "still loading via fallback" from "truly not found" so we
 // don't flash the empty state before the fallback fetch resolves.
 if (!property && fallbackQuery.isLoading) {
 return (
 <div className="flex-1 flex flex-col items-center justify-center bg-muted p-8">
 <p className="text-sm text-muted-foreground">Carregando imóvel…</p>
 </div>
 );
 }

 if (!property) {
 return (
 <div className="flex-1 flex flex-col items-center justify-center bg-muted p-8">
 <h2 className="text-xl font-bold text-foreground">Imóvel não encontrado</h2>
 <Button onClick={() => navigate(-1)} className="mt-4">Voltar</Button>
 </div>
 );
 }

 const handleSave = async () => {
 if (!property) {
 setIsEditing(false);
 return;
 }

 // Phase 9 — antes de salvar, faz upload de pending files e marca-os com
 // a URL/filename real retornado pelo backend. Em paralelo, mas com
 // tracking de falhas para feedback ao usuário.
 const sourceImages = property.images ?? [];
 const uploadedImages: any[] = [];
 let uploadFailures = 0;
 for (const img of sourceImages) {
 const fname = (img as any)?.filename;
 if (typeof fname === "string" && fname.startsWith("pending:")) {
 const f = pendingFilesRef.current.get(fname);
 if (f) {
 try {
 const res = await propertyService.uploadImage(property.id, f);
 uploadedImages.push({ ...img, url: res.url, filename: res.filename });
 pendingFilesRef.current.delete(fname);
 } catch (e) {
 console.error("upload failed", fname, e);
 uploadFailures++;
 // Mantém o blob no array — usuário pode tentar de novo no próximo save.
 uploadedImages.push(img);
 }
 } else {
 uploadedImages.push(img);
 }
 } else {
 uploadedImages.push(img);
 }
 }

 const finalProperty = {
 ...property,
 images: uploadedImages,
 image: uploadedImages[0]?.url ?? property.image,
 };
 await updateProperty(property.id, finalProperty);

 // Phase 9 — limpa storage físico das imagens removidas. O backend (Phase
 // 8.1) também remove de Media.Images[] mas como o updateProperty acima
 // já sobrescreveu com a lista correta, a chamada serve só pra liberar
 // o S3.
 const deletes = [...pendingDeletesRef.current];
 pendingDeletesRef.current = [];
 for (const filename of deletes) {
 try {
 await propertyService.deleteImage(property.id, filename);
 } catch (e) {
 console.error("delete failed", filename, e);
 }
 }

 if (uploadFailures > 0) {
 toast.error(`${uploadFailures} imagem(ns) não foram enviadas. Tente novamente.`);
 } else {
 toast.success("Alterações salvas");
 }
 setIsEditing(false);
 };

 const handleCancel = () => {
 setProperty(originalProperty!);
 // Phase 9 — limpar pending refs ao cancelar pra não persistir lixo no
 // próximo save.
 pendingFilesRef.current.clear();
 pendingDeletesRef.current = [];
 setIsEditing(false);
 };

 return (
 <div className="flex flex-col h-full bg-muted overflow-auto">
 {/* Header */}
 <div className="flex-none px-6 py-4 lg:px-8 border-b border-border bg-card sticky top-0 z-20">
 <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
 <div className="flex items-center gap-4">
 <Button
 variant="ghost"
 size="icon"
 onClick={() => navigate(-1)}
 >
 <ArrowLeft className="w-5 h-5" />
 </Button>
 <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-sm text-muted-foreground font-medium">
 <span className="cursor-pointer hover:text-foreground transition-colors" onClick={() => navigate('/imoveis')}>Estoque de Imóveis</span>
 <ChevronRight className="w-4 h-4 hidden sm:block" />
 <span className="text-foreground font-bold">REF: {property.id}</span>
 </div>
 </div>

 <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
 {isEditing ? (
 <>
 <Button
 variant="outline"
 onClick={handleCancel}
 className="flex-1 sm:flex-none"
 >
 <X className="w-4 h-4" /> Cancelar
 </Button>
 <Button
 onClick={handleSave}
 className="flex-1 sm:flex-none"
 >
 <Save className="w-4 h-4" /> Salvar Alterações
 </Button>
 </>
 ) : (
 <>
 <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft">
 <Heart className="w-5 h-5" />
 </Button>
 <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-primary-600 hover:bg-primary-50">
 <Share className="w-5 h-5" />
 </Button>
 <Can permission="properties:write">
 <Button
 variant="outline"
 onClick={() => setIsEditing(true)}
 className="ml-2 flex-1 sm:flex-none"
 >
 Editar Imóvel
 </Button>
 </Can>
 </>
 )}
 </div>
 </div>
 </div>

 <div className="flex-1 p-6 lg:p-8">
 <div className="max-w-6xl mx-auto space-y-6">

 {/* Main Card with Images and Core Info */}
 <div className="bg-card rounded-3xl border border-border shadow-sm overflow-hidden flex flex-col lg:flex-row">
 {/* Gallery */}
 {(() => {
 const galleryImages = property.images?.length ? property.images : [{ url: property.image }];
 const hasMultipleImages = galleryImages.length > 1;
 return (
 <div className="lg:w-[55%] h-[300px] lg:h-[450px] relative bg-muted group">
 <Carousel setApi={setCarouselApi} opts={{ loop: true }} className="h-full">
 <CarouselContent className="h-full">
 {galleryImages.map((img, idx) => (
 <CarouselItem key={`${img.url}-${idx}`} className="h-full">
 <img
 src={getImgproxyUrl(toGatewayUrl(img.url), { width: 1200, height: 720 })}
 alt={property.title}
 className="w-full h-full object-cover"
 />
 </CarouselItem>
 ))}
 </CarouselContent>
 {hasMultipleImages && (
 <>
 <CarouselPrevious className="left-4 top-1/2 -translate-y-1/2" />
 <CarouselNext className="right-4 top-1/2 -translate-y-1/2" />
 </>
 )}
 </Carousel>

 {/* Phase 9 — overlay legacy (URL-only) substituído por painel inline
     abaixo do carousel quando isEditing=true. Ver bloco PropertyMediaSection
     mais adiante. */}

 <div className="absolute top-4 left-4 z-20">
 <div className="relative">
 <Button
 size="sm"
 onClick={() => !isEditing && setShowStatusDropdown(!showStatusDropdown)}
 disabled={isEditing}
 className={clsx(
 "uppercase tracking-wider shadow-md backdrop-blur-md bg-opacity-90",
 getStatusColor(property.status),
 !isEditing && "hover:opacity-100"
 )}
 >
 {property.status}
 {!isEditing && <ChevronDown className="w-4 h-4" />}
 </Button>

 {showStatusDropdown && !isEditing && (
 <div className="absolute top-full left-0 mt-2 w-48 bg-card rounded-xl shadow-lg border border-border py-2 z-50 max-h-64 overflow-y-auto">
 {statuses.map(s => (
 <Button
 key={s}
 variant="ghost"
 size="sm"
 onClick={() => {
 if (property.id) {
 updatePropertyStatus(property.id, s);
 }
 setProperty({ ...property, status: s });
 setShowStatusDropdown(false);
 }}
 className={clsx("w-full justify-start font-normal", s === property.status ? 'font-bold text-primary-600 bg-primary-50/50' : 'text-foreground')}
 >
 {s}
 </Button>
 ))}
 </div>
 )}
 </div>
 </div>

 <div className="absolute bottom-4 right-4 flex gap-2">
 {hasMultipleImages && (
 <div className="flex gap-1">
 {galleryImages.slice(0, 3).map((img, i) => (
 <button
 key={`thumb-${img.url}-${i}`}
 type="button"
 onClick={() => carouselApi?.scrollTo(i)}
 className={clsx(
 "w-10 h-10 rounded-lg overflow-hidden border-2 shadow-sm hidden sm:block transition-colors",
 currentSlide === i ? "border-primary-500" : "border-white hover:border-primary-300"
 )}
 aria-label={`Ir para imagem ${i + 1}`}
 >
 <img
 src={getImgproxyUrl(toGatewayUrl(img.url), { width: 100, height: 100 })}
 alt=""
 className="w-full h-full object-cover"
 />
 </button>
 ))}
 </div>
 )}
 <Button variant="secondary" className="bg-card/90 backdrop-blur-md hover:bg-card shadow-sm">
 <ImageIcon className="w-4 h-4" />
 Ver Fotos ({galleryImages.length})
 </Button>
 </div>
 </div>
 );
 })()}

 {/* Core Info Details/Edit */}
 <div className="lg:w-[45%] p-6 lg:p-8 flex flex-col justify-center bg-card relative">
 {isEditing ? (
 <div className="space-y-4 w-full">
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Título do Anúncio</label>
 <input
 type="text"
 value={property.title}
 onChange={(e) => setProperty({ ...property, title: e.target.value })}
 className="w-full text-xl font-bold text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
 />
 </div>
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Endereço</label>
 <div className="grid grid-cols-6 gap-2">
 <input type="text" value={property.address.street} onChange={(e) => setProperty({ ...property, address: { ...property.address, street: e.target.value } })} className="col-span-4 text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none" placeholder="Rua" />
 <input type="text" value={property.address.number} onChange={(e) => setProperty({ ...property, address: { ...property.address, number: e.target.value } })} className="col-span-2 text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none" placeholder="Nº" />
 <input type="text" value={property.address.complement || ''} onChange={(e) => setProperty({ ...property, address: { ...property.address, complement: e.target.value } })} className="col-span-3 text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none" placeholder="Complemento" />
 <input type="text" value={property.address.neighborhood} onChange={(e) => setProperty({ ...property, address: { ...property.address, neighborhood: e.target.value } })} className="col-span-3 text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none" placeholder="Bairro" />
 <input type="text" value={property.address.city} onChange={(e) => setProperty({ ...property, address: { ...property.address, city: e.target.value } })} className="col-span-3 text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none" placeholder="Cidade" />
 <input type="text" value={property.address.stateCode} onChange={(e) => setProperty({ ...property, address: { ...property.address, stateCode: e.target.value } })} className="col-span-1 text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none uppercase" placeholder="UF" maxLength={2} />
 <input type="text" inputMode="numeric" value={formatCep(property.address.postalCode)} onChange={(e) => setProperty({ ...property, address: { ...property.address, postalCode: parseCep(e.target.value) } })} className="col-span-2 text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none" placeholder="CEP" />
 </div>
 </div>

 {property.videos && property.videos.length > 0 ? (
 <div className="bg-card rounded-2xl border border-border shadow-sm p-6 space-y-4">
 <h3 className="text-sm font-bold text-foreground uppercase tracking-wider">Vídeos</h3>
 <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
 {property.videos.map((v, idx) => (
 <div key={`${v.url}-${idx}`} className="bg-muted rounded-xl overflow-hidden border border-border">
 <div className="aspect-video">
 <iframe
 src={getVideoEmbedUrl(v as any)}
 className="w-full h-full"
 allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
 allowFullScreen
 />
 </div>
 </div>
 ))}
 </div>
 </div>
 ) : null}
 <div className="grid grid-cols-2 gap-4">
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Tipo de Imóvel</label>
 <select
 value={property.type}
 onChange={(e) => setProperty({ ...property, type: e.target.value })}
 className="w-full text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
 >
 <option value="Apartamento">Apartamento</option>
 <option value="Casa">Casa</option>
 <option value="Cobertura">Cobertura</option>
 <option value="Studio">Studio</option>
 <option value="Loft">Loft</option>
 <option value="Comercial">Comercial</option>
 </select>
 </div>
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Valor de Venda (R$)</label>
 <input
 type="text"
 inputMode="numeric"
 value={formatCurrencyBRL0(property.price)}
 onChange={(e) => setProperty({ ...property, price: parseMoneyBR0(e.target.value) ?? 0 })}
 className="w-full text-sm font-bold text-primary-700 bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
 />
 </div>
 </div>
 <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Quartos</label>
 <input type="number" value={property.beds} onChange={(e) => setProperty({ ...property, beds: Number(e.target.value) })} className="w-full text-center text-sm font-bold text-foreground bg-muted border border-border rounded-lg px-3 py-2" />
 </div>
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Suítes</label>
 <input type="number" value={property.suites || 0} onChange={(e) => setProperty({ ...property, suites: Number(e.target.value) })} className="w-full text-center text-sm font-bold text-foreground bg-muted border border-border rounded-lg px-3 py-2" />
 </div>
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Banheiros</label>
 <input type="number" value={property.baths} onChange={(e) => setProperty({ ...property, baths: Number(e.target.value) })} className="w-full text-center text-sm font-bold text-foreground bg-muted border border-border rounded-lg px-3 py-2" />
 </div>
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Vagas</label>
 <input type="number" value={property.parkingSpaces || 0} onChange={(e) => setProperty({ ...property, parkingSpaces: Number(e.target.value) })} className="w-full text-center text-sm font-bold text-foreground bg-muted border border-border rounded-lg px-3 py-2" />
 </div>
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-1">Área (m²)</label>
 <input type="number" value={property.area} onChange={(e) => setProperty({ ...property, area: Number(e.target.value) })} className="w-full text-center text-sm font-bold text-foreground bg-muted border border-border rounded-lg px-3 py-2" />
 </div>
 </div>
 </div>
 ) : (
 <>
 <div className="mb-2 flex flex-wrap items-center gap-2">
 <span className="text-sm font-bold text-primary-600 uppercase tracking-wider bg-primary-50 px-2.5 py-1 rounded-md">{property.type}</span>
 {property.sharedFrom && (
 <SharedBadge companyName={property.sharedFrom.companyName} size="md" />
 )}
 </div>

 <h1 className="text-3xl sm:text-4xl font-bold text-foreground leading-tight mb-4 tracking-tight">
 {property.title}
 </h1>

 <div className="flex items-start text-muted-foreground mb-8 bg-muted p-3 rounded-xl border border-border">
 <MapPin className="w-5 h-5 mr-3 text-primary-500 shrink-0 mt-0.5" />
 <span className="text-title font-medium leading-snug">{formatPropertyAddress(property.address)}</span>
 </div>

 <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-8">
 <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-card shadow-sm rounded-2xl border border-border">
 <Bed className="w-5 h-5 sm:w-6 sm:h-6 text-muted-foreground mb-1.5" />
 <span className="text-lg sm:text-xl font-bold text-foreground">{property.beds}</span>
 <span className="text-micro sm:text-xs text-muted-foreground font-bold uppercase tracking-wider">Quartos</span>
 </div>
 <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-card shadow-sm rounded-2xl border border-border">
 <Bed className="w-5 h-5 sm:w-6 sm:h-6 text-muted-foreground mb-1.5" />
 <span className="text-lg sm:text-xl font-bold text-foreground">{property.suites || 0}</span>
 <span className="text-micro sm:text-xs text-muted-foreground font-bold uppercase tracking-wider">Suítes</span>
 </div>
 <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-card shadow-sm rounded-2xl border border-border">
 <Bath className="w-5 h-5 sm:w-6 sm:h-6 text-muted-foreground mb-1.5" />
 <span className="text-lg sm:text-xl font-bold text-foreground">{property.baths}</span>
 <span className="text-micro sm:text-xs text-muted-foreground font-bold uppercase tracking-wider">Banheiros</span>
 </div>
 <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-card shadow-sm rounded-2xl border border-border">
 <Car className="w-5 h-5 sm:w-6 sm:h-6 text-muted-foreground mb-1.5" />
 <span className="text-lg sm:text-xl font-bold text-foreground">{property.parkingSpaces || 0}</span>
 <span className="text-micro sm:text-xs text-muted-foreground font-bold uppercase tracking-wider">Vagas</span>
 </div>
 <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-card shadow-sm rounded-2xl border border-border">
 <Square className="w-5 h-5 sm:w-6 sm:h-6 text-muted-foreground mb-1.5" />
 <span className="text-lg sm:text-xl font-bold text-foreground">{property.area}</span>
 <span className="text-micro sm:text-xs text-muted-foreground font-bold uppercase tracking-wider">m²</span>
 </div>
 </div>

 <div className="mt-auto pt-6 border-t border-border flex flex-wrap items-end justify-between gap-3">
 <div>
 <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1">Valor de Venda</p>
 <div className="text-3xl sm:text-4xl font-black text-foreground tracking-tight">
 {formatCurrency(property.price)}
 </div>
 </div>
 {/* Onda 9 — imóvel compartilhado: inicia negócio de co-corretagem.
     Habilitado por `shared_content:operate`. A imobiliária dona é
     notificada pelo backend ao criar o negócio. */}
 {property.sharedFrom && (
 <Button
 onClick={() => setIsCreatingDeal(true)}
 disabled={!can('shared_content:operate')}
 title={!can('shared_content:operate') ? 'Sem permissão para operar conteúdo compartilhado' : undefined}
 >
 <Briefcase className="w-4 h-4" /> Iniciar negócio
 </Button>
 )}
 </div>
 </>
 )}
 </div>
 </div>

 {/* Phase 9 — painel inline de edição de mídia. Aparece só em isEditing,
     abaixo do carousel. Substitui o overlay URL-only legacy. Suporta
     upload de arquivos, URLs externas, reorder e delete. */}
 {isEditing && property && (
 <div className="bg-card rounded-3xl border border-border shadow-sm p-6">
 <PropertyMediaSection
 control={mediaForm.control}
 register={mediaForm.register}
 watch={mediaForm.watch}
 setValue={mediaForm.setValue}
 propertyId={property.id}
 onAddPendingFile={(pid, f) => pendingFilesRef.current.set(pid, f)}
 onRemovePendingFile={(pid) => pendingFilesRef.current.delete(pid)}
 onMarkDeleteFilename={(fn) => pendingDeletesRef.current.push(fn)}
 />
 </div>
 )}

 {/* Navigation Tabs */}
 <div className="flex items-center gap-2 border-b border-border pb-px overflow-x-auto scrollbar-hide">
 {[
 { id: 'details', label: 'Detalhes & Características' },
 { id: 'financial', label: 'Financeiro & Avaliação' },
 { id: 'documents', label: 'Documentação' },
 { id: 'timeline', label: 'Histórico & CRM' }
 ].map(tab => (
 <button
 key={tab.id}
 onClick={() => setActiveTab(tab.id as any)}
 className={clsx(
 "px-4 py-3 text-sm font-bold whitespace-nowrap border-b-2 transition-colors",
 activeTab === tab.id
 ? "border-primary-600 text-primary-700"
 : "border-transparent text-muted-foreground hover:text-foreground hover:border-border"
 )}
 >
 {tab.label}
 </button>
 ))}
 </div>

 {/* Tab Content */}
 <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

 {/* Left/Main Content based on Active Tab */}
 <div className="lg:col-span-2 space-y-6">

 {activeTab === 'details' && (
 <>
 <div className="bg-card rounded-2xl border border-border shadow-sm p-6 sm:p-8">
 <h3 className="text-lg font-bold text-foreground mb-4">Descrição do Imóvel</h3>
 {isEditing ? (
 <textarea
 className="w-full h-32 text-sm text-foreground bg-muted border border-border rounded-lg p-4 focus:ring-2 focus:ring-primary-500 outline-none resize-none"
 value={property.description || ''}
 onChange={(e) => setProperty({ ...property, description: e.target.value })}
 placeholder="Digite a descrição detalhada do imóvel..."
 />
 ) : (
 <p className="text-muted-foreground leading-relaxed text-sm sm:text-base whitespace-pre-wrap">
 {property.description || 'Nenhuma descrição cadastrada para este imóvel.'}
 </p>
 )}

 <h4 className="text-base font-bold text-foreground mt-8 mb-4">Infraestrutura e Comodidades</h4>
 {isEditing ? (
 <div className="mb-4">
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-2">Comodidades (separadas por vírgula)</label>
 <input
 type="text"
 value={(property.amenities || []).join(', ')}
 onChange={(e) => {
 const val = e.target.value;
 setProperty({
 ...property,
 amenities: val.split(',').map(s => s.trim()).filter(Boolean)
 });
 }}
 className="w-full text-sm text-foreground bg-muted border border-border rounded-lg px-3 py-2 focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
 placeholder="Ex: Piscina, Academia, Salão de Festas"
 />
 </div>
 ) : (
 <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-6">
 {(property.amenities && property.amenities.length > 0 ? property.amenities : ['Sem comodidades cadastradas']).map((item, idx) => (
 <div key={idx} className="flex items-center gap-3 text-foreground">
 <div className="p-2 bg-muted rounded-lg text-primary-600">
 <Home className="w-4 h-4" />
 </div>
 <span className="text-sm font-medium">{item}</span>
 </div>
 ))}
 </div>
 )}
 </div>

 {/* Phase 5 — Compartilhamento & Parcerias */}
 <div className="bg-card rounded-2xl border border-border shadow-sm p-6 sm:p-8">
 <h3 className="text-lg font-bold text-foreground mb-4 flex items-center gap-2">
 <Handshake className="w-5 h-5 text-primary-600" /> Compartilhamento & Parcerias
 </h3>
 {(() => {
 const exclusivityLocksSharing = property.captureExclusivity === 'exclusive';
 return (
 <div className="space-y-5">
 <div>
 <label className="block text-xs font-bold text-muted-foreground uppercase mb-2">Exclusividade da Captação</label>
 {isEditing ? (
 <div className="grid grid-cols-2 gap-2 max-w-sm">
 {([
 { value: 'open' as const, label: 'Aberta' },
 { value: 'exclusive' as const, label: 'Exclusiva' },
 ]).map((opt) => (
 <button
 key={opt.value}
 type="button"
 onClick={() => setProperty(prev => prev ? {
 ...prev,
 captureExclusivity: opt.value,
 // Exclusivo não pode estar no portfólio compartilhado.
 partnershipPortfolio: opt.value === 'exclusive' ? false : prev.partnershipPortfolio,
 } : prev)}
 className={clsx(
 "px-3 py-2 rounded-xl border text-sm font-bold transition-all",
 property.captureExclusivity === opt.value
 ? "bg-primary-50 border-primary-300 text-primary-700 ring-2 ring-primary-600/20"
 : "bg-muted border-border text-muted-foreground hover:bg-muted/70"
 )}
 >
 {opt.label}
 </button>
 ))}
 </div>
 ) : (
 <span className={clsx(
 "inline-block px-2.5 py-1 rounded-md text-xs font-bold uppercase tracking-wider",
 exclusivityLocksSharing ? "bg-stage-contract/10 text-stage-contract" : "bg-status-ok-soft text-status-ok"
 )}>
 {exclusivityLocksSharing ? 'Exclusiva' : 'Aberta'}
 </span>
 )}
 </div>

 <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-border bg-muted">
 <div className="min-w-0">
 <p className="text-sm font-bold text-foreground">Compartilhar com parceiros</p>
 <p className="text-[11px] text-muted-foreground mt-0.5">
 {exclusivityLocksSharing
 ? 'Indisponível: imóveis com captação exclusiva não podem ser compartilhados.'
 : 'Exibe este imóvel no portfólio compartilhado das imobiliárias parceiras.'}
 </p>
 </div>
 <Switch
 checked={!!property.partnershipPortfolio && !exclusivityLocksSharing}
 disabled={!isEditing || exclusivityLocksSharing}
 onCheckedChange={(checked) => setProperty(prev => prev ? { ...prev, partnershipPortfolio: checked } : prev)}
 />
 </div>
 </div>
 );
 })()}
 </div>
 </>
 )}

 {activeTab === 'financial' && (
 <div className="bg-card rounded-2xl border border-border shadow-sm p-6 sm:p-8 space-y-8">
 <div>
 <h3 className="text-lg font-bold text-foreground mb-6">Custos Recorrentes</h3>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
 <div className="p-4 bg-muted rounded-xl border border-border flex items-center justify-between">
 <div>
 <p className="text-xs font-bold text-muted-foreground uppercase">Condomínio</p>
 {isEditing ? (
 <div className="mt-1 flex items-center gap-2">
 <span className="text-muted-foreground font-bold">R$</span>
 <input
 type="text"
 inputMode="numeric"
 value={formatMoneyBR0(property.condominiumFee || 0)}
 onChange={(e) => setProperty({ ...property, condominiumFee: parseMoneyBR0(e.target.value) ?? 0 })}
 className="w-full text-lg font-bold text-foreground bg-card border border-border rounded-lg px-2 py-1 focus:ring-2 focus:ring-primary-500 outline-none"
 />
 </div>
 ) : (
 <p className="text-lg font-bold text-foreground">{formatCurrency(property.condominiumFee || 0)} <span className="text-xs font-normal text-muted-foreground">/mês</span></p>
 )}
 </div>
 </div>
 <div className="p-4 bg-muted rounded-xl border border-border flex items-center justify-between">
 <div>
 <p className="text-xs font-bold text-muted-foreground uppercase">IPTU</p>
 {isEditing ? (
 <div className="mt-1 flex items-center gap-2">
 <span className="text-muted-foreground font-bold">R$</span>
 <input
 type="text"
 inputMode="numeric"
 value={formatMoneyBR0(property.propertyTax || 0)}
 onChange={(e) => setProperty({ ...property, propertyTax: parseMoneyBR0(e.target.value) ?? 0 })}
 className="w-full text-lg font-bold text-foreground bg-card border border-border rounded-lg px-2 py-1 focus:ring-2 focus:ring-primary-500 outline-none"
 />
 </div>
 ) : (
 <p className="text-lg font-bold text-foreground">{formatCurrency(property.propertyTax || 0)} <span className="text-xs font-normal text-muted-foreground">/ano</span></p>
 )}
 </div>
 </div>
 </div>
 </div>

 <div className="pt-6 border-t border-border">
 <h3 className="text-lg font-bold text-foreground mb-6">Comissão (Venda)</h3>

 <div className="bg-muted rounded-xl border border-border p-5 space-y-4">
 <div className="flex items-center justify-between pb-4 border-b border-border">
 <span className="text-sm font-bold text-foreground">Comissão Total (6%)</span>
 <span className="text-lg font-bold text-primary-600">{formatCurrency(property.price * 0.06)}</span>
 </div>

 <div className="flex items-center justify-between">
 <span className="text-xs font-medium text-muted-foreground">Repasse Imobiliária (40%)</span>
 <span className="text-xs font-bold text-foreground">{formatCurrency((property.price * 0.06) * 0.4)}</span>
 </div>

 <div className="flex items-center justify-between">
 <span className="text-xs font-medium text-muted-foreground">Repasse Corretor (60%)</span>
 <span className="text-xs font-bold text-status-ok">{formatCurrency((property.price * 0.06) * 0.6)}</span>
 </div>
 </div>
 </div>
 </div>
 )}

 {activeTab === 'documents' && (
 <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
 <div className="p-6 border-b border-border flex items-center justify-between">
 <h3 className="text-lg font-bold text-foreground">Documentos do Imóvel</h3>
 <Button variant="outline" size="sm">
 + Novo Documento
 </Button>
 </div>

 {property.documents && property.documents.length > 0 ? (
 <div className="divide-y divide-border">
 {property.documents.map((doc, i) => (
 <div key={i} className="p-4 flex items-center justify-between hover:bg-muted transition-colors group cursor-pointer">
 <div className="flex items-center gap-4">
 <div className="p-2.5 bg-muted text-muted-foreground rounded-lg group-hover:bg-primary-100 group-hover:text-primary-600 transition-colors">
 <FileText className="w-5 h-5" />
 </div>
 <div>
 <p className="text-sm font-bold text-foreground">{doc.name}</p>
 <p className="text-xs text-muted-foreground mt-0.5">Adicionado em {new Date(doc.createdAt).toLocaleDateString('pt-BR')} • {doc.type}</p>
 </div>
 </div>
 <span className={`px-2.5 py-1 text-micro font-bold uppercase tracking-wider rounded-md ${doc.status === 'Válido' || doc.status === 'Assinado' ? 'bg-status-ok-soft text-status-ok' :
 doc.status === 'Pendente' ? 'bg-status-warning-soft text-status-warning' :
 'bg-muted text-foreground'
 }`}>
 {doc.status}
 </span>
 </div>
 ))}
 </div>
 ) : (
 <EmptyState
 icon={FileText}
 message="Nenhum documento cadastrado."
 className="border-none bg-muted mt-4"
 />
 )}
 </div>
 )}

 {activeTab === 'timeline' && (
 <div className="bg-card rounded-2xl border border-border shadow-sm p-6">
 <h3 className="text-lg font-bold text-foreground mb-6">Histórico de Movimentações</h3>

 {auditLog.filter(log => log.entityId === property.id).length > 0 ? (
 <div className="relative pl-6 space-y-6 before:absolute before:inset-y-2 before:left-[5px] before:w-0.5 before:bg-muted">
 {auditLog
 .filter(log => log.entityId === property.id)
 .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
 .map((log, index, arr) => (
 <div key={log.id} className="relative flex items-start gap-4">
 <div className={clsx(
 "absolute -left-[27px] top-1.5 w-3 h-3 rounded-full border-2 border-white ring-1 ring-slate-200 z-10",
 log.action === 'criacao' ? 'bg-primary-500' :
 log.action === 'status_change' ? 'bg-status-ok' :
 'bg-muted-foreground/30'
 )}></div>
 <div>
 <p className="text-sm font-bold text-foreground">
 {log.action === 'criacao' ? 'Imóvel cadastrado' :
 log.action === 'status_change' ? `Status alterado para ${log.changes?.[0]?.newValue || 'novo status'}` :
 'Informações atualizadas'}
 </p>
 <p className="text-xs text-muted-foreground mt-0.5">Por {log.user || 'Sistema'} • {new Date(log.timestamp).toLocaleDateString('pt-BR')} às {new Date(log.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
 </div>
 </div>
 ))}
 </div>
 ) : (
 <EmptyState
 icon={Clock}
 message="Nenhum histórico registrado para este imóvel."
 className="border-dashed mt-4"
 />
 )}
 </div>
 )}

 </div>

 {/* Right Sidebar */}
 <div className="space-y-6">

 {/* Interested Leads CRM Box */}
 <div className="bg-card rounded-3xl border border-border shadow-sm p-6">
 <div className="flex items-center justify-between mb-4">
 <h3 className="text-base font-bold text-foreground">CRM: Leads Ativos</h3>
 <span className="px-2 py-1 bg-primary-50 text-primary-700 text-xs font-bold rounded-md">
 {interestedLeads.length} matches
 </span>
 </div>

 {interestedLeads.length > 0 ? (
 <div className="space-y-3">
 {interestedLeads.map(lead => (
 <div
 key={lead.id}
 onClick={() => navigate(`/leads/${lead.id}`)}
 className="flex items-center gap-3 p-3 rounded-xl border border-border hover:border-primary-100 hover:shadow-sm cursor-pointer transition-all group"
 >
 <Avatar className="w-10 h-10 border border-border shrink-0">
 {lead.avatar ? <AvatarImage src={getAvatarThumbUrl(lead.avatar, 80)} alt={lead.name} /> : null}
 <AvatarFallback>{lead.name.charAt(0).toUpperCase()}</AvatarFallback>
 </Avatar>
 <div className="flex-1 min-w-0">
 <h4 className="text-sm font-bold text-foreground truncate group-hover:text-primary-600 transition-colors">{lead.name}</h4>
 <span className={`inline-flex px-1.5 py-0.5 mt-1 rounded text-micro font-bold uppercase tracking-wider
 ${lead.status === 'Novo' ? 'bg-primary-50 text-primary-700' :
 lead.status === 'Em Atendimento' ? 'bg-primary-50 text-primary-700' :
 lead.status === 'Qualificado' ? 'bg-cyan-50 text-status-info' :
 lead.status === 'Visita Agendada' ? 'bg-stage-contract/10 text-stage-contract' :
 lead.status === 'Em Negociação' ? 'bg-status-warning-soft text-status-warning' :
 lead.status === 'Proposta Enviada' ? 'bg-orange-50 text-orange-700' :
 lead.status === 'Convertido' ? 'bg-status-ok-soft text-status-ok' :
 'bg-status-critical-soft text-status-critical'
 }
 `}>
 {lead.status}
 </span>
 </div>
 <ChevronRight className="w-4 h-4 text-muted-foreground/60 group-hover:text-primary-500 transition-colors" />
 </div>
 ))}
 </div>
 ) : (
 <EmptyState
 icon={Heart}
 message="Nenhum lead em atendimento."
 className="border-dashed bg-muted mt-4"
 />
 )}

 <Button variant="outline" className="w-full mt-4">
 Cruzamento Inteligente
 </Button>
 </div>

 {/* Phase 4.3 — Negócios em andamento card. Renders only when there's
     at least one deal tied to this property; otherwise stays hidden so
     the sidebar isn't cluttered for newly-listed properties. */}
 {propertyDeals.length > 0 && (
   <div className="bg-card rounded-3xl border border-border shadow-sm p-6">
     <div className="flex items-center justify-between mb-4">
       <h3 className="text-base font-bold text-foreground flex items-center gap-2">
         <Handshake className="w-4 h-4 text-primary" />
         Negócios
       </h3>
       <span className="px-2 py-1 bg-primary-50 text-primary-700 text-xs font-bold rounded-md">
         {propertyDeals.length}
       </span>
     </div>
     <div className="space-y-2">
       {propertyDeals.slice(0, 5).map(deal => (
         <Link
           key={deal.id}
           to={`/esteira/deals/${deal.id}`}
           className="block p-3 rounded-xl border border-border hover:border-primary-200 hover:bg-primary-50/30 transition-all group"
         >
           <div className="flex items-center justify-between gap-2">
             <div className="min-w-0">
               <p className="text-sm font-semibold text-foreground truncate group-hover:text-primary-700 transition-colors">
                 {deal.client || 'Sem cliente'}
               </p>
               <p className="text-xs text-muted-foreground truncate">
                 {deal.type} • {deal.stage}
               </p>
             </div>
             <ExternalLink className="w-3.5 h-3.5 text-muted-foreground opacity-0 group-hover:opacity-70 transition-opacity shrink-0" />
           </div>
         </Link>
       ))}
       {propertyDeals.length > 5 && (
         <p className="text-xs text-muted-foreground text-center pt-1">
           +{propertyDeals.length - 5} outros negócios
         </p>
       )}
     </div>
   </div>
 )}

 {/* Marketing / Portal Stats */}
 <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-3xl p-6 text-white shadow-md relative overflow-hidden">
 <div className="absolute top-0 right-0 p-4 opacity-10">
 <Square className="w-24 h-24" />
 </div>
 <h3 className="text-lg font-bold mb-1">Performance Web</h3>
 <p className="text-muted-foreground text-sm mb-6 flex items-center gap-1.5">
 Status em Portais: <span className={clsx("font-bold", property.publicationStatus === 'published' ? "text-status-ok" : "text-status-warning")}>{property.publicationStatus === 'published' ? 'Ativo' : 'Rascunho'}</span>
 </p>

 <div className="grid grid-cols-2 gap-4 mb-4">
 <div>
 <span className="text-3xl font-black text-white">{property.views || 0}</span>
 <span className="text-muted-foreground text-micro uppercase font-bold tracking-wider block mt-1">Visualizações (7d)</span>
 </div>
 <div>
 <span className="text-3xl font-black text-white">{property.leadsGenerated || 0}</span>
 <span className="text-muted-foreground text-micro uppercase font-bold tracking-wider block mt-1">Leads Gerados</span>
 </div>
 </div>

 <Button variant="ghost" className="w-full bg-card/10 hover:bg-card/20 text-white border border-white/10 backdrop-blur-sm">
 Ver Relatório de Mídia
 </Button>
 </div>

 {/* Owner Info (Protected) */}
 <div className="bg-status-warning-soft rounded-2xl border border-status-warning/20 p-5">
 <div className="flex items-center justify-between mb-3 text-status-warning">
 <div className="flex items-center gap-2">
 <Shield className="w-4 h-4" />
 <h3 className="text-sm font-bold uppercase tracking-wider">Dados do Proprietário</h3>
 </div>
 {isEditing && (
 <Button
 variant="ghost"
 size="sm"
 onClick={() => setProperty(prev => prev ? { ...prev, owners: [...(prev.owners || []), { id: "", percentage: 100 }] } : prev)}
 className="h-auto p-0 text-xs text-status-warning hover:text-status-warning hover:bg-transparent"
 >
 <Plus className="w-3 h-3" /> Adicionar
 </Button>
 )}
 </div>

 {property.owners && property.owners.length > 0 ? (
 <div className="space-y-4">
 {property.owners.map((ownerData, idx) => {
 const ownerLead = leads.find(l => l.id === ownerData.id);

 return (
 <div key={idx} className="space-y-2 relative">
 {isEditing ? (
 <div className="flex gap-2 items-start">
 <div className="flex-1">
 <Popover
 open={openOwnerCombobox[idx]}
 onOpenChange={(open) => setOpenOwnerCombobox(prev => ({ ...prev, [idx]: open }))}
 >
 <PopoverTrigger asChild>
 <button
 type="button"
 className="w-full flex items-center justify-between px-3 py-2 bg-card border border-status-warning/30 rounded-md text-sm text-foreground hover:bg-muted focus:border-status-warning focus:ring-1 focus:ring-amber-500 outline-none transition-all"
 >
 {ownerLead ? (
 <span className="truncate">{ownerLead.name} {ownerLead.isClient ? '(Cliente)' : '(Lead)'}</span>
 ) : (
 <span className="text-muted-foreground">Selecione um proprietário...</span>
 )}
 <ChevronsUpDown className="w-4 h-4 text-muted-foreground opacity-50 shrink-0" />
 </button>
 </PopoverTrigger>
 <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
 <Command>
 <CommandInput placeholder="Buscar cliente..." />
 <CommandList>
 <CommandEmpty>Nenhum cliente encontrado.</CommandEmpty>
 <CommandGroup>
 {leads.map(lead => (
 <CommandItem
 key={lead.id}
 value={lead.name}
 onSelect={() => {
 const newOwners = [...(property.owners || [])];
 newOwners[idx] = { ...newOwners[idx], id: lead.id };
 setProperty(prev => prev ? { ...prev, owners: newOwners } : prev);
 setOpenOwnerCombobox(prev => ({ ...prev, [idx]: false }));
 }}
 className="cursor-pointer"
 >
 <Check className={clsx("w-4 h-4 mr-2", ownerData.id === lead.id ? "opacity-100" : "opacity-0")} />
 <span>{lead.name} <span className="text-xs text-muted-foreground ml-1">{lead.isClient ? '(Cliente)' : '(Lead)'}</span></span>
 </CommandItem>
 ))}
 </CommandGroup>
 </CommandList>
 </Command>
 </PopoverContent>
 </Popover>
 </div>
 <div className="w-20">
 <input
 type="number"
 placeholder="%"
 value={ownerData.percentage || ''}
 onChange={(e) => {
 const newOwners = [...(property.owners || [])];
 newOwners[idx] = { ...newOwners[idx], percentage: Number(e.target.value) };
 setProperty(prev => prev ? { ...prev, owners: newOwners } : prev);
 }}
 className="w-full bg-card border border-status-warning/30 text-foreground text-sm rounded-md px-3 py-2 outline-none focus:ring-1 focus:ring-amber-500"
 />
 </div>
 <Button
 type="button"
 variant="ghost"
 size="icon"
 onClick={() => {
 const newOwners = [...(property.owners || [])];
 newOwners.splice(idx, 1);
 setProperty(prev => prev ? { ...prev, owners: newOwners } : prev);
 }}
 className="size-9 text-muted-foreground hover:text-status-critical"
 >
 <Trash2 className="w-4 h-4" />
 </Button>
 </div>
 ) : (
 <>
 {ownerLead && (
 <>
 {/* Phase 4.3 — owner shown read-only with link to lead detail
     instead of just plain text (was gap 7.10). Hover reveals
     ExternalLink icon to signal it's navigable. */}
 <p className="text-sm font-bold text-status-warning flex items-center justify-between">
 <Link
   to={`/leads/${ownerLead.id}`}
   className="group inline-flex items-center gap-1 hover:text-status-warning/80 transition-colors"
   title="Ver perfil do proprietário"
 >
   {ownerLead.name}
   <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-70 transition-opacity" />
 </Link>
 {ownerData.percentage && <span className="text-xs bg-status-warning-soft px-1.5 rounded text-status-warning">{ownerData.percentage}%</span>}
 </p>
 {ownerLead.phone && <p className="text-xs text-status-warning">{ownerLead.phone}</p>}
 {ownerLead.email && <p className="text-xs text-status-warning truncate">{ownerLead.email}</p>}
 </>
 )}
 </>
 )}
 </div>
 );
 })}
 </div>
 ) : (
 <p className="text-xs text-status-warning italic">Nenhum proprietário vinculado a este imóvel.</p>
 )}
 </div>

 {/* Capturing Brokers */}
 <div className="bg-primary-50 rounded-2xl border border-primary-100 p-5">
 <div className="flex items-center justify-between mb-3 text-primary-800">
 <div className="flex items-center gap-2">
 <Briefcase className="w-4 h-4" />
 <h3 className="text-sm font-bold uppercase tracking-wider">Corretores (Captação)</h3>
 </div>
 {isEditing && (
 <Button
 variant="ghost"
 size="sm"
 onClick={() => setProperty(prev => prev ? { ...prev, capturingBrokers: [...(prev.capturingBrokers || []), { id: "", role: "captador" }] } : prev)}
 className="h-auto p-0 text-xs text-primary-600 hover:text-primary-800 hover:bg-transparent"
 >
 <Plus className="w-3 h-3" /> Adicionar
 </Button>
 )}
 </div>

 {property.capturingBrokers && property.capturingBrokers.length > 0 ? (
 <div className="space-y-4">
 {property.capturingBrokers.map((brokerData, idx) => {
 const broker = displayAgents.find(a => a.id === brokerData.id);

 return (
 <div key={idx} className="space-y-2 relative">
 {isEditing ? (
 <div className="flex gap-2 items-start">
 <div className="flex-1">
 <Popover
 open={openBrokerCombobox[idx]}
 onOpenChange={(open) => setOpenBrokerCombobox(prev => ({ ...prev, [idx]: open }))}
 >
 <PopoverTrigger asChild>
 <button
 type="button"
 className="w-full flex items-center justify-between px-3 py-2 bg-card border border-primary-200 rounded-md text-sm text-foreground hover:bg-muted focus:border-primary-500 focus:ring-1 focus:ring-primary-500 outline-none transition-all"
 >
 {broker ? (
 <div className="flex items-center gap-2 truncate">
 <Avatar className="w-5 h-5 border border-border">
 <AvatarImage src={broker?.avatar} alt={broker?.name || 'Corretor'} />
 <AvatarFallback className="text-micro font-bold">{broker ? broker.name.charAt(0).toUpperCase() : 'U'}</AvatarFallback>
 </Avatar>
 <span className="truncate">{broker.name}</span>
 </div>
 ) : (
 <span className="text-muted-foreground">Selecione um corretor...</span>
 )}
 <ChevronsUpDown className="w-4 h-4 text-muted-foreground opacity-50 shrink-0" />
 </button>
 </PopoverTrigger>
 <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-card border border-border shadow-xl rounded-lg z-50" align="start">
 <Command>
 <CommandInput placeholder="Buscar corretor..." />
 <CommandList>
 <CommandEmpty>Nenhum corretor encontrado.</CommandEmpty>
 <CommandGroup>
 {displayAgents.map(agent => (
 <CommandItem
 key={agent.id}
 value={agent.name}
 onSelect={() => {
 const newBrokers = [...(property.capturingBrokers || [])];
 newBrokers[idx] = { ...newBrokers[idx], id: agent.id };
 setProperty(prev => prev ? { ...prev, capturingBrokers: newBrokers } : prev);
 setOpenBrokerCombobox(prev => ({ ...prev, [idx]: false }));
 }}
 className="cursor-pointer"
 >
 <Check className={clsx("w-4 h-4 mr-2", brokerData.id === agent.id ? "opacity-100" : "opacity-0")} />
 <div className="flex items-center gap-2">
 <Avatar className="w-5 h-5 border border-border">
 <AvatarImage src={agent.avatar} alt={agent.name} />
 <AvatarFallback className="text-micro font-bold">{agent.name.charAt(0).toUpperCase()}</AvatarFallback>
 </Avatar>
 <span>{agent.name}</span>
 </div>
 </CommandItem>
 ))}
 </CommandGroup>
 </CommandList>
 </Command>
 </PopoverContent>
 </Popover>
 </div>
 <div className="w-28">
 <select
 value={brokerData.role}
 onChange={(e) => {
 const newBrokers = [...(property.capturingBrokers || [])];
 newBrokers[idx] = { ...newBrokers[idx], role: e.target.value };
 setProperty(prev => prev ? { ...prev, capturingBrokers: newBrokers } : prev);
 }}
 className="w-full bg-card border border-primary-200 text-foreground text-sm rounded-md px-2 py-2 outline-none focus:ring-1 focus:ring-primary-500"
 >
 <option value="captador">Captador</option>
 <option value="co_captador">Co-Captador</option>
 </select>
 </div>
 <Button
 type="button"
 variant="ghost"
 size="icon"
 onClick={() => {
 const newBrokers = [...(property.capturingBrokers || [])];
 newBrokers.splice(idx, 1);
 setProperty(prev => prev ? { ...prev, capturingBrokers: newBrokers } : prev);
 }}
 className="size-9 text-muted-foreground hover:text-status-critical"
 >
 <Trash2 className="w-4 h-4" />
 </Button>
 </div>
 ) : (
 <>
 {broker && (
 <div className="flex items-center gap-3">
 <Avatar className="w-8 h-8 border border-border">
 <AvatarImage src={(broker as any).avatar} alt={broker.name} />
 <AvatarFallback className="bg-primary-200 text-primary-700 text-xs font-bold">
 {broker.name.charAt(0).toUpperCase()}
 </AvatarFallback>
 </Avatar>
 <div>
 <p className="text-sm font-bold text-primary-900">{broker.name}</p>
 <p className="text-xs text-primary-700 capitalize">{brokerData.role.replace('_', ' ')}</p>
 </div>
 </div>
 )}
 </>
 )}
 </div>
 );
 })}
 </div>
 ) : (
 <p className="text-xs text-primary-700 italic">Nenhum corretor captador vinculado.</p>
 )}
 </div>

 </div>
 </div>

 </div>
 </div>

 {/* Onda 9 — modal de criação de negócio para imóvel compartilhado.
     O EsteiraDealModal detecta o `sharedFrom` e exibe a nota de
     co-corretagem (divisão de comissão + aviso de notificação). */}
 {isCreatingDeal && property && (
 <EsteiraDealModal
 open={isCreatingDeal}
 onClose={() => setIsCreatingDeal(false)}
 initialPropertyId={property.id}
 onSuccess={() => setIsCreatingDeal(false)}
 />
 )}
 </div>
 );
}
