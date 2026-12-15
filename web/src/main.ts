import './style.css';
import { renderBoard } from './board';
import { currentNetwork, gnowebUrl, NETWORKS } from './config';
import { formatDuration, formatGnot, fromCoord, humanizeError, shortAddr } from './coords';
import { fetchGame, fetchLobby, pollDelay, qrender, rpcFailing } from './rpc';
import { positionAfter } from './replay';
import { ARCADE_PATH } from './config';
import type { GameView, LobbyView, MatchHead } from './types';
import * as w from './wallet';
import * as arcade from './arcade';
import { GAMES } from './games';

const net = currentNetwork();
const app = document.getElementById('app')!;
let pollTimer: number | undefined;
let tickTimer: number | undefined;
let renderToken = 0;

// ---------- small DOM helper ----------
type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of (kids as any[]).flat()) if (c != null && c !== false) e.append(c);
  return e;
}

// ---------- toasts ----------
const toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
document.body.append(toasts);
function toast(kind: 'info' | 'ok' | 'err', text: string, ms = 5200) {
  const t = h('div', { class: `toast ${kind}` }, h('span', { class: 'dot', 'aria-hidden': 'true' }), text);
  toasts.append(t);
  requestAnimationFrame(() => t.classList.add('in'));
  window.setTimeout(() => {
    t.classList.remove('in');
    window.setTimeout(() => t.remove(), 260);
  }, ms);
}

let currentMoves = 0;
async function sendTx(label: string, func: string, args: string[], send = 0, pkg?: string, moves?: number): Promise<boolean> {
  try {
    if (!w.wallet.address) await w.connect(net);
    toast('info', `${label} — confirm in Adena…`, 3200);
    await w.call(func, args, send, moves ?? currentMoves, pkg);
    toast('ok', `${label} confirmed on ${net.label}.`);
    return true;
  } catch (e: any) {
    toast('err', humanizeError(String(e?.message ?? e)), 7000);
    return false;
  }
}

// ---------- header ----------
function header(): HTMLElement {
  const walletBtn = h(
    'button',
    {
      class: 'btn ghost wallet-btn',
      onclick: async () => {
        try {
          await w.connect(net);
          toast('ok', `Connected ${shortAddr(w.wallet.address)}`);
          route();
        } catch (e: any) {
          toast('err', String(e?.message ?? e), 7000);
        }
      },
    },
    w.wallet.address ? h('span', { class: 'mono' }, shortAddr(w.wallet.address)) : w.detect() ? 'Connect Adena' : 'Spectating',
  );
  if (!w.detect()) walletBtn.setAttribute('title', 'Install the Adena wallet to play. Watching works without one.');
  const other = net.id === 'local' ? NETWORKS.mainnet : NETWORKS.local;
  // the local gnodev chain only exists on a developer's machine
  const SHOW_NET_SWITCH = import.meta.env.DEV || net.id === 'local';
  return h(
    'header',
    { class: 'masthead' },
    h('a', { href: '#/', class: 'brand', 'aria-label': 'Kifora home' },
      h('img', { src: '/logo.svg', alt: '', width: 34, height: 34 }),
      h('span', { class: 'wordmark' }, 'Kifora')),
    h('nav', { class: 'nav', 'aria-label': 'Main' },
      h('a', { href: '#/games' }, 'Games'),
      h('a', { href: '#/' }, 'Go lobby'),
      h('a', { href: '#/new' }, 'New challenge'),
      h('a', { href: '#/how' }, 'How it works')),
    h('div', { class: 'head-right' },
      !SHOW_NET_SWITCH ? h('span', { class: 'net-pill', title: `Connected to ${net.label}` }, h('span', { class: `net-dot ${net.id}` }), net.label) : h('a', { class: 'net-pill', href: `?net=${other.id}${location.hash}`, title: `On ${net.label} — switch to ${other.label}`, 'aria-label': `Network: ${net.label}. Switch to ${other.label}` },
        h('span', { class: `net-dot ${net.id}` }), net.label),
      walletBtn),
  );
}

function footer(): HTMLElement {
  return h('footer', { class: 'foot' },
    h('span', {}, 'Every move is a transaction on Gno.land. '),
    h('a', { href: gnowebUrl(net), target: '_blank', rel: 'noopener' }, 'Read the realm on gnoweb ↗'),
    h('span', { class: 'sep' }, '·'),
    h('span', { class: 'mono small' }, net.chainId));
}

function shell(...main: Child[]) {
  app.replaceChildren(header(), h('main', { id: 'main', tabindex: '-1' }, ...main), footer());
}

function errorPanel(msg: string, retry: () => void) {
  const missing = /does not exist/i.test(msg);
  return h('section', { class: 'panel error-panel', role: 'alert' },
    h('p', { class: 'kicker' }, missing ? 'Not found' : 'Connection'),
    h('h2', {}, missing ? 'No game at this table.' : 'The board is out of reach.'),
    h('p', {}, missing ? 'There is no match with that number on this network. It may live on the other network, or not be created yet.' : msg),
    missing ? h('a', { class: 'btn', href: '#/' }, 'Back to the lobby') : h('button', { class: 'btn', onclick: retry }, 'Try again'));
}

