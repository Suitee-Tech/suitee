import re

def update_file(filepath, replacements):
    with open(filepath, 'r') as f:
        content = f.read()
    
    for old, new in replacements.items():
        content = content.replace(old, new)
        
    with open(filepath, 'w') as f:
        f.write(content)

crm_replacements = {
    # Leads
    '"https://i.pravatar.cc/150?u=roberto.mendes@email.com"': '"https://randomuser.me/api/portraits/men/1.jpg"',
    '"https://i.pravatar.cc/150?u=fernanda.almeida@email.com"': '"https://randomuser.me/api/portraits/women/2.jpg"',
    '"https://i.pravatar.cc/150?u=marcos.ferreira@email.com"': '"https://randomuser.me/api/portraits/men/3.jpg"',
    '"https://i.pravatar.cc/150?u=juliana.pereira@email.com"': '"https://randomuser.me/api/portraits/women/4.jpg"',
    '"https://i.pravatar.cc/150?u=lucas.ribeiro@email.com"': '"https://randomuser.me/api/portraits/men/5.jpg"',
    '"https://i.pravatar.cc/150?u=camila.rodrigues@email.com"': '"https://randomuser.me/api/portraits/women/6.jpg"',
    '"https://i.pravatar.cc/150?u=andre.martins@email.com"': '"https://randomuser.me/api/portraits/men/7.jpg"',
    '"https://i.pravatar.cc/150?u=patricia.lima@email.com"': '"https://randomuser.me/api/portraits/women/8.jpg"',
    '"https://i.pravatar.cc/150?u=ricardo.souza@email.com"': '"https://randomuser.me/api/portraits/men/9.jpg"',
    '"https://i.pravatar.cc/150?u=tatiana.gomes@email.com"': '"https://randomuser.me/api/portraits/women/10.jpg"',
    '"https://i.pravatar.cc/150?u=felipe.cardoso@email.com"': '"https://randomuser.me/api/portraits/men/11.jpg"',
    '"https://i.pravatar.cc/150?u=beatriz.nascimento@email.com"': '"https://randomuser.me/api/portraits/women/12.jpg"',
    '"https://i.pravatar.cc/150?u=gustavo.teixeira@email.com"': '"https://randomuser.me/api/portraits/men/13.jpg"',
    '"https://i.pravatar.cc/150?u=isabela.moreira@email.com"': '"https://randomuser.me/api/portraits/women/14.jpg"',
    '"https://i.pravatar.cc/150?u=thiago.barbosa@email.com"': '"https://randomuser.me/api/portraits/men/15.jpg"',

    # Brokers in crm.go
    '"https://i.pravatar.cc/150?u=ana@mock.toca.dev"': '"https://randomuser.me/api/portraits/women/44.jpg"',
    '"https://i.pravatar.cc/150?u=pedro@mock.toca.dev"': '"https://randomuser.me/api/portraits/men/45.jpg"',
    '"https://i.pravatar.cc/150?u=mariana@mock.toca.dev"': '"https://randomuser.me/api/portraits/women/46.jpg"',

    # Journey updates
    '"source": "WEBSITE", "status": "QUALIFIED"': '"source": "WEBSITE", "status": "NEGOTIATION"', # Lead05
    '"source": "CAMPAIGN", "status": "NEGOTIATION"': '"source": "CAMPAIGN", "status": "PROPOSAL"', # Lead15
    '"source": "SOCIAL", "status": "CONTACTED"': '"source": "SOCIAL", "status": "CONVERTED"', # Lead13
    '"source": "WEBSITE", "status": "NEW"': '"source": "WEBSITE", "status": "CONVERTED"', # Lead12
    '"source": "ZAP_IMOVEIS", "status": "PROPOSAL"': '"source": "ZAP_IMOVEIS", "status": "CONVERTED"', # Lead14
}

auth_replacements = {
    '"https://i.pravatar.cc/150?u=admin@mock.toca.dev"': '"https://randomuser.me/api/portraits/men/50.jpg"',
    '"https://i.pravatar.cc/150?u=ana@mock.toca.dev"': '"https://randomuser.me/api/portraits/women/44.jpg"',
    '"https://i.pravatar.cc/150?u=pedro@mock.toca.dev"': '"https://randomuser.me/api/portraits/men/45.jpg"',
    '"https://i.pravatar.cc/150?u=mariana@mock.toca.dev"': '"https://randomuser.me/api/portraits/women/46.jpg"',
}

comm_replacements = {
    '"https://i.pravatar.cc/150?u=admin@mock.toca.dev"': '"https://randomuser.me/api/portraits/men/50.jpg"',
    '"https://i.pravatar.cc/150?u=ana@mock.toca.dev"': '"https://randomuser.me/api/portraits/women/44.jpg"',
    '"https://i.pravatar.cc/150?u=pedro@mock.toca.dev"': '"https://randomuser.me/api/portraits/men/45.jpg"',
    '"https://i.pravatar.cc/150?u=mariana@mock.toca.dev"': '"https://randomuser.me/api/portraits/women/46.jpg"',
}

update_file('scripts/seed-mock-data/crm.go', crm_replacements)
update_file('scripts/seed-mock-data/auth.go', auth_replacements)
update_file('scripts/seed-mock-data/comm.go', comm_replacements)

print("Done updating.")
