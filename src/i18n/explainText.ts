/**
 * Sentences for hint and refusal reasons (src/core/explain.ts), in English and Turkish.
 * Turkish needs case endings on squares and pieces; a square's ending follows how its number is
 * read ("e5'e" – beş'e, "f6'daki" – altı'daki, "d3'teki" – üç'teki).
 */
import type { PieceType, Square } from '../core/ChessEngine';
import type { HintWhy, IllegalWhy, Target } from '../core/explain';
import { getLanguage, type Lang } from './i18n';

const EN_PIECE: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

// Turkish: nominative, dative (-e), accusative (-i)
const TR_NOM: Record<PieceType, string> = { p: 'piyon', n: 'at', b: 'fil', r: 'kale', q: 'vezir', k: 'şah' };
const TR_DAT: Record<PieceType, string> = { p: 'piyona', n: 'ata', b: 'file', r: 'kaleye', q: 'vezire', k: 'şaha' };
const TR_ACC: Record<PieceType, string> = { p: 'piyonu', n: 'atı', b: 'fili', r: 'kaleyi', q: 'veziri', k: 'şahı' };
// endings by the rank digit: bir, iki, üç, dört, beş, altı, yedi, sekiz
const TR_SQ = {
  dat: ["'e", "'ye", "'e", "'e", "'e", "'ya", "'ye", "'e"],
  loc: ["'de", "'de", "'te", "'te", "'te", "'da", "'de", "'de"],
  abl: ["'den", "'den", "'ten", "'ten", "'ten", "'dan", "'den", "'den"],
};
const trSq = (sq: Square, c: keyof typeof TR_SQ) => sq + TR_SQ[c][Number(sq[1]) - 1];
const cap = (s: string, lang: Lang) => (lang === 'tr' ? s.charAt(0).toLocaleUpperCase('tr') : s.charAt(0).toUpperCase()) + s.slice(1);

function enTargets(ts: Target[]): string {
  return ts.map((x) => `the ${EN_PIECE[x.type]} on ${x.sq}`).join(' and ');
}
function trTargets(ts: Target[]): string {
  return ts.map((x) => `${trSq(x.sq, 'loc')}ki ${TR_DAT[x.type]}`).join(' ve ');
}

export function hintText(w: HintWhy, lang: Lang = getLanguage()): string {
  if (lang === 'tr') {
    const who = cap(TR_NOM[w.piece], 'tr');
    const go = w.piece === 'p' ? 'ilerleyince' : 'gidince';
    const promo = w.promotion ? `${TR_DAT[w.promotion]} terfi eder` : '';
    if (w.kind === 'check') {
      if (w.castle) return 'Rok yapınca şah çekersin.';
      if (w.captured) return `${who} ${trSq(w.captured.sq, 'loc')}ki ${TR_ACC[w.captured.type]} alır${promo ? `, ${promo}` : ''} ve şah çeker.`;
      if (promo) return `${who} ${trSq(w.to, 'loc')} ${promo} ve şah çeker.`;
      return `${who} ${trSq(w.to, 'dat')} ${go} şah çeker.`;
    }
    if (w.kind === 'capture') return `${who} ${trSq(w.captured.sq, 'loc')}ki ${TR_ACC[w.captured.type]} alır${promo ? ` ve ${promo}` : ''}.`;
    if (promo) return `${who} ${trSq(w.to, 'loc')} ${promo} ve ${trTargets(w.targets)} saldırır.`;
    return `${who} ${trSq(w.to, 'dat')} ${go} ${trTargets(w.targets)} saldırır.`;
  }
  const who = `The ${EN_PIECE[w.piece]}`;
  const go = w.piece === 'p' ? 'advances to' : 'moves to';
  const promo = w.promotion ? `promotes to a ${EN_PIECE[w.promotion]}` : '';
  if (w.kind === 'check') {
    if (w.castle) return 'Castling gives check.';
    if (w.captured) return `${who} takes the ${EN_PIECE[w.captured.type]} on ${w.captured.sq}${promo ? `, ${promo}` : ''} and gives check.`;
    if (promo) return `${who} ${promo} on ${w.to} and gives check.`;
    return `${who} ${go} ${w.to} and gives check.`;
  }
  if (w.kind === 'capture') return `${who} takes the ${EN_PIECE[w.captured.type]} on ${w.captured.sq}${promo ? ` and ${promo}` : ''}.`;
  if (promo) return `${who} ${promo} on ${w.to} and attacks ${enTargets(w.targets)}.`;
  return `${who} ${go} ${w.to} and attacks ${enTargets(w.targets)}.`;
}

