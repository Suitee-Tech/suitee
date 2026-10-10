import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ChevronDown, Gavel } from 'lucide-react';
import { ExpandableSidePanel } from '../ExpandableSidePanel';
import { Button } from '../../ui/button';
import { MoneyInput } from '../../ui/money-input';
import {
  collectionService,
  type Collection,
  type JudicialStatus,
} from '../../services/collection.service';
import { serverMessage } from '../../lib/serverMessage';
import { DelinquencyPanelHeader } from './DelinquencyPanelHeader';
import { PanelNotice } from './PanelNotice';
import {
  BODY_CLASS,
  FIELD_CLASS,
  FOOTER_CLASS,
  JUDICIAL_STATUS_LABEL,
  LABEL_CLASS,
  TEXTAREA_CLASS,
  canTransitionTo,
  dateInputToISO,
  formatDate,
  isValidCNJ,
} from './delinquencyUi';
import { formatCurrencyBRL } from '../../utils/format';

const JUDICIAL_STATUSES: JudicialStatus[] = [
  'EM_TRAMITE',
  'ACORDO',
  'SENTENCA_PROCEDENTE',
  'SENTENCA_IMPROCEDENTE',
  'ARQUIVADO',
];

/**
 * Processo judicial por `POST /collections/:id/judicial` (o fluxo antigo
 * mandava `status: 'LEGAL_ACTION'` num `PUT /collections/:id` — valor que não
 * existe no domínio e por isso voltava 409 apresentado como sucesso).
 * `case_number` (CNJ) e `court` são obrigatórios no contrato.
 */
