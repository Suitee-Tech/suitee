import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router";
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
  Trash2
} from "lucide-react";
import { PropertyStatus, Property, formatPropertyAddress } from "../data";
import { clsx } from "clsx";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../components/ui/command";

const getStatusColor = (status: PropertyStatus) => {
  switch (status) {
    case 'Em Captação': return 'bg-purple-500/90 text-white';
    case 'Em Portfólio': return 'bg-indigo-500/90 text-white';
    case 'Anunciado': return 'bg-indigo-500/90 text-white';
    case 'Em Atendimento': return 'bg-cyan-500/90 text-white';
    case 'Em Negociação': return 'bg-amber-500/90 text-white';
    case 'Em Proposta': return 'bg-orange-500/90 text-white';
    case 'Em Análise': return 'bg-yellow-500/90 text-white';
    case 'Em Contrato': return 'bg-emerald-400/90 text-white';
    case 'Alugado': return 'bg-emerald-600/90 text-white';
    case 'Vendido': return 'bg-rose-500/90 text-white';
    case 'Em Administração': return 'bg-teal-600/90 text-white';
    case 'Em Rescisão': return 'bg-red-500/90 text-white';
    case 'Disponível': return 'bg-emerald-500/90 text-white';
    case 'Inativo': return 'bg-slate-500/90 text-white';
    default: return 'bg-slate-500/90 text-white';
  }
};

const statuses: PropertyStatus[] = [
  'Em Captação', 'Em Portfólio', 'Anunciado', 'Em Atendimento', 
  'Em Negociação', 'Em Proposta', 'Em Análise', 'Em Contrato', 
  'Alugado', 'Vendido', 'Em Administração', 'Em Rescisão', 
  'Disponível', 'Inativo'
];

import { useCRM } from "../context/CRMContext";

