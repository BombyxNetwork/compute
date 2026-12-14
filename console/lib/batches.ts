export type RecordRow = { id?: string | number; text?: string; out?: string; [key: string]: unknown };
export type Draft = { id: string; name: string; input: string; updated: string };
export function parseJsonl(text: string, field: 'text' | 'out') {
  const rows: RecordRow[] = [];
  const errors: string[] = [];
  const ids = new Set<string>();
  text.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    try {
      const row = JSON.parse(line);
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Expected a JSON object.');
      if (typeof row[field] !== 'string' || (field === 'text' && !row[field].trim())) throw new Error(`A ${field === 'text' ? 'non-empty ' : ''}"${field}" string is required.`);
      if (row.id !== undefined && typeof row.id !== 'string' && typeof row.id !== 'number') throw new Error('The optional id must be a string or number.');
      if (row.id !== undefined) { const key = `${typeof row.id}:${row.id}`; if (ids.has(key)) throw new Error('Duplicate id. Give each request a unique id.'); ids.add(key); }
      rows.push(row);
    } catch (error) { errors.push(`Line ${index + 1}: ${error instanceof Error ? error.message : 'Invalid JSON.'}`); }
  });
  if (!rows.length && !errors.length) errors.push('Add at least one JSONL record.');
  return { rows, errors };
}
export const exampleInput = [
  { id: 'summary-01', text: 'Summarize: Bombyx connects useful AI computation to verifiable work. Customers pay for delivered services while miners compete for block issuance.' },
  { id: 'classify-02', text: 'Classify the sentiment of this feedback: The setup was clear and the first batch completed successfully.' },
  { id: 'extract-03', text: 'Extract the product and quantity: Please send four replacement sensors for the north warehouse.' },
].map(row => JSON.stringify(row)).join('\n');
export const exampleOutput = [
  { id: 'summary-01', out: 'Bombyx combines useful AI computation with verifiable work, separating service payments from block issuance.' },
  { id: 'classify-02', out: 'Positive' },
  { id: 'extract-03', out: 'Product: replacement sensors. Quantity: 4.' },
].map(row => JSON.stringify(row)).join('\n');
export type Order = {order_id:string;status:string;customer:string;provider:string;budget_atoms:string;budget_bomx?:string;settled_atoms:string;settled_bomx?:string;seq:number;events:{height:number;txid:string;action:string;settled_atoms:string;settled_bomx?:string}[]};
