import React, { useState, useEffect } from 'react';
import { Layout } from '../components/Layout';
import { MaintenanceTicket } from '../types/maintenance';
import { useAuth } from '../context/AuthContext';
import { ticketService } from '../services/ticket.service';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';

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

  const handleStatusChange = async (id: string, status: string) => {
    try {
      await ticketService.updateStatus(id, status);
      setTickets(tickets.map(t => t.id === id ? { ...t, status } : t));
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <Layout>
      <div className="p-6">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-bold">Chamados de Clientes</h1>
        </div>
        <div className="bg-white rounded-lg shadow border">
          {tickets.length === 0 ? (
            <div className="p-8 text-center text-gray-500">Nenhum chamado aberto.</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Imóvel / Deal</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead>Prioridade</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tickets.map(t => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">{t.property_title || t.property_id}</TableCell>
                    <TableCell>{t.description}</TableCell>
                    <TableCell>
                      <Badge variant={t.priority === 'high' ? 'destructive' : 'secondary'}>
                        {t.priority}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{t.status}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => handleStatusChange(t.id, 'in_progress')}>
                          Em Andamento
                        </Button>
                        <Button size="sm" variant="default" onClick={() => handleStatusChange(t.id, 'resolved')}>
                          Resolver
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </div>
    </Layout>
  );
};

export default Chamados;
