const hash = /^[0-9a-f]{96}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{id:string}> }) {
 const {id} = await params;
 if (!hash.test(id)) return Response.json({error:'Enter a 96-character order ID.'},{status:400});
 const endpoint = process.env.EXPLORER_API_URL || process.env.NEXT_PUBLIC_EXPLORER_API || 'https://explorer-api.devnet.bombyx.network';
 try {
  const response = await fetch(`${endpoint.replace(/\/$/,'')}/api/order/${id}`,{cache:'no-store',signal:AbortSignal.timeout(6000),redirect:'error'});
  if (response.status === 429) return Response.json({error:'Too many lookups. Wait a minute before trying again.'},{status:429});
  if (!response.ok) return Response.json({error:response.status === 404 ? 'This order was not found by the indexer.' : 'The indexer could not read this order.'},{status:response.status === 404 ? 404 : 502});
  const order = await response.json();
  if (typeof order?.order_id !== 'string' || order.order_id.toLowerCase() !== id.toLowerCase() || typeof order.status !== 'string' ||
      !Array.isArray(order.events) || order.events.some((event: {txid?: string}) => typeof event?.txid !== 'string' || !hash.test(event.txid))) {
    return Response.json({error:'The indexer returned an invalid order or transaction ID.'},{status:502});
  }
  return Response.json(order);
 } catch { return Response.json({error:'The indexer is unavailable. Try looking up the order again.'},{status:503}); }
}
