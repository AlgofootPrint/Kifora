import { PKG_PATH, type Network } from './config';

/* Minimal typing for the Adena browser wallet (https://adena.app). */
interface AdenaResponse<T = any> {
  code: number;
  status: 'success' | 'failure';
  type: string;
  message: string;
  data: T;
}
interface Adena {
  AddEstablish(name: string): Promise<AdenaResponse>;
  GetAccount(): Promise<AdenaResponse<{ address: string; chainId: string; status: string }>>;
  SwitchNetwork?(chainId: string): Promise<AdenaResponse>;
  DoContract(tx: {
    messages: { type: string; value: Record<string, unknown> }[];
    gasFee: number;
    gasWanted: number;
    memo?: string;
  }): Promise<AdenaResponse<{ hash?: string }>>;
}
declare global {
  interface Window {
    adena?: Adena;
  }
}

export interface WalletState {
  available: boolean;
  address: string;
  chainId: string;
}

export const wallet: WalletState = { available: false, address: '', chainId: '' };

export function detect(): boolean {
  wallet.available = typeof window !== 'undefined' && !!window.adena;
  return wallet.available;
}

export async function connect(net: Network): Promise<WalletState> {
  if (!detect()) throw new Error('Adena wallet not found. Install it from adena.app to play.');
  const adena = window.adena!;
  await adena.AddEstablish('Kifora');
  let acc = await adena.GetAccount();
  if (acc.status !== 'success') throw new Error(acc.message || 'Could not read the wallet account.');
  if (acc.data.chainId !== net.chainId && adena.SwitchNetwork) {
    await adena.SwitchNetwork(net.chainId).catch(() => undefined);
    acc = await adena.GetAccount();
  }
  wallet.address = acc.data.address;
  wallet.chainId = acc.data.chainId;
  return wallet;
}

/**
 * Gas grows with the game record (the realm re-persists it each move),
 * so callers pass the current move count. The minimum price (mainnet and Onyx) is
 * 1ugnot per 1000 gas; we add 20% headroom to the fee.
 */
export function gasFor(moveCount = 0): { gasWanted: number; gasFee: number } {
  const gasWanted = Math.min(150_000_000, 25_000_000 + moveCount * 300_000);
  return { gasWanted, gasFee: Math.ceil((gasWanted * 1.2) / 1000) };
}

export async function call(func: string, args: string[], sendUgnot = 0, moveCount = 0, pkg = PKG_PATH): Promise<string> {
  if (!window.adena || !wallet.address) throw new Error('Connect a wallet first.');
  const res = await window.adena.DoContract({
    messages: [
      {
        type: '/vm.m_call',
        value: {
          caller: wallet.address,
          send: sendUgnot > 0 ? `${sendUgnot}ugnot` : '',
          pkg_path: pkg,
          func,
          args,
        },
      },
    ],
    ...gasFor(moveCount),
  });
  if (res.status !== 'success') {
    const detail = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? '');
    throw new Error(`${res.message || 'Transaction failed'} ${detail}`);
  }
  return res.data?.hash ?? '';
}