function skeleton() {
  return h('div', { class: 'skeleton', 'aria-busy': 'true', 'aria-label': 'Loading' },
    h('div', { class: 'sk sk-title' }), h('div', { class: 'sk sk-line' }), h('div', { class: 'sk sk-board' }));
}

// ---------- lobby ----------
// ---------- landing hero board (3D/2D, shares the game-room preference) ----------
let heroGame: GameView | null = null;
// When nobody is actually playing, the landing board replays a real finished
// game: the hand places each recorded stone in turn.
let heroFull: GameView | null = null;
let heroK = 0;
let heroLabel = 'Game';
const REPLAY_START = 4;
function heroCaption() {
  const cap = document.querySelector('.hero-cap');
  if (cap && heroFull) cap.textContent = `Replay · ${heroLabel} #${heroFull.id} · move ${heroK} of ${heroFull.moves?.length ?? 0}`;
}
function stepReplay(token: number) {
  if (!heroFull || token !== renderToken) return;
  const total = heroFull.moves?.length ?? 0;
  const restart = heroK >= total;
  heroK = restart ? REPLAY_START : heroK + 1;
  heroGame = positionAfter(heroFull, heroK);
  heroCaption();
  if (b3 && b3Id < -99) b3.update(heroGame, { hero: true, animateLast: !restart });
  else {
    const slot = document.querySelector<HTMLElement>('.hero-slot');
    if (slot && !prefers3d()) slot.replaceChildren(renderBoard(heroGame));
  }
}
function heroTarget(token: number) {
  return () => b3 && {
    nudge: () => b3?.nudge(),
    aim: () => {
      const next = heroFull?.moves?.[heroK >= (heroFull.moves?.length ?? 0) ? -1 : heroK];
      return heroFull && next && next.p !== 'pass' && b3 ? b3.screenPoint(next.x, next.y) : null;
    },
    place: () => stepReplay(token),
  };
}
let replayTimer = 0;
function startReplay2d(token: number) {
  window.clearInterval(replayTimer);
  if (!heroFull || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  replayTimer = window.setInterval(() => {
    if (token !== renderToken || !heroFull) return window.clearInterval(replayTimer);
    if (!prefers3d()) stepReplay(token);
  }, 2600);
}
async function paintHero(token: number) {
  const slot = document.querySelector<HTMLElement>('.hero-slot');
  if (!slot || !heroGame) return;
  const use3d = prefers3d();
  slot.closest('.hero-link')?.classList.toggle('is-3d', use3d);
  document.querySelectorAll('.hero-toggle button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === 0 ? use3d : !use3d)));
  if (use3d) {
    const { Board3D } = await load3d();
    if (token !== renderToken) return;
    const heroKey = slot.dataset.duel ? -10000 - Number(slot.dataset.duel) : -100 - Number(slot.dataset.id);
    if (b3 && b3Id === heroKey) b3.update(heroGame, { hero: true }); // keep the spin going
    else {
      dispose3d();
      b3 = new Board3D(heroGame, { hero: true });
      b3Id = heroKey;
    }
    slot.replaceChildren(b3.el);
    const fig = slot.closest<HTMLElement>('.hero-board');
    if (fig && !stopHand) {
      const { startHand } = await import('./hand');
      if (token === renderToken && b3) stopHand = startHand(fig, heroTarget(token));
    } else if (fig && stopHand && !fig.querySelector('.hand-layer')) {
      // lobby was redrawn: move the running hand layer onto the new figure
      stopHand();
      const { startHand } = await import('./hand');
      stopHand = startHand(fig, heroTarget(token));
    }
  } else {
    dispose3d();
    slot.replaceChildren(renderBoard(heroGame));
  }
}
function heroToggle() {
  const set = (v: '2d' | '3d') => (ev: Event) => {
    ev.preventDefault();
    if ((v === '3d') === prefers3d()) return;
    localStorage.setItem('kifora.view', v);
    paintHero(renderToken);
  };
  const on = prefers3d();
  return h('div', { class: 'view-toggle hero-toggle', role: 'group', 'aria-label': 'Board view' },
    h('button', { type: 'button', 'aria-pressed': String(on), onclick: set('3d') }, '3D'),
    h('button', { type: 'button', 'aria-pressed': String(!on), onclick: set('2d') }, '2D'));
}

let lobbySig = '';
async function viewLobby(token: number, quiet = false) {
  const again = () => (pollTimer = window.setTimeout(() => token === renderToken && viewLobby(token, true), pollDelay(net.id === 'local' ? 15000 : 30000)));
  if (!quiet) {
    lobbySig = '';
    shell(skeleton());
  }
  let lobby: LobbyView;
  let duels: { id: number; status: string; moveCount: number }[] = [];
  try {
    const [l, d] = await Promise.all([
      fetchLobby(net),
      qrender(net, 'api/duels', ARCADE_PATH).then((t) => JSON.parse(t).duels as typeof duels).catch(() => []),
    ]);
    lobby = l;
    duels = d;
  } catch (e: any) {
    if (quiet) return void again(); // keep what is on screen; try again later
    if (token === renderToken) shell(errorPanel(String(e.message), () => viewLobby(token)));
    return;
  }
  if (token !== renderToken) return;
  // background refresh: only redraw when something on chain actually changed
  const sig = JSON.stringify({ ...lobby, now: 0, duels: duels.length }); // `now` is the block time and changes every fetch
  if (quiet && sig === lobbySig) return void again();
  lobbySig = sig;

  const open = lobby.matches.filter((m) => m.status === 'open');
  const live = lobby.matches.filter((m) => m.status === 'active');
  const done = lobby.matches.filter((m) => m.status === 'finished').slice(0, 8);
  const paid = lobby.matches.reduce((s, m) => s + (m.status === 'finished' ? m.payout : 0), 0);
  // a game counts as "live" only if someone moved in the last 15 minutes;
  // otherwise the hero replays the longest finished game on chain
  const playing = live.find((m) => lobby.now - m.lastMoveAt < 15 * 60);
  const longest = [...lobby.matches].filter((m) => m.status === 'finished').sort((a, b) => (b.moveCount ?? 0) - (a.moveCount ?? 0))[0];
  const featured = playing ?? longest ?? live[0];
  const replaying = !playing && !!longest;
  // no Go game to show yet (e.g. a fresh deployment): replay the longest finished Atari Duel instead
  const duelHero = featured ? undefined : [...duels].filter((d) => d.status === 'finished' && d.moveCount > REPLAY_START).sort((a, b) => b.moveCount - a.moveCount)[0];
  const moves = lobby.matches.reduce((s, m) => s + (m.moveCount ?? 0), 0) + duels.reduce((s, d) => s + (d.moveCount ?? 0), 0);
  const games = lobby.matches.filter((m) => m.status !== 'open').length + duels.filter((d) => d.status !== 'open').length;

  const hero = h('section', { class: 'hero' },
    h('div', { class: 'hero-copy' },
      h('p', { class: 'kicker' }, 'The game of Go · on Gno.land'),
      h('h1', {}, 'Every stone is a ', h('em', {}, 'transaction'), '.'),
      h('p', { class: 'lede' },
        'Challenge anyone to a game of Go. The realm enforces captures, ko and suicide, holds the stakes, and pays the winner the moment both players agree on the count.'),
      h('div', { class: 'cta-row' },
        h('a', { class: 'btn', href: '#/new' }, 'Open a challenge'),
        h('a', { class: 'btn ghost', href: '#/how' }, 'How it works')),
      w.detect() ? null : walletHelp(),
      h('dl', { class: 'ledger' },
        h('div', {}, h('dt', {}, 'Games played'), h('dd', {}, String(games))),
        h('div', {}, h('dt', {}, 'Stones on chain'), h('dd', {}, String(moves))),
        h('div', {}, h('dt', {}, 'Paid to winners'), h('dd', {}, formatGnot(paid).replace('Friendly', '0 GNOT'))))),
    h('figure', { class: 'hero-board' },
      featured ? h('a', { href: `#/game/${featured.id}`, 'aria-label': `Open game ${featured.id}`, class: 'hero-link' }, h('div', { class: 'board-slot hero-slot', 'data-id': featured.id }))
        : duelHero ? h('a', { href: `#/atari/${duelHero.id}`, 'aria-label': `Open Atari Duel ${duelHero.id}`, class: 'hero-link' }, h('div', { class: 'board-slot hero-slot', 'data-duel': duelHero.id }))
        : emptyBoardArt(),
      h('figcaption', {},
        (featured || duelHero) && canWebGL() ? heroToggle() : null,
        h('span', { class: 'hero-cap' }, duelHero ? `Replay · Atari Duel #${duelHero.id}` : featured ? (replaying ? `Replay · Game #${featured.id}` : `Game #${featured.id} · ${featured.status === 'active' ? 'live now' : featured.result}`) : 'An empty board, waiting for the first stone.'))),
  );

  const openList = h('section', { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Open challenges'), h('a', { href: '#/new', class: 'link' }, 'Create one →')),
    open.length
      ? h('ul', { class: 'rows' }, ...open.map(openRow))
      : h('p', { class: 'empty' }, 'No one is waiting at a board. ', h('a', { href: '#/new' }, 'Be the first to sit down.')));

  const liveList = h('section', { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Live games')),
    live.length ? h('div', { class: 'cards' }, ...live.map(gameCard)) : h('p', { class: 'empty' }, 'No games in progress right now.'));

  const results = h('section', { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Recent results')),
    done.length
      ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, 'Black'), h('th', {}, 'White'), h('th', {}, 'Result'), h('th', {}, 'Paid'))),
          h('tbody', {}, ...done.map((m) => h('tr', {},
            h('td', {}, h('a', { href: `#/game/${m.id}` }, String(m.id))),
            h('td', { class: 'mono' }, shortAddr(m.black)),
            h('td', { class: 'mono' }, shortAddr(m.white)),
            h('td', {}, h('span', { class: 'seal-text' }, m.result ?? '')),
            h('td', {}, m.payout ? formatGnot(m.payout) : '—'))))))
      : h('p', { class: 'empty' }, 'Finished games will appear here with their result and payout.'));

  const ladder = [...lobby.ladder].sort((a, b) => b.rating - a.rating).slice(0, 10);
  const ladderBlock = h('section', { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Ladder')),
    ladder.length
      ? h('ol', { class: 'ladder' }, ...ladder.map((p, i) => h('li', {},
          h('span', { class: 'rank' }, String(i + 1).padStart(2, '0')),
          h('span', { class: 'mono' }, shortAddr(p.addr)),
          h('span', { class: 'rating' }, String(p.rating)),
          h('span', { class: 'wl' }, `${p.wins}–${p.losses}`))))
      : h('p', { class: 'empty' }, 'Ratings start at 1500 after your first finished game.'));

  const hall = h('section', { class: 'block hall-strip' },
    h('div', { class: 'block-head' }, h('h2', {}, 'More tables'), h('a', { href: '#/games', class: 'link' }, 'All games →')),
    h('div', { class: 'game-grid compact-grid' }, ...GAMES.filter((g) => g.id !== 'go').slice(0, 4).map((g) => arcade.gameTile(ctx, g, true))));
  shell(hero, hall, h('div', { class: 'columns' }, h('div', {}, openList, liveList, results), h('aside', {}, ladderBlock, sideNote())));

  // fill boards (hero + live cards) with real positions
  const slots = Array.from(document.querySelectorAll<HTMLElement>('.board-slot'));
  await Promise.all(slots.map(async (slot) => {
    try {
      const isDuel = !!slot.dataset.duel;
      const g: GameView = isDuel
        ? JSON.parse(await qrender(net, `api/duel/${slot.dataset.duel}`, ARCADE_PATH))
        : await fetchGame(net, Number(slot.dataset.id));
      if (token !== renderToken) return;
      if (slot.classList.contains('hero-slot')) {
        heroLabel = isDuel ? 'Atari Duel' : 'Game';
        if ((replaying || isDuel) && (g.moves?.length ?? 0) > REPLAY_START) {
          heroFull = g;
          heroK = REPLAY_START;
          heroGame = positionAfter(g, heroK);
          heroCaption();
          startReplay2d(token);
        } else {
          heroFull = null;
          heroGame = g;
        }
        await paintHero(token);
      } else slot.replaceChildren(renderBoard(g, { compact: slot.closest('.card') != null }));
    } catch {
      slot.replaceChildren(emptyBoardArt());
    }
  }));
  again();
}

function walletHelp() {
  return h('p', { class: 'wallet-help small' },
    'To play, install the ', h('a', { class: 'link', href: 'https://adena.app', target: '_blank', rel: 'noopener' }, 'Adena wallet'),
    ...(net.id === 'onyx' ? [' and get free testnet GNOT from the ', h('a', { class: 'link', href: 'https://faucet.gno.land', target: '_blank', rel: 'noopener' }, 'faucet'), '.']
      : net.id === 'mainnet' ? [' with a little GNOT on Gno.land mainnet (a friend can send you some; a move costs about 0.1 GNOT).'] : ['.']));
}

function sideNote() {
  return h('section', { class: 'block note' },
    h('p', { class: 'kicker' }, 'Why on chain?'),
    h('p', {}, 'No server decides who won. The rules engine is a public Gno package, every move is signed by its player, and the record exports as SGF for any Go program to replay.'));
}

function emptyBoardArt() {
  const blank: GameView = { size: 9, board: '.'.repeat(81), moves: [] } as unknown as GameView;
  return renderBoard(blank);
}

function openRow(m: MatchHead) {
  const mine = m.creator === w.wallet.address;
  const reserved = m.invitee && m.invitee !== w.wallet.address;
  return h('li', { class: 'row' },
    h('span', { class: 'row-id' }, `#${m.id}`),
    h('span', { class: 'row-main' },
      h('strong', {}, `${m.size}×${m.size}`), ' · komi ', m.komi, ' · host plays ', m.colorChoice,
      h('span', { class: 'muted' }, ` · ${formatDuration(m.timeoutSec)} per move · by `), h('span', { class: 'mono' }, shortAddr(m.creator)),
      m.invitee ? h('span', { class: 'tag' }, `for ${shortAddr(m.invitee)}`) : null),
    h('span', { class: 'stake' }, formatGnot(m.stake)),
    mine
      ? h('button', { class: 'btn small ghost', onclick: async () => (await sendTx(`Cancel #${m.id}`, 'Cancel', [String(m.id)])) && route() }, 'Cancel')
      : h('button', {
          class: 'btn small',
          disabled: reserved ? true : null,
          title: reserved ? 'Reserved for another player' : null,
          onclick: async () => {
            if (await sendTx(`Accept #${m.id}`, 'Accept', [String(m.id)], m.stake)) location.hash = `#/game/${m.id}`;
          },
        }, m.stake ? `Accept · ${formatGnot(m.stake)}` : 'Accept'));
}

function gameCard(m: MatchHead) {
  return h('a', { class: 'card', href: `#/game/${m.id}` },
    h('div', { class: 'board-slot', 'data-id': m.id }),
    h('div', { class: 'card-meta' },
      h('span', {}, `#${m.id} · ${m.size}×${m.size}`),
      h('span', { class: 'muted' }, m.phase === 'scoring' ? 'counting' : `move ${(m.moveCount ?? 0) + 1} · ${m.toMove}`)));
}

// ---------- game ----------
let pending: { x: number; y: number; c: 'b' | 'w' } | null = null;
let lastSig = '';
let lastMoveSeen = -1;

// ---------- 3D board (lazy: three.js only loads when a game room opens in 3D) ----------
type Board3DMod = typeof import('./board3d');
let mod3d: Promise<Board3DMod> | null = null;
let b3: import('./board3d').Board3D | null = null;
let b3Id = -1;
let b3Key = '';
let stopHand: (() => void) | null = null;
const load3d = () => (mod3d ??= import('./board3d'));
function prefers3d(): boolean {
  const v = localStorage.getItem('kifora.view');
  if (v === '2d') return false;
  return canWebGL();
}
let webglOk: boolean | null = null;
function canWebGL(): boolean {
  if (webglOk == null) {
    try {
      const c = document.createElement('canvas');
      webglOk = !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      webglOk = false;
    }
  }
  return webglOk;
}
function dispose3d() {
  stopHand?.();
  stopHand = null;
  b3?.dispose();
  b3 = null;
  b3Id = -1;
  b3Key = '';
}

let lostNoticeShown = false;
async function viewGame(id: number, token: number, quiet = false) {
  if (!quiet) shell(skeleton());
  let g: GameView;
  try {
    g = await fetchGame(net, id);
  } catch (e: any) {
    if (token !== renderToken) return;
    if (quiet) {
      // keep the board on screen and reconnect quietly; say so once
      if (!lostNoticeShown) toast('err', 'Lost contact with the chain for a moment. Your game is safe; reconnecting…', 6000);
      lostNoticeShown = true;
      pollTimer = window.setTimeout(() => token === renderToken && viewGame(id, token, true), pollDelay(10000));
      return;
    }
    shell(errorPanel(String(e.message), () => viewGame(id, token)));
    return;
  }
  if (lostNoticeShown && !rpcFailing()) {
    lostNoticeShown = false;
    toast('ok', 'Reconnected.');
  }
  if (token !== renderToken) return;
  if (pending && g.board && g.board[pending.y * g.size + pending.x] !== '.') pending = null;
  const sig = JSON.stringify({ ...g, now: 0 }) + JSON.stringify(pending) + w.wallet.address;
  const schedule = () => {
    if (g.status === 'active' || g.status === 'open') {
      pollTimer = window.setTimeout(() => token === renderToken && viewGame(id, token, true), pollDelay(net.id === 'local' ? 2500 : 10000));
    }
  };
  if (quiet && sig === lastSig) return schedule();
  lastSig = sig;
  const moveCount = g.moves?.length ?? 0;
  const animateLast = lastMoveSeen >= 0 && moveCount > lastMoveSeen;
  lastMoveSeen = moveCount;

  const me = w.wallet.address;
  currentMoves = g.moves?.length ?? 0;
  const myColor: 'b' | 'w' | null = me === g.black ? 'b' : me === g.white ? 'w' : null;
  const active = g.status === 'active';
  const playing = active && g.phase === 'playing';
  const scoring = active && g.phase === 'scoring';
  const myTurn = playing && myColor != null && g.toMove?.[0] === myColor;
  const idS = String(id);

  const refresh = () => viewGame(id, token, true);
  const boardOpts: import('./board3d').Board3DOptions = {
    ghost: (myTurn && !pending) || (scoring && myColor) ? myColor : null,
    scoring,
    pending,
    animateLast,
    onPick: async (coord: string, x: number, y: number) => {
      if (scoring) {
        if (await sendTx(`Toggle ${coord}`, 'MarkDead', [idS, coord])) refresh();
        return;
      }
      pending = { x, y, c: myColor! };
      refresh();
      const ok = await sendTx(`Play ${coord}`, 'Play', [idS, coord]);
      if (!ok) pending = null;
      refresh();
    },
  };
  const use3d = prefers3d();
  let board: Element;
  if (use3d) {
    const { Board3D } = await load3d();
    if (token !== renderToken) return;
    if (b3 && b3Id !== id) dispose3d();
    if (!b3) {
      b3 = new Board3D(g, boardOpts);
      b3Id = id;
    } else b3.update(g, boardOpts);
    board = b3.el;
  } else {
    dispose3d();
    board = renderBoard(g, boardOpts);
  }
  const setView = (v: '2d' | '3d') => {
    localStorage.setItem('kifora.view', v);
    lastSig = '';
    refresh();
  };
  const viewToggle = canWebGL()
    ? h('div', { class: 'view-toggle', role: 'group', 'aria-label': 'Board view' },
        h('button', { type: 'button', 'aria-pressed': String(use3d), onclick: () => !use3d && setView('3d') }, '3D'),
        h('button', { type: 'button', 'aria-pressed': String(!use3d), onclick: () => use3d && setView('2d') }, '2D'))
    : null;

  const status = statusLine(g, myColor);
  const players = h('div', { class: 'players' }, playerCard(g, 'black'), playerCard(g, 'white'));

  const actions = h('div', { class: 'actions' });
  if (myColor && playing) {
    actions.append(
      h('button', { class: 'btn ghost', disabled: !myTurn || null, onclick: async () => (await sendTx('Pass', 'Pass', [idS])) && refresh() }, 'Pass'),
      h('button', { class: 'btn ghost danger', onclick: async () => confirm('Resign this game? Your stake goes to your opponent.') && (await sendTx('Resign', 'Resign', [idS])) && refresh() }, 'Resign'),
    );
  }
  if (myColor && scoring) {
    const accepted = g.accepted?.[myColor === 'b' ? 'black' : 'white'];
    actions.append(
      h('button', { class: 'btn', disabled: accepted || null, onclick: async () => (await sendTx('Accept score', 'AcceptScore', [idS])) && refresh() }, accepted ? 'Score accepted' : 'Accept score'),
      h('button', { class: 'btn ghost', onclick: async () => (await sendTx('Resume play', 'Resume', [idS])) && refresh() }, 'Resume play'),
    );
  }
  const expired = active && g.deadline != null && g.now >= g.deadline;
  if (myColor && expired) {
    actions.append(h('button', { class: 'btn', onclick: async () => (await sendTx('Claim timeout', 'ClaimTimeout', [idS])) && refresh() }, 'Claim timeout'));
  }
  if (g.status === 'open' && g.creator !== me) {
    actions.append(h('button', { class: 'btn', onclick: async () => (await sendTx(`Accept #${id}`, 'Accept', [idS], g.stake)) && refresh() }, g.stake ? `Accept · ${formatGnot(g.stake)}` : 'Accept challenge'));
  }
  if (!myColor && active) actions.append(h('p', { class: 'muted small' }, me ? 'You are spectating this game.' : 'Spectating. Connect the wallet of a player to move.'));
  if (!w.detect()) actions.append(walletHelp());

  const moves = (g.moves ?? []).map((mv, i) => h('li', { class: mv.c === 'B' ? 'mb' : 'mw' },
    h('span', { class: 'n' }, String(i + 1)), mv.p, mv.cap ? h('span', { class: 'cap' }, `×${mv.cap}`) : null));
  const moveList = h('ol', { class: 'moves', 'aria-label': 'Move record' }, ...moves);

  const sgfBtn = g.sgf
    ? h('a', { class: 'link', download: `kifora-${id}.sgf`, href: URL.createObjectURL(new Blob([g.sgf.replace(/AP\[[^\]]*\]/, 'AP[Kifora:1]')], { type: 'application/x-go-sgf' })) }, 'Download SGF')
    : null;

  const side = h('aside', { class: 'game-side' },
    h('p', { class: 'kicker' }, `Game #${id} · ${g.size}×${g.size} · komi ${g.komi} · ${formatGnot(g.stake)}`),
    status, players, actions,
    scoring ? h('p', { class: 'hint' }, 'Counting: click a group to mark it dead or alive. Any change clears both approvals.') : null,
    myTurn && !pending ? h('p', { class: 'hint' }, 'Your move. Click a point, or focus the board and use the arrow keys and Enter. ', h('span', { class: 'muted' }, `Network cost ≈ ${(w.gasFor(currentMoves).gasFee / 1e6).toFixed(3)} GNOT fee + ~0.07 GNOT storage deposit.`)) : null,
    h('div', { class: 'record' }, h('div', { class: 'block-head' }, h('h3', {}, `Record · ${moves.length}`), sgfBtn), moveList),
    h('p', { class: 'small' }, h('a', { href: gnowebUrl(net, `game/${id}`), target: '_blank', rel: 'noopener', class: 'link' }, 'Same game on gnoweb ↗')),
  );

  const stage = h('section', { class: 'stage' },
    h('div', { class: `board-wrap${myTurn ? ' your-turn' : ''}${use3d ? ' is-3d' : ''}` }, board),
    h('div', { class: 'stage-foot' }, viewToggle, use3d ? h('span', { class: 'muted small' }, matchMedia('(pointer: coarse)').matches ? 'Drag to turn · pinch to zoom' : 'Drag to turn the board · scroll to zoom') : null));
  const active0 = document.activeElement;
  const wasFocused = active0?.classList.contains('goban') || !!active0?.closest?.('.board3d');
  shell(h('div', { class: 'game' }, stage, side));
  if (wasFocused) (document.querySelector('.goban, .board3d canvas') as HTMLElement | null)?.focus();
  moveList.scrollTop = moveList.scrollHeight;

  // live countdown
  window.clearInterval(tickTimer);
  const clockEls = document.querySelectorAll<HTMLElement>('[data-deadline]');
  const skew = Date.now() / 1000 - g.now;
  const tick = () => clockEls.forEach((c) => {
    const left = Number(c.dataset.deadline) - (Date.now() / 1000 - skew);
    c.textContent = left > 0 ? formatDuration(left) : 'time expired';
    c.classList.toggle('low', left < 60);
  });
  tick();
  tickTimer = window.setInterval(tick, 1000);

  schedule();
}

