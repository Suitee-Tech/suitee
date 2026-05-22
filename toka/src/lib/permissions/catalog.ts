export const FUNCTIONAL_ROLES = [
  'admin',
  'gestor',
  'corretor',
  'operacoes',
  'financeiro',
  'marketing',
  'auditor',
  'parceiro',
  'cliente',
] as const;

export type FunctionalRole = typeof FUNCTIONAL_ROLES[number];

export const ROLE_LABELS: Record<FunctionalRole, string> = {
  admin: 'Administrador',
  gestor: 'Gestor Comercial',
  corretor: 'Corretor',
  operacoes: 'Operações & Compliance',
  financeiro: 'Financeiro',
  marketing: 'Marketing',
  auditor: 'Auditor / Leitor',
  parceiro: 'Parceiro / Stakeholder',
  cliente: 'Cliente Final',
};

export interface PermissionDef {
  id: string;
  label: string;
  module: string;
  defaultRoles: Record<FunctionalRole, boolean>;
}

export const PERMISSION_CATALOG: PermissionDef[] = [
  // Navigation Modules (Menus)
  { id: 'module:crm', label: 'Módulo CRM & Relacionamento', module: 'Menus', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: true, auditor: true, parceiro: false, cliente: false } },
  { id: 'module:portfolio', label: 'Módulo Portfólio & Negócios', module: 'Menus', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: true, auditor: true, parceiro: true, cliente: true } },
  { id: 'module:rentals', label: 'Módulo Gestão de Locação', module: 'Menus', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: true } },
  { id: 'module:finance', label: 'Módulo Financeiro', module: 'Menus', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'module:intelligence', label: 'Módulo Inteligência & Expansão', module: 'Menus', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: true, auditor: true, parceiro: true, cliente: false } },
  { id: 'module:admin', label: 'Módulo Administração', module: 'Menus', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: true, parceiro: false, cliente: false } },

  // Leads
  { id: 'leads:read', label: 'Ver Leads', module: 'Leads', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: true, auditor: true, parceiro: false, cliente: false } },
  { id: 'leads:write', label: 'Editar Leads', module: 'Leads', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: true, auditor: false, parceiro: false, cliente: false } },
  { id: 'leads:delete', label: 'Excluir Leads', module: 'Leads', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'leads:reassign', label: 'Reatribuir Leads', module: 'Leads', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'leads:import_export', label: 'Importar/Exportar Leads', module: 'Leads', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: true, auditor: false, parceiro: false, cliente: false } },
  { id: 'leads:configure_roulette', label: 'Configurar Roleta', module: 'Leads', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'leads:view_roulette', label: 'Visualizar Roleta (somente leitura)', module: 'Leads', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'leads:receive_roulette', label: 'Participar da Roleta', module: 'Leads', defaultRoles: { admin: false, gestor: false, corretor: true, operacoes: false, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Brokers
  { id: 'brokers:read', label: 'Ver Corretores', module: 'Corretores', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: true, auditor: true, parceiro: false, cliente: false } },
  { id: 'brokers:write', label: 'Editar Corretores', module: 'Corretores', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'brokers:delete', label: 'Excluir Corretores', module: 'Corretores', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Properties
  { id: 'properties:read', label: 'Ver Imóveis', module: 'Imóveis', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: true, auditor: true, parceiro: true, cliente: true } },
  { id: 'properties:write', label: 'Editar Imóveis', module: 'Imóveis', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: true, auditor: false, parceiro: true, cliente: false } },
  { id: 'properties:delete', label: 'Excluir Imóveis', module: 'Imóveis', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'properties:publish', label: 'Publicar Imóveis', module: 'Imóveis', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: true, auditor: false, parceiro: true, cliente: false } },

  // Deals
  { id: 'deals:read', label: 'Ver Negócios', module: 'Esteira', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'deals:write', label: 'Editar Negócios', module: 'Esteira', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'deals:delete', label: 'Excluir Negócios', module: 'Esteira', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'deals:approve', label: 'Aprovar Negócios', module: 'Esteira', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Contracts
  { id: 'contracts:read', label: 'Ver Contratos', module: 'Contratos', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: true } },
  { id: 'contracts:write', label: 'Editar Contratos', module: 'Contratos', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'contracts:delete', label: 'Excluir Contratos', module: 'Contratos', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'contracts:sign', label: 'Assinar Contratos', module: 'Contratos', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: false, parceiro: true, cliente: true } },

  // Templates
  { id: 'templates:read', label: 'Ver Modelos', module: 'Modelos', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'templates:write', label: 'Editar Modelos', module: 'Modelos', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'templates:delete', label: 'Excluir Modelos', module: 'Modelos', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Documents
  { id: 'documents:read', label: 'Ver Documentos', module: 'Documentos', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: true } },
  { id: 'documents:write', label: 'Editar Documentos', module: 'Documentos', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: true } },
  { id: 'documents:delete', label: 'Excluir Documentos', module: 'Documentos', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'documents:validate', label: 'Validar Documentos', module: 'Documentos', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Financeiro
  { id: 'finance:read', label: 'Ver Financeiro', module: 'Financeiro', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'finance:write', label: 'Editar Financeiro', module: 'Financeiro', defaultRoles: { admin: true, gestor: false, corretor: false, operacoes: false, financeiro: true, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'finance:export', label: 'Exportar Financeiro', module: 'Financeiro', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'finance:approve_transfer', label: 'Aprovar Repasses', module: 'Financeiro', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: false, financeiro: true, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Charges
  { id: 'charges:read', label: 'Ver Cobranças', module: 'Cobranças', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'charges:write', label: 'Editar Cobranças', module: 'Cobranças', defaultRoles: { admin: true, gestor: false, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Fiscal
  { id: 'fiscal:read', label: 'Ver Fiscal', module: 'Fiscal', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'fiscal:generate', label: 'Gerar Fiscal', module: 'Fiscal', defaultRoles: { admin: true, gestor: false, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Rentals
  { id: 'rentals:read', label: 'Ver Locações', module: 'Locação', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: true } },
  { id: 'rentals:write', label: 'Editar Locações', module: 'Locação', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'rentals:inspect', label: 'Vistorias', module: 'Locação', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Tickets
  { id: 'tickets:read', label: 'Ver Chamados', module: 'Chamados', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: false, auditor: true, parceiro: false, cliente: true } },
  { id: 'tickets:write', label: 'Editar Chamados', module: 'Chamados', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Customers
  { id: 'customers:read', label: 'Ver Clientes', module: 'Clientes', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: false } },

  // Reports
  { id: 'reports:read', label: 'Ver Relatórios', module: 'Relatórios', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: true, auditor: true, parceiro: false, cliente: false } },
  { id: 'reports:export', label: 'Exportar Relatórios', module: 'Relatórios', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: true, auditor: true, parceiro: false, cliente: false } },

  // Company
  { id: 'company:read_members', label: 'Ver Membros', module: 'Empresa & Equipe', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: true, marketing: true, auditor: true, parceiro: false, cliente: false } },
  { id: 'company:manage_members', label: 'Gerenciar Empresa & Equipe', module: 'Empresa & Equipe', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Partnerships & Franchises
  { id: 'partnerships:read', label: 'Ver Parcerias e Franquias', module: 'Parceiros & Franquias', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: false, auditor: true, parceiro: false, cliente: false } },
  { id: 'partnerships:write', label: 'Gerenciar Parcerias e Franquias', module: 'Parceiros & Franquias', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: false, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Shared Content
  { id: 'shared_content:read', label: 'Ver Conteúdo Compartilhado', module: 'Conteúdo Compartilhado', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'shared_content:operate', label: 'Operar Conteúdo Compartilhado', module: 'Conteúdo Compartilhado', defaultRoles: { admin: true, gestor: true, corretor: true, operacoes: false, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },

  // Settings
  { id: 'settings:manage_appearance', label: 'Aparência', module: 'Configurações', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: true, auditor: false, parceiro: false, cliente: false } },
  { id: 'settings:manage_permissions', label: 'Permissões', module: 'Configurações', defaultRoles: { admin: true, gestor: false, corretor: false, operacoes: false, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'settings:manage_general', label: 'Geral', module: 'Configurações', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'settings:manage_notifications', label: 'Notificações', module: 'Configurações', defaultRoles: { admin: true, gestor: false, corretor: false, operacoes: false, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'settings:manage_integrations', label: 'Integrações', module: 'Configurações', defaultRoles: { admin: true, gestor: false, corretor: false, operacoes: true, financeiro: false, marketing: true, auditor: false, parceiro: false, cliente: false } },

  // Audit
  { id: 'system:view_audit_trail', label: 'Trilha de Auditoria', module: 'Sistema', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: true, financeiro: true, marketing: false, auditor: true, parceiro: false, cliente: false } },

  // Groups
  { id: 'company:manage_groups', label: 'Gerenciar grupos da empresa', module: 'Sistema', defaultRoles: { admin: true, gestor: false, corretor: false, operacoes: false, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
  { id: 'company:manage_group_members', label: 'Adicionar/remover membros de grupos', module: 'Sistema', defaultRoles: { admin: true, gestor: true, corretor: false, operacoes: false, financeiro: false, marketing: false, auditor: false, parceiro: false, cliente: false } },
];

export const DEFAULT_MATRIX = PERMISSION_CATALOG.reduce((acc, p) => {
  acc[p.id] = { ...p.defaultRoles };
  return acc;
}, {} as Record<string, Record<FunctionalRole, boolean>>);

export const PERMISSION_LABELS_PT = PERMISSION_CATALOG.reduce((acc, p) => {
  acc[p.id] = p.label;
  return acc;
}, {} as Record<string, string>);
