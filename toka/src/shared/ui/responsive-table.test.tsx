import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ResponsiveTable } from './responsive-table';
describe('ResponsiveTable', () => {
  it.each(['table', 'cards'] as const)('permite abrir por teclado em %s sem ativar ao clicar em ação interna', async layout => {
    const user = userEvent.setup(); const open = vi.fn(); const edit = vi.fn();
    const row = { id: '1', name: 'Ana' };
    render(<ResponsiveTable data={[row]} getRowKey={r => r.id} getRowLabel={r => r.name} onRowClick={open} forceLayout={layout} columns={[
      { key: 'name', header: 'Nome', cell: r => r.name },
      { key: 'edit', header: 'Editar', cell: () => <button onClick={edit}>Editar</button> },
    ]} />);
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    expect(edit).toHaveBeenCalledOnce(); expect(open).not.toHaveBeenCalled();
    screen.getByRole('button', { name: 'Abrir Ana' }).focus();
    await user.keyboard('{Enter}'); expect(open).toHaveBeenCalledExactlyOnceWith(row);
  });
});