export function JudicialPanel({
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
  const judicial = collection?.judicial;
  const [caseNumber, setCaseNumber] = useState('');
  const [court, setCourt] = useState('');
  const [lawyerName, setLawyerName] = useState('');
  const [lawyerOab, setLawyerOab] = useState('');
  const [lawyerEmail, setLawyerEmail] = useState('');
  const [lawyerPhone, setLawyerPhone] = useState('');
  const [claimValue, setClaimValue] = useState<number | undefined>(undefined);
  const [status, setStatus] = useState<JudicialStatus>('EM_TRAMITE');
  const [nextHearing, setNextHearing] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    setCaseNumber(judicial?.case_number ?? '');
    setCourt(judicial?.court ?? '');
    setLawyerName(judicial?.lawyer?.name ?? '');
    setLawyerOab(judicial?.lawyer?.oab ?? '');
    setLawyerEmail(judicial?.lawyer?.email ?? '');
    setLawyerPhone(judicial?.lawyer?.phone ?? '');
    setClaimValue(judicial?.claim_value ?? collection?.total_debt ?? undefined);
    setStatus(judicial?.status ?? 'EM_TRAMITE');
    setNextHearing(judicial?.next_hearing ? judicial.next_hearing.slice(0, 10) : '');
    setNotes('');
    setTouched(false);
  }, [collection?.id, open, judicial, collection?.total_debt]);

  const transitionAllowed = collection ? canTransitionTo(collection.status, 'JUDICIAL') : false;
  const cnjValid = isValidCNJ(caseNumber);
  const canSubmit = Boolean(collection) && transitionAllowed && cnjValid && court.trim().length > 0;

  const submit = async () => {
    setTouched(true);
    if (!collection) return;
    if (!cnjValid || !court.trim()) return;
    setSaving(true);
    try {
      const updated = await collectionService.setJudicial(collection.id, {
        case_number: caseNumber.trim(),
        court: court.trim(),
        lawyer_name: lawyerName.trim() || undefined,
        lawyer_oab: lawyerOab.trim() || undefined,
        lawyer_email: lawyerEmail.trim() || undefined,
        lawyer_phone: lawyerPhone.trim() || undefined,
        claim_value: claimValue,
        status,
        next_hearing: dateInputToISO(nextHearing),
        notes: notes.trim() || undefined,
      });
      onSaved(updated);
      toast.success('Processo judicial registrado com sucesso!');
      onClose();
    } catch (err) {
      toast.error(serverMessage(err, 'Erro ao registrar o processo judicial.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ExpandableSidePanel
      open={open}
      onClose={onClose}
      ariaLabel="Processo Judicial"
      defaultSize="lg"
      renderHeader={({ expandButton, closeButton }) => (
        <DelinquencyPanelHeader
          title="Processo Judicial"
          icon={<Gavel className="w-5 h-5" />}
          contractId={collection?.contract_id}
          debtorName={collection?.debtor_name}
          expandButton={expandButton}
          closeButton={closeButton}
        />
      )}
    >
      <div className={BODY_CLASS}>
        {judicial && (
          <section className="bg-muted border border-border rounded-xl p-5 space-y-2 text-sm">
            <h3 className="text-sm font-bold text-foreground">Processo registrado</h3>
            <p className="text-muted-foreground">
              Nº <strong className="text-foreground">{judicial.case_number}</strong> · {judicial.court}
            </p>
            <p className="text-muted-foreground">
              Status: <strong className="text-foreground">{JUDICIAL_STATUS_LABEL[judicial.status] ?? judicial.status}</strong>
              {' · '}Valor da causa: <strong className="text-foreground">{formatCurrencyBRL(judicial.claim_value)}</strong>
            </p>
            <p className="text-muted-foreground">
              Advogado: <strong className="text-foreground">{judicial.lawyer?.name || '—'}</strong>
              {judicial.lawyer?.oab ? ` (OAB ${judicial.lawyer.oab})` : ''}
            </p>
            <p className="text-muted-foreground">Próxima audiência: {formatDate(judicial.next_hearing)}</p>
          </section>
        )}

        {!transitionAllowed && (
          <PanelNotice tone="critical">
            Este caso está <strong>{collection?.status}</strong> e não aceita transição para JUDICIAL.
          </PanelNotice>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className={LABEL_CLASS} htmlFor="judicial-case-number">
              Número do Processo (CNJ) *
            </label>
            <input
              id="judicial-case-number"
              value={caseNumber}
              onChange={(event) => setCaseNumber(event.target.value)}
              onBlur={() => setTouched(true)}
              placeholder="0000000-00.0000.0.00.0000"
              aria-invalid={touched && !cnjValid}
              className={FIELD_CLASS}
            />
            {touched && !cnjValid && (
              <p className="text-xs text-status-critical mt-1">
                Use o formato CNJ (0000000-00.0000.0.00.0000) ou os 20 dígitos do processo.
              </p>
            )}
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL_CLASS} htmlFor="judicial-court">
              Vara/Comarca *
            </label>
            <input
              id="judicial-court"
              value={court}
              onChange={(event) => setCourt(event.target.value)}
              onBlur={() => setTouched(true)}
              placeholder="Ex.: 1ª Vara Cível de São Paulo"
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="judicial-lawyer-name">
              Nome do Advogado
            </label>
            <input
              id="judicial-lawyer-name"
              value={lawyerName}
              onChange={(event) => setLawyerName(event.target.value)}
              placeholder="Nome completo"
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="judicial-lawyer-oab">
              OAB
            </label>
            <input
              id="judicial-lawyer-oab"
              value={lawyerOab}
              onChange={(event) => setLawyerOab(event.target.value)}
              placeholder="Ex.: 123456/SP"
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="judicial-lawyer-email">
              E-mail do Advogado
            </label>
            <input
              id="judicial-lawyer-email"
              type="email"
              value={lawyerEmail}
              onChange={(event) => setLawyerEmail(event.target.value)}
              placeholder="advogado@escritorio.com.br"
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="judicial-lawyer-phone">
              Telefone do Advogado
            </label>
            <input
              id="judicial-lawyer-phone"
              value={lawyerPhone}
              onChange={(event) => setLawyerPhone(event.target.value)}
              placeholder="(11) 99999-9999"
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="judicial-claim-value">
              Valor da Causa
            </label>
            <MoneyInput
              id="judicial-claim-value"
              value={claimValue}
              onChange={setClaimValue}
              placeholder="0,00"
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="judicial-status">
              Andamento
            </label>
            <div className="relative">
              <select
                id="judicial-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as JudicialStatus)}
                className={`${FIELD_CLASS} appearance-none`}
              >
                {JUDICIAL_STATUSES.map((option) => (
                  <option key={option} value={option}>
                    {JUDICIAL_STATUS_LABEL[option]}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
          <div>
            <label className={LABEL_CLASS} htmlFor="judicial-next-hearing">
              Data da Audiência
            </label>
            <input
              id="judicial-next-hearing"
              type="date"
              value={nextHearing}
              onChange={(event) => setNextHearing(event.target.value)}
              className={FIELD_CLASS}
            />
          </div>
          <div className="sm:col-span-2">
            <label className={LABEL_CLASS} htmlFor="judicial-notes">
              Observações
            </label>
            <textarea
              id="judicial-notes"
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Informações adicionais sobre o processo..."
              className={TEXTAREA_CLASS}
            />
          </div>
        </div>
      </div>

      <div className={FOOTER_CLASS}>
        <Button variant="outline" onClick={onClose} className="flex-1">
          Cancelar
        </Button>
        <Button onClick={submit} loading={saving} loadingText="Registrando..." disabled={!canSubmit} className="flex-2">
          {judicial ? 'Atualizar Processo' : 'Registrar Processo'}
        </Button>
      </div>
    </ExpandableSidePanel>
  );
}
