/** Go column letters skip "I". Row 1 is the bottom edge. */
export const COLUMNS = 'ABCDEFGHJKLMNOPQRST';

export function toCoord(size: number, x: number, y: number): string {
  return `${COLUMNS[x]}${size - y}`;
}

export function fromCoord(size: number, coord: string): [number, number] | null {
  const m = /^([A-HJ-T])(\d{1,2})$/i.exec(coord.trim());
  if (!m) return null;
  const x = COLUMNS.indexOf(m[1].toUpperCase());
  const y = size - Number(m[2]);
  if (x < 0 || x >= size || y < 0 || y >= size) return null;
  return [x, y];
}

export function starPoints(size: number): [number, number][] {
  if (size === 9) return [[2, 2], [6, 2], [4, 4], [2, 6], [6, 6]];
  if (size === 13) return [[3, 3], [9, 3], [6, 6], [3, 9], [9, 9]];
  const p = [3, 9, 15];
  return p.flatMap((x) => p.map((y) => [x, y] as [number, number]));
}

export function shortAddr(a: string): string {
  if (!a) return '—';
  return a.length < 14 ? a : `${a.slice(0, 7)}…${a.slice(-4)}`;
}

export function formatGnot(ugnot: number): string {
  if (!ugnot) return 'Friendly';
  const g = ugnot / 1_000_000;
  return `${Number.isInteger(g) ? g : g.toFixed(6).replace(/0+$/, '')} GNOT`;
}

export function formatDuration(sec: number): string {
  if (sec <= 0) return '0s';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/** Turns realm panic text into a sentence a player understands. */
export function humanizeError(raw: string): string {
  const table: [RegExp, string][] = [
    [/ko: move repeats/i, 'Ko — that move would repeat an earlier position. Play elsewhere first.'],
    [/suicide/i, 'That stone would have no liberties. Suicide is not allowed.'],
    [/occupied/i, 'That point is already taken.'],
    [/not your turn/i, "It's your opponent's move."],
    [/still has time/i, 'Your opponent still has time on the clock.'],
    [/send exactly (\d+)ugnot/i, 'Attach exactly the challenge stake to accept.'],
    [/not playing in this match/i, "You're spectating — this wallet isn't a player in this game."],
    [/InvalidPubKey|unknown address|account .* does not exist/i, "This wallet hasn't sent a transaction on Onyx yet. Send any small transfer from Adena once (it registers your key on chain), then try again. Need GNOT? Use faucet.gno.land."],
    [/not playing in this duel/i, "You're spectating — this wallet isn't in this duel."],
    [/rejected|denied|cancel/i, 'Transaction cancelled in the wallet.'],
    [/insufficient/i, 'Not enough GNOT for this transaction (stake + fees).'],
  ];
  for (const [re, msg] of table) if (re.test(raw)) return msg;
  const m = /kifora: ([^\n"]+)/.exec(raw) || /goban: ([^\n"]+)/.exec(raw);
  return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) + '.' : raw.slice(0, 160);
}