function statusLine(g: GameView, myColor: 'b' | 'w' | null) {
  let text = '';
  let cls = 'status';
  if (g.status === 'open') text = 'Waiting for an opponent.';
  else if (g.status === 'cancelled') text = 'This challenge was withdrawn.';
  else if (g.status === 'finished') {
    cls += ' final';
    const how = g.result?.endsWith('+R') ? 'by resignation' : g.result?.endsWith('+T') ? 'on time' : 'on the count';
    text = `${g.result} — ${g.winner === g.black ? 'Black' : 'White'} wins ${how}${g.payout ? `, paid ${formatGnot(g.payout)}` : ''}.`;
  } else if (g.phase === 'scoring') {
    text = `Counting — Black ${g.score?.black} · White ${g.score?.white}`;
  } else {
    const yours = myColor && g.toMove?.[0] === myColor;
    text = yours ? 'Your move.' : `${g.toMove === 'black' ? 'Black' : 'White'} to play.`;
    if (yours) cls += ' yours';
  }
  return h('div', { class: cls, role: 'status' }, g.status === 'finished' ? h('span', { class: 'hanko', 'aria-hidden': 'true' }, g.result?.[0] === 'B' ? '黒' : '白') : null, h('span', {}, text));
}

function playerCard(g: GameView, color: 'black' | 'white') {
  const addr = color === 'black' ? g.black : g.white;
  const onMove = g.status === 'active' && (g.phase === 'scoring' ? !g.accepted?.[color] : g.toMove === color);
  const won = g.status === 'finished' && g.winner === addr && !!addr;
  return h('div', { class: `player${onMove ? ' on-move' : ''}${won ? ' won' : ''}` },
    h('span', { class: `chip ${color[0]}`, 'aria-hidden': 'true' }),
    h('div', { class: 'p-main' },
      h('span', { class: 'p-name mono' }, addr ? shortAddr(addr) : 'open seat', addr && addr === w.wallet.address ? h('span', { class: 'tag' }, 'you') : null),
      h('span', { class: 'p-sub' }, `${color} · captures ${g.captures?.[color] ?? 0}${g.phase === 'scoring' && g.accepted?.[color] ? ' · accepted' : ''}`)),
    onMove && g.deadline ? h('span', { class: 'clock mono', 'data-deadline': g.deadline, 'aria-label': 'Time left for this move' }) : null);
}

