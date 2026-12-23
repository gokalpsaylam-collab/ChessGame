/**
 * The Tutorial windows: the picker with its LESSONS | PUZZLES tabs, and the windows shown when a
 * lesson is completed or a puzzle solved. Pure builders: the app starts the lesson / puzzle and
 * opens the window (UIManager).
 */
import { LESSONS, type Lesson } from '../progress/lessons';
import { PUZZLES, dailyPuzzle, dayNumber, puzzleSide, type Puzzle } from '../progress/puzzles';
import { dailyStreak } from '../progress/progress';
import { loadPuzzleProgress } from '../progress/puzzleProgress';
import { profiles } from '../profile/ProfileStore';
import { GAME_POINTS } from '../core/balance';
import { getLanguage, t } from '../i18n/i18n';
import { icon } from './icons';
import { h, esc } from './kit';
import { windowHead, footBar, plate, toggle } from './window';

export type TutorialTab = 'lessons' | 'puzzles';

/** "White to move: mate in 2" and the like. */
export function puzzleTask(p: Puzzle): string {
  return t(`puzzle.task.${p.kind}`, { side: t(puzzleSide(p) === 'w' ? 'setup.white' : 'setup.black') });
}

const lang = (): 'tr' | 'en' => (getLanguage() === 'tr' ? 'tr' : 'en');

function pickerBody(tab: TutorialTab): string {
  const done = profiles.get().progress.lessons;
  const solved = loadPuzzleProgress().solved;
  const lessons = tab === 'lessons';
  const count = lessons ? LESSONS.filter((l) => done[l.id]).length : PUZZLES.filter((p) => p.id in solved).length;
  const tabs = toggle('tut-tab', [{ value: 'lessons', label: t('lesson.tabLessons') }, { value: 'puzzles', label: t('lesson.tabPuzzles') }], tab, t('lesson.pickTitle'));
  const rows = lessons
    ? LESSONS.map(
        (l, i) => `<li><button class="mode-opt" data-lesson="${l.id}">
            <span class="mode-no">${i + 1}</span>
            <span class="mode-text"><b>${esc(l.title[lang()])}</b><small>${esc(l.task[lang()])}</small></span>
            <span class="mode-state ${done[l.id] ? 'done' : ''}">${done[l.id] ? `${icon('check')}<span>${esc(t('lesson.done'))}</span>` : `<span>${esc(t('reward.gameShort', { n: GAME_POINTS.tutorial.lessonFirst }))}</span>`}</span>
          </button></li>`,
      )
    : PUZZLES.map(
        (p, i) => `<li><button class="mode-opt" data-puzzle="${p.id}">
            <span class="mode-no">${i + 1}</span>
            <span class="mode-text"><b>${esc(t(`puzzle.kind.${p.kind}`))}</b><small>${esc(puzzleTask(p))}</small></span>
            <span class="mode-state ${p.id in solved ? 'done' : ''}">${p.id in solved ? `${icon('check')}<span>${esc(t(solved[p.id] ? 'puzzle.clean' : 'lesson.done'))}</span>` : ''}</span>
          </button></li>`,
      );
  return `${windowHead(t('lesson.pickKicker'), t(lessons ? 'lesson.pickTitle' : 'lesson.tabPuzzles'), tabs)}
     <div class="w-lessons-body">
       <p class="mp-lead">${esc(t(lessons ? 'lesson.pickLead' : 'puzzle.pickLead'))}</p>
       ${lessons ? '' : dailyCard()}
       <ol class="mode-list w-well">${rows.join('')}</ol>
     </div>
     ${footBar(`<b>${esc(t(lessons ? 'lesson.progress' : 'puzzle.progress', { n: count, total: lessons ? LESSONS.length : PUZZLES.length }))}</b>`, plate(t('common.back'), { act: 'close', icon: 'back' }))}`;
}

/** The puzzle of the day at the top of the Puzzles tab: its task, today's state and the streak. */
function dailyCard(): string {
  const today = dayNumber();
  const p = dailyPuzzle(today);
  const progress = profiles.get().progress;
  const done = (progress.counters['puzzles.dailyLast'] ?? 0) === today;
  const streak = dailyStreak(progress, today);
  return `<button class="daily-card w-well${done ? ' done' : ''}" data-puzzle="${p.id}" data-daily="1">
      <span class="daily-icon" aria-hidden="true">${icon(done ? 'check' : 'sparkle')}</span>
      <span class="daily-text"><small>${esc(t('puzzle.daily'))} · ${esc(t(`puzzle.kind.${p.kind}`))}</small><b>${esc(puzzleTask(p))}</b><em>${esc(t(done ? 'puzzle.dailyDone' : 'puzzle.dailyOpen'))}</em></span>
      ${streak ? `<span class="daily-streak"><b>${streak}</b><small>${esc(t('puzzle.streak', { n: streak }))}</small></span>` : ''}
      ${done ? '' : `<span class="daily-go">${esc(t('puzzle.solve'))}</span>`}
    </button>`;
}

