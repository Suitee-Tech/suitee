import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Calendar, DollarSign } from 'lucide-react';
import { ExpandableSidePanel } from '../ExpandableSidePanel';
import { Button } from '../../ui/button';
import { MoneyInput } from '../../ui/money-input';
import { collectionService, type Collection } from '../../services/collection.service';
import { serverMessage } from '../../lib/serverMessage';
import { DelinquencyPanelHeader } from './DelinquencyPanelHeader';
import { PanelNotice } from './PanelNotice';
import {
  BODY_CLASS,
  FIELD_CLASS,
  FOOTER_CLASS,
  LABEL_CLASS,
  TEXTAREA_CLASS,
  canTransitionTo,
  dateInputToISO,
  mergeNotes,
  negotiationFields,
  todayISO,
} from './delinquencyUi';
import { formatCurrencyBRL } from '../../utils/format';

/**
 * Negociação de dívida via `PUT /collections/:id` com `status: NEGOTIATED`,
 * `negotiated_amount` e `negotiated_date` (o campo de data era omitido no
 * fluxo antigo). As observações do usuário são anexadas às que já existiam —
 * nunca sobrescritas por texto fixo da tela.
 */
export function NegotiationPanel({
  open,
  collection,
  onClose,
  onSaved,
}: {
  open: boolean;
  collection: Collection | null;
  onClose: () => void;
  onSaved: (collection: Collection) => void;
}) {
  const [amount, setAmount] = useState<number | undefined>(undefined);
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAmount(undefined);
    setDate(todayISO());
    setNotes('');
  }, [collection?.id, open]);

  const allowed = collection ? canTransitionTo(collection.status, 'NEGOTIATED') : false;

  const submit = async () => {
    if (!collection) return;
    if (!amount || amount <= 0) {
      toast.error('Informe o valor negociado.');
      return;
    }
    setSaving(true);
    try {
      const updated = await collectionService.update(collection.id, {
        status: 'NEGOTIATED',
        negotiated_amount: amount,
        negotiated_date: dateInputToISO(date),
        notes: mergeNotes(collection.notes, notes),
        ...negotiationFields(collection),
      });
      onSaved(updated);
      toast.success('Negociação registrada com sucesso!');
      onClose();
    } catch (err) {
      toast.error(serverMessage(err, 'Erro ao registrar a negociação.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ExpandableSidePanel
      open={open}
      onClose={onClose}
      ariaLabel="Negociação de Dívida"
      defaultSize="lg"
      renderHeader={({ expandButton, closeButton }) => (
        <DelinquencyPanelHeader
          title="Negociação de Dívida"
          icon={<DollarSign className="w-5 h-5" />}
          contractId={collection?.contract_id}
          debtorName={collection?.debtor_name}
          expandButton={expandButton}
          closeButton={closeButton}
        />
      )}
    >
      <div className={BODY_CLASS}>
        {!allowed && (
          <PanelNotice tone="critical">
            Este caso está <strong>{collection?.status}</strong> e não aceita transição para NEGOTIATED. Somente casos
            Em Cobrança (ou já negociados) podem ser negociados.
          </PanelNotice>
        )}

        <div className="bg-muted border border-border p-5 rounded-xl space-y-3">
          <div className="flex justify-between items-center text-sm">
            <span className="text-muted-foreground">Valor em atraso (servidor):</span>
            <span className="font-bold text-foreground">{formatCurrencyBRL(collection?.total_debt)}</span>
          </div>
          <div className="h-px bg-border w-full my-2" />
          <div className="flex justify-between items-center">
            <span className="font-bold text-foreground">Valor Negociado:</span>
            <span className="text-xl font-bold text-primary-600">
              {amount ? formatCurrencyBRL(amount) : 'R$ 0,00'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={LABEL_CLASS} htmlFor="negotiated-value">
              Valor Negociado *
            </label>
            <MoneyInput
              id="negotiated-value"
              value={amount}
              onChange={setAmount}
              placeholder="0,00"
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="negotiated-date">
              Data da Negociação *
            </label>
            <div className="relative">
              <input
                id="negotiated-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className={FIELD_CLASS}
              />
              <Calendar className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>

        <div>
          <label className={LABEL_CLASS} htmlFor="negotiation-notes">
            Observações
          </label>
          <textarea
            id="negotiation-notes"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Informações adicionais sobre a negociação..."
            className={TEXTAREA_CLASS}
          />
          {collection?.notes && (
            <p className="text-xs text-muted-foreground mt-2">
              O caso já tem observações registradas; o texto novo é anexado a elas.
            </p>
          )}
        </div>
      </div>

      <div className={FOOTER_CLASS}>
        <Button variant="outline" onClick={onClose} className="flex-1">
          Cancelar
        </Button>
        <Button
          onClick={submit}
          loading={saving}
          loadingText="Registrando..."
          disabled={!allowed}
          className="flex-2"
        >
          Propor Negociação
        </Button>
      </div>
    </ExpandableSidePanel>
  );
}
