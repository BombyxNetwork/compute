import { connection } from 'next/server';
import { Console } from '@/components/console';

export default async function Page() {
  await connection();
  return <Console proxy={Boolean(process.env.CLIENT_API_URL?.trim())}/>;
}
