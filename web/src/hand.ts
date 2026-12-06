/*
 * Landing-page flourish: an ink-drawn hand in a dark sleeve glides in from
 * the left holding a stone the traditional way (between index and middle
 * finger), snaps it onto the 3D board, and withdraws. Pure SVG + Web
 * Animations API; disabled for prefers-reduced-motion, paused off-screen.
 */

const HAND_SVG = `
<svg viewBox="0 0 360 170" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <defs>
    <radialGradient id="kh-stone" cx="38%" cy="32%" r="70%">
      <stop offset="0" stop-color="#55524d"/><stop offset=".55" stop-color="#151311"/><stop offset="1" stop-color="#050404"/>
    </radialGradient>
    <linearGradient id="kh-skin" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f0d3ae"/><stop offset="1" stop-color="#dcb084"/>
    </linearGradient>
    <linearGradient id="kh-sleeve" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#15120e" stop-opacity="0"/><stop offset=".25" stop-color="#15120e"/><stop offset="1" stop-color="#231d17"/>
    </linearGradient>
  </defs>
  <g class="kh-speed" stroke="#15120e" stroke-linecap="round" fill="none">
    <path d="M10 52 H96" stroke-width="3" opacity=".35"/>
    <path d="M0 86 H78" stroke-width="5" opacity=".25"/>
    <path d="M22 120 H104" stroke-width="2.5" opacity=".3"/>
  </g>
  <!-- sleeve with seal-red cuff -->
  <path d="M0 26 C60 30 112 36 152 48 C162 78 162 100 152 124 C110 136 58 142 0 146 Z" fill="url(#kh-sleeve)"/>
  <path d="M118 40 C126 70 126 108 118 132" stroke="#3a3128" stroke-width="2" fill="none" opacity=".7"/>
  <path d="M142 46 C152 76 152 102 142 126 L156 122 C166 98 166 76 156 50 Z" fill="#c23b22"/>
  <!-- palm / back of hand -->
  <path d="M154 58 C182 50 210 50 236 56 C252 61 254 100 238 106 C210 114 182 113 154 106 Z" fill="url(#kh-skin)" stroke="#15120e" stroke-width="2.6" stroke-linejoin="round"/>
  <!-- curled ring + little finger -->
  <path d="M206 106 C206 118 230 120 234 108" fill="url(#kh-skin)" stroke="#15120e" stroke-width="2.4"/>
  <path d="M184 108 C184 119 204 121 208 110" fill="url(#kh-skin)" stroke="#15120e" stroke-width="2.4"/>
  <!-- thumb tucked along the top -->
  <path d="M176 58 C186 40 216 36 232 46 C236 52 226 58 212 58 Z" fill="url(#kh-skin)" stroke="#15120e" stroke-width="2.4" stroke-linejoin="round"/>
  <!-- index finger (underneath the stone) -->
  <path d="M232 76 L312 79 C324 80 324 95 312 96 L234 96 Z" fill="url(#kh-skin)" stroke="#15120e" stroke-width="2.4" stroke-linejoin="round"/>
  <!-- the stone -->
  <g class="kh-stone"><ellipse cx="326" cy="80" rx="18" ry="16" fill="url(#kh-stone)"/><ellipse cx="320" cy="73" rx="6" ry="3.5" fill="#fff" opacity=".22"/></g>
  <!-- middle finger (on top of the stone) -->
  <path d="M232 58 L318 62 C332 63 332 78 318 79 L234 78 Z" fill="url(#kh-skin)" stroke="#15120e" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M316 65 C322 66 323 73 317 75" stroke="#b98a5f" stroke-width="1.6" fill="none"/>
  <!-- knuckle creases -->
  <path d="M222 62 C226 66 226 72 222 76" stroke="#b98a5f" stroke-width="1.6" fill="none"/>
  <path d="M258 64 C260 67 260 72 258 75" stroke="#b98a5f" stroke-width="1.4" fill="none"/>
</svg>`;

// tip of the stone inside the viewBox, as a fraction of width/height
const TIP_X = 326 / 360;
const TIP_Y = 80 / 170;

export interface HandTarget {
  nudge(): void;
  /** Viewport point where the next stone goes; random spot when absent. */
  aim?(): { x: number; y: number } | null;
  /** Called at the moment the stone touches the board. */
  place?(): void;
}

