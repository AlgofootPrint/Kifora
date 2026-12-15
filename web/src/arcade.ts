/* Views for the game hall (#/games), Atari Duel (#/atari, #/atari/:id)
   and Daily Hunt (#/hunt, #/hunt/:n). Reads go to the arcade realm's
   Render API; writes go through the same Adena helper as Kifora Go. */
import { ARCADE_PATH, gnowebUrl, type Network } from './config';
import { shortAddr } from './coords';
import { GAMES, type GameEntry } from './games';
import { pollDelay, qrender } from './rpc';
import type { GameView } from './types';
import { wallet } from './wallet';

type Child = Node | string | null | undefined | false;
export interface Ctx {
  net: Network;
  h: <K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, any>, ...kids: Child[]) => HTMLElementTagNameMap[K];
  shell: (...main: Child[]) => void;
  skeleton: () => HTMLElement;
  errorPanel: (msg: string, retry: () => void) => HTMLElement;
  sendTx: (label: string, func: string, args: string[], send?: number, pkg?: string, moves?: number) => Promise<boolean>;
  toast: (kind: 'ok' | 'err' | 'info', msg: string, ms?: number) => void;
  live: (token: number) => boolean;
  poll: (fn: () => void, ms: number) => void;
  mountBoard: (key: string, g: GameView, opts: Record<string, any>) => Promise<{ board: Element; foot: Element | null; is3d: boolean }>;
  walletHelp: () => HTMLElement;
}

interface DuelHead {
  id: number; bot?: boolean; status: 'open' | 'active' | 'finished'; black: string; white: string; size: number;
  moveCount: number; toMove: 'black' | 'white'; winner: string; reason: string; createdAt: number; lastMoveAt: number;
}
interface DuelView extends DuelHead { now: number; deadline: number; board?: string; moves?: GameView['moves'] }
interface HuntView {
  daily: number; day: number; now: number;
  puzzles: { n: number; title: string; prompt: string; board: string; solvers: number }[];
  leaders: { addr: string; solved: number; streak: number }[];
  me?: { solved: number[]; attempts: number; streak: number; lastDaily: number };
}

const api = async <T>(net: Network, path: string) => JSON.parse(await qrender(net, path, ARCADE_PATH)) as T;
const asGame = (id: number, size: number, board: string, moves: GameView['moves'] = []): GameView =>
  ({ id, size, board, moves, status: 'active' } as unknown as GameView);

const BOT_NAME = 'Kifora bot';
const BOT_GAS_MOVES = 120; // bot replies in the same tx (~35M gas); size gas accordingly

