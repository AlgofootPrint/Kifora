/*
 * A 3D goban rendered with three.js: kaya board with legs, lens-shaped
 * stones, soft shadows and a limited orbit camera. Renders on demand
 * (no idle animation loop) and keeps the same picking/keyboard model as
 * the SVG board so both views behave identically.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { COLUMNS, starPoints, toCoord } from './coords';
import type { GameView } from './types';

export interface Board3DOptions {
  onPick?: (coord: string, x: number, y: number) => void;
  ghost?: 'b' | 'w' | null;
  scoring?: boolean;
  pending?: { x: number; y: number; c: 'b' | 'w' } | null;
  animateLast?: boolean;
  /** Static hero mode: no orbit, gentle pointer parallax only. */
  hero?: boolean;
}

const PAPER = 0xf4ebdd;
const STONE_R = 0.48;
const STONE_H = 0.19; // half thickness: real stones are ~9mm thick on a ~22mm grid
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

// ---------- procedural textures (no image assets) ----------
function woodTop(n: number, margin: number, px = 2048): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, px, px);
  grad.addColorStop(0, '#e2b873');
  grad.addColorStop(0.5, '#dcae66');
  grad.addColorStop(1, '#d3a25a');
  g.fillStyle = grad;
  g.fillRect(0, 0, px, px);
  // straight-grain kaya: many fine, slightly wavy lines
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) {
    const x0 = rnd() * px;
    const amp = 2 + rnd() * 6;
    const freq = 0.002 + rnd() * 0.004;
    g.strokeStyle = `rgba(${120 + rnd() * 40 | 0}, ${72 + rnd() * 30 | 0}, 24, ${0.05 + rnd() * 0.09})`;
    g.lineWidth = 0.6 + rnd() * 2.2;
    g.beginPath();
    for (let y = 0; y <= px; y += 16) {
      const x = x0 + Math.sin(y * freq + i) * amp;
      y === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
  }
  // grid
  const span = n - 1 + 2 * margin;
  const s = px / span;
  const o = margin * s;
  g.strokeStyle = 'rgba(40, 24, 8, 0.88)';
  g.lineWidth = Math.max(2, s * (n === 19 ? 0.045 : 0.035));
  g.lineCap = 'square';
  for (let i = 0; i < n; i++) {
    g.beginPath();
    g.moveTo(o, o + i * s);
    g.lineTo(o + (n - 1) * s, o + i * s);
    g.moveTo(o + i * s, o);
    g.lineTo(o + i * s, o + (n - 1) * s);
    g.stroke();
  }
  g.fillStyle = 'rgba(40, 24, 8, 0.92)';
  for (const [x, y] of starPoints(n)) {
    g.beginPath();
    g.arc(o + x * s, o + y * s, s * (n === 19 ? 0.1 : 0.12), 0, Math.PI * 2);
    g.fill();
  }
  // coordinates in the margin
  g.fillStyle = 'rgba(60, 38, 14, 0.7)';
  g.font = `500 ${Math.round(s * 0.32)}px "IBM Plex Mono", ui-monospace, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < n; i++) {
    g.fillText(COLUMNS[i], o + i * s, o - margin * s * 0.55);
    g.fillText(COLUMNS[i], o + i * s, o + (n - 1) * s + margin * s * 0.55);
    g.fillText(String(n - i), o - margin * s * 0.55, o + i * s);
    g.fillText(String(n - i), o + (n - 1) * s + margin * s * 0.55, o + i * s);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function woodSide(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#cf9d57';
  g.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(110, 66, 22, ${0.03 + Math.random() * 0.05})`;
    g.lineWidth = 0.5 + Math.random() * 2;
    const y = Math.random() * 128;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(170, y + Math.random() * 8 - 4, 340, y + Math.random() * 8 - 4, 512, y);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- the board ----------
export class Board3D {
  readonly el: HTMLDivElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls?: OrbitControls;
  private n: number;
  private black: THREE.InstancedMesh;
  private white: THREE.InstancedMesh;
  private terrB: THREE.InstancedMesh;
  private terrW: THREE.InstancedMesh;
  private ghost: THREE.Mesh;
  private pendingMesh: THREE.Mesh;
  private lastMark: THREE.Mesh;
  private cursor: THREE.LineLoop;
  private dropping: { mesh: THREE.InstancedMesh; index: number; x: number; z: number; t0: number } | null = null;
  private raycaster = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private ro: ResizeObserver;
  private frame = 0;
  private game!: GameView;
  private opts: Board3DOptions = {};
  private cx: number;
  private cy: number;
  private pointer = new THREE.Vector2();
  private disposed = false;
  private io?: IntersectionObserver;
  private onScreen = true;
  private nudgeAt = 0;
  private onVis = () => { if (!document.hidden) this.requestRender(); };
  private onKey = (ev: KeyboardEvent) => this.handleKey(ev);

  constructor(game: GameView, opts: Board3DOptions = {}) {
    this.n = game.size;
    const n = this.n;
    const margin = 0.95;
    const span = n - 1 + 2 * margin;
    this.cx = this.cy = Math.floor(n / 2);

    this.el = document.createElement('div');
    this.el.className = `board3d${opts.hero ? ' hero3d' : ''}`;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.hero });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(PAPER, 0);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('role', opts.hero ? 'img' : 'grid');
    canvas.setAttribute('aria-label', `${n} by ${n} Go board, 3D`);
    this.el.append(canvas);

    // camera: player's view from the bottom edge, slightly raised
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);
    const dist = span * (opts.hero ? 2.35 : n === 9 ? 2.08 : 1.98);
    const polar = opts.hero ? 0.78 : 0.62; // radians from vertical
    this.camera.position.set(0, Math.cos(polar) * dist, Math.sin(polar) * dist);
    this.camera.lookAt(0, -span * 0.04, 0);

    // light: warm key from upper-left (casts shadows), cool sky fill
    this.scene.add(new THREE.HemisphereLight(0xfff6e8, 0xb89a72, 1.25));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.3);
    key.position.set(-span * 0.7, span * 1.6, span * 0.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera as THREE.OrthographicCamera;
    sc.left = sc.bottom = -span * 0.9;
    sc.right = sc.top = span * 0.9;
    sc.near = 1;
    sc.far = span * 5;
    key.shadow.bias = -0.0004;
    key.shadow.radius = 4;
    this.scene.add(key);

    // floor (the page's paper) receives the board shadow
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(span * 8, span * 8), new THREE.ShadowMaterial({ opacity: 0.22, color: 0x4a3112 }));
    floor.rotation.x = -Math.PI / 2;
    const thick = span * (n === 9 ? 0.105 : n === 13 ? 0.085 : 0.07);
    const legH = span * 0.05;
    floor.position.y = -thick - legH;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // board block: top uses the grid texture, sides end-grain
    const side = new THREE.MeshStandardMaterial({ map: woodSide(), roughness: 0.62 });
    const top = new THREE.MeshStandardMaterial({ map: woodTop(n, margin), roughness: 0.55 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(span, thick, span), [side, side, top, side, side, side]);
    box.position.y = -thick / 2;
    box.castShadow = box.receiveShadow = true;
    this.scene.add(box);
    // legs (kuchinashi-style, simplified as tapered cylinders)
    const legMat = new THREE.MeshStandardMaterial({ color: 0xb07a3a, roughness: 0.6 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(span * 0.07, span * 0.05, legH, 20), legMat);
      leg.position.set(sx * span * 0.36, -thick - legH / 2, sz * span * 0.36);
      leg.castShadow = true;
      this.scene.add(leg);
    }

    // stones: one lens geometry, two materials, instanced
    const lens = new THREE.SphereGeometry(STONE_R, 40, 20);
    lens.scale(1, STONE_H / STONE_R, 1);
    const blackMat = new THREE.MeshPhysicalMaterial({ color: 0x141312, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.5 });
    const whiteMat = new THREE.MeshPhysicalMaterial({ color: 0xf2eee4, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25, sheen: 0.3 });
    this.black = new THREE.InstancedMesh(lens, blackMat, n * n);
    this.white = new THREE.InstancedMesh(lens, whiteMat, n * n);
    for (const m of [this.black, this.white]) {
      m.castShadow = m.receiveShadow = true;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(m);
    }
    const sq = new THREE.BoxGeometry(0.26, 0.04, 0.26);
    this.terrB = new THREE.InstancedMesh(sq, new THREE.MeshStandardMaterial({ color: 0x15120e, roughness: 0.5 }), n * n);
    this.terrW = new THREE.InstancedMesh(sq, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), n * n);
    for (const m of [this.terrB, this.terrW]) {
      m.count = 0;
      this.scene.add(m);
    }

    const ghostMat = new THREE.MeshStandardMaterial({ color: 0x15120e, transparent: true, opacity: 0.45, depthWrite: false });
    this.ghost = new THREE.Mesh(lens, ghostMat);
    this.ghost.visible = false;
    this.scene.add(this.ghost);
    this.pendingMesh = new THREE.Mesh(lens, new THREE.MeshStandardMaterial({ color: 0x15120e, transparent: true, opacity: 0.55 }));
    this.pendingMesh.visible = false;
    this.scene.add(this.pendingMesh);

    this.lastMark = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 10, 40), new THREE.MeshStandardMaterial({ color: 0xc23b22, emissive: 0x5a1205, roughness: 0.4 }));
    this.lastMark.rotation.x = -Math.PI / 2;
    this.lastMark.visible = false;
    this.scene.add(this.lastMark);

    const cur = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.45, 0, -0.45), new THREE.Vector3(0.45, 0, -0.45),
      new THREE.Vector3(0.45, 0, 0.45), new THREE.Vector3(-0.45, 0, 0.45),
    ]);
    this.cursor = new THREE.LineLoop(cur, new THREE.LineBasicMaterial({ color: 0xc23b22 }));
    this.cursor.position.y = 0.012;
    this.cursor.visible = false;
    this.scene.add(this.cursor);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, -span * 0.04, 0);
    this.controls.enablePan = false;
    this.controls.enableDamping = !reducedMotion();
    this.controls.dampingFactor = opts.hero ? 0.08 : 0.12;
    this.controls.minPolarAngle = 0.05;
    this.controls.maxPolarAngle = 1.05;
    if (opts.hero) {
      // landing page: free 360° spin, wheel keeps scrolling the page,
      // slow idle turntable that pauses while the visitor holds the board
      this.controls.enableZoom = false;
      this.controls.rotateSpeed = 0.7;
      this.controls.autoRotate = !reducedMotion();
      this.controls.autoRotateSpeed = 0.6;
      let resume = 0;
      this.controls.addEventListener('start', () => {
        window.clearTimeout(resume);
        this.controls!.autoRotate = false;
      });
      this.controls.addEventListener('end', () => {
        window.clearTimeout(resume);
        if (!reducedMotion()) resume = window.setTimeout(() => { this.controls!.autoRotate = true; this.requestRender(); }, 3500);
      });
      // only animate while the hero is on screen
      this.io = new IntersectionObserver(([e]) => { this.onScreen = e.isIntersecting; if (this.onScreen) this.requestRender(); });
      this.io.observe(this.el);
    } else {
      this.controls.minAzimuthAngle = -0.9;
      this.controls.maxAzimuthAngle = 0.9;
      this.controls.minDistance = span * 1.1;
      this.controls.maxDistance = span * 2.8;
      this.controls.zoomToCursor = true;
    }
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.update();

    this.bindPointer(canvas, opts.hero === true);
    canvas.tabIndex = opts.hero ? -1 : 0;
    canvas.addEventListener('keydown', this.onKey);
    canvas.addEventListener('focus', () => this.showCursor(true));
    canvas.addEventListener('blur', () => this.showCursor(false));

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.el);
    document.addEventListener('visibilitychange', this.onVis);
    this.update(game, opts);
  }

  private toWorld(x: number, y: number): [number, number] {
    const h = (this.n - 1) / 2;
    return [x - h, y - h];
  }

  private resize() {
    const w = this.el.clientWidth;
    if (!w) return;
    const h = Math.round(w * (this.opts.hero ? 0.86 : 0.78));
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = 'auto';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  /** Apply a new game state. Cheap: only instance matrices change. */
  update(game: GameView, opts: Board3DOptions = {}) {
    const prevMoves = this.game?.moves?.length ?? -1;
    this.game = game;
    this.opts = { ...opts, hero: this.opts.hero ?? opts.hero };
    const n = this.n;
    const board = game.board ?? '.'.repeat(n * n);
    const m4 = new THREE.Matrix4();
    let nb = 0;
    let nw = 0;
    const last = game.moves?.length ? game.moves[game.moves.length - 1] : undefined;
    const lastIdx = last && last.p !== 'pass' ? last.y * n + last.x : -1;
    let dropTarget: { mesh: THREE.InstancedMesh; index: number; x: number; z: number } | null = null;
    // dead stones: render slightly sunk and faded via a separate translucent pass would be costly;
    // we tint them by scaling down + lowering so they read as "removed".
    for (let i = 0; i < n * n; i++) {
      const ch = board[i];
      if (ch === '.') continue;
      const [wx, wz] = this.toWorld(i % n, Math.floor(i / n));
      const dead = ch !== ch.toLowerCase();
      const s = dead ? 0.62 : 1;
      // tiny deterministic jitter makes the grid feel hand-placed
      const jx = (((i * 9301 + 49297) % 233280) / 233280 - 0.5) * 0.05;
      const jz = (((i * 4271 + 7919) % 104729) / 104729 - 0.5) * 0.05;
      m4.makeScale(s, s, s).setPosition(wx + jx, STONE_H * s, wz + jz);
      const mesh = ch.toLowerCase() === 'b' ? this.black : this.white;
      const idx = mesh === this.black ? nb++ : nw++;
      mesh.setMatrixAt(idx, m4);
      if (i === lastIdx) dropTarget = { mesh, index: idx, x: wx + jx, z: wz + jz };
    }
    this.black.count = nb;
    this.white.count = nw;
    this.black.instanceMatrix.needsUpdate = this.white.instanceMatrix.needsUpdate = true;
    this.black.computeBoundingSphere();
    this.white.computeBoundingSphere();

    // territory
    let tb = 0;
    let tw = 0;
    const owner = game.score?.owner;
    if (owner) {
      for (let i = 0; i < n * n; i++) {
        const ch = board[i];
        if (owner[i] === '.' || (ch !== '.' && ch === ch.toLowerCase())) continue;
        const [wx, wz] = this.toWorld(i % n, Math.floor(i / n));
        m4.makeTranslation(wx, 0.02, wz);
        if (owner[i] === 'b') this.terrB.setMatrixAt(tb++, m4);
        else this.terrW.setMatrixAt(tw++, m4);
      }
    }
    this.terrB.count = tb;
    this.terrW.count = tw;
    this.terrB.instanceMatrix.needsUpdate = this.terrW.instanceMatrix.needsUpdate = true;

    // last-move ring
    if (dropTarget) {
      this.lastMark.position.set(dropTarget.x, STONE_H * 2 + 0.005, dropTarget.z);
      this.lastMark.visible = true;
    } else this.lastMark.visible = false;

    // pending stone
    const p = opts.pending;
    if (p) {
      const [wx, wz] = this.toWorld(p.x, p.y);
      (this.pendingMesh.material as THREE.MeshStandardMaterial).color.set(p.c === 'b' ? 0x15120e : 0xf2eee4);
      this.pendingMesh.position.set(wx, STONE_H, wz);
      this.pendingMesh.visible = true;
    } else this.pendingMesh.visible = false;

    (this.ghost.material as THREE.MeshStandardMaterial).color.set(opts.ghost === 'w' ? 0xffffff : 0x15120e);
    if (!opts.ghost) this.ghost.visible = false;
    this.renderer.domElement.style.cursor = opts.ghost ? 'pointer' : 'grab';

    const moves = game.moves?.length ?? 0;
    if (dropTarget && opts.animateLast && prevMoves >= 0 && moves > prevMoves && !reducedMotion()) {
      this.dropping = { ...dropTarget, t0: performance.now() };
    }
    this.requestRender();
  }

  private legal(x: number, y: number): boolean {
    const ch = (this.game.board ?? '')[y * this.n + x] ?? '.';
    return this.opts.scoring ? ch !== '.' : ch === '.';
  }

  private pick(clientX: number, clientY: number): [number, number] | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.plane, hit)) return null;
    const h = (this.n - 1) / 2;
    const x = Math.round(hit.x + h);
    const y = Math.round(hit.z + h);
    if (x < 0 || y < 0 || x >= this.n || y >= this.n) return null;
    if (Math.hypot(hit.x + h - x, hit.z + h - y) > 0.6) return null;
    return [x, y];
  }

  private bindPointer(canvas: HTMLCanvasElement, hero: boolean) {
    if (hero) {
      // the hero sits inside a link: a drag spins the board, a plain click opens the game
      let start: [number, number] | null = null;
      canvas.style.touchAction = 'pan-y';
      canvas.addEventListener('pointerdown', (ev) => { start = [ev.clientX, ev.clientY]; canvas.style.cursor = 'grabbing'; });
      canvas.addEventListener('pointerup', () => (canvas.style.cursor = 'grab'));
      canvas.addEventListener('click', (ev) => {
        if (start && Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) > 6) {
          ev.preventDefault();
          ev.stopPropagation();
        }
      }, true);
      return;
    }
    let downAt: [number, number] | null = null;
    canvas.addEventListener('pointerdown', (ev) => (downAt = [ev.clientX, ev.clientY]));
    canvas.addEventListener('pointermove', (ev) => {
      if (!this.opts.ghost) return;
      const c = this.pick(ev.clientX, ev.clientY);
      if (c && this.legal(c[0], c[1]) && !this.opts.scoring) {
        const [wx, wz] = this.toWorld(c[0], c[1]);
        this.ghost.position.set(wx, STONE_H, wz);
        this.ghost.visible = true;
        canvas.style.cursor = 'pointer';
        canvas.dataset.hover = toCoord(this.n, c[0], c[1]);
      } else {
        this.ghost.visible = false;
        canvas.style.cursor = c && this.legal(c[0], c[1]) ? 'pointer' : 'grab';
      }
      this.requestRender();
    });
    canvas.addEventListener('pointerleave', () => {
      this.ghost.visible = false;
      this.requestRender();
    });
    canvas.addEventListener('click', (ev) => {
      // ignore clicks that were really orbit drags
      if (downAt && Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 6) return;
      if (!this.opts.ghost || !this.opts.onPick) return;
      const c = this.pick(ev.clientX, ev.clientY);
      if (c && this.legal(c[0], c[1])) this.opts.onPick(toCoord(this.n, c[0], c[1]), c[0], c[1]);
    });
  }

  private showCursor(on: boolean) {
    const [wx, wz] = this.toWorld(this.cx, this.cy);
    this.cursor.position.set(wx, 0.012, wz);
    this.cursor.visible = on && !!this.opts.ghost;
    const free = this.legal(this.cx, this.cy) && !this.opts.scoring;
    this.ghost.visible = on && !!this.opts.ghost && free;
    if (this.ghost.visible) this.ghost.position.set(wx, STONE_H, wz);
    const ch = (this.game.board ?? '')[this.cy * this.n + this.cx] ?? '.';
    const what = ch === '.' ? 'empty' : ch.toLowerCase() === 'b' ? 'black stone' : 'white stone';
    this.renderer.domElement.setAttribute('aria-label', `Board cursor at ${toCoord(this.n, this.cx, this.cy)}, ${what}`);
    this.requestRender();
  }

  private handleKey(ev: KeyboardEvent) {
    if (!this.opts.ghost) return;
    const n = this.n;
    const k = ev.key;
    if (k === 'ArrowLeft') this.cx = Math.max(0, this.cx - 1);
    else if (k === 'ArrowRight') this.cx = Math.min(n - 1, this.cx + 1);
    else if (k === 'ArrowUp') this.cy = Math.max(0, this.cy - 1);
    else if (k === 'ArrowDown') this.cy = Math.min(n - 1, this.cy + 1);
    else if (k === 'Enter' || k === ' ') {
      ev.preventDefault();
      if (this.legal(this.cx, this.cy)) this.opts.onPick?.(toCoord(n, this.cx, this.cy), this.cx, this.cy);
      return;
    } else return;
    ev.preventDefault();
    this.showCursor(true);
  }

  /** Viewport coordinates of an intersection (for aiming the landing hand). */
  screenPoint(x: number, y: number): { x: number; y: number } {
    const [wx, wz] = this.toWorld(x, y);
    this.black.updateMatrixWorld();
    const v = new THREE.Vector3(wx, STONE_H, wz).applyMatrix4(this.black.matrixWorld).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Small jolt, as if a stone was just snapped onto the board. */
  nudge() {
    this.nudgeAt = performance.now();
    this.requestRender();
  }

  focusPoint(x: number, y: number) {
    this.cx = x;
    this.cy = y;
  }

  requestRender() {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderFrame();
    });
  }

  private renderFrame() {
    let again = false;
    if (this.controls?.update()) again = true;
    if (this.dropping) {
      const d = this.dropping;
      const t = Math.min(1, (performance.now() - d.t0) / 320);
      // fall with a small settle: ease-out back
      const e = 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
      const y = STONE_H + (1 - e) * 1.6;
      d.mesh.setMatrixAt(d.index, new THREE.Matrix4().setPosition(d.x, y, d.z));
      d.mesh.instanceMatrix.needsUpdate = true;
      this.lastMark.position.y = y + STONE_H + 0.005;
      if (t < 1) again = true;
      else this.dropping = null;
    }
    if (this.pendingMesh.visible && !reducedMotion()) {
      (this.pendingMesh.material as THREE.MeshStandardMaterial).opacity = 0.35 + 0.25 * (0.5 + 0.5 * Math.sin(performance.now() / 200));
      again = true;
    }
    if (this.nudgeAt) {
      const t = (performance.now() - this.nudgeAt) / 380;
      if (t < 1) {
        this.scene.position.y = -0.16 * Math.exp(-6 * t) * Math.cos(t * 14);
        again = true;
      } else {
        this.scene.position.y = 0;
        this.nudgeAt = 0;
      }
    }
    this.renderer.render(this.scene, this.camera);
    if (again && this.onScreen && !document.hidden) this.requestRender();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.ro.disconnect();
    this.io?.disconnect();
    document.removeEventListener('visibilitychange', this.onVis);
    this.controls?.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => {
        (x as THREE.MeshStandardMaterial).map?.dispose();
        x.dispose();
      });
    });
    this.renderer.dispose();
    this.el.remove();
  }
}