export function illegalText(w: IllegalWhy, lang: Lang = getLanguage()): string {
  if (lang === 'tr') {
    const wing = (x: 'king' | 'queen') => (x === 'king' ? 'Kısa rok' : 'Uzun rok');
    switch (w.kind) {
      case 'pinned':
        return `Bu ${TR_ACC[w.piece]} oynatırsan şahın açıkta kalır.`;
      case 'inCheck':
        return 'Şahın tehdit altında: bu hamle tehdidi kaldırmıyor.';
      case 'kingIntoCheck':
        return `Şahın ${trSq(w.to, 'dat')} gidemez: orada tehdit altında kalır.`;
      case 'castleHow':
        return `Rok için şahını iki kare, ${trSq(w.to, 'dat')} götür.`;
      case 'ownPiece':
        return `${cap(TR_NOM[w.piece], 'tr')} kendi taşını alamaz.`;
      case 'unreachable':
        return `${cap(TR_NOM[w.piece], 'tr')} ${trSq(w.to, 'dat')} gidemez.`;
      case 'castle':
        switch (w.reason) {
          case 'rights': return `${wing(w.wing)} yapamazsın: şahın ya da o kale daha önce oynadı.`;
          case 'between': return `${wing(w.wing)} yapamazsın: şahınla kale arasında taş var.`;
          case 'check': return 'Şahın tehdit altındayken rok yapamazsın.';
          case 'through': return `${wing(w.wing)} yapamazsın: şahın tehdit altındaki ${trSq(w.square!, 'abl')} geçer.`;
          case 'into': return `${wing(w.wing)} yapamazsın: şahın ${trSq(w.square!, 'loc')} tehdit altında kalır.`;
          default: return `Şu an ${wing(w.wing).toLocaleLowerCase('tr')} yapamazsın.`;
        }
    }
  }
  const wing = (x: 'king' | 'queen') => (x === 'king' ? 'kingside' : 'queenside');
  switch (w.kind) {
    case 'pinned':
      return `If you move this ${EN_PIECE[w.piece]}, your king is left exposed.`;
    case 'inCheck':
      return 'Your king is in check: this move does not stop the attack.';
    case 'kingIntoCheck':
      return `Your king cannot go to ${w.to}: it would be in check.`;
    case 'castleHow':
      return `To castle, move your king two squares, to ${w.to}.`;
    case 'ownPiece':
      return `The ${EN_PIECE[w.piece]} cannot take your own piece.`;
    case 'unreachable':
      return `The ${EN_PIECE[w.piece]} cannot move to ${w.to}.`;
    case 'castle':
      switch (w.reason) {
        case 'rights': return `You cannot castle ${wing(w.wing)}: your king or that rook has already moved.`;
        case 'between': return `You cannot castle ${wing(w.wing)}: there are pieces between your king and the rook.`;
        case 'check': return 'You cannot castle while your king is in check.';
        case 'through': return `You cannot castle ${wing(w.wing)}: your king would pass through ${w.square}, which is attacked.`;
        case 'into': return `You cannot castle ${wing(w.wing)}: your king would be in check on ${w.square}.`;
        default: return `You cannot castle ${wing(w.wing)} now.`;
      }
  }
}