/** Shareable link to a duel (works for whoever opens it). */
export function duelLink(id: number): string {
  return `${location.origin}${location.pathname}${location.search}#/atari/${id}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

function copyButton(c: Ctx, id: number, label = 'Copy invite link', cls = 'btn ghost') {
  const btn = c.h('button', { type: 'button', class: `${cls} copy-btn` }, label) as HTMLButtonElement;
  btn.addEventListener('click', async (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    const ok = await copyText(duelLink(id));
    c.toast(ok ? 'ok' : 'err', ok ? 'Invite link copied — send it to a friend.' : 'Could not copy. Select the link and copy it manually.');
    if (ok) {
      btn.textContent = 'Copied ✓';
      btn.classList.add('copied');
      setTimeout(() => { btn.textContent = label; btn.classList.remove('copied'); }, 1800);
    }
  });
  return btn;
}

function inviteBox(c: Ctx, id: number) {
  const { h } = c;
  const input = h('input', { class: 'invite-url mono', readonly: true, value: duelLink(id), 'aria-label': 'Invite link', onfocus: (e: Event) => (e.target as HTMLInputElement).select() });
  return h('div', { class: 'invite' },
    h('p', { class: 'invite-title' }, 'Invite a friend'),
    h('p', { class: 'muted small' }, 'Anyone who opens this link with an Adena wallet can take the white seat.'),
    h('div', { class: 'invite-row' }, input, copyButton(c, id, 'Copy link', 'btn')));
}

// ---------------- hall ----------------
export function gameTile(c: Ctx, g: GameEntry, compact = false): HTMLElement {
  const { h } = c;
  const live = !!g.href;
  const logo = h('span', { class: 'game-logo', html: g.logo });
  const body = [
    logo,
    h('span', { class: 'game-text' },
      h('span', { class: 'game-name' }, g.name, live ? null : h('span', { class: 'soon' }, 'Coming soon')),
      h('span', { class: 'game-tag' }, g.tagline),
      compact ? null : h('span', { class: 'game-desc' }, g.description),
      h('span', { class: 'game-meta' }, g.meta)),
  ];
  return live
    ? h('a', { class: `game-tile${compact ? ' compact' : ''}`, href: g.href }, ...body, h('span', { class: 'game-go', 'aria-hidden': 'true' }, 'Play →'))
    : h('div', { class: `game-tile soon-tile${compact ? ' compact' : ''}`, 'aria-disabled': 'true' }, ...body);
}

export function viewGames(c: Ctx) {
  const { h } = c;
  const live = GAMES.filter((g) => g.href);
  const soon = GAMES.filter((g) => !g.href);
  c.shell(
    h('section', { class: 'hall-head' },
      h('p', { class: 'kicker' }, 'The Kifora game hall'),
      h('h1', {}, 'Pick a ', h('em', {}, 'table'), '.'),
      h('p', { class: 'lede' }, 'Every game here is refereed by a realm on Gno.land — the rules, the record and the results all live on chain. Three tables are open tonight; more are being built.')),
    h('section', { class: 'block' }, h('div', { class: 'block-head' }, h('h2', {}, 'Open now')), h('div', { class: 'game-grid' }, ...live.map((g) => gameTile(c, g)))),
    h('section', { class: 'block' }, h('div', { class: 'block-head' }, h('h2', {}, 'Coming soon')), h('div', { class: 'game-grid soon-grid' }, ...soon.map((g) => gameTile(c, g)))),
  );
}

// ---------------- Atari Duel ----------------
export async function viewAtari(c: Ctx, token: number) {
  const { h } = c;
  c.shell(c.skeleton());
  let data: { duels: DuelHead[]; leaders: { addr: string; wins: number }[]; botLeaders?: { addr: string; wins: number }[] };
  try {
    data = await api(c.net, 'api/duels');
  } catch (e: any) {
    if (c.live(token)) c.shell(c.errorPanel(String(e.message), () => viewAtari(c, token)));
    return;
  }
  if (!c.live(token)) return;
  const open = data.duels.filter((d) => d.status === 'open');
  const active = data.duels.filter((d) => d.status === 'active');
  const done = data.duels.filter((d) => d.status === 'finished').slice(0, 10);
  const me = wallet.address;
  const openDuel = async () => {
    if (await c.sendTx('Open duel', 'OpenDuel', [], 0, ARCADE_PATH)) {
      const after = await api<{ duels: DuelHead[] }>(c.net, 'api/duels').catch(() => null);
      const mine = after?.duels.find((d) => d.black === wallet.address && d.status === 'open');
      location.hash = mine ? `#/atari/${mine.id}` : '#/atari';
    }
  };
  const playBot = async () => {
    if (await c.sendTx('Start a duel with the bot', 'BotDuel', [], 0, ARCADE_PATH)) {
      const after = await api<{ duels: DuelHead[] }>(c.net, 'api/duels').catch(() => null);
      const mine = after?.duels.find((d) => d.bot && d.black === wallet.address && d.status === 'active');
      location.hash = mine ? `#/atari/${mine.id}` : '#/atari';
    }
  };
  const name = (d: DuelHead, a: string) => (d.bot && a === d.white ? BOT_NAME : shortAddr(a));
  const row = (d: DuelHead) => h('li', { class: 'row' },
    h('span', { class: 'row-id' }, `#${d.id}`),
    h('span', { class: 'row-main' }, d.status === 'open' ? `Waiting for an opponent · by ${shortAddr(d.black)}` : `${name(d, d.black)} vs ${name(d, d.white)} · move ${d.moveCount}`),
    d.status === 'open' && d.black !== me
      ? h('button', { class: 'btn', onclick: async () => (await c.sendTx(`Join duel #${d.id}`, 'JoinDuel', [String(d.id)], 0, ARCADE_PATH)) && (location.hash = `#/atari/${d.id}`) }, 'Join')
      : d.status === 'open'
        ? h('span', { class: 'row-actions' }, copyButton(c, d.id, 'Copy invite'), h('a', { class: 'btn ghost', href: `#/atari/${d.id}` }, 'Open'))
        : h('a', { class: 'btn ghost', href: `#/atari/${d.id}` }, d.status === 'active' && (d.black === me || d.white === me) ? 'Continue' : 'Watch'));
  const leaders = [...data.leaders].sort((a, b) => b.wins - a.wins).slice(0, 10);
  c.shell(
    h('section', { class: 'hall-head with-logo' },
      h('span', { class: 'game-logo big', html: GAMES[1].logo }),
      h('div', {},
        h('p', { class: 'kicker' }, 'Atari Duel · 9×9'),
        h('h1', {}, 'First ', h('em', {}, 'capture'), ' wins.'),
        h('p', { class: 'lede' }, 'Surround one of your opponent’s stones before they surround one of yours. Ko and suicide rules apply; there is no passing. A duel takes about two minutes.'),
        h('div', { class: 'cta-row' }, h('button', { class: 'btn', onclick: openDuel }, 'Challenge a friend'), h('button', { class: 'btn ghost', onclick: playBot }, 'Play the bot'), h('a', { class: 'btn ghost', href: gnowebUrl(c.net, '', ARCADE_PATH), target: '_blank', rel: 'noopener' }, 'Realm on gnoweb ↗')),
        wallet.address || (window as any).adena ? null : c.walletHelp())),
    h('div', { class: 'columns' },
      h('div', {},
        h('section', { class: 'block' }, h('div', { class: 'block-head' }, h('h2', {}, 'Open duels')),
          open.length ? h('ul', { class: 'rows' }, ...open.map(row)) : h('p', { class: 'empty' }, 'No one is waiting. Open a duel and share the link.')),
        h('section', { class: 'block' }, h('div', { class: 'block-head' }, h('h2', {}, 'Being played')),
          active.length ? h('ul', { class: 'rows' }, ...active.map(row)) : h('p', { class: 'empty' }, 'No duels in progress.')),
        h('section', { class: 'block' }, h('div', { class: 'block-head' }, h('h2', {}, 'Recent results')),
          done.length ? h('ul', { class: 'rows' }, ...done.map((d) => h('li', { class: 'row' },
            h('span', { class: 'row-id' }, h('a', { href: `#/atari/${d.id}` }, `#${d.id}`)),
            h('span', { class: 'row-main' }, `${name(d, d.winner)} won by ${d.reason} · ${d.moveCount} moves${d.bot ? ' · vs bot' : ''}`)))) : h('p', { class: 'empty' }, 'Finished duels appear here.'))),
      h('aside', {},
        h('section', { class: 'block' }, h('div', { class: 'block-head' }, h('h2', {}, 'Duel board')),
          leaders.length ? h('ol', { class: 'ladder' }, ...leaders.map((p, i) => h('li', {},
            h('span', { class: 'rank' }, String(i + 1).padStart(2, '0')), h('span', { class: 'mono' }, shortAddr(p.addr)),
            h('span', { class: 'rating' }, String(p.wins)), h('span', { class: 'wl' }, 'wins')))) : h('p', { class: 'empty' }, 'Win a duel against a person to take the first spot.')),
        h('section', { class: 'block' }, h('div', { class: 'block-head' }, h('h2', {}, 'Beat the bot')),
          (data.botLeaders ?? []).length ? h('ol', { class: 'ladder' }, ...[...(data.botLeaders ?? [])].sort((a, b) => b.wins - a.wins).slice(0, 10).map((p, i) => h('li', {},
            h('span', { class: 'rank' }, String(i + 1).padStart(2, '0')), h('span', { class: 'mono' }, shortAddr(p.addr)),
            h('span', { class: 'rating' }, String(p.wins)), h('span', { class: 'wl' }, 'wins')))) : h('p', { class: 'empty' }, 'Nobody has beaten the bot yet.')))),
  );
  c.poll(() => viewAtari(c, token), pollDelay(30000));
}

