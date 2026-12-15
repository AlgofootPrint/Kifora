import { PKG_PATH, type Network } from './config';
import type { GameView, LobbyView } from './types';

function b64ToUtf8(b64: string): string {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function utf8ToB64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin);
}

export class RpcError extends Error {}

/** Consecutive failed reads. Public nodes rate-limit per IP (rpc.gno.land
 *  blocks for minutes once exceeded), so polling backs off while this is > 0. */
let failures = 0;
export const rpcFailing = () => failures > 0;

/**
 * Delay before the next background refresh: `base` on a healthy connection,
 * doubling per consecutive failure (capped at 5 min), and 4× slower while
 * the tab is hidden so idle tabs don't eat the shared rate limit.
 */
export function pollDelay(base: number): number {
  const backoff = Math.min(base * 2 ** failures, 300_000);
  return document.hidden ? Math.max(backoff, base * 4) : backoff;
}

/** A stalled node should show an error, not an endless loading state. */
const RPC_TIMEOUT_MS = 12_000;

/** Calls the realm's Render(path) through ABCI vm/qrender. */
export async function qrender(net: Network, path: string, pkg = PKG_PATH): Promise<string> {
  const body = {
    jsonrpc: '2.0',
    id: 1,
    method: 'abci_query',
    params: ['vm/qrender', utf8ToB64(`${pkg}:${path}`), '0', false],
  };
  let res: Response;
  try {
    res = await fetch(net.rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
  } catch (e: any) {
    failures++;
    if (e?.name === 'TimeoutError') throw new RpcError(`${net.label} isn't responding right now. Try again in a minute.`);
    // a rate-limited reply (HTTP 429) has no CORS headers, so the browser reports it as a network failure
    throw new RpcError(`Can't reach ${net.label} right now. Its public node limits how often one connection can read, and may pause yours for a few minutes. Your games are safe on chain.`);
  }
  if (!res.ok) {
    failures++;
    throw new RpcError(res.status === 429 ? `${net.label} is limiting requests from your connection. Try again in a few minutes.` : `${net.label} answered HTTP ${res.status}.`);
  }
  failures = 0;
  const json = await res.json();
  const base = json?.result?.response?.ResponseBase;
  if (!base) throw new RpcError('Unexpected RPC response.');
  if (base.Error) {
    const log: string = base.Log || 'query failed';
    throw new RpcError(log.includes('no match') ? 'That match does not exist.' : log.split('\n')[0]);
  }
  return base.Data ? b64ToUtf8(base.Data) : '';
}

export async function fetchLobby(net: Network): Promise<LobbyView> {
  return JSON.parse(await qrender(net, 'api/lobby')) as LobbyView;
}

export async function fetchGame(net: Network, id: number): Promise<GameView> {
  return JSON.parse(await qrender(net, `api/game/${id}`)) as GameView;
}
