// Moteur de coup : rejoue les actions pour savoir qui parle, le pot, ce qui reste à payer.
// Tous les montants sont en BB.
import { bestHand, compareScore, HAND_NAME } from './cards.js';

export const POSITIONS = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const POSTFLOP = ['SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN'];
export const STREETS = ['preflop', 'flop', 'turn', 'river'];
export const STREET_LABEL = { preflop: 'Préflop', flop: 'Flop', turn: 'Turn', river: 'River' };

export const r1 = (x) => Math.round(x * 10) / 10;

export function players(hand) {
  const ps = Object.keys(hand.opponents || {});
  if (hand.heroPos) ps.push(hand.heroPos);
  return POSITIONS.filter((p) => ps.includes(p));
}

export function stackOf(hand, pos) {
  if (pos === hand.heroPos) return Number(hand.heroStack) || 0;
  const o = hand.opponents?.[pos];
  return Number(o?.stack) || 0;
}

/** Rejoue le coup. Renvoie l'état courant. */
export function replay(hand) {
  const ps = players(hand);
  const level = hand.level || {};
  const ante = level.bb ? (Number(level.ante) || 0) / Number(level.bb) : 0;
  const st = {
    players: ps,
    street: 'preflop',
    streetIdx: 0,
    committed: {},
    invested: {},
    remaining: {},
    folded: new Set(),
    allin: new Set(),
    dead: 0,
    currentBet: 1,
    toAct: [],
    status: 'setup', // setup | action | fold | showdown
    winner: null,
    log: [], // { street, pos, act, to, amount }
  };
  if (ps.length < 2) return finish(st, hand);

  for (const p of ps) {
    st.committed[p] = 0;
    st.invested[p] = 0;
    st.remaining[p] = stackOf(hand, p) || 100;
  }
  // Ante (BB ante) : argent mort payé par la BB.
  if (ante) {
    if (ps.includes('BB')) put(st, 'BB', ante, false);
    else st.dead += ante;
  }
  // Blindes
  if (ps.includes('SB')) put(st, 'SB', 0.5, true); else st.dead += 0.5;
  if (ps.includes('BB')) put(st, 'BB', 1, true); else st.dead += 1;
  st.currentBet = 1;
  st.toAct = [...ps];
  st.status = 'action';

  for (const a of hand.actions || []) {
    if (st.status !== 'action') break;
    apply(st, a);
  }
  return finish(st, hand);
}

function put(st, p, amount, onStreet) {
  const x = Math.min(amount, st.remaining[p]);
  st.remaining[p] = r1(st.remaining[p] - x);
  st.invested[p] = r1(st.invested[p] + x);
  if (onStreet) st.committed[p] = r1(st.committed[p] + x);
  if (st.remaining[p] <= 0) st.allin.add(p);
  return x;
}

function order(st) {
  const base = st.street === 'preflop' ? POSITIONS : POSTFLOP;
  return base.filter((p) => st.players.includes(p));
}

function apply(st, a) {
  const p = a.pos;
  if (st.toAct[0] !== p) return; // action incohérente : ignorée
  let act = a.act;
  let to = a.to;
  if (act === 'allin') {
    to = r1(st.committed[p] + st.remaining[p]);
    act = to > st.currentBet ? (st.currentBet > 0 ? 'raise' : 'bet') : 'call';
    a = { ...a, allin: true };
  }
  const entry = { street: st.street, pos: p, act, to: null, amount: 0, allin: !!a.allin };
  if (act === 'fold') {
    st.folded.add(p);
    st.toAct.shift();
  } else if (act === 'check') {
    st.toAct.shift();
  } else if (act === 'call') {
    entry.amount = put(st, p, r1(st.currentBet - st.committed[p]), true);
    entry.to = st.committed[p];
    if (st.allin.has(p)) entry.allin = true;
    st.toAct.shift();
  } else if (act === 'bet' || act === 'raise') {
    entry.amount = put(st, p, r1(to - st.committed[p]), true);
    entry.to = st.committed[p];
    if (st.allin.has(p)) entry.allin = true;
    if (st.committed[p] > st.currentBet) {
      st.currentBet = st.committed[p];
      const ord = order(st);
      const i = ord.indexOf(p);
      const rot = [...ord.slice(i + 1), ...ord.slice(0, i)];
      st.toAct = rot.filter((q) => !st.folded.has(q) && !st.allin.has(q));
    } else {
      st.toAct.shift();
    }
  }
  st.log.push(entry);
  advance(st);
}