let duelSig = '';
export async function viewDuel(c: Ctx, id: number, token: number, quiet = false) {
  const { h } = c;
  if (!quiet) {
    duelSig = '';
    c.shell(c.skeleton());
  }
  let d: DuelView;
  try {
    d = await api<DuelView>(c.net, `api/duel/${id}`);
    if ((d as any).error) throw new Error('That duel does not exist.');
  } catch (e: any) {
    if (quiet) return c.poll(() => viewDuel(c, id, token, true), pollDelay(10000));
    if (c.live(token)) c.shell(c.errorPanel(String(e.message), () => viewDuel(c, id, token)));
    return;
  }
  if (!c.live(token)) return;
  const me = wallet.address;
  const sig = JSON.stringify({ ...d, now: 0 }) + me;
  const again = () => d.status !== 'finished' && c.poll(() => viewDuel(c, id, token, true), pollDelay(c.net.id === 'local' ? 2500 : 10000));
  if (quiet && sig === duelSig) return void again();
  duelSig = sig;

  const myColor = me === d.black ? 'b' : me === d.white ? 'w' : null;
  const myTurn = d.status === 'active' && myColor != null && d.toMove[0] === myColor;
  const g = asGame(id, 9, d.board ?? '.'.repeat(81), d.moves);
  const refresh = () => viewDuel(c, id, token, true);
  const { board, foot, is3d } = await c.mountBoard(`duel-${id}`, g, {
    ghost: myTurn ? myColor : null,
    animateLast: quiet,
    onPick: async (coord: string) => {
      if (await c.sendTx(`Play ${coord}`, 'DuelMove', [String(id), coord], 0, ARCADE_PATH, d.moveCount + (d.bot ? BOT_GAS_MOVES : 0))) refresh();
    },
  });
  if (!c.live(token)) return;
  const who = (a: string) => (d.bot && a === d.white ? BOT_NAME : a ? shortAddr(a) + (a === me ? ' (you)' : '') : '—');
  const status = d.status === 'open'
    ? (me === d.black ? 'Waiting for an opponent — send your friend the invite link.' : me ? 'This duel is open — take the white seat.' : 'This duel is open — connect Adena to take the white seat.')
    : d.status === 'finished'
      ? `${who(d.winner)} wins by ${d.reason}.`
      : myTurn ? (d.bot ? 'Your move — the bot answers in the same transaction.' : 'Your move — capture first to win.') : `${d.toMove === 'black' ? 'Black' : 'White'} to play.`;
  const actions = h('div', { class: 'actions' });
  if (d.status === 'open' && me && me !== d.black) actions.append(h('button', { class: 'btn', onclick: async () => (await c.sendTx(`Join duel #${id}`, 'JoinDuel', [String(id)], 0, ARCADE_PATH)) && refresh() }, 'Join as white'));
  if (d.status === 'open' && me === d.black) actions.append(h('button', { class: 'btn ghost', onclick: async () => (await c.sendTx('Cancel duel', 'CancelDuel', [String(id)], 0, ARCADE_PATH)) && (location.hash = '#/atari') }, 'Cancel'));
  if (d.status === 'active' && myColor) {
    actions.append(h('button', { class: 'btn ghost danger', onclick: async () => confirm('Resign this duel?') && (await c.sendTx('Resign', 'ResignDuel', [String(id)], 0, ARCADE_PATH)) && refresh() }, 'Resign'));
    if (!myTurn && d.now >= d.deadline) actions.append(h('button', { class: 'btn', onclick: async () => (await c.sendTx('Claim win', 'ClaimIdle', [String(id)], 0, ARCADE_PATH)) && refresh() }, 'Claim win (opponent idle)'));
  }
  if (!me) actions.append(c.walletHelp());
  const share = d.status === 'open'
    ? (me === d.black ? inviteBox(c, id) : null)
    : d.bot ? null : h('p', { class: 'small' }, copyButton(c, id, 'Copy link to this duel', 'link-btn'));
  const moves = (d.moves ?? []).map((mv, i) => h('li', { class: mv.c === 'B' ? 'mb' : 'mw' }, h('span', { class: 'n' }, String(i + 1)), mv.p, mv.cap ? h('span', { class: 'cap' }, `×${mv.cap}`) : null));
  c.shell(h('div', { class: 'game' },
    h('section', { class: 'stage' }, h('div', { class: `board-wrap${is3d ? ' is-3d' : ''}${myTurn ? ' your-turn' : ''}` }, board), foot),
    h('aside', { class: 'game-side' },
      h('p', { class: 'kicker' }, `Atari Duel #${id} · ${d.bot ? 'vs the bot' : 'first capture wins'}`),
      h('div', { class: `status${myTurn ? ' yours' : ''}${d.status === 'finished' ? ' final' : ''}` }, d.status === 'finished' ? h('span', { class: 'hanko' }, '勝') : null, status),
      h('div', { class: 'players' },
        h('div', { class: `player${d.toMove === 'black' && d.status === 'active' ? ' on-move' : ''}${d.winner && d.winner === d.black ? ' won' : ''}` }, h('span', { class: 'chip b' }), h('div', {}, h('div', { class: 'mono' }, who(d.black)), h('div', { class: 'muted small' }, 'black'))),
        h('div', { class: `player${d.toMove === 'white' && d.status === 'active' ? ' on-move' : ''}${d.winner && d.winner === d.white ? ' won' : ''}` }, h('span', { class: 'chip w' }), h('div', {}, h('div', { class: 'mono' }, who(d.white)), h('div', { class: 'muted small' }, 'white')))),
      actions,
      share,
      h('div', { class: 'record' }, h('div', { class: 'block-head' }, h('h3', {}, `Record · ${moves.length}`)), h('ol', { class: 'moves' }, ...moves)),
      h('p', { class: 'small' }, h('a', { class: 'link', href: '#/atari' }, '← All duels')))));
  again();
}

