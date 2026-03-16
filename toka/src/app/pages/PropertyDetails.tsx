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
  X
} from "lucide-react";
import { PropertyStatus, Property, formatPropertyAddress } from "../data";
import { clsx } from "clsx";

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
  const { properties, leads, updatePropertyStatus, updateProperty } = useCRM();

  const originalProperty = properties.find(p => p.id === id);

  const [isEditing, setIsEditing] = useState(false);
  const [property, setProperty] = useState<Property | null>(originalProperty || null);
  const [activeTab, setActiveTab] = useState<'details' | 'documents' | 'timeline' | 'financial'>('details');
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);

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
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Quartos</label>
                      <input type="number" value={property.beds} onChange={(e) => setProperty({...property, beds: Number(e.target.value)})} className="w-full text-center text-sm font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Banheiros</label>
                      <input type="number" value={property.baths} onChange={(e) => setProperty({...property, baths: Number(e.target.value)})} className="w-full text-center text-sm font-bold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2" />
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
                  
                  <div className="grid grid-cols-3 gap-3 mb-8">
                    <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-white shadow-sm rounded-2xl border border-slate-200">
                      <Bed className="w-5 h-5 sm:w-6 sm:h-6 text-slate-400 mb-1.5" />
                      <span className="text-lg sm:text-xl font-bold text-slate-900">{property.beds}</span>
                      <span className="text-[10px] sm:text-xs text-slate-500 font-bold uppercase tracking-wider">Quartos</span>
                    </div>
                    <div className="flex flex-col items-center justify-center p-3 sm:p-4 bg-white shadow-sm rounded-2xl border border-slate-200">
                      <Bath className="w-5 h-5 sm:w-6 sm:h-6 text-slate-400 mb-1.5" />
                      <span className="text-lg sm:text-xl font-bold text-slate-900">{property.baths}</span>
                      <span className="text-[10px] sm:text-xs text-slate-500 font-bold uppercase tracking-wider">Banheiros</span>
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
                        defaultValue={`Magnífico ${property.type.toLowerCase()} localizado no ${property.address.neighborhood}. O imóvel conta com ${property.area}m² de área útil...`}
                      />
                    ) : (
                      <p className="text-slate-600 leading-relaxed text-sm sm:text-base">
                        Magnífico {property.type.toLowerCase()} localizado no {property.address.neighborhood}.
                        O imóvel conta com {property.area}m² de área útil, distribuídos em {property.beds} amplos quartos, 
                        sendo {property.baths} suítes. Acabamento de altíssimo padrão, living para 3 ambientes integrado 
                        a uma varanda espaçosa com vista livre. Cozinha planejada e área de serviço completa. 
                        O condomínio oferece infraestrutura completa de lazer e segurança 24 horas.
                      </p>
                    )}
                    
                    <h4 className="text-base font-bold text-slate-900 mt-8 mb-4">Infraestrutura do Condomínio</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-6">
                      {[
                        { icon: Shield, label: 'Portaria 24h' },
                        { icon: Car, label: '3 Vagas' },
                        { icon: Home, label: 'Salão de Festas' },
                        { icon: Home, label: 'Piscina' },
                        { icon: Home, label: 'Academia' },
                        { icon: Home, label: 'Elevador Privativo' },
                      ].map((item, idx) => (
                        <div key={idx} className="flex items-center gap-3 text-slate-700">
                          <div className="p-2 bg-slate-50 rounded-lg text-indigo-600">
                            <item.icon className="w-4 h-4" />
                          </div>
                          <span className="text-sm font-medium">{item.label}</span>
                        </div>
                      ))}
                    </div>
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
                          <p className="text-lg font-bold text-slate-900">R$ 2.450,00 <span className="text-xs font-normal text-slate-500">/mês</span></p>
                        </div>
                      </div>
                      <div className="p-4 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-bold text-slate-500 uppercase">IPTU</p>
                          <p className="text-lg font-bold text-slate-900">R$ 8.900,00 <span className="text-xs font-normal text-slate-500">/ano</span></p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-slate-100">
                    <h3 className="text-lg font-bold text-slate-900 mb-4">Comissionamento (Simulação)</h3>
                    <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-5">
                      <div className="flex justify-between items-center mb-3">
                        <span className="text-sm font-medium text-slate-700">Valor de Venda</span>
                        <span className="text-sm font-bold text-slate-900">{formatCurrency(property.price)}</span>
                      </div>
                      <div className="flex justify-between items-center mb-3 text-indigo-700">
                        <span className="text-sm font-medium">Comissão Total (6%)</span>
                        <span className="text-sm font-bold">{formatCurrency(property.price * 0.06)}</span>
                      </div>
                      <div className="w-full h-px bg-indigo-200 my-3"></div>
                      <div className="flex justify-between items-center mb-2">
                        <span className="text-xs font-medium text-slate-600">Repasse Imobiliária (40%)</span>
                        <span className="text-xs font-semibold text-slate-800">{formatCurrency((property.price * 0.06) * 0.4)}</span>
                      </div>
                      <div className="flex justify-between items-center">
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
                  <div className="divide-y divide-slate-100">
                    {[
                      { name: 'Matrícula Atualizada', date: '10/10/2023', status: 'Válido', type: 'PDF' },
                      { name: 'Certidão Negativa de Débitos', date: '05/10/2023', status: 'Válido', type: 'PDF' },
                      { name: 'Autorização de Venda', date: '01/09/2023', status: 'Assinado', type: 'DOCX' },
                      { name: 'Planta Baixa', date: '15/08/2023', status: 'Arquivo', type: 'DWG' },
                    ].map((doc, i) => (
                      <div key={i} className="p-4 flex items-center justify-between hover:bg-slate-50 transition-colors group cursor-pointer">
                        <div className="flex items-center gap-4">
                          <div className="p-2.5 bg-slate-100 text-slate-500 rounded-lg group-hover:bg-indigo-100 group-hover:text-indigo-600 transition-colors">
                            <FileText className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-slate-900">{doc.name}</p>
                            <p className="text-xs text-slate-500 mt-0.5">Adicionado em {doc.date} • {doc.type}</p>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-[10px] font-bold uppercase tracking-wider rounded-md">
                          {doc.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'timeline' && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                  <h3 className="text-lg font-bold text-slate-900 mb-6">Histórico de Movimentações</h3>
                  <div className="relative pl-6 space-y-6 before:absolute before:inset-0 before:ml-8 before:-translate-x-px before:h-full before:w-0.5 before:bg-slate-200">
                    <div className="relative flex items-start gap-4">
                      <div className="absolute -left-6 top-1 w-4 h-4 rounded-full border-4 border-white bg-indigo-500 z-10"></div>
                      <div>
                        <p className="text-sm font-bold text-slate-900">Status alterado para Em Proposta</p>
                        <p className="text-xs text-slate-500 mt-0.5">Por João Corretor • Há 2 dias</p>
                      </div>
                    </div>
                    <div className="relative flex items-start gap-4">
                      <div className="absolute -left-6 top-1 w-4 h-4 rounded-full border-4 border-white bg-indigo-500 z-10"></div>
                      <div>
                        <p className="text-sm font-bold text-slate-900">Visita realizada: Carlos Silva</p>
                        <p className="text-xs text-slate-500 mt-0.5">Por João Corretor • Há 5 dias</p>
                      </div>
                    </div>
                    <div className="relative flex items-start gap-4">
                      <div className="absolute -left-6 top-1 w-4 h-4 rounded-full border-4 border-white bg-emerald-500 z-10"></div>
                      <div>
                        <p className="text-sm font-bold text-slate-900">Matrícula aprovada pelo Jurídico</p>
                        <p className="text-xs text-slate-500 mt-0.5">Por Sistema • Há 1 semana</p>
                      </div>
                    </div>
                    <div className="relative flex items-start gap-4">
                      <div className="absolute -left-6 top-1 w-4 h-4 rounded-full border-4 border-white bg-slate-400 z-10"></div>
                      <div>
                        <p className="text-sm font-bold text-slate-900">Imóvel cadastrado (Em Captação)</p>
                        <p className="text-xs text-slate-500 mt-0.5">Por Ana Captadora • Há 2 meses</p>
                      </div>
                    </div>
                  </div>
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
                <p className="text-slate-400 text-sm mb-6">Status em Portais: <span className="text-emerald-400 font-medium">Ativo</span></p>
                
                <div className="grid grid-cols-2 gap-4 mb-4">
                  <div>
                    <span className="text-3xl font-black text-white">482</span>
                    <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider block mt-1">Visualizações (7d)</span>
                  </div>
                  <div>
                    <span className="text-3xl font-black text-white">12</span>
                    <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider block mt-1">Leads Gerados</span>
                  </div>
                </div>
                
                <button className="w-full py-2 bg-white/10 hover:bg-white/20 text-white text-sm font-medium rounded-lg transition-colors backdrop-blur-sm border border-white/10">
                  Ver Relatório de Mídia
                </button>
              </div>

              {/* Owner Info (Protected) */}
              <div className="bg-amber-50 rounded-2xl border border-amber-100 p-5">
                <div className="flex items-center gap-2 mb-3 text-amber-800">
                  <Shield className="w-4 h-4" />
                  <h3 className="text-sm font-bold uppercase tracking-wider">Dados do Proprietário</h3>
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-bold text-amber-900">Marta Rodrigues Pereira</p>
                  <p className="text-xs text-amber-700">(11) 99888-7766</p>
                  <p className="text-xs text-amber-700">marta.pereira@email.com</p>
                </div>
              </div>

            </div>
          </div>

        </div>
      </div>
    </div>
  );
}