// ---------- new challenge ----------
function viewNew() {
  const form = h('form', { class: 'panel form', novalidate: true },
    h('p', { class: 'kicker' }, 'New challenge'),
    h('h1', {}, 'Set the board.'),
    fieldset('Board', 'size', [['9', '9×9 · quick'], ['13', '13×13'], ['19', '19×19 · full']], '9'),
    fieldset('You play', 'color', [['random', 'Nigiri (random)'], ['black', 'Black'], ['white', 'White']], 'random'),
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', {}, 'Komi'), h('input', { name: 'komi', value: '7.5', inputmode: 'decimal', pattern: '-?\\d+(\\.5)?', required: true }), h('small', {}, 'Half points only, e.g. 6.5 or 7.5')),
      h('label', { class: 'field' }, h('span', {}, 'Time per move'),
        h('select', { name: 'timeout' }, ...[['10', '10 minutes'], ['60', '1 hour'], ['1440', '1 day'], ['4320', '3 days']].map(([v, l]) => h('option', { value: v, selected: v === '1440' || null }, l))))),
    h('div', { class: 'grid2' },
      h('label', { class: 'field' }, h('span', {}, 'Stake (GNOT)'), h('input', { name: 'stake', value: '0', inputmode: 'decimal', min: '0' }), h('small', {}, '0 for a friendly game. Your opponent matches it; winner takes both.')),
      h('label', { class: 'field' }, h('span', {}, 'Opponent (optional)'), h('input', { name: 'opponent', placeholder: 'g1…', spellcheck: 'false', autocomplete: 'off' }), h('small', {}, 'Leave empty for an open challenge.'))),
    h('p', { class: 'form-error', role: 'alert' }),
    h('div', { class: 'cta-row' }, h('button', { class: 'btn', type: 'submit' }, 'Place challenge on chain'), h('a', { class: 'btn ghost', href: '#/' }, 'Back')),
  );
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const err = form.querySelector('.form-error')!;
    const komi = String(fd.get('komi')).trim();
    const stake = Number(String(fd.get('stake')).trim() || '0');
    const opponent = String(fd.get('opponent')).trim();
    err.textContent = '';
    if (!/^-?\d{1,2}\.5$/.test(komi)) return void (err.textContent = 'Komi must end in .5 (so there are no draws).');
    if (!Number.isFinite(stake) || stake < 0) return void (err.textContent = 'Stake must be zero or a positive number.');
    if (opponent && !/^g1[0-9a-z]{38}$/.test(opponent)) return void (err.textContent = 'Opponent must be a g1… address.');
    const ugnot = Math.round(stake * 1_000_000);
    const btn = form.querySelector('button[type=submit]') as HTMLButtonElement;
    btn.disabled = true;
    const ok = await sendTx('Open challenge', 'Challenge', [String(fd.get('size')), komi, String(fd.get('color')), opponent, String(fd.get('timeout'))], ugnot);
    btn.disabled = false;
    if (ok) location.hash = '#/';
  });
  shell(h('div', { class: 'narrow' }, form));
}

