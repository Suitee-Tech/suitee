import { collectPages } from './collectPages';
import { chargeService } from './charge.service';
import { transactionService } from './transaction.service';
import { transferService } from './transfer.service';
import { commissionService } from './commission.service';
import { payoutOrderService, type PayoutListFilter } from './payoutOrder.service';

export const listAllCharges = () => collectPages(paging => chargeService.getAll(paging));
export const listAllTransactions = () => collectPages(paging => transactionService.getAll(paging));
export const listAllTransfers = () => collectPages(paging => transferService.getAll(paging));
export const listAllCommissions = () => collectPages(({ limit, offset }) => commissionService.list(limit, offset));
export const listAllPayouts = (filter: PayoutListFilter = {}) => collectPages(async paging => {
  const page = await payoutOrderService.list({ ...filter, ...paging });
  return { data: page.items, total: page.total };
});
