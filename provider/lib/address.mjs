import { bech32m, hex } from '@scure/base';

export function isProviderAddress(address) {
  if (typeof address !== 'string') return false;
  if (/^[0-9a-f]{64}$/i.test(address)) return true;
  if (address.length !== 62 && address.length !== 63) return false;
  const decoded = bech32m.decodeUnsafe(address);
  if (!decoded || !['bx', 'dbx', 'tbx'].includes(decoded.prefix) || decoded.words[0] !== 0) return false;
  return bech32m.fromWordsUnsafe(decoded.words.slice(1))?.length === 32;
}

export function devnetAddress(value) {
  if (!isProviderAddress(value)) return null;
  if (/^[0-9a-f]{64}$/i.test(value)) return bech32m.encode('dbx', [0, ...bech32m.toWords(hex.decode(value))]);
  return value.toLowerCase().startsWith('dbx1') ? value.toLowerCase() : null;
}
