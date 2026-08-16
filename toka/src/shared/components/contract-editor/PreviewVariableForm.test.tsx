import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PreviewVariableForm } from './PreviewVariableForm';
import { DOCX_SCALAR_OVERRIDES_KEY } from '../../utils/docx';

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
});