function fieldset(legend: string, name: string, opts: [string, string][], def: string) {
  return h('fieldset', { class: 'seg' }, h('legend', {}, legend),
    ...opts.map(([v, l]) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === def || null }), h('span', {}, l))));
}

// ---------- how it works ----------
function viewHow() {
  const steps: [string, string, string][] = [
    ['Challenge', 'Challenge(size, komi, color, opponent, timeoutMinutes)', 'Pick a board and a time limit. Attach GNOT to set a stake — the realm holds it in escrow.'],
    ['Accept', 'Accept(id)', 'Your opponent matches the stake exactly. Colors are assigned and the clock starts.'],
    ['Play', 'Play(id, "D4")', 'Each stone is a signed transaction. The goban package rejects occupied points, suicide and any repeated position (superko).'],
    ['Count', 'MarkDead · AcceptScore · Resume', 'Two passes start the count. Mark dead groups; when both players accept, area scoring decides and the pot is paid out in the same transaction.'],
    ['Clocks', 'ClaimTimeout(id)', 'If a player lets their move time expire, the opponent claims the game — stakes can never be stranded.'],
  ];
  shell(h('div', { class: 'narrow how' },
    h('p', { class: 'kicker' }, 'How it works'),
    h('h1', {}, 'A Go club with no server in the middle.'),
    h('ol', { class: 'steps' }, ...steps.map(([t, code, body], i) => h('li', {},
      h('span', { class: 'step-n' }, String(i + 1)),
      h('div', {}, h('h3', {}, t), h('code', {}, code), h('p', {}, body))))),
    h('div', { class: 'panel' },
      h('h3', {}, 'Two Gno packages, both public'),
      h('p', {}, h('code', {}, 'p/…/goban'), ' — a stateless rules engine any realm can import: captures, ko, scoring, SGF.'),
      h('p', {}, h('code', {}, 'r/…/kifora'), ' — matches, escrow, clocks, Elo ladder, gnoweb pages and a JSON API that this page reads directly over RPC.'),
      h('p', {}, h('a', { class: 'link', href: gnowebUrl(net), target: '_blank', rel: 'noopener' }, 'Open the realm in gnoweb ↗')))));
}

