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
    if (e?.name === 'TimeoutError') throw new RpcError(`${net.label} isn't responding right now. Try again in a minute.`);
    throw new RpcError(`Can't reach ${net.label} (${net.rpc}).`);
  }
  if (!res.ok) throw new RpcError(`${net.label} answered HTTP ${res.status}.`);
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