/** Tutorial picker: the lessons (first-completion reward, done or not) and, on the other tab, the puzzles. */
export function tutorialWindow(
  tab: TutorialTab,
  on: { tab(tab: TutorialTab): void; lesson(id: string): void; puzzle(id: string, daily: boolean): void; close(): void },
): HTMLElement {
  const content = h('div', 'mode-pick lesson-pick w-lessons', pickerBody(tab));
  content.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const tb = target.closest<HTMLElement>('[data-tut-tab]');
    if (tb) {
      if (tb.dataset.tutTab !== tab) {
        // redraw the same window with the other tab (no close/open flash)
        tab = tb.dataset.tutTab as TutorialTab;
        on.tab(tab);
        content.innerHTML = pickerBody(tab);
        content.querySelector<HTMLElement>(`[data-tut-tab="${tab}"]`)?.focus({ preventScroll: true });
      }
      return;
    }
    const l = target.closest<HTMLElement>('[data-lesson]')?.dataset.lesson;
    if (l) return on.lesson(l);
    const pb = target.closest<HTMLElement>('[data-puzzle]');
    if (pb?.dataset.puzzle) return on.puzzle(pb.dataset.puzzle, pb.dataset.daily === '1');
    if (target.closest('[data-act="close"]')) on.close();
  });
  return content;
}

/** The cinematic window of a finished lesson or solved puzzle; `act` gets next / replay / list / menu. */
function doneWindow(kicker: string, title: string, reason: string, extra: string, hasNext: boolean, nextLabel: string, listLabel: string, act: (a: 'next' | 'replay' | 'list' | 'menu') => void): HTMLElement {
  const content = h(
    'div',
    'result result-victory lesson-result',
    `<div class="result-rays" aria-hidden="true"></div>
     <p class="result-kicker">${esc(kicker)}</p>
     <h2 style="--len:${[...title].length}">${esc(title)}</h2>
     <div class="result-divider" aria-hidden="true"></div>
     <p class="result-reason">${esc(reason)}</p>
     ${extra}
     <div class="modal-buttons">
       ${hasNext ? plate(nextLabel, { act: 'next', icon: 'next', gold: true }) : ''}
       ${plate(t('lesson.replay'), { act: 'replay', icon: 'restart', gold: !hasNext })}
       ${plate(listLabel, { act: 'list', icon: 'history' })}
       ${plate(t('result.mainMenu'), { act: 'menu', icon: 'home' })}
     </div>`,
  );
  content.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (a === 'next' || a === 'replay' || a === 'list' || a === 'menu') act(a);
  });
  return content;
}

const mistakesText = (n: number) => (n ? t('lesson.mistakes', { n }) : t('lesson.flawless'));

/** A completed lesson: its title, mistakes, what it earned (`rewards` html). */
export function lessonDoneWindow(l: Lesson, mistakes: number, rewards: string, act: (a: 'next' | 'replay' | 'list' | 'menu') => void): HTMLElement {
  const i = LESSONS.indexOf(l);
  return doneWindow(t('lesson.kicker', { n: i + 1 }), t('lesson.complete'), `${l.title[lang()]} · ${mistakesText(mistakes)}`, rewards, !!LESSONS[i + 1], t('lesson.next'), t('lesson.all'), act);
}

/** The puzzle after `p` to offer next: the first unsolved one after it, else simply the next one. */
export function nextPuzzle(p: Puzzle): Puzzle | undefined {
  const i = PUZZLES.indexOf(p);
  const solved = loadPuzzleProgress().solved;
  return PUZZLES.slice(i + 1).find((x) => !(x.id in solved)) ?? PUZZLES[i + 1];
}

/** A solved puzzle: its kind, mistakes and what it earned (`rewards` html). */
export function puzzleDoneWindow(p: Puzzle, mistakes: number, daily: boolean, rewards: string, act: (a: 'next' | 'replay' | 'list' | 'menu') => void): HTMLElement {
  const kicker = daily ? t('puzzle.daily') : t('puzzle.kicker', { n: PUZZLES.indexOf(p) + 1 });
  return doneWindow(kicker, t('puzzle.solved'), `${t(`puzzle.kind.${p.kind}`)} · ${mistakesText(mistakes)}`, rewards, !!nextPuzzle(p), t('puzzle.next'), t('puzzle.all'), act);
}