// ---------------- Daily Hunt ----------------
/** Captures made by black playing (x,y) on a 9x9 board string, or -1 if illegal. */
export function capturesAt(board: string, n: number, x: number, y: number): number {
  const i0 = y * n + x;
  if (board[i0] !== '.') return -1;
  const b = board.split('');
  b[i0] = 'b';
  const nb = (i: number) => {
    const out: number[] = [];
    const cx = i % n, cy = Math.floor(i / n);
    if (cx > 0) out.push(i - 1);
    if (cx < n - 1) out.push(i + 1);
    if (cy > 0) out.push(i - n);
    if (cy < n - 1) out.push(i + n);
    return out;
  };
  const group = (i: number) => {
    const col = b[i];
    const seen = new Set([i]);
    const stack = [i];
    let libs = 0;
    const libSeen = new Set<number>();
    while (stack.length) {
      const j = stack.pop()!;
      for (const k of nb(j)) {
        if (b[k] === '.' && !libSeen.has(k)) { libSeen.add(k); libs++; }
        else if (b[k] === col && !seen.has(k)) { seen.add(k); stack.push(k); }
      }
    }
    return { stones: [...seen], libs };
  };
  let captured = 0;
  const done = new Set<number>();
  for (const k of nb(i0)) {
    if (b[k] !== 'w' || done.has(k)) continue;
    const g = group(k);
    g.stones.forEach((s) => done.add(s));
    if (g.libs === 0) { captured += g.stones.length; g.stones.forEach((s) => (b[s] = '.')); }
  }
  if (captured === 0 && group(i0).libs === 0) return -1; // suicide
  return captured;
}

