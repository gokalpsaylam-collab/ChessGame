/**
 * Online match – the match screen's controller for a game played against another person
 * through the server. The server is the authority: this class mirrors its committed state
 * (position, history, clocks, result), plays the local player's move optimistically and
 * rolls back to the server's state when a move is rejected.
 */
import { ChessEngine, type DrawClaim, type MoveResult, type PromotionPiece, type Square } from '../core/ChessEngine';
import type { GameEvent, GameResult, ResultReason } from '../game/GameManager';
import type { MatchController } from '../game/MatchController';
import type { Ack, Color, MatchView, NetStatus, OnlineClient } from './OnlineClient';
import { PHRASE_GAP_MS, type QuickPhrase } from './phrases';

export type WatchCommand = { type: 'match.watch'; code: string } | { type: 'friend.watch'; playerId: string };

export type OnlineNotice =
  | { type: 'rejected'; error: string }
  | { type: 'info' }
  | { type: 'next'; matchId: string }
  | { type: 'phrase'; phrase: QuickPhrase }
  /** The opponent turned this player's draw offer down, or played on. */
  | { type: 'drawDeclined' }
  /** Spectators: a player closed the match to them. */
  | { type: 'watchEnd' };

export class OnlineMatch implements MatchController {
  readonly engine = new ChessEngine();
  readonly isAiThinking = false;
  view: MatchView;
  opponentOnline: boolean;
  net: NetStatus;
  private receivedAt = performance.now();
  private result: GameResult | null = null;
  private listeners = new Set<(e: GameEvent) => void>();
  private noticeListeners = new Set<(n: OnlineNotice) => void>();
  private moveInFlight = false;
  /** When this player's turn began on this device (lag compensation: the thinking time sent with the move). */
  private turnSince = performance.now();
  private turnPly = -1;
  /** While the opponent is gone: from when (performance.now() time) the game can be claimed. */
  private claimLocalAt: number | null = null;
  private off: () => void;

  /** Players: how many watch now (from the view, then from the server's count pushes). */
  spectatorCount = 0;

  /** @param watching  spectators: the command they watch with, by code or by friend (sent again after a reconnect) */
  constructor(
    private client: OnlineClient,
    view: MatchView,
    readonly watching: WatchCommand | null = null,
  ) {
    this.view = view;
    this.spectatorCount = view.watch?.count ?? 0;
    this.net = client.status;
    this.opponentOnline = !!this.opponentOf(view)?.online;
    this.trackTurn(view, performance.now());
    this.rebuild(view);
    this.result = this.resultOf(view);
    this.off = client.on((e) => {
      if (e.type === 'state' && e.match.id === this.view.id) this.apply(e.match, e.receivedAt);
      if (e.type === 'welcome' && e.match?.id === this.view.id) this.apply(e.match, performance.now());
      if (e.type === 'phrase' && e.matchId === this.view.id) this.notify({ type: 'phrase', phrase: e.phrase });
      if (e.type === 'spectators' && e.matchId === this.view.id) {
        this.spectatorCount = e.count;
        this.notify({ type: 'info' });
      }
      if (e.type === 'watch_end' && e.matchId === this.view.id && this.spectating) this.notify({ type: 'watchEnd' });
      if (e.type === 'presence' && e.matchId === this.view.id) {
        this.opponentOnline = e.online;
        this.claimLocalAt = !e.online && e.claimAt != null && e.serverNow != null ? performance.now() + (e.claimAt - e.serverNow) : null;
        this.notify({ type: 'info' });
      }
      if (e.type === 'status') {
        this.net = e.status;
        this.notify({ type: 'info' });
        // back online: make sure nothing was missed while away (a spectator simply watches again)
        if (e.status === 'online' && this.spectating && this.watching) void this.client.send(this.watching).catch(() => undefined);
        else if (e.status === 'online') void this.client.send({ type: 'match.sync', matchId: this.view.id }).catch(() => undefined);
      }
    });
  }

  get id(): string {
    return this.view.id;
  }

  /** Watching someone else's game: no seat, nothing to send but leaving. */
  get spectating(): boolean {
    return this.view.role === 'spectator';
  }

  /** The player on a side (for spectators: white sits at the bottom, black at the top). */
  seat(color: Color) {
    const id = color === 'w' ? this.view.white : this.view.black;
    return id && this.view.opponent?.id === id ? this.view.opponent : id === this.view.creator.id ? this.view.creator : null;
  }

  /** Milliseconds until the game against a disconnected opponent can be claimed (0: now); null when there is nothing to claim. */
  claimInMs(): number | null {
    if (this.spectating || this.view.status !== 'active' || this.result || this.opponentOnline || this.claimLocalAt === null) return null;
    return Math.max(0, this.claimLocalAt - performance.now());
  }

  /** The opponent has been gone long enough: take the win (a draw if this side could not mate) or a draw. */
  claimAbandon(outcome: 'win' | 'draw'): Promise<Ack | null> {
    return this.command('match.claimAbandon', { outcome });
  }

