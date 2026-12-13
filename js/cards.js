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