function bestCapture(board: string, n = 9): number {
  let best = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) best = Math.max(best, capturesAt(board, n, x, y));
  return best;
}

export async function viewHunt(c: Ctx, token: number, pick?: number) {
  const { h } = c;
  c.shell(c.skeleton());
  let data: HuntView;
  try {
    data = await api<HuntView>(c.net, `api/hunt/${wallet.address}`);
  } catch (e: any) {
    if (c.live(token)) c.shell(c.errorPanel(String(e.message), () => viewHunt(c, token, pick)));
    return;
  }
  if (!c.live(token)) return;
  const n = pick && pick >= 1 && pick <= data.puzzles.length ? pick : data.daily;
  const p = data.puzzles[n - 1];
  const solved = new Set(data.me?.solved ?? []);
  const isDaily = n === data.daily;
  let cleared = false;
  const best = bestCapture(p.board);
  const feedback = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' }, 'Black to play. Click the point you think captures the most white stones.');

  const show = async (boardStr: string, mark?: { x: number; y: number }) => {
    const moves = mark ? [{ c: 'B' as const, p: '', x: mark.x, y: mark.y, cap: 0 }] : [];
    const r = await c.mountBoard(`hunt-${n}`, asGame(n, 9, boardStr, moves), {
      ghost: cleared ? null : 'b',
      animateLast: !!mark,
      onPick: async (coord: string, x: number, y: number) => {
        const got = capturesAt(p.board, 9, x, y);
        if (got < best) {
          feedback.textContent = got > 0 ? `${coord} captures ${got} — there’s a bigger prize. Try again.` : `${coord} doesn’t capture anything. Look for a group with one liberty left.`;
          feedback.className = 'hint miss';
          return;
        }
        // correct: show the capture on the board
        cleared = true;
        const cleaned = applyCapture(p.board, x, y);
        feedback.className = 'hint win';
        feedback.textContent = `${coord} — captures ${got}. ${wallet.address ? 'Recording your solve on chain…' : 'Connect Adena to record it on chain and build a streak.'}`;
        await show(cleaned, { x, y });
        if (wallet.address) {
          const ok = await c.sendTx(`Solve #${n}`, 'Solve', [String(n), coord], 0, ARCADE_PATH);
          if (ok) {
            feedback.textContent = `${coord} — solved and recorded on chain.${isDaily ? ' Daily streak updated.' : ''}`;
            setTimeout(() => c.live(token) && viewHunt(c, token, n), 1800);
          }
        }
      },
    });
    stageSlot.className = `board-wrap${r.is3d ? ' is-3d' : ''}`;
    stageSlot.replaceChildren(r.board);
    footSlot.replaceChildren(...(r.foot ? [r.foot] : []));
  };

  const stageSlot = h('div', { class: 'board-wrap' });
  const footSlot = h('div', {});
  const list = h('ol', { class: 'puzzle-list' }, ...data.puzzles.map((q) => h('li', {},
    h('a', { href: `#/hunt/${q.n}`, class: `${q.n === n ? 'current' : ''}`, 'aria-current': q.n === n ? 'page' : null },
      h('span', { class: 'pz-n' }, String(q.n).padStart(2, '0')),
      h('span', { class: 'pz-title' }, q.title, q.n === data.daily ? h('span', { class: 'soon daily' }, 'Today') : null),
      h('span', { class: 'pz-meta' }, solved.has(q.n) ? '✓ solved' : `${q.solvers} solved`)))));
  const leaders = [...data.leaders].sort((a, b) => b.solved - a.solved || b.streak - a.streak).slice(0, 10);
  c.shell(h('div', { class: 'game' },
    h('section', { class: 'stage' }, stageSlot, footSlot),
    h('aside', { class: 'game-side' },
      h('div', { class: 'with-logo small-head' }, h('span', { class: 'game-logo', html: GAMES[2].logo }),
        h('div', {}, h('p', { class: 'kicker' }, `Daily Hunt · puzzle ${n}${isDaily ? ' · today' : ''}`), h('h2', { class: 'status' }, p.title))),
      h('p', {}, p.prompt),
      feedback,
      data.me ? h('p', { class: 'muted small' }, `Your record: ${data.me.solved.length} solved · streak ${data.me.streak} day${data.me.streak === 1 ? '' : 's'}`) : null,
      h('div', { class: 'record' }, h('div', { class: 'block-head' }, h('h3', {}, 'All puzzles')), list),
      leaders.length ? h('div', { class: 'record' }, h('div', { class: 'block-head' }, h('h3', {}, 'Hunters')),
        h('ol', { class: 'ladder' }, ...leaders.map((l, i) => h('li', {}, h('span', { class: 'rank' }, String(i + 1).padStart(2, '0')), h('span', { class: 'mono' }, shortAddr(l.addr)), h('span', { class: 'rating' }, String(l.solved)), h('span', { class: 'wl' }, `streak ${l.streak}`))))) : null,
      h('p', { class: 'small muted' }, 'Answers are checked in your browser first; a correct answer is then recorded on chain by the hall realm.'))));
  await show(p.board);
}

function applyCapture(board: string, x: number, y: number, n = 9): string {
  const b = board.split('');
  b[y * n + x] = 'b';
  const nb = (i: number) => [i % n > 0 ? i - 1 : -1, i % n < n - 1 ? i + 1 : -1, i - n, i + n].filter((k) => k >= 0 && k < n * n);
  for (const k of nb(y * n + x)) {
    if (b[k] !== 'w') continue;
    const seen = new Set([k]);
    const stack = [k];
    let libs = 0;
    while (stack.length) {
      const j = stack.pop()!;
      for (const m of nb(j)) {
        if (b[m] === '.') libs++;
        else if (b[m] === 'w' && !seen.has(m)) { seen.add(m); stack.push(m); }
      }
    }
    if (libs === 0) seen.forEach((s) => (b[s] = '.'));
  }
  return b.join('');
}