export function startHand(figure: HTMLElement, board: () => HandTarget | null): () => void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('animate' in Element.prototype)) return () => {};
  const layer = document.createElement('div');
  layer.className = 'hand-layer';
  layer.innerHTML = `<div class="hand-shadow"></div><div class="hand">${HAND_SVG}</div><div class="hand-ripple"></div>`;
  figure.append(layer);
  const hand = layer.querySelector<HTMLElement>('.hand')!;
  const shadow = layer.querySelector<HTMLElement>('.hand-shadow')!;
  const ripple = layer.querySelector<HTMLElement>('.hand-ripple')!;
  const stone = layer.querySelector<SVGGElement>('.kh-stone')!;
  const speed = layer.querySelector<SVGGElement>('.kh-speed')!;

  let stopped = false;
  let visible = true;
  let timer = 0;
  let running: Animation[] = [];
  const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
  io.observe(figure);

  const wait = (ms: number) => new Promise<void>((r) => (timer = window.setTimeout(r, ms)));
  const play = (el: Element, k: Keyframe[], o: KeyframeAnimationOptions) => {
    const a = el.animate(k, { fill: 'forwards', ...o });
    running.push(a);
    return a.finished.catch(() => undefined);
  };

  function place() {
    // aim the stone at a point a little left of the board centre, varied each pass
    const fw = figure.clientWidth;
    const canvas = figure.querySelector('canvas');
    const ch = canvas?.clientHeight || fw * 0.86;
    const w = Math.min(420, Math.max(220, fw * 0.62));
    const h = (w * 170) / 360;
    const p = board()?.aim?.();
    const fr = figure.getBoundingClientRect();
    const tx = p ? p.x - fr.left : fw * (0.42 + Math.random() * 0.16);
    const ty = p ? p.y - fr.top : ch * (0.38 + Math.random() * 0.14);
    hand.style.width = `${w}px`;
    hand.style.left = `${tx - w * TIP_X}px`;
    hand.style.top = `${ty - h * TIP_Y}px`;
    shadow.style.width = `${w * 0.7}px`;
    shadow.style.left = `${tx - w * 0.62}px`;
    shadow.style.top = `${ty + h * 0.18}px`;
    ripple.style.left = `${tx}px`;
    ripple.style.top = `${ty}px`;
    return w;
  }

  async function pass() {
    if (stopped || !visible || document.hidden) return;
    const w = place();
    const off = -(w * 1.25 + figure.getBoundingClientRect().left * 0.35);
    running = [];
    stone.style.opacity = '1';
    layer.classList.add('on');

    // 1. glide in on a gentle arc, sleeve trailing ink strokes
    play(speed, [{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: 'translateX(-40px)' }], { duration: 1100, easing: 'ease-out' });
    play(shadow, [{ opacity: 0, transform: `translate(${off}px, 40px) scale(1.5)` }, { opacity: 0.5, transform: 'translate(0,24px) scale(1.15)' }], { duration: 1150, easing: 'cubic-bezier(.16,1,.3,1)' });
    await play(hand, [
      { opacity: 0, transform: `translate(${off}px, 46px) rotate(9deg)` },
      { opacity: 1, offset: 0.35 },
      { transform: 'translate(-10px, -18px) rotate(-5deg)', offset: 0.8 },
      { opacity: 1, transform: 'translate(0, -22px) rotate(-6deg)' },
    ], { duration: 1150, easing: 'cubic-bezier(.16,1,.3,1)' });
    if (stopped) return;

    // 2. a breath of hesitation, as players do
    await play(hand, [{ transform: 'translate(0, -22px) rotate(-6deg)' }, { transform: 'translate(4px, -28px) rotate(-8deg)' }], { duration: 380, easing: 'ease-in-out' });

    // 3. the snap: wrist drops, stone clicks onto the board
    play(shadow, [{ opacity: 0.5, transform: 'translate(0,24px) scale(1.15)' }, { opacity: 0.7, transform: 'translate(0,4px) scale(.9)' }], { duration: 150, easing: 'cubic-bezier(.5,0,.75,0)' });
    await play(hand, [{ transform: 'translate(4px, -28px) rotate(-8deg)' }, { transform: 'translate(0, 0) rotate(1.5deg)' }], { duration: 150, easing: 'cubic-bezier(.5,0,.75,0)' });
    if (stopped) return;
    const t = board();
    t?.place?.();
    t?.nudge();
    play(ripple, [{ opacity: 0.9, transform: 'translate(-50%,-50%) scale(.2)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(2.6)' }], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'none' });
    play(stone, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: 120 }).then(() => (stone.style.opacity = '0'));
    await wait(260);

    // 4. withdraw, a little lighter now
    play(shadow, [{ opacity: 0.7 }, { opacity: 0, transform: `translate(${off}px, 30px) scale(1.4)` }], { duration: 900, easing: 'cubic-bezier(.7,0,.84,0)' });
    await play(hand, [
      { transform: 'translate(0, 0) rotate(1.5deg)', opacity: 1 },
      { transform: 'translate(-20px, -24px) rotate(-4deg)', offset: 0.3 },
      { transform: `translate(${off}px, 20px) rotate(6deg)`, opacity: 0 },
    ], { duration: 950, easing: 'cubic-bezier(.7,0,.84,0)' });
    layer.classList.remove('on');
    running.forEach((a) => a.cancel());
    running = [];
  }

  (async () => {
    await wait(700);
    while (!stopped) {
      await pass();
      await wait(2200 + Math.random() * 1600);
    }
  })();

  return () => {
    stopped = true;
    window.clearTimeout(timer);
    io.disconnect();
    running.forEach((a) => a.cancel());
    layer.remove();
  };
}
