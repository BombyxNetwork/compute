import { connection } from 'next/server';
import { Dashboard } from '@/components/dashboard';
import { Network } from '@/components/network';

export default async function Page() {
  await connection();
  return process.env.PROVIDER_STATUS_URL || process.env.BOMBYX_POOL_HTTP_URL ? <Dashboard/> : <Network/>;
}
