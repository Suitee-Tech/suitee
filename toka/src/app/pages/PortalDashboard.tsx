import React, { useEffect, useState } from "react";
import { Link } from "react-router";
import { usePortalAuth } from "../context/PortalAuthContext";
import { portalService } from "../services/portal.service";
import { LogOut, FileText, ChevronRight, Briefcase } from "lucide-react";
import suiteeLogo from "../../assets/logo.png";
import { Toaster, toast } from "sonner";

export function PortalDashboard() {
  const { user, logout } = usePortalAuth();
  const [deals, setDeals] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchDeals = async () => {
      try {
        const response = await portalService.getDeals();
        // Assume response.data or response is the array
        setDeals(Array.isArray(response.data) ? response.data : Array.isArray(response) ? response : []);
      } catch (error) {
        console.error("Failed to fetch deals:", error);
        toast.error("Não foi possível carregar seus negócios.");
      } finally {
        setIsLoading(false);
      }
    };

    fetchDeals();
  }, []);

  return (
    <div className="min-h-screen bg-muted font-sans flex flex-col">
      <Toaster position="top-center" richColors />
      
      <header className="bg-card border-b border-border sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center">
              <img src={suiteeLogo} alt="suitee Logo" className="w-6 h-6 object-contain" />
            </div>
            <div className="hidden sm:block">
              <p className="text-sm font-bold text-foreground">Olá, {user?.name || "Cliente"}</p>
              <p className="text-xs text-muted-foreground">Seu painel</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={logout}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
            >
              <LogOut className="w-4 h-4" /> Sair
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Meus Negócios</h1>
          <p className="text-sm text-muted-foreground mt-1">Acompanhe o andamento das suas locações e compras</p>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
          </div>
        ) : deals.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {deals.map((deal) => (
              <Link
                key={deal.id}
                to={`/portal/deals/${deal.id}`}
                className="bg-card border border-border rounded-xl p-5 hover:shadow-md transition-shadow group flex flex-col"
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="p-2 bg-primary-50 rounded-lg text-primary-600">
                    <Briefcase className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-bold px-2.5 py-1 bg-muted rounded-full text-muted-foreground">
                    {deal.status || "Ativo"}
                  </span>
                </div>
                
                <h3 className="font-bold text-foreground mb-1 group-hover:text-primary-600 transition-colors">
                  {deal.property_title || "Imóvel"}
                </h3>
                <p className="text-xs text-muted-foreground mb-4 flex-1">
                  Ref: {deal.property_id?.substring(0, 8) || deal.id.substring(0, 8)}
                </p>
                
                <div className="pt-4 border-t border-border flex items-center justify-between mt-auto">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                    <FileText className="w-4 h-4 text-muted-foreground" />
                    Detalhes
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-primary-600 group-hover:translate-x-0.5 transition-all" />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="bg-card border border-border rounded-xl p-12 text-center">
            <Briefcase className="w-12 h-12 text-muted-foreground mx-auto mb-4 opacity-50" />
            <h3 className="text-lg font-bold text-foreground mb-2">Nenhum negócio encontrado</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Você ainda não possui negócios vinculados a esta conta ou eles ainda estão em fase inicial.
            </p>
          </div>
        )}
      </main>
      
      <footer className="text-center py-6 text-xs text-muted-foreground border-t border-border bg-card mt-auto">
        Portal Seguro · suitee · Seus dados estão protegidos
      </footer>
    </div>
  );
}