function active(st) {
  return st.players.filter((p) => !st.folded.has(p));
}

function advance(st) {
  const act = active(st);
  if (act.length === 1) {
    st.status = 'fold';
    st.winner = act[0];
    st.toAct = [];
    return;
  }
  // Retire de la file ceux qui ne peuvent plus parler
  st.toAct = st.toAct.filter((q) => !st.folded.has(q) && !st.allin.has(q));
  if (st.toAct.length) return;
  // Street terminée
  const canBet = act.filter((p) => !st.allin.has(p));
  if (st.streetIdx === 3) { st.status = 'showdown'; return; }
  st.streetIdx += 1;
  st.street = STREETS[st.streetIdx];
  st.currentBet = 0;
  for (const p of st.players) st.committed[p] = 0;
  if (canBet.length <= 1) {
    // Tout le monde (sauf un) est all-in : on déroule jusqu'à l'abattage.
    st.status = 'showdown';
    return;
  }
  st.toAct = order(st).filter((p) => canBet.includes(p));
}

function finish(st, hand) {
  st.pot = r1(st.dead + Object.values(st.invested).reduce((s, x) => s + x, 0));
  st.next = st.status === 'action' ? st.toAct[0] : null;
  if (st.next) {
    const p = st.next;
    st.toCall = r1(Math.min(st.currentBet - st.committed[p], st.remaining[p]));
    st.canCheck = st.toCall <= 0;
    st.sizes = sizes(st, p);
  }
  // Résultat pour le héros
  const h = hand.heroPos;
  st.heroInvested = h ? st.invested[h] || 0 : 0;
  st.net = null;
  if (h && st.status === 'fold') {
    st.net = r1((st.winner === h ? st.pot : 0) - st.heroInvested);
  } else if (h && st.status === 'showdown' && (autoResult(st, hand) || hand.result)) {
    if (st.folded.has(h)) st.net = r1(-st.heroInvested);
    else {
      const res = st.auto ? st.auto.result : hand.result;
      const nWin = st.auto ? st.auto.winners.length : active(st).length;
      const share = res === 'win' ? 1 : res === 'split' ? 1 / Math.max(2, nWin) : 0;
      st.net = r1(st.pot * share - st.heroInvested);
    }
  } else if (h && st.folded.has(h)) {
    st.net = r1(-st.heroInvested);
  }
  return st;
}

/** Si toutes les cartes sont connues à l'abattage, trouve le gagnant tout seul. */
function autoResult(st, hand) {
  const h = hand.heroPos;
  if (st.folded.has(h)) return null;
  const board = hand.board || [];
  if (board.length < 5 || board.some((c) => !c)) return null;
  const hands = {};
  for (const p of active(st)) {
    const cards = p === h ? hand.heroCards : hand.opponents?.[p]?.cards;
    if (!cards || !cards[0] || !cards[1]) return null;
    hands[p] = bestHand([...cards, ...board]);
  }
  let best = null;
  for (const p in hands) if (!best || compareScore(hands[p], best) > 0) best = hands[p];
  const winners = Object.keys(hands).filter((p) => compareScore(hands[p], best) === 0);
  const result = !winners.includes(h) ? 'lose' : winners.length > 1 ? 'split' : 'win';
  st.auto = { result, winners, heroHand: HAND_NAME[hands[h][0]], bestHand: HAND_NAME[best[0]] };
  return result;
}

function sizes(st, p) {
  const max = r1(st.committed[p] + st.remaining[p]);
  const out = [];
  const add = (label, to) => {
    to = r1(to);
    if (to > st.currentBet && to < max && !out.some((o) => o.to === to)) out.push({ label, to });
  };
  if (st.street === 'preflop') {
    if (st.currentBet <= 1) {
      [2, 2.2, 2.5, 3].forEach((x) => add(String(x).replace('.', ','), x));
    } else {
      add('x2,5', st.currentBet * 2.5);
      add('x3', st.currentBet * 3);
    }
  } else if (st.currentBet === 0) {
    add('⅓', st.pot / 3);
    add('½', st.pot / 2);
    add('⅔', (st.pot * 2) / 3);
    add('Pot', st.pot);
  } else {
    add('x2,5', st.currentBet * 2.5);
    add('x3', st.currentBet * 3);
  }
  return { list: out, max, isBet: st.currentBet === 0 };
}
