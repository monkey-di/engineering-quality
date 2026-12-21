import { readFileSync } from 'node:fs';

// pgBackRest считает полные цепочки. После перерыва две цепочки
// могут включать копию старше допустимого срока.
function inventory(info: unknown) {
  if (!Array.isArray(info) || info.length !== 1 || info[0]?.name !== 'sample' || !Array.isArray(info[0].backup))
    throw Error('Нет описи архива sample');
  return info[0].backup;
}
export function archiveAge(info: unknown, now: number) {
  let oldest = now;
  let latest = 0;
  for (const row of inventory(info)) {
    const at = row?.timestamp?.start;
    if (!Number.isSafeInteger(at) || at <= 0 || at > now || row.error)
      throw Error('Проверьте часы узла и состояние резервных копий');
    oldest = Math.min(oldest, at);
    if (row.type === 'full') latest = Math.max(latest, at);
  }
  if (now - oldest >= 28 * 86400) return 'expired';
  if (!latest || now - latest >= 10 * 86400) return 'full';
  return 'recent';
}
if (import.meta.main)
  console.log(archiveAge(JSON.parse(readFileSync(0, 'utf8')), Math.floor(Date.now() / 1000)));
