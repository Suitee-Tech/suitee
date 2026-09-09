import { describe, expect, it, vi } from 'vitest';
import { collectPages } from './collectPages';

describe('complete financial lists', () => {
  it('includes older records beyond all former limits, including server-clamped pages', async () => {
    const records = Array.from({ length: 651 }, (_, id) => ({ id: String(id), amount: 10 }));
    const fetch = vi.fn(async ({ offset }: { offset: number }) => ({
      data: records.slice(offset, offset + 50), meta: { total: records.length, limit: 50 },
    }));
    const result = await collectPages(fetch);
    expect(result).toEqual(records);
    expect(result.reduce((total, item) => total + item.amount, 0)).toBe(6510);
    expect(fetch).toHaveBeenLastCalledWith({ limit: 100, offset: 650 });
  });

  it('rejects a later page failure instead of publishing a partial total', async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ data: [{ id: 'first' }], total: 2 }).mockRejectedValueOnce(new Error('offline'));
    await expect(collectPages(fetch)).rejects.toThrow('offline');
  });

  it('detects a server ignoring offset and an empty incomplete page', async () => {
    await expect(collectPages(async () => ({ data: [{ id: 'same' }], total: 2 }))).rejects.toThrow('repetidos');
    const fetch = vi.fn().mockResolvedValueOnce({ data: [{ id: 'first' }], total: 2 }).mockResolvedValueOnce({ data: [], total: 2 });
    await expect(collectPages(fetch)).rejects.toThrow('lista completa');
  });

  it('does not mistake a changing total for a complete snapshot', async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ data: [{ id: 'first' }], total: 2 }).mockResolvedValueOnce({ data: [{ id: 'second' }], total: 3 });
    await expect(collectPages(fetch)).rejects.toThrow('mudou');
  });
});
