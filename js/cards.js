export const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];
export const SUITS = ['s', 'h', 'd', 'c'];
export const SUIT_CHAR = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const SUIT_NAME = { s: 'Pique', h: 'Cœur', d: 'Carreau', c: 'Trèfle' };

export function cardHTML(c, cls = 'card') {
  if (!c) return `<span class="${cls} empty"></span>`;
  return `<span class="${cls} s-${c[1]}">${c[0] === 'T' ? '10' : c[0]}<i>${SUIT_CHAR[c[1]]}</i></span>`;
}

export function cardText(c) {
  return c ? (c[0] === 'T' ? '10' : c[0]) + SUIT_CHAR[c[1]] : '?';
}

export function cardsText(list) {
  return (list || []).filter(Boolean).map(cardText).join(' ');
}

/** "AK", "AKs", "77" pour la recherche */
export function comboText(cards) {
  const [a, b] = cards || [];
  if (!a || !b) return '';
  const ra = RANKS.indexOf(a[0]), rb = RANKS.indexOf(b[0]);
  const [hi, lo] = ra <= rb ? [a, b] : [b, a];
  if (hi[0] === lo[0]) return hi[0] + lo[0];
  return hi[0] + lo[0] + (hi[1] === lo[1] ? 's' : 'o');
}

/* ---------- Évaluation des mains (pour trouver le gagnant automatiquement) ---------- */
const RV = { A: 14, K: 13, Q: 12, J: 11, T: 10, 9: 9, 8: 8, 7: 7, 6: 6, 5: 5, 4: 4, 3: 3, 2: 2 };
export const HAND_NAME = ['Hauteur', 'Paire', 'Double paire', 'Brelan', 'Quinte', 'Couleur', 'Full', 'Carré', 'Quinte flush'];

function eval5(cs) {
  const v = cs.map((c) => RV[c[0]]).sort((a, b) => b - a);
  const flush = cs.every((c) => c[1] === cs[0][1]);
  const uniq = [...new Set(v)];
  let straight = 0;
  if (uniq.length === 5) {
    if (v[0] - v[4] === 4) straight = v[0];
    else if (v[0] === 14 && v[1] === 5) straight = 5; // roue A-2-3-4-5
  }
  if (straight && flush) return [8, straight];
  const cnt = {};
  v.forEach((x) => (cnt[x] = (cnt[x] || 0) + 1));
  const groups = Object.entries(cnt).map(([x, n]) => [n, +x]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const ranks = groups.map((g) => g[1]);
  if (groups[0][0] === 4) return [7, ...ranks];
  if (groups[0][0] === 3 && groups[1][0] === 2) return [6, ...ranks];
  if (flush) return [5, ...v];
  if (straight) return [4, straight];
  if (groups[0][0] === 3) return [3, ...ranks];
  if (groups[0][0] === 2 && groups[1][0] === 2) return [2, ...ranks];
  if (groups[0][0] === 2) return [1, ...ranks];
  return [0, ...v];
}

export function compareScore(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** Meilleure main de 5 cartes parmi 7 (2 cartes + board complet). */
export function bestHand(cards) {
  let best = null;
  for (let a = 0; a < cards.length; a++) {
    for (let b = a + 1; b < cards.length; b++) {
      const s = eval5(cards.filter((_, i) => i !== a && i !== b));
      if (!best || compareScore(s, best) > 0) best = s;
    }
  }
  return best;
}