export function PropertyDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { properties, leads, updatePropertyStatus, updateProperty, agents, auditLog } = useCRM();

  const originalProperty = properties.find(p => p.id === id);

  const [isEditing, setIsEditing] = useState(false);
  const [property, setProperty] = useState<Property | null>(originalProperty || null);
  const [activeTab, setActiveTab] = useState<'details' | 'documents' | 'timeline' | 'financial'>('details');
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  
  const [openOwnerCombobox, setOpenOwnerCombobox] = useState<Record<string, boolean>>({});
  const [openBrokerCombobox, setOpenBrokerCombobox] = useState<Record<string, boolean>>({});

  // Sync if context updates
  useEffect(() => {
    if (originalProperty && !isEditing) {
      setProperty(originalProperty);
    }
  }, [originalProperty, isEditing]);

  if (!property) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-slate-50 p-8">
        <h2 className="text-xl font-bold text-slate-800">Imóvel não encontrado</h2>
        <button onClick={() => navigate(-1)} className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded-lg">Voltar</button>
      </div>
    );
  }

  const interestedLeads = leads.filter(l => l.property === property.title);

  const formatCurrency = (val: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(val);

  const handleSave = () => {
    if (property) {
      updateProperty(property.id, property);
    }
    setIsEditing(false);
  };

  const handleCancel = () => {
    setProperty(originalProperty!);
    setIsEditing(false);
  };

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 overflow-auto">
      {/* Header */}
      <div className="flex-none px-6 py-4 lg:px-8 border-b border-slate-200 bg-white sticky top-0 z-20">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => navigate(-1)}
              className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-sm text-slate-500 font-medium">
              <span className="cursor-pointer hover:text-slate-900 transition-colors" onClick={() => navigate('/imoveis')}>Estoque de Imóveis</span>
              <ChevronRight className="w-4 h-4 hidden sm:block" />
              <span className="text-slate-900 font-bold">REF: {property.id}</span>
            </div>
          </div>
          
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {isEditing ? (
              <>
                <button 
                  onClick={handleCancel}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors shadow-sm"
                >
                  <X className="w-4 h-4" /> Cancelar
                </button>
                <button 
                  onClick={handleSave}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
                >
                  <Save className="w-4 h-4" /> Salvar Alterações
                </button>
              </>
            ) : (
              <>
                <button className="p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors border border-transparent">
                  <Heart className="w-5 h-5" />
                </button>
                <button className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors border border-transparent">
                  <Share className="w-5 h-5" />
                </button>
                <button 
                  onClick={() => setIsEditing(true)}
                  className="ml-2 flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors shadow-sm"
                >
                  Editar Imóvel
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 p-6 lg:p-8">
        <div className="max-w-6xl mx-auto space-y-6">
          
          {/* Main Card with Images and Core Info */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col lg:flex-row">
            {/* Gallery */}
            <div className="lg:w-[55%] h-[300px] lg:h-[450px] relative bg-slate-100 group">
              <img 
                src={property.image} 
                alt={property.title} 
                className="w-full h-full object-cover"
              />
              
              {isEditing && (
                <div className="absolute inset-0 bg-slate-900/40 flex items-center justify-center p-6 backdrop-blur-sm z-10">
                  <div className="w-full max-w-sm bg-white p-4 rounded-xl shadow-xl">
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-2">URL da Imagem de Capa</label>
                    <input 
                      type="text" 
                      value={property.image}
                      onChange={(e) => setProperty({...property, image: e.target.value})}
                      className="w-full text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
                    />
                  </div>
                </div>
              )}
              
              <div className="absolute top-4 left-4 z-20">
                <div className="relative">
                  <button 
                    onClick={() => !isEditing && setShowStatusDropdown(!showStatusDropdown)}
                    disabled={isEditing}
                    className={clsx(
                      "px-3 py-1.5 rounded-lg text-sm font-bold uppercase tracking-wider shadow-md backdrop-blur-md bg-opacity-90 flex items-center gap-2 transition-colors",
                      getStatusColor(property.status),
                      isEditing ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:opacity-100"
                    )}
                  >
                    {property.status}
                    {!isEditing && <ChevronDown className="w-4 h-4" />}
                  </button>

                  {showStatusDropdown && !isEditing && (
                    <div className="absolute top-full left-0 mt-2 w-48 bg-white rounded-xl shadow-lg border border-slate-200 py-2 z-50 max-h-64 overflow-y-auto">
                      {statuses.map(s => (
                        <button
                          key={s}
                          onClick={() => {
                            if (property.id) {
                              updatePropertyStatus(property.id, s);
                            }
                            setProperty({...property, status: s});
                            setShowStatusDropdown(false);
                          }}
                          className={`w-full text-left px-4 py-2 text-sm hover:bg-slate-50 transition-colors ${s === property.status ? 'font-bold text-indigo-600 bg-indigo-50/50' : 'text-slate-700'}`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="absolute bottom-4 right-4 flex gap-2">
                <div className="flex gap-1">
                  <img src="https://images.unsplash.com/photo-1631679706909-1844bbd07221?auto=format&fit=crop&w=100&h=100" className="w-10 h-10 rounded-lg object-cover border-2 border-white shadow-sm hidden sm:block" />
                  <img src="https://images.unsplash.com/photo-1556912167-f556f1f39fdf?auto=format&fit=crop&w=100&h=100" className="w-10 h-10 rounded-lg object-cover border-2 border-white shadow-sm hidden sm:block" />
                </div>
                <button className="px-4 py-2 bg-white/90 backdrop-blur-md text-slate-800 text-sm font-medium rounded-lg shadow-sm hover:bg-white transition-colors flex items-center gap-2">
                  <ImageIcon className="w-4 h-4" />
                  Ver Fotos (12)
                </button>
              </div>
            </div>
            
            {/* Core Info Details/Edit */}
            <div className="lg:w-[45%] p-6 lg:p-8 flex flex-col justify-center bg-white relative">
              {isEditing ? (
                <div className="space-y-4 w-full">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Título do Anúncio</label>
                    <input 
                      type="text" 
                      value={property.title}
                      onChange={(e) => setProperty({...property, title: e.target.value})}
                      className="w-full text-xl font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Endereço</label>
                    <div className="grid grid-cols-6 gap-2">
                      <input type="text" value={property.address.street} onChange={(e) => setProperty({...property, address: {...property.address, street: e.target.value}})} className="col-span-4 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none" placeholder="Rua" />
                      <input type="text" value={property.address.number} onChange={(e) => setProperty({...property, address: {...property.address, number: e.target.value}})} className="col-span-2 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none" placeholder="Nº" />
                      <input type="text" value={property.address.complement || ''} onChange={(e) => setProperty({...property, address: {...property.address, complement: e.target.value}})} className="col-span-3 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none" placeholder="Complemento" />
                      <input type="text" value={property.address.neighborhood} onChange={(e) => setProperty({...property, address: {...property.address, neighborhood: e.target.value}})} className="col-span-3 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none" placeholder="Bairro" />
                      <input type="text" value={property.address.city} onChange={(e) => setProperty({...property, address: {...property.address, city: e.target.value}})} className="col-span-3 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none" placeholder="Cidade" />
                      <input type="text" value={property.address.stateCode} onChange={(e) => setProperty({...property, address: {...property.address, stateCode: e.target.value}})} className="col-span-1 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none uppercase" placeholder="UF" maxLength={2} />
                      <input type="text" value={property.address.postalCode} onChange={(e) => setProperty({...property, address: {...property.address, postalCode: e.target.value}})} className="col-span-2 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none" placeholder="CEP" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Tipo de Imóvel</label>
                      <select 
                        value={property.type}
                        onChange={(e) => setProperty({...property, type: e.target.value})}
                        className="w-full text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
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
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Valor de Venda (R$)</label>
                      <input 
                        type="number" 
                        value={property.price}
                        onChange={(e) => setProperty({...property, price: Number(e.target.value)})}
                        className="w-full text-sm font-bold text-indigo-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Quartos</label>
                      <input type="number" value={property.beds} onChange={(e) => setProperty({...property, beds: Number(e.target.value)})} className="w-full text-center text-sm font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Suítes</label>
                      <input type="number" value={property.suites || 0} onChange={(e) => setProperty({...property, suites: Number(e.target.value)})} className="w-full text-center text-sm font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Banheiros</label>
                      <input type="number" value={property.baths} onChange={(e) => setProperty({...property, baths: Number(e.target.value)})} className="w-full text-center text-sm font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Vagas</label>
                      <input type="number" value={property.parkingSpaces || 0} onChange={(e) => setProperty({...property, parkingSpaces: Number(e.target.value)})} className="w-full text-center text-sm font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Área (m²)</label>
                      <input type="number" value={property.area} onChange={(e) => setProperty({...property, area: Number(e.target.value)})} className="w-full text-center text-sm font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2" />
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-bold text-indigo-600 uppercase tracking-wider bg-indigo-50 px-2.5 py-1 rounded-md">{property.type}</span>
                  </div>
                  
                  <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 leading-tight mb-4 tracking-tight">
                    {property.title}
                  </h1>
                  
                  <div className="flex items-start text-slate-500 mb-8 bg-slate-50 p-3 rounded-xl border border-slate-100">
                    <MapPin className="w-5 h-5 mr-3 text-indigo-500 shrink-0 mt-0.5" />
                    <span className="text-[15px] font-medium leading-snug">{formatPropertyAddress(property.address)}</span>
                  </div>
                  
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-8">
                    <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-white shadow-sm rounded-2xl border border-slate-200">
                      <Bed className="w-5 h-5 sm:w-6 sm:h-6 text-slate-400 mb-1.5" />
                      <span className="text-lg sm:text-xl font-bold text-slate-900">{property.beds}</span>
                      <span className="text-[10px] sm:text-xs text-slate-500 font-bold uppercase tracking-wider">Quartos</span>
                    </div>
                    <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-white shadow-sm rounded-2xl border border-slate-200">
                      <Bed className="w-5 h-5 sm:w-6 sm:h-6 text-slate-400 mb-1.5" />
                      <span className="text-lg sm:text-xl font-bold text-slate-900">{property.suites || 0}</span>
                      <span className="text-[10px] sm:text-xs text-slate-500 font-bold uppercase tracking-wider">Suítes</span>
                    </div>
                    <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-white shadow-sm rounded-2xl border border-slate-200">
                      <Bath className="w-5 h-5 sm:w-6 sm:h-6 text-slate-400 mb-1.5" />
                      <span className="text-lg sm:text-xl font-bold text-slate-900">{property.baths}</span>
                      <span className="text-[10px] sm:text-xs text-slate-500 font-bold uppercase tracking-wider">Banheiros</span>
                    </div>
                    <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-white shadow-sm rounded-2xl border border-slate-200">
                      <Car className="w-5 h-5 sm:w-6 sm:h-6 text-slate-400 mb-1.5" />
                      <span className="text-lg sm:text-xl font-bold text-slate-900">{property.parkingSpaces || 0}</span>
                      <span className="text-[10px] sm:text-xs text-slate-500 font-bold uppercase tracking-wider">Vagas</span>
                    </div>
                    <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-white shadow-sm rounded-2xl border border-slate-200">
                      <Square className="w-5 h-5 sm:w-6 sm:h-6 text-slate-400 mb-1.5" />
                      <span className="text-lg sm:text-xl font-bold text-slate-900">{property.area}</span>
                      <span className="text-[10px] sm:text-xs text-slate-500 font-bold uppercase tracking-wider">m²</span>
                    </div>
                  </div>

                  <div className="mt-auto pt-6 border-t border-slate-100 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Valor de Venda</p>
                      <div className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">
                        {formatCurrency(property.price)}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-2 border-b border-slate-200 pb-px overflow-x-auto scrollbar-hide">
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
                    ? "border-indigo-600 text-indigo-700" 
                    : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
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
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8">
                    <h3 className="text-lg font-bold text-slate-900 mb-4">Descrição do Imóvel</h3>
                    {isEditing ? (
                      <textarea 
                        className="w-full h-32 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-4 focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                        value={property.description || ''}
                        onChange={(e) => setProperty({...property, description: e.target.value})}
                        placeholder="Digite a descrição detalhada do imóvel..."
                      />
                    ) : (
                      <p className="text-slate-600 leading-relaxed text-sm sm:text-base whitespace-pre-wrap">
                        {property.description || 'Nenhuma descrição cadastrada para este imóvel.'}
                      </p>
                    )}
                    
                    <h4 className="text-base font-bold text-slate-900 mt-8 mb-4">Infraestrutura e Comodidades</h4>
                    {isEditing ? (
                      <div className="mb-4">
                        <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Comodidades (separadas por vírgula)</label>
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
                          className="w-full text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none"
                          placeholder="Ex: Piscina, Academia, Salão de Festas"
                        />
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-6">
                        {(property.amenities && property.amenities.length > 0 ? property.amenities : ['Sem comodidades cadastradas']).map((item, idx) => (
                          <div key={idx} className="flex items-center gap-3 text-slate-700">
                            <div className="p-2 bg-slate-50 rounded-lg text-indigo-600">
                              <Home className="w-4 h-4" />
                            </div>
                            <span className="text-sm font-medium">{item}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {activeTab === 'financial' && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-8">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 mb-6">Custos Recorrentes</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-bold text-slate-500 uppercase">Condomínio</p>
                          {isEditing ? (
                            <div className="mt-1 flex items-center gap-2">
                              <span className="text-slate-500 font-bold">R$</span>
                              <input 
                                type="number" 
                                value={property.condominiumFee || 0}
                                onChange={(e) => setProperty({...property, condominiumFee: Number(e.target.value)})}
                                className="w-full text-lg font-bold text-slate-900 bg-white border border-slate-200 rounded-lg px-2 py-1 focus:ring-2 focus:ring-indigo-500 outline-none"
                              />
                            </div>
                          ) : (
                            <p className="text-lg font-bold text-slate-900">{formatCurrency(property.condominiumFee || 0)} <span className="text-xs font-normal text-slate-500">/mês</span></p>
                          )}
                        </div>
                      </div>
                      <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-bold text-slate-500 uppercase">IPTU</p>
                          {isEditing ? (
                            <div className="mt-1 flex items-center gap-2">
                              <span className="text-slate-500 font-bold">R$</span>
                              <input 
                                type="number" 
                                value={property.propertyTax || 0}
                                onChange={(e) => setProperty({...property, propertyTax: Number(e.target.value)})}
                                className="w-full text-lg font-bold text-slate-900 bg-white border border-slate-200 rounded-lg px-2 py-1 focus:ring-2 focus:ring-indigo-500 outline-none"
                              />
                            </div>
                          ) : (
                            <p className="text-lg font-bold text-slate-900">{formatCurrency(property.propertyTax || 0)} <span className="text-xs font-normal text-slate-500">/ano</span></p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-slate-100">
                    <h3 className="text-lg font-bold text-slate-900 mb-6">Comissão (Venda)</h3>
                    
                    <div className="bg-slate-50 rounded-xl border border-slate-200 p-5 space-y-4">
                      <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                        <span className="text-sm font-bold text-slate-700">Comissão Total (6%)</span>
                        <span className="text-lg font-bold text-indigo-600">{formatCurrency(property.price * 0.06)}</span>
                      </div>
                      
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-600">Repasse Imobiliária (40%)</span>
                        <span className="text-xs font-bold text-slate-900">{formatCurrency((property.price * 0.06) * 0.4)}</span>
                      </div>
                      
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-600">Repasse Corretor (60%)</span>
                        <span className="text-xs font-bold text-emerald-600">{formatCurrency((property.price * 0.06) * 0.6)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'documents' && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                    <h3 className="text-lg font-bold text-slate-900">Documentos do Imóvel</h3>
                    <button className="px-3 py-1.5 bg-indigo-50 text-indigo-700 text-sm font-medium rounded-lg hover:bg-indigo-100 transition-colors">
                      + Novo Documento
                    </button>
                  </div>
                  
                  {property.documents && property.documents.length > 0 ? (
                    <div className="divide-y divide-slate-100">
                      {property.documents.map((doc, i) => (
                        <div key={i} className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors group cursor-pointer">
                          <div className="flex items-center gap-4">
                            <div className="p-2.5 bg-slate-100 text-slate-500 rounded-lg group-hover:bg-indigo-100 group-hover:text-indigo-600 transition-colors">
                              <FileText className="w-5 h-5" />
                            </div>
                            <div>
                              <p className="text-sm font-bold text-slate-900">{doc.name}</p>
                              <p className="text-xs text-slate-500 mt-0.5">Adicionado em {new Date(doc.createdAt).toLocaleDateString('pt-BR')} • {doc.type}</p>
                            </div>
                          </div>
                          <span className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md ${
                            doc.status === 'Válido' || doc.status === 'Assinado' ? 'bg-emerald-50 text-emerald-700' :
                            doc.status === 'Pendente' ? 'bg-amber-50 text-amber-700' :
                            'bg-slate-100 text-slate-700'
                          }`}>
                            {doc.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-10 bg-slate-50 border-t border-slate-100">
                      <p className="text-sm text-slate-500 font-medium">Nenhum documento cadastrado.</p>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'timeline' && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                  <h3 className="text-lg font-bold text-slate-900 mb-6">Histórico de Movimentações</h3>
                  
                  {auditLog.filter(log => log.entityId === property.id).length > 0 ? (
                    <div className="relative pl-6 space-y-6 before:absolute before:inset-y-2 before:left-[5px] before:w-0.5 before:bg-slate-200">
                      {auditLog
                        .filter(log => log.entityId === property.id)
                        .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                        .map((log, index, arr) => (
                          <div key={log.id} className="relative flex items-start gap-4">
                            <div className={clsx(
                              "absolute -left-[27px] top-1.5 w-3 h-3 rounded-full border-2 border-white ring-1 ring-slate-200 z-10",
                              log.action === 'criacao' ? 'bg-indigo-500' :
                              log.action === 'status_change' ? 'bg-emerald-500' :
                              'bg-slate-400'
                            )}></div>
                            <div>
                              <p className="text-sm font-bold text-slate-900">
                                {log.action === 'criacao' ? 'Imóvel cadastrado' : 
                                 log.action === 'status_change' ? `Status alterado para ${log.changes?.[0]?.newValue || 'novo status'}` :
                                 'Informações atualizadas'}
                              </p>
                              <p className="text-xs text-slate-500 mt-0.5">Por {log.user || 'Sistema'} • {new Date(log.timestamp).toLocaleDateString('pt-BR')} às {new Date(log.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
                            </div>
                          </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-10 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                      <p className="text-sm text-slate-500 font-medium">Nenhum histórico registrado para este imóvel.</p>
                    </div>
                  )}
                </div>
              )}

            </div>

            {/* Right Sidebar */}
            <div className="space-y-6">
              
              {/* Interested Leads CRM Box */}
              <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-bold text-slate-900">CRM: Leads Ativos</h3>
                  <span className="px-2 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-md">
                    {interestedLeads.length} matches
                  </span>
                </div>
                
                {interestedLeads.length > 0 ? (
                  <div className="space-y-3">
                    {interestedLeads.map(lead => (
                      <div 
                        key={lead.id} 
                        onClick={() => navigate(`/leads/${lead.id}`)}
                        className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 hover:border-indigo-100 hover:shadow-sm cursor-pointer transition-all group"
                      >
                        <img src={lead.avatar} alt={lead.name} className="w-10 h-10 rounded-full object-cover border border-slate-200" />
                        <div className="flex-1 min-w-0">
                          <h4 className="text-sm font-bold text-slate-900 truncate group-hover:text-indigo-600 transition-colors">{lead.name}</h4>
                          <span className={`inline-flex px-1.5 py-0.5 mt-1 rounded text-[10px] font-bold uppercase tracking-wider
                            ${lead.status === 'Novo' ? 'bg-indigo-50 text-indigo-700' :
                              lead.status === 'Em Atendimento' ? 'bg-indigo-50 text-indigo-700' :
                              lead.status === 'Qualificado' ? 'bg-cyan-50 text-cyan-700' :
                              lead.status === 'Visita Agendada' ? 'bg-purple-50 text-purple-700' :
                              lead.status === 'Em Negociação' ? 'bg-amber-50 text-amber-700' :
                              lead.status === 'Proposta Enviada' ? 'bg-orange-50 text-orange-700' :
                              lead.status === 'Convertido' ? 'bg-emerald-50 text-emerald-700' :
                              'bg-rose-50 text-rose-700'
                            }
                          `}>
                            {lead.status}
                          </span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-indigo-500 transition-colors" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-6 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    <p className="text-sm text-slate-500 font-medium">Nenhum lead em atendimento.</p>
                  </div>
                )}
                
                <button className="w-full mt-4 px-4 py-2 bg-slate-50 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-100 transition-colors border border-slate-200">
                  Cruzamento Inteligente
                </button>
              </div>

              {/* Marketing / Portal Stats */}
              <div className="bg-gradient-to-br from-slate-900 to-slate-800 rounded-3xl p-6 text-white shadow-md relative overflow-hidden">
                <div className="absolute top-0 right-0 p-4 opacity-10">
                  <Square className="w-24 h-24" />
                </div>
                <h3 className="text-lg font-bold mb-1">Performance Web</h3>
                <p className="text-slate-400 text-sm mb-6 flex items-center gap-1.5">
                  Status em Portais: <span className={clsx("font-bold", property.publicationStatus === 'published' ? "text-emerald-400" : "text-amber-400")}>{property.publicationStatus === 'published' ? 'Ativo' : 'Rascunho'}</span>
                </p>
                
                <div className="grid grid-cols-2 gap-4 mb-4">
                  <div>
                    <span className="text-3xl font-black text-white">{property.views || 0}</span>
                    <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider block mt-1">Visualizações (7d)</span>
                  </div>
                  <div>
                    <span className="text-3xl font-black text-white">{property.leadsGenerated || 0}</span>
                    <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider block mt-1">Leads Gerados</span>
                  </div>
                </div>
                
                <button className="w-full py-2 bg-white/10 hover:bg-white/20 text-white text-sm font-medium rounded-lg transition-colors backdrop-blur-sm border border-white/10">
                  Ver Relatório de Mídia
                </button>
              </div>

              {/* Owner Info (Protected) */}
              <div className="bg-amber-50 rounded-2xl border border-amber-100 p-5">
                <div className="flex items-center justify-between mb-3 text-amber-800">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4" />
                    <h3 className="text-sm font-bold uppercase tracking-wider">Dados do Proprietário</h3>
                  </div>
                  {isEditing && (
                    <button
                      onClick={() => setProperty(prev => prev ? { ...prev, owners: [...(prev.owners || []), { id: "", percentage: 100 }] } : prev)}
                      className="text-xs flex items-center gap-1 text-amber-600 hover:text-amber-800 font-medium"
                    >
                      <Plus className="w-3 h-3" /> Adicionar
                    </button>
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
                                      className="w-full flex items-center justify-between px-3 py-2 bg-white border border-amber-200 rounded-md text-sm text-slate-700 hover:bg-slate-50 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none transition-all"
                                    >
                                      {ownerLead ? (
                                        <span className="truncate">{ownerLead.name} {ownerLead.isClient ? '(Cliente)' : '(Lead)'}</span>
                                      ) : (
                                        <span className="text-slate-400">Selecione um proprietário...</span>
                                      )}
                                      <ChevronsUpDown className="w-4 h-4 text-slate-400 opacity-50 shrink-0" />
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl rounded-lg z-50" align="start">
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
                                              <span>{lead.name} <span className="text-xs text-slate-400 ml-1">{lead.isClient ? '(Cliente)' : '(Lead)'}</span></span>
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
                                  className="w-full bg-white border border-amber-200 text-slate-900 text-sm rounded-md px-3 py-2 outline-none focus:ring-1 focus:ring-amber-500"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const newOwners = [...(property.owners || [])];
                                  newOwners.splice(idx, 1);
                                  setProperty(prev => prev ? { ...prev, owners: newOwners } : prev);
                                }}
                                className="p-2 text-slate-400 hover:text-rose-500 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <>
                              {ownerLead && (
                                <>
                                  <p className="text-sm font-bold text-amber-900 flex items-center justify-between">
                                    {ownerLead.name}
                                    {ownerData.percentage && <span className="text-xs bg-amber-100 px-1.5 rounded text-amber-800">{ownerData.percentage}%</span>}
                                  </p>
                                  {ownerLead.phone && <p className="text-xs text-amber-700">{ownerLead.phone}</p>}
                                  {ownerLead.email && <p className="text-xs text-amber-700 truncate">{ownerLead.email}</p>}
                                </>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-amber-700 italic">Nenhum proprietário vinculado a este imóvel.</p>
                )}
              </div>

              {/* Capturing Brokers */}
              <div className="bg-indigo-50 rounded-2xl border border-indigo-100 p-5">
                <div className="flex items-center justify-between mb-3 text-indigo-800">
                  <div className="flex items-center gap-2">
                    <Briefcase className="w-4 h-4" />
                    <h3 className="text-sm font-bold uppercase tracking-wider">Corretores (Captação)</h3>
                  </div>
                  {isEditing && (
                    <button
                      onClick={() => setProperty(prev => prev ? { ...prev, capturingBrokers: [...(prev.capturingBrokers || []), { id: "", role: "captador" }] } : prev)}
                      className="text-xs flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-medium"
                    >
                      <Plus className="w-3 h-3" /> Adicionar
                    </button>
                  )}
                </div>
                
                {property.capturingBrokers && property.capturingBrokers.length > 0 ? (
                  <div className="space-y-4">
                    {property.capturingBrokers.map((brokerData, idx) => {
                      const broker = agents.find(a => a.id === brokerData.id);
                      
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
                                      className="w-full flex items-center justify-between px-3 py-2 bg-white border border-indigo-200 rounded-md text-sm text-slate-700 hover:bg-slate-50 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                                    >
                                      {broker ? (
                                        <div className="flex items-center gap-2 truncate">
                                          <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-600 shrink-0">
                                            {broker.name.charAt(0)}
                                          </div>
                                          <span className="truncate">{broker.name}</span>
                                        </div>
                                      ) : (
                                        <span className="text-slate-400">Selecione um corretor...</span>
                                      )}
                                      <ChevronsUpDown className="w-4 h-4 text-slate-400 opacity-50 shrink-0" />
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl rounded-lg z-50" align="start">
                                    <Command>
                                      <CommandInput placeholder="Buscar corretor..." />
                                      <CommandList>
                                        <CommandEmpty>Nenhum corretor encontrado.</CommandEmpty>
                                        <CommandGroup>
                                          {agents.map(agent => (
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
                                                <div className="w-5 h-5 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-600 shrink-0">
                                                  {agent.name.charAt(0)}
                                                </div>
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
                                  className="w-full bg-white border border-indigo-200 text-slate-900 text-sm rounded-md px-2 py-2 outline-none focus:ring-1 focus:ring-indigo-500"
                                >
                                  <option value="captador">Captador</option>
                                  <option value="co_captador">Co-Captador</option>
                                </select>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const newBrokers = [...(property.capturingBrokers || [])];
                                  newBrokers.splice(idx, 1);
                                  setProperty(prev => prev ? { ...prev, capturingBrokers: newBrokers } : prev);
                                }}
                                className="p-2 text-slate-400 hover:text-rose-500 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <>
                              {broker && (
                                <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 rounded-full bg-indigo-200 flex items-center justify-center text-xs font-bold text-indigo-700">
                                    {broker.name.charAt(0)}
                                  </div>
                                  <div>
                                    <p className="text-sm font-bold text-indigo-900">{broker.name}</p>
                                    <p className="text-xs text-indigo-700 capitalize">{brokerData.role.replace('_', ' ')}</p>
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
                  <p className="text-xs text-indigo-700 italic">Nenhum corretor captador vinculado.</p>
                )}
              </div>

            </div>
          </div>

        </div>
      </div>
    </div>
  );
}