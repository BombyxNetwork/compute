export type ClientFile = { id: string; filename: string; bytes: number; purpose: string; status: string };
export type Model = { id: string; owned_by: string; bombyx: unknown };
export type Quote = { model: string; manifest: string; lines: number; micro_batches: number; input_tokens: number; max_output_tokens: number; max_price: string; unit: 'atom' };
export type Batch = {
  id: string; input_file_id: string; status: string; output_file_id: string | null; error_file_id: string | null;
  request_counts: { total: number; completed: number; failed: number };
  errors: { data?: { code: string; message: string }[] } | null;
  bombyx: { phase: string; order: string | null; model: string; manifest: string; max_price: string; quote: string; metered: string; last_error: string | null; micro_batches: { lines: [number, number]; seq: number | null; quote: string; metered: string | null }[] };
};
export type BatchList = { data: Batch[]; has_more: boolean; last_id?: string };
export type Billing = { unit: 'atom'; wallet: string; settled: string; authorized_unsettled: string; refundable: string; orders: { order: string; open: boolean; closing: boolean; retired: boolean; budget: string; settled: string; authorized_unsettled: string; refundable: string; disputing: boolean }[]; batches: { batch: string; status: string; quote: string; metered: string }[] };
export async function closeOrder(request: (path: string, init?: RequestInit) => Promise<Response>, order: string): Promise<{ order: string; close_requested: true }> {
  const response = await request(`orders/${encodeURIComponent(order)}/close`, { method: 'POST' });
  return response.json();
}

export function errorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  return 'The client bridge request failed.';
}

export function atomsToBomx(atoms: string): string {
  if (!/^\d+$/.test(atoms)) throw new Error('The quote must contain an atom decimal string.');
  const amount = BigInt(atoms);
  const unit = BigInt(100000000);
  return `${amount / unit}.${(amount % unit).toString().padStart(8, '0')}`;
}
