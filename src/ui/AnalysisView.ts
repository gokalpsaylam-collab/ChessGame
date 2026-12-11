/**
 * The post-game analysis window: an evaluation graph over the game, each side's accuracy and slips
 * (?! inaccuracy · ? mistake · ?? blunder) and the key moments. A moment opens that position on the board
 * with the better move marked. The review is kept for the game, so the window opens again at once.
 */
import type { Color } from '../core/ChessEngine';
import { analyseGame, winChance, type GameReview, type MoveReview, type Slip } from '../ai/analysis';
import { Analyzer } from '../ai/Analyzer';
import { t } from '../i18n/i18n';
import { esc, h, heading } from './kit';
import { plate } from './window';

export interface AnalysisHost {
  startFen: string;
  /** The game's moves (UCI). */
  moves: string[];
  names: Record<Color, string>;
  /** The opening's name, when the game has one. */
  opening: string | null;
  openModal(content: HTMLElement, onBackdrop?: () => void, cls?: string): void;
  closeModal(): void;
  /** Shows the position the move was played in, with the better move marked. */
  showMoment(m: MoveReview, text: string): void;
}

export const GLYPH: Record<Slip, string> = { inaccuracy: '?!', mistake: '?', blunder: '??' };

/** "12." for White's move, "12…" for Black's. */
export const moveNo = (m: MoveReview) => `${Math.floor(m.ply / 2) + 1}${m.color === 'w' ? '.' : '…'}`;

export class AnalysisPanel {
  private review: { key: string; result: GameReview; rough: boolean } | null = null;
  private run = 0;
  private analyzer: Analyzer | null = null;

  /** Opens the window; the game is studied the first time (a progress bar shows meanwhile). */
  open(host: AnalysisHost): void {
    const key = `${host.startFen}|${host.moves.join(' ')}`;
    const content = h('div', 'analysis');
    content.innerHTML = `${heading(t('analysis.title'))}
      <p class="an-sub">${host.opening ? `<span>${esc(host.opening)}</span>` : ''}<span data-role="an-engine"></span></p>
      <div class="an-progress" role="progressbar" aria-valuemin="0" aria-label="${esc(t('analysis.title'))}"><span class="an-bar"><i></i></span><em data-role="an-step"></em></div>
      <div class="an-body" data-role="an-body" hidden></div>
      <div class="modal-buttons">${plate(t('analysis.close'), { act: 'an-close', icon: 'close' })}</div>`;
    const stop = () => {
      this.run++;   // a study still running stops (it starts again on the next open)
      host.closeModal();
    };
    content.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act], [data-moment]');
      if (!el) return;
      if (el.dataset.act === 'an-close') return stop();
      const ply = el.dataset.moment;
      const m = ply !== undefined ? this.review?.result.moves.find((x) => x.ply === Number(ply)) : undefined;
      if (m) {
        host.closeModal();
        host.showMoment(m, momentText(m));
      }
    });
    host.openModal(content, stop, 'analysis-modal');
    if (this.review?.key === key) return this.paint(content, host, this.review.result, this.review.rough);

    const id = ++this.run;
    const bar = content.querySelector<HTMLElement>('.an-bar i')!;
    const step = content.querySelector<HTMLElement>('[data-role="an-step"]')!;
    const progress = content.querySelector<HTMLElement>('.an-progress')!;
    this.analyzer ??= new Analyzer();
    const engine = this.analyzer;
    void analyseGame(
      host.startFen,
      host.moves,
      (fen) => engine.evaluate(fen),
      (done, total) => {
        if (id !== this.run) return;
        bar.style.width = `${Math.round((done / total) * 100)}%`;
        progress.setAttribute('aria-valuemax', String(total));
        progress.setAttribute('aria-valuenow', String(done));
        step.textContent = t('analysis.progress', { n: Math.min(done + 1, total), total });
      },
      () => id !== this.run,
    ).then((result) => {
      if (!result || id !== this.run) return;
      this.review = { key, result, rough: engine.usingFallback };
      if (content.isConnected) this.paint(content, host, result, engine.usingFallback);
    });
  }

  /** Forgets the review (a new game). */
  reset(): void {
    this.run++;
    this.review = null;
  }

  dispose(): void {
    this.reset();
    this.analyzer?.dispose();
    this.analyzer = null;
  }

  private paint(content: HTMLElement, host: AnalysisHost, r: GameReview, rough: boolean): void {
    content.querySelector<HTMLElement>('.an-progress')!.hidden = true;
    content.querySelector<HTMLElement>('[data-role="an-engine"]')!.textContent = t(rough ? 'analysis.engineRough' : 'analysis.engine');
    const body = content.querySelector<HTMLElement>('[data-role="an-body"]')!;
    const slips = r.moves.filter((m) => m.label === 'mistake' || m.label === 'blunder');
    const moments = (slips.length ? slips : r.moves.filter((m) => m.label === 'inaccuracy')).slice(0, 12);
    const side = (c: Color) => `<div class="an-side" data-side="${c}">
        <p class="an-who"><span class="side-chip side-chip-${c === 'w' ? 'white' : 'black'}" aria-hidden="true"></span><b class="uname">${esc(host.names[c])}</b></p>
        <p class="an-acc"><strong>${r.accuracy[c]}</strong><span>%</span> <em>${esc(t('analysis.accuracy'))}</em></p>
        <ul class="an-counts">${(['inaccuracy', 'mistake', 'blunder'] as Slip[])
          .map((k) => `<li data-k="${k}"><b>${r.counts[c][k]}</b> <span>${esc(t(`analysis.${k}`))}</span> <i aria-hidden="true">${GLYPH[k]}</i></li>`)
          .join('')}</ul>
      </div>`;
    body.innerHTML = `${graph(r)}
      <div class="an-sides">${side('w')}${side('b')}</div>
      <h4 class="an-h">${esc(t('analysis.moments'))}</h4>
      ${
        moments.length
          ? `<ol class="an-moments">${moments
              .map((m) => {
                const label = m.label as Slip;
                return `<li><button type="button" data-moment="${m.ply}" data-k="${label}">
                  <span class="an-move">${esc(moveNo(m))} ${esc(m.san)}<i>${GLYPH[label]}</i></span>
                  <span class="an-label">${esc(t(`analysis.${label}`))}</span>
                  ${m.bestSan ? `<span class="an-better">${esc(t('analysis.better', { move: m.bestSan }))}</span>` : ''}
                </button></li>`;
              })
              .join('')}</ol>`
          : `<p class="an-clean">${esc(t('analysis.clean'))}</p>`
      }`;
    body.hidden = false;
    body.querySelector<HTMLElement>('[data-moment]')?.focus({ preventScroll: true });
  }
}

