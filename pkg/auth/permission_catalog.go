package auth

type PermissionDef struct {
	ID           string
	Label        string
	Module       string
	DefaultRoles map[string]bool
}

var PermissionCatalog = []PermissionDef{
	{ID: "module:crm", Label: "Módulo CRM & Relacionamento", Module: "Menus", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "marketing": true, "auditor": true}},
	{ID: "module:portfolio", Label: "Módulo Portfólio & Negócios", Module: "Menus", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "financeiro": true, "marketing": true, "auditor": true}},
	{ID: "module:rentals", Label: "Módulo Gestão de Locação", Module: "Menus", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "financeiro": true, "auditor": true}},
	{ID: "module:finance", Label: "Módulo Financeiro", Module: "Menus", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true, "financeiro": true, "auditor": true}},
	{ID: "module:intelligence", Label: "Módulo Inteligência & Expansão", Module: "Menus", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true, "financeiro": true, "marketing": true, "auditor": true}},
	{ID: "module:admin", Label: "Módulo Administração", Module: "Menus", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true, "auditor": true}},

	{ID: "leads:read", Label: "Visualizar Leads", Module: "Leads", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "marketing": true}},
	{ID: "leads:write", Label: "Editar Leads", Module: "Leads", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true}},
	{ID: "leads:delete", Label: "Excluir Leads", Module: "Leads", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},
	{ID: "leads:reassign", Label: "Reatribuir Leads", Module: "Leads", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},
	{ID: "leads:import_export", Label: "Importar/Exportar Leads", Module: "Leads", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},
	{ID: "leads:configure_roulette", Label: "Configurar Roleta", Module: "Leads", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},
	{ID: "leads:view_roulette", Label: "Visualizar Roleta (somente leitura)", Module: "Leads", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "auditor": true}},

	{ID: "brokers:read", Label: "Visualizar Corretores", Module: "Corretores", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},
	{ID: "brokers:write", Label: "Editar Corretores", Module: "Corretores", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},
	{ID: "brokers:delete", Label: "Excluir Corretores", Module: "Corretores", DefaultRoles: map[string]bool{"admin": true}},

	{ID: "properties:read", Label: "Visualizar Imóveis", Module: "Imóveis", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "marketing": true}},
	{ID: "properties:write", Label: "Editar Imóveis", Module: "Imóveis", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true}},
	{ID: "properties:delete", Label: "Excluir Imóveis", Module: "Imóveis", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},
	{ID: "properties:publish", Label: "Publicar Imóveis", Module: "Imóveis", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "marketing": true}},
	// `properties:capture` is the dedicated permission for the captação flow
	// (registering a new property in the portfolio with owner-lead + capturing
	// brokers). Kept distinct from `properties:write` so a tenant can grant
	// generic editing without granting the right to onboard new portfolio
	// entries — common when ops/marketing edit listings but only senior
	// brokers/managers should captar.
	{ID: "properties:capture", Label: "Captar Imóveis", Module: "Imóveis", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true}},

	{ID: "deals:read", Label: "Visualizar Esteira", Module: "Esteira", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true}},
	{ID: "deals:write", Label: "Editar Esteira", Module: "Esteira", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true}},
	{ID: "deals:delete", Label: "Excluir Esteira", Module: "Esteira", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},
	{ID: "deals:approve", Label: "Aprovar Etapas", Module: "Esteira", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},

	{ID: "contracts:read", Label: "Visualizar Contratos", Module: "Contratos", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true, "financeiro": true}},
	{ID: "contracts:write", Label: "Editar Contratos", Module: "Contratos", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},
	{ID: "contracts:delete", Label: "Excluir Contratos", Module: "Contratos", DefaultRoles: map[string]bool{"admin": true, "operacoes": true}},
	{ID: "contracts:sign", Label: "Assinar Contratos", Module: "Contratos", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},

	{ID: "templates:read", Label: "Visualizar Modelos", Module: "Modelos", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},
	{ID: "templates:write", Label: "Editar Modelos", Module: "Modelos", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},
	{ID: "templates:delete", Label: "Excluir Modelos", Module: "Modelos", DefaultRoles: map[string]bool{"admin": true}},

	{ID: "documents:read", Label: "Visualizar Documentos", Module: "Documentos", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "financeiro": true}},
	{ID: "documents:write", Label: "Editar Documentos", Module: "Documentos", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},
	{ID: "documents:delete", Label: "Excluir Documentos", Module: "Documentos", DefaultRoles: map[string]bool{"admin": true, "operacoes": true}},
	{ID: "documents:validate", Label: "Validar Documentos", Module: "Documentos", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},

	{ID: "finance:read", Label: "Visualizar Financeiro", Module: "Financeiro", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "financeiro": true, "auditor": true}},
	{ID: "finance:write", Label: "Editar Financeiro", Module: "Financeiro", DefaultRoles: map[string]bool{"admin": true, "financeiro": true}},
	{ID: "finance:export", Label: "Exportar Financeiro", Module: "Financeiro", DefaultRoles: map[string]bool{"admin": true, "financeiro": true, "auditor": true}},
	{ID: "finance:approve_transfer", Label: "Aprovar Transferências", Module: "Financeiro", DefaultRoles: map[string]bool{"admin": true, "financeiro": true}},

	{ID: "charges:read", Label: "Visualizar Cobranças", Module: "Cobranças", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "financeiro": true, "operacoes": true}},
	{ID: "charges:write", Label: "Editar Cobranças", Module: "Cobranças", DefaultRoles: map[string]bool{"admin": true, "financeiro": true}},

	{ID: "fiscal:read", Label: "Visualizar Fiscal", Module: "Fiscal", DefaultRoles: map[string]bool{"admin": true, "financeiro": true, "auditor": true}},
	{ID: "fiscal:generate", Label: "Gerar Notas/DIMOB", Module: "Fiscal", DefaultRoles: map[string]bool{"admin": true, "financeiro": true}},

	{ID: "rentals:read", Label: "Visualizar Locação", Module: "Locação", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},
	{ID: "rentals:write", Label: "Editar Locação", Module: "Locação", DefaultRoles: map[string]bool{"admin": true, "operacoes": true}},
	{ID: "rentals:inspect", Label: "Vistorias", Module: "Locação", DefaultRoles: map[string]bool{"admin": true, "operacoes": true, "corretor": true}},

	{ID: "tickets:read", Label: "Ver Chamados", Module: "Chamados", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "auditor": true}},
	{ID: "tickets:write", Label: "Editar Chamados", Module: "Chamados", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},

	{ID: "customers:read", Label: "Ver Clientes", Module: "Clientes", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true, "operacoes": true, "financeiro": true, "auditor": true}},

	{ID: "reports:read", Label: "Visualizar Relatórios", Module: "Relatórios", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "financeiro": true, "operacoes": true, "marketing": true, "auditor": true}},
	{ID: "reports:export", Label: "Exportar Relatórios", Module: "Relatórios", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "financeiro": true, "auditor": true}},

	// Company
	{ID: "company:read_members", Label: "Ver Membros", Module: "Empresa & Equipe", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true}},
	{ID: "company:manage_members", Label: "Gerenciar Empresa & Equipe", Module: "Empresa & Equipe", DefaultRoles: map[string]bool{"admin": true}},

	// Partnerships & Franchises — dedicated keys for the partnership lifecycle
	// (create/accept/reject + financial/sharing/permission config) and for
	// reading the agreements list. Distinct from company:manage_members so a
	// tenant can let ops/brokers see partnerships without granting blanket
	// company administration.
	{ID: "partnerships:read", Label: "Ver Parcerias e Franquias", Module: "Parceiros & Franquias", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true, "corretor": true, "auditor": true}},
	{ID: "partnerships:write", Label: "Gerenciar Parcerias e Franquias", Module: "Parceiros & Franquias", DefaultRoles: map[string]bool{"admin": true, "gestor": true}},

	// Shared Content — partner-shared portfolio/leads. `read` gates seeing
	// the aggregated shared properties/leads; `operate` gates acting on them
	// (starting a co-brokering deal with a partner's property/lead).
	{ID: "shared_content:read", Label: "Ver Conteúdo Compartilhado", Module: "Conteúdo Compartilhado", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "operacoes": true, "corretor": true}},
	{ID: "shared_content:operate", Label: "Operar Conteúdo Compartilhado", Module: "Conteúdo Compartilhado", DefaultRoles: map[string]bool{"admin": true, "gestor": true, "corretor": true}},

	{ID: "settings:manage_appearance", Label: "Aparência", Module: "Configurações", DefaultRoles: map[string]bool{"admin": true, "marketing": true}},
	{ID: "settings:manage_permissions", Label: "Permissões", Module: "Configurações", DefaultRoles: map[string]bool{"admin": true}},
	{ID: "settings:manage_general", Label: "Geral", Module: "Configurações", DefaultRoles: map[string]bool{"admin": true}},
	{ID: "settings:manage_notifications", Label: "Notificações", Module: "Configurações", DefaultRoles: map[string]bool{"admin": true}},
	{ID: "settings:manage_integrations", Label: "Integrações", Module: "Configurações", DefaultRoles: map[string]bool{"admin": true}},

	{ID: "system:view_audit_trail", Label: "Auditoria", Module: "Sistema", DefaultRoles: map[string]bool{"admin": true, "auditor": true, "operacoes": true}},
}