  /** Players: open or close the match to spectators (it is open only while neither player closed it). */
  allowSpectators(allow: boolean): Promise<Ack | null> {
    return this.command('match.spectators', { allow }, false);
  }

  /** Spectators: stop watching. */
  unwatch(): void {
    if (this.spectating) void this.client.send({ type: 'match.unwatch', matchId: this.view.id }, 5000).catch(() => undefined);
  }

  /** Players: this player as the server shows them (rank, MMR, stars). */
  get mine() {
    return this.view.role === 'creator' ? this.view.creator : this.view.opponent;
  }

  get playerColor(): Color {
    return this.view.you ?? 'w';
  }

  get gameResult(): GameResult | null {
    return this.result;
  }

  get opponent() {
    return this.opponentOf(this.view);
  }

  on(l: (e: GameEvent) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  onNotice(l: (n: OnlineNotice) => void): () => void {
    this.noticeListeners.add(l);
    return () => this.noticeListeners.delete(l);
  }

  dispose(): void {
    this.off();
    this.listeners.clear();
    this.noticeListeners.clear();
  }

  /** Milliseconds left on a clock, counting down locally between server updates. */
  clockMs(color: Color): number {
    const c = this.view.clocks;
    if (this.view.status !== 'active' || c.running !== color) return c[color];
    return Math.max(0, c[color] - (performance.now() - this.receivedAt));
  }

  // ───────────────────────── MatchController ─────────────────────────

  isPlayerTurn(): boolean {
    return this.view.status === 'active' && !this.result && !this.moveInFlight && this.view.you === this.engine.turn() && this.clockMs(this.view.you) > 0;
  }

  canPlayerMovePiece(square: Square): boolean {
    const p = this.engine.pieceAt(square);
    return this.isPlayerTurn() && !!p && p.color === this.view.you;
  }

  playerMove(from: Square, to: Square, promotion?: PromotionPiece): MoveResult | null {
    if (!this.canPlayerMovePiece(from)) return null;
    const version = this.view.version;
    const move = this.engine.move(from, to, promotion);
    if (!move) return null;
    this.moveInFlight = true;
    this.emit({ type: 'move', move, by: 'player' });
    this.emit({ type: 'turn', turn: this.engine.turn(), aiThinking: false });
    void this.client
      // how long the player thought here: the server gives the network's share of its clock time back (capped)
      .send({ type: 'match.move', matchId: this.view.id, version, from, to, ...(promotion ? { promotion } : {}), elapsedMs: Math.max(0, Math.round(performance.now() - this.turnSince)) })
      .then((ack) => this.settle(ack))
      .catch(() => this.settle({ type: 'ack', requestId: '', ok: false, error: 'timeout' }));
    return move;
  }

  canTakeBack(): boolean {
    return false;
  }

  takeBack(): boolean {
    return false;
  }

  canRedo(): boolean {
    return false;
  }

  redo(): boolean {
    return false;
  }

  async hint(): Promise<null> {
    return null;
  }

  playerDrawClaims(): DrawClaim[] {
    return this.isPlayerTurn() ? (this.view.claims.filter((c) => c === 'threefold_repetition' || c === 'fifty_moves') as DrawClaim[]) : [];
  }

  playerClaimDraw(claim: DrawClaim): boolean {
    if (!this.playerDrawClaims().includes(claim)) return false;
    void this.command('match.claimDraw', { claim });
    return true;
  }

  async restart(): Promise<void> {
    /* online games are restarted with a rematch */
  }

  abandon(): void {
    /* leaving the screen does not end an online game: the clock keeps running */
  }

  // ───────────────────────── online actions ─────────────────────────

  resign(): Promise<Ack | null> {
    return this.command('match.resign');
  }
  offerDraw(): Promise<Ack | null> {
    return this.command('match.offerDraw');
  }
  acceptDraw(): Promise<Ack | null> {
    return this.command('match.acceptDraw');
  }
  declineDraw(): Promise<Ack | null> {
    return this.command('match.declineDraw');
  }
  private lastSaid = -Infinity;
  /** When the next quick phrase may go (performance.now() time). */
  get phraseReadyAt(): number {
    return this.lastSaid + PHRASE_GAP_MS;
  }
  /** Sends a quick phrase (an id, never text) and says at once whether it went out: too soon or offline,
   *  nothing is sent. A refusal from the server is not shown as an error (the picker simply waits). */
  say(phrase: QuickPhrase): boolean {
    const now = performance.now();
    if (now < this.phraseReadyAt || this.net !== 'online') return false;
    this.lastSaid = now;
    void this.client.send({ type: 'match.say', matchId: this.view.id, phrase }, 5000).catch(() => undefined);
    return true;
  }
  rematch(): Promise<Ack | null> {
    return this.command('match.rematch', {}, false);
  }

  private async command(type: string, extra: Record<string, unknown> = {}, versioned = true): Promise<Ack | null> {
    try {
      const ack = await this.client.send({ type, matchId: this.view.id, ...(versioned ? { version: this.view.version } : {}), ...extra });
      if (!ack.ok && ack.error) this.notify({ type: 'rejected', error: ack.error });
      return ack;
    } catch {
      this.notify({ type: 'rejected', error: 'timeout' });
      return null;
    }
  }

  // ───────────────────────── state sync ─────────────────────────

  private settle(ack: Ack): void {
    this.moveInFlight = false;
    if (!ack.ok) {
      this.notify({ type: 'rejected', error: ack.error ?? 'internal' });
      // the server's state (returned with the rejection) wins; without it, ask for it
      if (ack.match) this.apply(ack.match, performance.now(), true);
      else void this.client.send({ type: 'match.sync', matchId: this.view.id }).then((a) => a.match && this.apply(a.match, performance.now(), true)).catch(() => undefined);
    }
    this.emit({ type: 'turn', turn: this.engine.turn(), aiThinking: false });
  }

  /** Mirrors a committed server state onto the local engine and tells the screen what changed. */
  apply(view: MatchView, receivedAt: number, force = false): void {
    if (view.id !== this.view.id) return;
    if (!force && view.version < this.view.version) return; // an older push arriving late
    const refused = !!view.you && this.view.drawOffer === view.you && !view.drawOffer && view.status === 'active' && (view.moves.length === this.view.moves.length || view.turn === view.you);
    this.view = view;
    if (view.watch) this.spectatorCount = view.watch.count;
    this.receivedAt = receivedAt;
    const opp = this.opponentOf(view);
    if (opp) this.opponentOnline = !!opp.online;
    this.claimLocalAt = view.abandon ? receivedAt + (view.abandon.claimAt - view.serverNow) : this.opponentOnline ? null : this.claimLocalAt;
    this.trackTurn(view, receivedAt);

    const local = this.engine.history().map((m) => m.lan);
    const server = view.moves.map((m) => m.uci);
    const same = (n: number) => server.slice(0, n).every((u, i) => u === local[i]);
    if (server.length === local.length && same(server.length)) {
      // nothing new on the board
    } else if (this.moveInFlight && server.length === local.length - 1 && same(server.length)) {
      // our own move is still on its way: keep it
    } else if (server.length === local.length + 1 && same(local.length)) {
      const move = this.engine.moveUci(server[server.length - 1]);
      if (move) this.emit({ type: 'move', move, by: move.color === view.you ? 'player' : 'ai' });
      else {
        this.rebuild(view);
        this.emit({ type: 'sync' });
      }
    } else {
      this.rebuild(view);
      this.emit({ type: 'sync' });
    }

    if (!this.result && view.status === 'finished') {
      this.result = this.resultOf(view);
      this.emit({ type: 'turn', turn: this.engine.turn(), aiThinking: false });
      if (this.result) this.emit({ type: 'over', result: this.result });
    } else this.emit({ type: 'turn', turn: this.engine.turn(), aiThinking: false });
    if (refused) this.notify({ type: 'drawDeclined' });
    if (view.nextMatchId) this.notify({ type: 'next', matchId: view.nextMatchId });
    this.notify({ type: 'info' });
  }

  /** Notes when a new turn of this player began (its first state on this device). */
  private trackTurn(view: MatchView, at: number): void {
    if (view.status === 'active' && view.you && view.turn === view.you && view.moves.length !== this.turnPly) {
      this.turnPly = view.moves.length;
      this.turnSince = at;
    }
  }

  private rebuild(view: MatchView): void {
    this.engine.reset(view.startFen);
    for (const m of view.moves) this.engine.moveUci(m.uci);
  }

  private resultOf(view: MatchView): GameResult | null {
    if (view.status !== 'finished' || !view.result) return null;
    const winner: Color | null = view.result === '1-0' ? 'w' : view.result === '0-1' ? 'b' : null;
    // a spectator sees the game from white's side
    const outcome = winner === null ? 'draw' : winner === (view.you ?? 'w') ? 'victory' : 'defeat';
    const reason = (view.reason ?? 'agreement') as ResultReason;
    const claimed = reason === 'threefold_repetition' || reason === 'fifty_moves';
    return { winner, reason, outcome, fullMoves: Math.ceil(view.moves.length / 2), claimedBy: claimed ? (view.turn === view.you ? 'player' : 'ai') : undefined };
  }

  private opponentOf(view: MatchView) {
    if (view.role === 'spectator') return (view.black && view.black === view.opponent?.id ? view.opponent : view.black === view.creator.id ? view.creator : null) ?? null;
    return view.role === 'creator' ? view.opponent : view.creator;
  }

  private emit(e: GameEvent): void {
    this.listeners.forEach((l) => l(e));
  }

  private notify(n: OnlineNotice): void {
    this.noticeListeners.forEach((l) => l(n));
  }
}