/** The caption over the board for a moment: "12… Qxd4?? · Blunder. Better: Nf3". */
export function momentText(m: MoveReview): string {
  const label = m.label === 'inaccuracy' || m.label === 'mistake' || m.label === 'blunder' ? m.label : null;
  return `${moveNo(m)} ${m.san}${label ? GLYPH[label] : ''} · ${label ? t(`analysis.${label}`) : t('analysis.good')}${m.bestSan ? '. ' + t('analysis.better', { move: m.bestSan }) : ''}`;
}

/** White's winning chances over the game as a filled curve; the slips are marked and open their moment. */
function graph(r: GameReview): string {
  const W = 600, H = 120, mid = H / 2;
  const n = r.evals.length;
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);
  const y = (i: number) => mid - winChance(r.evals[i]) * (mid - 4);
  const pts = r.evals.map((_, i) => `${x(i).toFixed(1)},${y(i).toFixed(1)}`).join(' ');
  const marks = r.moves
    .filter((m) => m.label === 'inaccuracy' || m.label === 'mistake' || m.label === 'blunder')
    .map((m) => `<circle class="an-dot" data-k="${m.label}" data-moment="${m.ply}" cx="${x(m.ply + 1).toFixed(1)}" cy="${y(m.ply + 1).toFixed(1)}" r="5"><title>${esc(momentText(m))}</title></circle>`)
    .join('');
  return `<figure class="an-graph"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('analysis.graph'))}">
      <rect class="an-black" x="0" y="0" width="${W}" height="${H}"></rect>
      <polygon class="an-white" points="0,${H} ${pts} ${W},${H}"></polygon>
      <line class="an-mid" x1="0" y1="${mid}" x2="${W}" y2="${mid}"></line>
      <polyline class="an-line" points="${pts}"></polyline>
      ${marks}
    </svg></figure>`;
}