// ---------- router ----------
// ---------- arcade wiring ----------
async function mountBoard(key: string, g: GameView, opts: Record<string, any>) {
  const use3d = prefers3d();
  let board: Element;
  if (use3d) {
    const { Board3D } = await load3d();
    if (b3 && b3Key === key) b3.update(g, opts);
    else {
      dispose3d();
      b3 = new Board3D(g, opts);
      b3Key = key;
    }
    board = b3.el;
  } else {
    dispose3d();
    board = renderBoard(g, opts);
  }
  const set = (v: '2d' | '3d') => () => {
    if ((v === '3d') === use3d) return;
    localStorage.setItem('kifora.view', v);
    route();
  };
  const foot = canWebGL()
    ? h('div', { class: 'stage-foot' },
        h('div', { class: 'view-toggle', role: 'group', 'aria-label': 'Board view' },
          h('button', { type: 'button', 'aria-pressed': String(use3d), onclick: set('3d') }, '3D'),
          h('button', { type: 'button', 'aria-pressed': String(!use3d), onclick: set('2d') }, '2D')))
    : null;
  return { board, foot, is3d: use3d };
}
const ctx: arcade.Ctx = {
  net, h, shell, skeleton, errorPanel, sendTx, toast: toast as arcade.Ctx['toast'], walletHelp, mountBoard,
  live: (t) => t === renderToken,
  poll: (fn, ms) => {
    window.clearTimeout(pollTimer);
    pollTimer = window.setTimeout(fn, ms);
  },
};

