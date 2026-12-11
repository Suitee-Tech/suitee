import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PreviewVariableForm } from './PreviewVariableForm';
import PizZip from 'pizzip';
import { DOCX_SCALAR_OVERRIDES_KEY, fillDocxTemplate } from '../../utils/docx';

function renderReviewedWordText(keys: string[], data: Record<string, unknown>): string {
  const zip = new PizZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${keys.map((key) => `{{${key}}}`).join(' | ')}</w:t></w:r></w:p></w:body></w:document>`);
  const filled = fillDocxTemplate(zip.generate({ type: 'base64' }), data);
  return new PizZip(filled.includes(',') ? filled.split(',')[1] : filled, { base64: true })
    .file('word/document.xml')!.asText().replace(/<[^>]+>/g, '');
}

function changeDateFormat(key: string, format: 'br' | 'iso' | 'written') {
  fireEvent.change(screen.getByRole('combobox', { name: `Formato da data no contrato: ${key}` }), { target: { value: format } });
}

describe('PreviewVariableForm', () => {
  it('preserves the full automatic context and resolves dotted, false and zero values', () => {
    const onConfirm = vi.fn();
    const buyer = { name: 'Maria', email: 'maria@example.com' };

    render(
      <PreviewVariableForm
        templateVariables={['buyer.name', 'active', 'amount', 'missing']}
        autoFilledData={{
          buyer,
          active: false,
          amount: 0,
          hidden_runtime_value: 'mantido',
        }}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith({
      buyer,
      'buyer.name': 'Maria',
      active: false,
      amount: 0,
      missing: '______________________',
      hidden_runtime_value: 'mantido',
    });
  });

  it('allows a custom variable with no automatic value to be filled manually', () => {
    const onConfirm = vi.fn();

    render(
      <PreviewVariableForm
        templateVariables={['custom_clause']}
        autoFilledData={{}}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText('Preencher valor...'), {
      target: { value: 'Valor informado' },
    });
    expect(screen.getByText('1 preenchidas')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));

    expect(onConfirm).toHaveBeenCalledWith({ custom_clause: 'Valor informado' });
  });

  it('preserves numeric and boolean types when reviewing automatic fields', () => {
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={['amount', 'active']}
      autoFilledData={{ amount: 0, active: false }} onConfirm={onConfirm} onCancel={vi.fn()} />);
    fireEvent.change(document.getElementById('contract-variable-amount')!, { target: { value: '15' } });
    fireEvent.change(document.getElementById('contract-variable-active')!, { target: { value: 'Sim' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    expect(onConfirm).toHaveBeenCalledWith({ amount: 15, active: true });
  });

  it('keeps structured loop data while allowing a textual scalar override', () => {
    const onConfirm = vi.fn();
    const buyers = [{ email: 'maria@example.com' }];

    render(
      <PreviewVariableForm
        templateVariables={['buyers']}
        autoFilledData={{ buyers }}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Resumo textual opcional/), {
      target: { value: 'Compradores qualificados' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));

    expect(onConfirm).toHaveBeenCalledWith({
      buyers,
      [DOCX_SCALAR_OVERRIDES_KEY]: { buyers: 'Compradores qualificados' },
    });
  });

  it('does not present a textual summary as items added to an empty loop', () => {
    render(
      <PreviewVariableForm
        templateVariables={['buyers']}
        autoFilledData={{ buyers: [] }}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Resumo textual opcional/), {
      target: { value: 'Maria' },
    });

    expect(screen.getByText('0 preenchidas')).toBeInTheDocument();
    expect(screen.getByText('1 pendentes')).toBeInTheDocument();
  });

  it('recalculates deadlines and aliases from the reviewed base independently of tag order', () => {
    const onConfirm = vi.fn();
    render(<PreviewVariableForm
      templateVariables={['contract_start_date_plus_1_months', 'contract_start_date_iso', 'contract_start_date']}
      autoFilledData={{ contract_start_date: '31/01/2026', contract_start_date_iso: '2026-01-31T00:00:00.000Z' }}
      onConfirm={onConfirm} onCancel={vi.fn()}
    />);

    const deadline = document.getElementById('contract-variable-contract_start_date_plus_1_months');
    expect(deadline).toHaveValue('28/02/2026');
    fireEvent.change(document.getElementById('contract-variable-contract_start_date')!, {
      target: { value: '31/03/2026' },
    });
    expect(deadline).toHaveValue('30/04/2026');
    expect(document.getElementById('contract-variable-contract_start_date_iso')).toHaveValue('2026-03-31');
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    expect(onConfirm).toHaveBeenCalledWith({
      contract_start_date: '31/03/2026', contract_start_date_iso: '2026-03-31',
      contract_start_date_plus_1_months: '30/04/2026',
    });
  });

  it('exposes a missing source date and preserves an explicitly reviewed deadline', () => {
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={['current_date_plus_30_days']}
      autoFilledData={{}} emptyValue="" onConfirm={onConfirm} onCancel={vi.fn()} />);
    expect(screen.getByText('2 pendentes')).toBeInTheDocument();
    fireEvent.change(document.getElementById('contract-variable-current_date')!, { target: { value: '18/09/2026' } });
    expect(document.getElementById('contract-variable-current_date_plus_30_days')).toHaveValue('18/10/2026');
    fireEvent.change(document.getElementById('contract-variable-current_date_plus_30_days')!, { target: { value: '20/10/2026' } });
    fireEvent.change(document.getElementById('contract-variable-current_date')!, { target: { value: '19/09/2026' } });
    expect(document.getElementById('contract-variable-current_date_plus_30_days')).toHaveValue('20/10/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    expect(onConfirm).toHaveBeenCalledWith({ current_date: '19/09/2026', current_date_plus_30_days: '20/10/2026' });
  });

  it('keeps legacy ISO-only source dates available when refreshing aliases', () => {
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={['contract_start_date_plus_1_months', 'contract_start_date_iso']}
      autoFilledData={{ contract_start_date_iso: '2026-01-31' }} onConfirm={onConfirm} onCancel={vi.fn()} />);
    expect(document.getElementById('contract-variable-contract_start_date')).toHaveValue('31/01/2026');
    expect(document.getElementById('contract-variable-contract_start_date_plus_1_months')).toHaveValue('28/02/2026');
    expect(screen.getByText('3 preenchidas')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    expect(onConfirm).toHaveBeenCalledWith({ contract_start_date: '31/01/2026',
      contract_start_date_iso: '2026-01-31', contract_start_date_plus_1_months: '28/02/2026' });
  });

  it('renders the reviewed date into a real Word document using the digital workflow renderer', () => {
    const zip = new PizZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Vencimento: {{current_date_plus_30_days}}</w:t></w:r></w:p></w:body></w:document>');
    const template = zip.generate({ type: 'base64' });
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={['current_date_plus_30_days']}
      autoFilledData={{ current_date: '18/09/2026' }} onConfirm={onConfirm} onCancel={vi.fn()} />);
    fireEvent.change(document.getElementById('contract-variable-current_date')!, { target: { value: '20/09/2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    const filled = fillDocxTemplate(template, onConfirm.mock.calls[0][0]);
    const payload = filled.includes(',') ? filled.split(',')[1] : filled;
    const xml = new PizZip(payload, { base64: true }).file('word/document.xml')!.asText();
    expect(xml).toContain('Vencimento: 20/10/2026');
    expect(xml).not.toContain('{{current_date');
  });

  it.each([
    ['default', '2029-03-18'],
    ['br', '18/03/2029'],
    ['written', '18 de março de 2029'],
  ] as const)('applies %s output to an existing ISO token in the actual Word document', (format, expected) => {
    const key = 'contract_end_date_iso';
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={[key]} autoFilledData={{ [key]: '2029-03-18' }}
      onConfirm={onConfirm} onCancel={vi.fn()} />);

    expect(screen.getByRole('combobox', { name: `Formato da data no contrato: ${key}` })).toHaveValue('iso');
    if (format !== 'default') changeDateFormat(key, format);
    expect(screen.getByLabelText(`Data no contrato: ${key}`)).toHaveTextContent(expected);
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));

    const reviewed = onConfirm.mock.calls[0][0];
    expect(reviewed[key]).toBe(expected);
    expect(reviewed).not.toHaveProperty(DOCX_SCALAR_OVERRIDES_KEY);
    expect(renderReviewedWordText([key], reviewed)).toBe(expected);
  });

  it('keeps a formatted deadline automatic when its source date is reviewed', () => {
    const key = 'current_date_plus_30_days_iso';
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={[key]} autoFilledData={{ current_date: '18/09/2026' }}
      onConfirm={onConfirm} onCancel={vi.fn()} />);

    changeDateFormat(key, 'written');
    expect(screen.getByLabelText(`Data no contrato: ${key}`)).toHaveTextContent('18 de outubro de 2026');
    fireEvent.change(document.getElementById('contract-variable-current_date')!, { target: { value: '20/09/2026' } });
    expect(document.getElementById(`contract-variable-${key}`)).toHaveValue('2026-10-20');
    expect(screen.getByLabelText(`Data no contrato: ${key}`)).toHaveTextContent('20 de outubro de 2026');
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));

    expect(renderReviewedWordText([key], onConfirm.mock.calls[0][0])).toBe('20 de outubro de 2026');
  });

  it('formats the base by extenso after calculating dependent dates from its canonical value', () => {
    const deadline = 'current_date_plus_30_days_iso';
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={[deadline, 'current_date']}
      autoFilledData={{ current_date: '18/09/2026' }} onConfirm={onConfirm} onCancel={vi.fn()} />);

    changeDateFormat('current_date', 'written');
    fireEvent.change(document.getElementById('contract-variable-current_date')!, { target: { value: '20/09/2026' } });
    expect(screen.getByLabelText(`Data no contrato: ${deadline}`)).toHaveTextContent('2026-10-20');
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));

    const reviewed = onConfirm.mock.calls[0][0];
    expect(reviewed.current_date).toBe('20 de setembro de 2026');
    expect(reviewed[deadline]).toBe('2026-10-20');
    expect(renderReviewedWordText(['current_date', deadline], reviewed)).toBe('20 de setembro de 2026 | 2026-10-20');
  });

  it('converts a manually reviewed deadline without applying its offset a second time', () => {
    const key = 'current_date_plus_30_days';
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={[key]} autoFilledData={{ current_date: '18/09/2026' }}
      onConfirm={onConfirm} onCancel={vi.fn()} />);

    fireEvent.change(document.getElementById(`contract-variable-${key}`)!, { target: { value: '20/10/2026' } });
    changeDateFormat(key, 'written');
    fireEvent.change(document.getElementById('contract-variable-current_date')!, { target: { value: '19/09/2026' } });
    expect(screen.getByLabelText(`Data no contrato: ${key}`)).toHaveTextContent('20 de outubro de 2026');
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));

    expect(renderReviewedWordText([key], onConfirm.mock.calls[0][0])).toBe('20 de outubro de 2026');
  });

  it('preserves opaque reviewed deadline text across all date output formats', () => {
    const key = 'current_date_plus_30_days_iso';
    const onConfirm = vi.fn();
    const manualText = 'Pagamento após vistoria';
    render(<PreviewVariableForm templateVariables={[key]} autoFilledData={{ current_date: '18/09/2026' }}
      onConfirm={onConfirm} onCancel={vi.fn()} />);

    fireEvent.change(document.getElementById(`contract-variable-${key}`)!, { target: { value: manualText } });
    for (const format of ['br', 'written', 'iso'] as const) {
      changeDateFormat(key, format);
      expect(screen.getByLabelText(`Data no contrato: ${key}`)).toHaveTextContent(manualText);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    expect(renderReviewedWordText([key], onConfirm.mock.calls[0][0])).toBe(manualText);
  });

  it.each(['iso', 'written'] as const)('switches formats repeatedly from an automatic default %s date', (initialFormat) => {
    const key = `contract_end_date_${initialFormat}`;
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={[key]}
      autoFilledData={{ contract_end_date: '18/03/2029', contract_end_date_iso: '2029-03-18', contract_end_date_written: '18 de março de 2029' }}
      onConfirm={onConfirm} onCancel={vi.fn()} />);

    expect(screen.getByRole('combobox', { name: `Formato da data no contrato: ${key}` })).toHaveValue(initialFormat);
    for (const [format, expected] of [
      ['iso', '2029-03-18'], ['br', '18/03/2029'], ['written', '18 de março de 2029'],
      ['iso', '2029-03-18'], ['written', '18 de março de 2029'], ['br', '18/03/2029'],
    ] as const) {
      changeDateFormat(key, format);
      expect(screen.getByLabelText(`Data no contrato: ${key}`)).toHaveTextContent(expected);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    expect(renderReviewedWordText([key], onConfirm.mock.calls[0][0])).toBe('18/03/2029');
  });

  it.each([
    ['iso', '2026-10-20'], ['written', '20 de outubro de 2026'],
  ] as const)('uses the default selected %s format for a manually reviewed date', (format, expected) => {
    const key = `current_date_plus_30_days_${format}`;
    const onConfirm = vi.fn();
    render(<PreviewVariableForm templateVariables={[key]} autoFilledData={{ current_date: '18/09/2026' }}
      onConfirm={onConfirm} onCancel={vi.fn()} />);

    fireEvent.change(document.getElementById(`contract-variable-${key}`)!, { target: { value: '20/10/2026' } });
    expect(screen.getByLabelText(`Data no contrato: ${key}`)).toHaveTextContent(expected);
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    expect(renderReviewedWordText([key], onConfirm.mock.calls[0][0])).toBe(expected);
  });

  it('filtra variáveis pendentes, permite restaurar valor automático e orienta modelos sem variáveis', () => {
    const onConfirm = vi.fn();
    render(
      <PreviewVariableForm
        templateVariables={['buyer_name', 'seller_name', 'custom_pending', 'deal_value', 'property_city', 'contract_type', 'deal_type']}
        autoFilledData={{
          buyer_name: 'Maria',
          seller_name: 'Carlos',
          deal_value: 'R$ 500.000,00',
          property_city: 'São Paulo',
          contract_type: 'Venda',
          deal_type: 'Venda',
        }}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /1 pendentes/ }));
    expect(document.getElementById('contract-variable-custom_pending')).toBeInTheDocument();
    expect(document.getElementById('contract-variable-buyer_name')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Todas/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Filtrar variáveis do contrato' }), {
      target: { value: 'buyer_name' },
    });
    const buyerInput = document.getElementById('contract-variable-buyer_name') as HTMLInputElement;
    expect(buyerInput).toBeInTheDocument();

    fireEvent.change(buyerInput, { target: { value: 'Maria Alterada' } });
    expect(buyerInput).toHaveValue('Maria Alterada');
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar valor automático de buyer_name' }));
    expect(buyerInput).toHaveValue('Maria');

    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtro' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ buyer_name: 'Maria' }));
  });

  it('exibe orientação clara quando o modelo não possui variáveis', () => {
    render(
      <PreviewVariableForm
        templateVariables={[]}
        autoFilledData={{}}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/Este modelo não possui variáveis dinâmicas/)).toBeInTheDocument();
  });

  it('aplica máscaras compatíveis em variáveis revisadas ou preenchidas manualmente e renderiza no DOCX', () => {
    const onConfirm = vi.fn();
    const templateVariables = [
      'buyer_document',
      'seller_document',
      'buyer_phone',
      'company_phone',
      'property_zip',
      'deal_value',
      'rent_monthly_amount',
      'buyer_identity_document',
      'contract_late_fee_pct',
    ];
    render(
      <PreviewVariableForm
        templateVariables={templateVariables}
        autoFilledData={{
          buyer_document: '68420573108',
          company_phone: '1132324455',
          property_zip: '01310100',
          deal_value: 250000,
        }}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />,
    );

    expect(document.getElementById('contract-variable-buyer_document')).toHaveValue('684.205.731-08');
    expect(document.getElementById('contract-variable-company_phone')).toHaveValue('(11) 3232-4455');
    expect(document.getElementById('contract-variable-property_zip')).toHaveValue('01310-100');

    const sellerDocInput = document.getElementById('contract-variable-seller_document') as HTMLInputElement;
    fireEvent.change(sellerDocInput, { target: { value: '12345678000190' } });
    fireEvent.blur(sellerDocInput);
    expect(sellerDocInput).toHaveValue('12.345.678/0001-90');

    const buyerPhoneInput = document.getElementById('contract-variable-buyer_phone') as HTMLInputElement;
    fireEvent.change(buyerPhoneInput, { target: { value: '+5511999887766' } });

    const rentInput = document.getElementById('contract-variable-rent_monthly_amount') as HTMLInputElement;
    fireEvent.change(rentInput, { target: { value: '8500' } });
    fireEvent.blur(rentInput);
    expect(rentInput.value.replace(/\u00a0/g, ' ')).toBe('R$ 8.500,00');

    fireEvent.change(document.getElementById('contract-variable-buyer_identity_document')!, {
      target: { value: '123456789' },
    });
    fireEvent.change(document.getElementById('contract-variable-contract_late_fee_pct')!, {
      target: { value: '2' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Gerar Preview' }));

    const reviewed = onConfirm.mock.calls[0][0];
    expect(reviewed.buyer_document).toBe('684.205.731-08');
    expect(reviewed.seller_document).toBe('12.345.678/0001-90');
    expect(reviewed.buyer_phone).toBe('(11) 99988-7766');
    expect(reviewed.company_phone).toBe('(11) 3232-4455');
    expect(reviewed.property_zip).toBe('01310-100');
    expect(String(reviewed.deal_value).replace(/\u00a0/g, ' ')).toBe('R$ 250.000,00');
    expect(String(reviewed.rent_monthly_amount).replace(/\u00a0/g, ' ')).toBe('R$ 8.500,00');
    expect(reviewed.buyer_identity_document).toBe('123456789');
    expect(reviewed.contract_late_fee_pct).toBe('2');

    const renderedWordText = renderReviewedWordText(templateVariables, reviewed).replace(/\u00a0/g, ' ');
    expect(renderedWordText).toBe(
      '684.205.731-08 | 12.345.678/0001-90 | (11) 99988-7766 | (11) 3232-4455 | 01310-100 | R$ 250.000,00 | R$ 8.500,00 | 123456789 | 2',
    );
  });
});
