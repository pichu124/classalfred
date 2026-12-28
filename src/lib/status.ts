export type PayStatus = 'exempt' | 'paid' | 'partial' | 'unpaid';

export function payStatus(due: number, paid: number): PayStatus {
  if (paid > 0) return paid >= due ? 'paid' : 'partial';
  return due === 0 ? 'exempt' : 'unpaid';
}
/** Đếm bạn đã đóng đủ, không tính bạn được miễn. */
export function countPaid(all: PayStatus[]): string {
  const exempt = all.filter((s) => s === 'exempt').length;
  return `${all.filter((s) => s === 'paid').length}/${all.length - exempt} bạn đã đóng${exempt ? `, ${exempt} bạn được miễn` : ''}`;
}
export const STATUS_TEXT: Record<PayStatus, string> = {
  exempt: 'Được miễn', paid: 'Đã đóng', partial: 'Đóng một phần', unpaid: 'Chưa đóng',
};
