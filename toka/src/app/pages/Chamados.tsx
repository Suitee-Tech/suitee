import React, { useState, useEffect } from 'react';
import { Layout } from '../components/Layout';
import { MaintenanceTicket } from '../types/maintenance';
import { useAuth } from '../context/AuthContext';
import { ticketService } from '../services/ticket.service';

const Chamados: React.FC = () => {
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const { tenant } = useAuth();

  useEffect(() => {
    const fetchTickets = async () => {
      try {
        if (tenant) {
          const res = await ticketService.list(tenant.id);
          setTickets(res.data);
        }
      } catch (err) {
        console.error(err);
      }
    };
    fetchTickets();
  }, [tenant]);

  return (
    <Layout>
      <div className="p-6">
        <h1 className="text-2xl font-bold mb-4">Chamados (Tickets)</h1>
        <div className="bg-white rounded shadow">
          {tickets.length === 0 ? (
            <div className="p-4 text-gray-500">Nenhum chamado aberto.</div>
          ) : (
            <ul>
              {tickets.map(t => (
                <li key={t.id} className="border-b p-4">
                  <div className="font-bold">{t.property_title || t.property_id}</div>
                  <div>{t.description}</div>
                  <div className="text-sm text-gray-500">Status: {t.status} | Categoria: {t.category}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Layout>
  );
};

export default Chamados;
