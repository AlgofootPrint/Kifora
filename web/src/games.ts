/* The Kifora game hall: what's playable now and what's coming. Logos are
   inline SVG in the house style — ink, paper, kaya and a vermilion seal. */

export interface GameEntry {
  id: string;
  name: string;
  tagline: string;
  description: string;
  href?: string; // playable when set
  meta: string; // short facts line
  logo: string; // inline SVG
}

const INK = '#15120e';
const KAYA = '#dcb06a';
const SEAL = '#c23b22';
const PAPER = '#f4ebdd';

const frame = (inner: string, bg = KAYA) =>
  `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect x="2" y="2" width="60" height="60" rx="14" fill="${bg}"/>${inner}</svg>`;
const grid = (n: number, from = 12, to = 52, color = 'rgba(21,18,14,.55)') => {
  let s = '';
  const step = (to - from) / (n - 1);
  for (let i = 0; i < n; i++) {
    const p = from + i * step;
    s += `<path d="M${from} ${p}H${to}M${p} ${from}V${to}" stroke="${color}" stroke-width="1.4"/>`;
  }
  return s;
};
const stone = (x: number, y: number, c: 'b' | 'w', r = 7) =>
  c === 'b'
    ? `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x - r * 0.35}" cy="${y - r * 0.35}" r="${r * 0.28}" fill="#fff" opacity=".18"/>`
    : `<circle cx="${x}" cy="${y}" r="${r}" fill="#f7f2e8" stroke="${INK}" stroke-width="1.5"/>`;

export const LOGOS = {
  go: frame(grid(5) + stone(22, 42, 'b', 7.5) + stone(42, 22, 'b', 7.5) + `<path d="M24 40 L40 24" stroke="${SEAL}" stroke-width="2.4" stroke-dasharray="3 3"/>`),
  atari: frame(grid(5) + stone(32, 22, 'b') + stone(22, 32, 'b') + stone(42, 32, 'b') + stone(32, 32, 'w') +
    `<circle cx="32" cy="42" r="5" fill="none" stroke="${SEAL}" stroke-width="2.4"/><path d="M50 10l-6 9h6l-7 10" stroke="${SEAL}" stroke-width="2.6" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`),
  hunt: frame(grid(4, 14, 50) + stone(26, 26, 'w') + stone(38, 26, 'b') + stone(26, 38, 'b') +
    `<circle cx="38" cy="38" r="9" fill="none" stroke="${SEAL}" stroke-width="2.4"/><path d="M38 25v6M38 45v6M25 38h6M45 38h6" stroke="${SEAL}" stroke-width="2.4" stroke-linecap="round"/>`),
  phantom: frame(grid(5, 12, 52, 'rgba(244,235,221,.35)') + stone(22, 22, 'w') +
    `<circle cx="42" cy="42" r="7.5" fill="none" stroke="${PAPER}" stroke-width="1.6" stroke-dasharray="2.5 2.5"/><path d="M36 22c2-5 10-5 12 0" stroke="${SEAL}" stroke-width="2.4" fill="none"/><circle cx="42" cy="22" r="2.2" fill="${SEAL}"/>`, INK),
  cup: frame(`<path d="M20 14h24v8a12 12 0 0 1-24 0z" fill="${INK}"/><path d="M20 17h-6a6 6 0 0 0 6 9M44 17h6a6 6 0 0 1-6 9" stroke="${INK}" stroke-width="2.6" fill="none"/><path d="M29 34h6v8h-6z" fill="${INK}"/><rect x="22" y="42" width="20" height="6" rx="2" fill="${INK}"/><circle cx="32" cy="22" r="4.5" fill="${SEAL}"/>`, KAYA),
  dojo: frame(grid(5) + stone(22, 32, 'b') + `<rect x="34" y="24" width="16" height="14" rx="3" fill="${PAPER}" stroke="${INK}" stroke-width="2"/><circle cx="39" cy="31" r="1.8" fill="${SEAL}"/><circle cx="45" cy="31" r="1.8" fill="${SEAL}"/><path d="M42 24v-5" stroke="${INK}" stroke-width="2"/><circle cx="42" cy="18" r="2" fill="${INK}"/><path d="M36 44h12" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`),
  relay: frame(grid(5) + stone(20, 24, 'b', 6) + stone(28, 24, 'b', 6) + stone(36, 40, 'w', 6) + stone(44, 40, 'w', 6) +
    `<path d="M24 32c4 6 12 6 16 0" stroke="${SEAL}" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M37 29l3 3 3-4" stroke="${SEAL}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
};

export const GAMES: GameEntry[] = [
  {
    id: 'go', name: 'Kifora Go', tagline: 'The full game',
    description: 'Challenge anyone on 9×9, 13×13 or 19×19. Stakes sit in escrow, ko and suicide are enforced on chain, and the winner is paid on the count.',
    href: '#/', meta: '2 players · stakes · Elo ladder', logo: LOGOS.go,
  },
  {
    id: 'atari', name: 'Atari Duel', tagline: 'First capture wins',
    description: 'The way Go is taught to beginners: the first player to capture a stone wins. Challenge a friend with an invite link, or play the on-chain bot any time.',
    href: '#/atari', meta: '2 players or vs bot · 9×9 · ~2 min', logo: LOGOS.atari,
  },
  {
    id: 'hunt', name: 'Daily Hunt', tagline: 'A puzzle a day',
    description: 'Find the move that captures the most stones. Try freely in the browser, then record your solve on chain to build a daily streak.',
    href: '#/hunt', meta: 'Solo · no wallet needed to try', logo: LOGOS.hunt,
  },
  {
    id: 'phantom', name: 'Phantom Go', tagline: 'Play in the dark',
    description: "You only see your own stones. Moves are committed as hashes and revealed later, so the chain referees a game no one can peek at.",
    meta: '2 players · commit–reveal', logo: LOGOS.phantom,
  },
  {
    id: 'cup', name: 'Tavern Cup', tagline: 'Weekly tournament',
    description: 'A Swiss tournament every week: the realm pairs rounds, holds the prize pool in escrow and pays the top three when the last game ends.',
    meta: 'Open entry · prize pool', logo: LOGOS.cup,
  },
  {
    id: 'dojo', name: 'Bot Dojo', tagline: 'Train against realms',
    description: 'Anyone can deploy a Go bot as a realm. Spar against the community’s bots, and watch them fight each other on a public ladder.',
    meta: 'Solo vs bots · open API', logo: LOGOS.dojo,
  },
  {
    id: 'relay', name: 'Pair Relay', tagline: 'Two teams, no talking',
    description: 'Pair Go for the chain: teams of two alternate stones without speaking. Trust your partner, read their plan from the board.',
    meta: '4 players · team play', logo: LOGOS.relay,
  },
];
