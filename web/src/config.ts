export interface Network {
  id: 'local' | 'onyx';
  label: string;
  rpc: string;
  chainId: string;
  gnoweb: string;
}

export const PKG_PATH = 'gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora';
export const ARCADE_PATH = 'gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kiforahall';
export const GOBAN_PATH = 'gno.land/p/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/goban';

export const NETWORKS: Record<Network['id'], Network> = {
  onyx: {
    id: 'onyx',
    label: 'Onyx testnet',
    rpc: 'https://rpc.onyx.testnets.gno.land:443',
    chainId: 'onyx-1',
    gnoweb: 'https://onyx.testnets.gno.land',
  },
  local: {
    id: 'local',
    label: 'Local gnodev',
    rpc: 'http://localhost:26657',
    chainId: 'dev',
    gnoweb: 'http://localhost:8888',
  },
};

/** Network is chosen by ?net=local|onyx, then VITE_NETWORK, then onyx. */
export function currentNetwork(): Network {
  const q = new URLSearchParams(location.search).get('net');
  const env = import.meta.env.VITE_NETWORK as string | undefined;
  const id = (q || env || 'onyx') as Network['id'];
  return NETWORKS[id] ?? NETWORKS.onyx;
}

export function gnowebUrl(net: Network, path = '', pkg = PKG_PATH): string {
  const rel = pkg.replace(/^gno\.land/, '');
  return `${net.gnoweb}${rel}${path ? ':' + path : ''}`;
}
