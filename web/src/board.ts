import { COLUMNS, starPoints, toCoord } from './coords';
import type { GameView } from './types';

const NS = 'http://www.w3.org/2000/svg';

export interface BoardOptions {
  /** Called with a coordinate like "D4" when the player picks a point. */
  onPick?: (coord: string, x: number, y: number) => void;
  /** Color of the hover/ghost stone; null disables interaction. */
  ghost?: 'b' | 'w' | null;
  /** In scoring mode clicks target stones rather than empty points. */
  scoring?: boolean;
  /** Pending (unconfirmed) move to show translucently. */
  pending?: { x: number; y: number; c: 'b' | 'w' } | null;
  compact?: boolean;
  /** Animate the last stone (only when it is new since the previous draw). */
  animateLast?: boolean;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/**
 * Renders a Go board as SVG. Unit = one grid cell; the viewBox keeps
 * the board crisp at any size. Keyboard: arrows move the cursor,
 * Enter/Space plays, Home/End jump to corners.
 */
export function renderBoard(game: GameView, opts: BoardOptions = {}): SVGSVGElement {
  const n = game.size;
  const board = game.board ?? '.'.repeat(n * n);
  const m = opts.compact ? 0.7 : 1.15; // margin in cells (room for coordinates)
  const span = n - 1 + 2 * m;
  const svg = el('svg', {
    viewBox: `${-m} ${-m} ${span} ${span}`,
    class: `goban size-${n}${opts.compact ? ' compact' : ''}${opts.ghost ? ' interactive' : ''}`,
    role: opts.ghost ? 'grid' : 'img',
    'aria-label': `${n} by ${n} Go board`,
  });

  const defs = el('defs', {});
  defs.innerHTML = `
    <radialGradient id="stone-b" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#4b4a47"/><stop offset=".55" stop-color="#1b1916"/><stop offset="1" stop-color="#070605"/></radialGradient>
    <radialGradient id="stone-w" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#efe9de"/><stop offset="1" stop-color="#c9c0b0"/></radialGradient>
    <filter id="stone-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx=".05" dy=".08" stdDeviation=".06" flood-color="#3a2408" flood-opacity=".45"/></filter>`;
  svg.append(defs);

  svg.append(el('rect', { x: -m, y: -m, width: span, height: span, rx: 0.35, class: 'wood' }));
  const grid = el('g', { class: 'grid' });
  for (let i = 0; i < n; i++) {
    grid.append(el('line', { x1: 0, y1: i, x2: n - 1, y2: i }));
    grid.append(el('line', { x1: i, y1: 0, x2: i, y2: n - 1 }));
  }
  svg.append(grid);
  for (const [x, y] of starPoints(n)) svg.append(el('circle', { cx: x, cy: y, r: n === 19 ? 0.1 : 0.12, class: 'hoshi' }));

  if (!opts.compact) {
    const labels = el('g', { class: 'labels', 'aria-hidden': 'true' });
    for (let i = 0; i < n; i++) {
      for (const [lx, ly, txt] of [
        [i, -m * 0.6, COLUMNS[i]],
        [i, n - 1 + m * 0.6, COLUMNS[i]],
        [-m * 0.6, i, String(n - i)],
        [n - 1 + m * 0.6, i, String(n - i)],
      ] as [number, number, string][]) {
        const t = el('text', { x: lx, y: ly, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
        t.textContent = txt;
        labels.append(t);
      }
    }
    svg.append(labels);
  }

  const owner = game.score?.owner;
  const last = game.moves?.length ? game.moves[game.moves.length - 1] : undefined;
  const stones = el('g', { class: 'stones' });
  for (let i = 0; i < n * n; i++) {
    const x = i % n;
    const y = Math.floor(i / n);
    const ch = board[i];
    if (ch !== '.') {
      const lower = ch.toLowerCase() as 'b' | 'w';
      const dead = ch !== lower;
      const isLast = !!last && last.p !== 'pass' && last.x === x && last.y === y;
      const c = el('circle', {
        cx: x,
        cy: y,
        r: 0.47,
        fill: `url(#stone-${lower})`,
        filter: opts.compact ? '' : 'url(#stone-shadow)',
        class: `stone ${lower}${dead ? ' dead' : ''}${isLast ? ' last' : ''}${isLast && opts.animateLast ? ' fresh' : ''}`,
      });
      stones.append(c);
      if (isLast) stones.append(el('circle', { cx: x, cy: y, r: 0.2, class: `last-mark on-${lower}` }));
    }
    if (owner && (ch === '.' || ch !== ch.toLowerCase()) && owner[i] !== '.') {
      stones.append(el('rect', { x: x - 0.14, y: y - 0.14, width: 0.28, height: 0.28, class: `terr ${owner[i]}` }));
    }
  }
  svg.append(stones);

  if (opts.pending) {
    const p = opts.pending;
    svg.append(el('circle', { cx: p.x, cy: p.y, r: 0.47, fill: `url(#stone-${p.c})`, class: 'stone pending' }));
  }

  if (opts.ghost && opts.onPick) attachInteraction(svg, game, board, opts);
  return svg;
}

function attachInteraction(svg: SVGSVGElement, game: GameView, board: string, opts: BoardOptions) {
  const n = game.size;
  const ghost = el('circle', { cx: -9, cy: -9, r: 0.47, class: `ghost ${opts.ghost}` });
  const cursor = el('rect', { x: -9, y: -9, width: 0.9, height: 0.9, rx: 0.12, class: 'cursor' });
  svg.append(ghost, cursor);
  svg.setAttribute('tabindex', '0');
  let cx = Math.floor(n / 2);
  let cy = Math.floor(n / 2);
  const last = game.moves?.length ? game.moves[game.moves.length - 1] : undefined;
  if (last && last.p !== 'pass') [cx, cy] = [last.x, last.y];

  const legalTarget = (x: number, y: number) => {
    const ch = board[y * n + x];
    return opts.scoring ? ch !== '.' : ch === '.';
  };
  const describe = (x: number, y: number) => {
    const ch = board[y * n + x];
    const what = ch === '.' ? 'empty' : ch.toLowerCase() === 'b' ? 'black stone' : 'white stone';
    return `${toCoord(n, x, y)}, ${what}${ch !== '.' && ch !== ch.toLowerCase() ? ' (marked dead)' : ''}`;
  };
  const showAt = (x: number, y: number, viaKeyboard: boolean) => {
    const ok = legalTarget(x, y);
    ghost.setAttribute('cx', String(ok && !opts.scoring ? x : -9));
    ghost.setAttribute('cy', String(y));
    cursor.setAttribute('x', String(viaKeyboard ? x - 0.45 : -9));
    cursor.setAttribute('y', String(y - 0.45));
    svg.setAttribute('aria-label', `Board cursor at ${describe(x, y)}`);
    svg.dataset.hover = toCoord(n, x, y);
  };
  const toCell = (ev: PointerEvent): [number, number] | null => {
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const p = pt.matrixTransform(ctm.inverse());
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    if (x < 0 || y < 0 || x >= n || y >= n) return null;
    if (Math.hypot(p.x - x, p.y - y) > 0.62) return null;
    return [x, y];
  };
  svg.addEventListener('pointermove', (ev) => {
    const c = toCell(ev);
    if (!c) {
      ghost.setAttribute('cx', '-9');
      svg.style.cursor = 'default';
      return;
    }
    svg.style.cursor = legalTarget(c[0], c[1]) ? 'pointer' : 'not-allowed';
    showAt(c[0], c[1], false);
  });
  svg.addEventListener('pointerleave', () => ghost.setAttribute('cx', '-9'));
  svg.addEventListener('click', (ev) => {
    const c = toCell(ev as PointerEvent);
    if (c && legalTarget(c[0], c[1])) opts.onPick!(toCoord(n, c[0], c[1]), c[0], c[1]);
  });
  svg.addEventListener('focus', () => showAt(cx, cy, true));
  svg.addEventListener('blur', () => cursor.setAttribute('x', '-9'));
  svg.addEventListener('keydown', (ev) => {
    const k = ev.key;
    if (k === 'ArrowLeft') cx = Math.max(0, cx - 1);
    else if (k === 'ArrowRight') cx = Math.min(n - 1, cx + 1);
    else if (k === 'ArrowUp') cy = Math.max(0, cy - 1);
    else if (k === 'ArrowDown') cy = Math.min(n - 1, cy + 1);
    else if (k === 'Home') [cx, cy] = [0, 0];
    else if (k === 'End') [cx, cy] = [n - 1, n - 1];
    else if (k === 'Enter' || k === ' ') {
      ev.preventDefault();
      if (legalTarget(cx, cy)) opts.onPick!(toCoord(n, cx, cy), cx, cy);
      return;
    } else return;
    ev.preventDefault();
    showAt(cx, cy, true);
  });
}
