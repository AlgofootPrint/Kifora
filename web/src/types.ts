export type Color = 'black' | 'white';
export type MatchStatus = 'open' | 'active' | 'finished' | 'cancelled';
export type Phase = 'playing' | 'scoring' | 'finished';

export interface MatchHead {
  id: number;
  status: MatchStatus;
  creator: string;
  invitee: string;
  colorChoice: 'black' | 'white' | 'random';
  black: string;
  white: string;
  size: number;
  komi: string;
  stake: number; // ugnot per player
  timeoutSec: number;
  createdAt: number;
  startedAt: number;
  lastMoveAt: number;
  endedAt: number;
  winner: string;
  payout: number;
  ratingDelta: number;
  // lobby extras
  moveCount?: number;
  toMove?: Color;
  phase?: Phase;
  result?: string;
}

export interface MoveView {
  c: 'B' | 'W';
  p: string; // "D4" or "pass"
  x: number;
  y: number;
  cap: number;
}

export interface GameView extends MatchHead {
  now: number;
  /** One char per point: . empty, b/w stones, B/W stones marked dead. */
  board?: string;
  phase?: Phase;
  toMove?: Color;
  captures?: { black: number; white: number };
  accepted?: { black: boolean; white: boolean };
  deadline?: number;
  moves?: MoveView[];
  score?: { black: string; white: string; owner: string };
  sgf?: string;
}

export interface LadderEntry {
  addr: string;
  rating: number;
  wins: number;
  losses: number;
}

export interface LobbyView {
  matches: MatchHead[];
  ladder: LadderEntry[];
  now: number;
}
