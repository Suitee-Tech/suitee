import React from 'react';

export const ClientContextDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  clientId: string;
}> = ({ open, onClose, clientId }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div className="w-96 bg-white h-full shadow-lg relative flex flex-col">
        <div className="p-4 border-b flex justify-between items-center">
          <h2 className="text-lg font-bold">Perfil 360° do Cliente</h2>
          <button onClick={onClose} className="text-gray-500">X</button>
        </div>
        <div className="p-4 overflow-y-auto">
          <p>Dados do cliente ID: {clientId}</p>
          {/* Tabs for Personal, Leads, Deals, Finance, Visits, Tickets, Docs, Messages, Timeline */}
        </div>
      </div>
    </div>
  );
};