function route() {
  renderToken++;
  dispose3d();
  currentMoves = 0;
  window.clearTimeout(pollTimer);
  window.clearInterval(tickTimer);
  const token = renderToken;
  const hash = location.hash.replace(/^#/, '') || '/';
  const m = /^\/game\/(\d+)$/.exec(hash);
  if (m) {
    pending = null;
    lastSig = '';
    lastMoveSeen = -1;
    viewGame(Number(m[1]), token);
  } else if (hash === '/games') arcade.viewGames(ctx);
  else if (hash === '/atari') arcade.viewAtari(ctx, token);
  else if (/^\/atari\/\d+$/.test(hash)) arcade.viewDuel(ctx, Number(hash.split('/')[2]), token);
  else if (hash === '/hunt') arcade.viewHunt(ctx, token);
  else if (/^\/hunt\/\d+$/.test(hash)) arcade.viewHunt(ctx, token, Number(hash.split('/')[2]));
  else if (hash === '/new') viewNew();
  else if (hash === '/how') viewHow();
  else viewLobby(token);
  window.scrollTo({ top: 0 });
}

window.addEventListener('hashchange', route);
// Adena injects itself after load; re-render header once it appears.
window.addEventListener('load', () => {
  if (w.detect()) route();
});
// expose for debugging / tests
(window as any).__kifora = { fromCoord };
route();
