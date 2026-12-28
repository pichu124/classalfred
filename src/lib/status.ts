export type PayStatus = 'exempt' | 'paid' | 'partial' | 'unpaid';

export function payStatus(due: number, paid: number): PayStatus {
  if (paid > 0) return paid >= due ? 'paid' : 'partial';
  return due === 0 ? 'exempt' : 'unpaid';
}
export const STATUS_TEXT: Record<PayStatus, string> = {
  exempt: 'Được miễn', paid: 'Đã đóng', partial: 'Đóng một phần', unpaid: 'Chưa đóng',
};
