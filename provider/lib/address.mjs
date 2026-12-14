import { bech32m } from '@scure/base';

export function isProviderAddress(address) {
  if (typeof address !== 'string') return false;
  if (/^[0-9a-f]{64}$/i.test(address)) return true;
  if (address.length !== 62 && address.length !== 63) return false;
  const decoded = bech32m.decodeUnsafe(address);
  if (!decoded || !['bx', 'dbx', 'tbx'].includes(decoded.prefix) || decoded.words[0] !== 0) return false;
  return bech32m.fromWordsUnsafe(decoded.words.slice(1))?.length === 32;
}
