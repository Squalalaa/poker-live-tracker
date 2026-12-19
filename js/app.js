import { POSITIONS, STREETS, STREET_LABEL, replay, players, r1 } from './engine.js';
import { RANKS, SUITS, SUIT_CHAR, SUIT_NAME, cardHTML, cardsText, comboText } from './cards.js';
import { saveHand, getHand, deleteHand, listHands, requestPersistence } from './db.js';

/* ---------- Utilitaires ---------- */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (x) => (x == null ? '' : String(r1(x)).replace('.', ','));
const signed = (x) => (x == null ? '' : (x > 0 ? '+' : x < 0 ? '−' : '') + fmt(Math.abs(x)));
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* stockage indisponible */ } },
};

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- Main en cours (brouillon) ---------- */
function freshHand() {
  const p = store.get('prefs', {});
  return {
    tag: p.tag || '',
    level: p.level || { sb: '', bb: '', ante: '' },
    heroPos: null,
    heroCards: [null, null],
    heroStack: p.heroStack || 30,
    opponents: {},
    actions: [],
    board: [null, null, null, null, null],
    result: null,
    review: false,
    note: '',
  };
}

let draft = store.get('draft', null) || freshHand();
const saveDraft = () => store.set('draft', draft);

/* ---------- Routage ---------- */
let route = 'new';
let routeArg = null;
function parseRoute() {
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('hand-')) { route = 'hand'; routeArg = h.slice(5); }
  else if (h.startsWith('replay-')) { route = 'replay'; routeArg = h.slice(7); }
  else if (h === 'list') { route = 'list'; routeArg = null; }
  else { route = 'new'; routeArg = null; }
}
window.addEventListener('hashchange', () => { parseRoute(); render(); });

/* ---------- Sélecteur de cartes ---------- */
// cible : { kind: 'hero'|'board'|'opp', i, pos }
let picker = null; // { target, rank }

function usedCards(except) {
  const all = [...draft.heroCards, ...draft.board];
  for (const o of Object.values(draft.opponents)) all.push(...(o.cards || []));
  const ex = except ? getCard(except) : null;
  return new Set(all.filter((c) => c && c !== ex));
}
function getCard(t) {
  if (t.kind === 'hero') return draft.heroCards[t.i];
  if (t.kind === 'board') return draft.board[t.i];
  return draft.opponents[t.pos]?.cards?.[t.i] || null;
}
function setCard(t, c) {
  if (t.kind === 'hero') draft.heroCards[t.i] = c;
  else if (t.kind === 'board') draft.board[t.i] = c;
  else { const o = draft.opponents[t.pos]; o.cards = o.cards || [null, null]; o.cards[t.i] = c; }
}
// Cartes d'un même groupe : ma main (2), main d'un adversaire (2), flop (3), turn (1), river (1)
function group(t) {
  if (t.kind === 'board') return t.i < 3 ? [0, 1, 2].map((i) => ({ kind: 'board', i })) : [{ kind: 'board', i: t.i }];
  return [0, 1].map((i) => ({ ...t, i }));
}
// Après une carte, on passe toujours à la suivante du groupe.
function nextTarget(t) {
  const g = group(t);
  const k = g.findIndex((x) => x.i === t.i);
  return g[k + 1] || null;
}
function targetLabel(t) {
  if (t.kind === 'hero') return `Ma carte ${t.i + 1}/2`;
  if (t.kind === 'opp') return `${t.pos} : carte ${t.i + 1}/2`;
  return ['Flop 1/3', 'Flop 2/3', 'Flop 3/3', 'Turn', 'River'][t.i];
}
function openPicker(target) { picker = { target, rank: null }; renderPicker(); }
function closePicker() { picker = null; renderPicker(); }

function renderPicker() {
  const el = $('#sheet');
  if (!picker) { el.hidden = true; el.innerHTML = ''; return; }
  const used = usedCards(picker.target);
  const cur = getCard(picker.target);
  el.hidden = false;
  el.innerHTML = `
    <div class="sheet-bg" data-a="pick-close"></div>
    <section class="sheet-panel" role="dialog" aria-label="Choix d'une carte">
      <div class="sheet-head">
        <h2>${esc(targetLabel(picker.target))}</h2>
        <span class="sheet-slots">${group(picker.target).map((g) => {
          const c = getCard(g);
          const on = g.i === picker.target.i ? ' on' : '';
          return `<button class="mini-slot${on}" data-a="pick-go" data-i="${g.i}" aria-label="${esc(targetLabel(g))}">${c ? cardHTML(c, 'mc') : ''}</button>`;
        }).join('')}</span>
        ${cur ? `<button class="ghost" data-a="pick-clear">Effacer</button>` : ''}
        <button class="ghost" data-a="pick-close">Fermer</button>
      </div>
      <div class="ranks">
        ${RANKS.map((r) => {
          const full = SUITS.every((s) => used.has(r + s));
          return `<button class="rk ${picker.rank === r ? 'on' : ''}" data-a="pick-rank" data-v="${r}" ${full ? 'disabled' : ''}>${r === 'T' ? '10' : r}</button>`;
        }).join('')}
      </div>
      <div class="suits">
        ${SUITS.map((s) => {
          const dis = !picker.rank || used.has(picker.rank + s);
          return `<button class="st s-${s}" data-a="pick-suit" data-v="${s}" aria-label="${SUIT_NAME[s]}" ${dis ? 'disabled' : ''}>${SUIT_CHAR[s]}</button>`;
        }).join('')}
      </div>
      <p class="hint">${picker.rank ? 'Choisis la couleur.' : 'Choisis la hauteur, puis la couleur.'}</p>
    </section>`;
}

/* ---------- Écran : saisie ---------- */
function streetOfBoard(i) { return i < 3 ? 'flop' : i === 3 ? 'turn' : 'river'; }

function renderNew() {
  const h = draft;
  const st = replay(h);
  const ps = players(h);
  const lv = h.level || {};
  const levelTxt = lv.bb ? `${lv.sb || '?'}/${lv.bb}${lv.ante ? ' a' + lv.ante : ''}` : 'Niveau ?';
  const sessionTxt = `${h.tag || 'Sans tag'} · ${levelTxt}`;

  // Grille des positions
  const mode = posMode();
  const opps = POSITIONS.filter((p) => h.opponents[p]);
  const check = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>';
  const posGrid = POSITIONS.map((p) => {
    const cls = p === h.heroPos ? 'me' : h.opponents[p] ? 'op' : '';
    const sub = p === h.heroPos ? `${check} Moi` : h.opponents[p] ? `${check} Adv.` : '';
    const flash = p === lastTapped ? ' flash' : '';
    return `<button class="pos ${cls}${flash}" data-a="pos" data-v="${p}" aria-pressed="${cls ? 'true' : 'false'}"><span>${p}</span>${sub ? `<small>${sub}</small>` : ''}</button>`;
  }).join('');
  lastTapped = null;
  const recap = `<div class="recap">
      <span class="badge ${h.heroPos ? 'me' : 'none'}">Moi : ${h.heroPos || '?'}</span>
      <span class="vs">vs</span>
      ${opps.length ? opps.map((p) => `<span class="badge op">${p}</span>`).join('') : '<span class="badge none">aucun adversaire</span>'}
    </div>`;

  const oppRows = Object.keys(h.opponents).length
    ? POSITIONS.filter((p) => h.opponents[p]).map((p) => {
        const o = h.opponents[p];
        const c = o.cards || [null, null];
        return `<div class="opp">
          <b>${p}</b>
          <label class="stk"><input inputmode="decimal" data-f="oppstack" data-pos="${p}" value="${esc(o.stack)}" aria-label="Tapis ${p} en BB"><span>BB</span></label>
          <span class="opp-cards">
            <button class="mini-slot" data-a="card" data-k="opp" data-pos="${p}" data-i="0" aria-label="Carte 1 de ${p}">${c[0] ? cardHTML(c[0], 'mc') : '?'}</button>
            <button class="mini-slot" data-a="card" data-k="opp" data-pos="${p}" data-i="1" aria-label="Carte 2 de ${p}">${c[1] ? cardHTML(c[1], 'mc') : '?'}</button>
          </span>
        </div>`;
      }).join('')
    : '';

  // Board
  const boardVisible = st.streetIdx >= 1 || h.board.some(Boolean) || st.status === 'showdown';
  const board = `<div class="board">
      ${h.board.map((c, i) => `<button class="slot ${i === 3 || i === 0 ? 'gap' : ''}" data-a="card" data-k="board" data-i="${i}" aria-label="${['Flop 1', 'Flop 2', 'Flop 3', 'Turn', 'River'][i]}">${c ? cardHTML(c) : ['F', 'F', 'F', 'T', 'R'][i]}</button>`).join('')}
      <span class="pot">Pot<br><b>${fmt(st.pot)}</b></span>
    </div>`;

  // Historique
  const byStreet = STREETS.map((s) => ({ s, items: st.log.filter((e) => e.street === s) })).filter((g) => g.items.length);
  const log = byStreet.length ? `<ol class="log">${byStreet.map((g) =>
      `<li><span class="lbl">${STREET_LABEL[g.s]}</span> ${g.items.map((e) => actText(e, h)).join(' · ')}</li>`).join('')}</ol>` : '';

  // Panneau d'action
  let panel = '';
  if (ps.length < 2 || !h.heroPos) {
    panel = `<p class="hint big">Touche ta position, puis celles des adversaires dans le coup.<br>Les autres sont considérés comme foldés.</p>`;
  } else if (st.status === 'action') {
    const p = st.next;
    const who = p === h.heroPos ? 'À moi de parler' : `À ${p} de parler`;
    const sz = st.sizes;
    const verb = sz.isBet ? 'Bet' : 'Raise';
    const canRaise = sz.max > st.currentBet;
    if (raiseTo != null) raiseTo = clampRaise(raiseTo, st);
    const isAllin = raiseTo != null && raiseTo >= sz.max;
    panel = `
      <div class="turn"><span>${who}</span><span>${STREET_LABEL[st.street]} · pot ${fmt(st.pot)}${st.toCall > 0 ? ` · à payer ${fmt(st.toCall)}` : ''}</span></div>
      <div class="acts">
        <button class="act" data-a="act" data-v="fold">Fold</button>
        ${st.canCheck
          ? `<button class="act main" data-a="act" data-v="check">Check</button>`
          : `<button class="act main" data-a="act" data-v="call">Call ${fmt(st.toCall)}</button>`}
        <button class="act raise ${raiseTo != null ? 'open' : ''}" data-a="r-open" ${canRaise ? '' : 'disabled'}>${verb}${raiseTo != null ? ' ▾' : ''}</button>
      </div>
      ${raiseTo != null ? `<div class="raise-box">
        <div class="raise-amt">
          <button class="round" data-a="r-step" data-v="-1" aria-label="Diminuer">−</button>
          <label><input id="ramt" inputmode="decimal" value="${fmt(raiseTo)}" aria-label="Montant en BB"><span>BB</span></label>
          <button class="round" data-a="r-step" data-v="1" aria-label="Augmenter">+</button>
        </div>
        <div class="sizes">
          ${sz.list.map((o) => `<button class="pill ${o.to === raiseTo ? 'on' : ''}" data-a="r-set" data-v="${o.to}">${o.label}${o.label === fmt(o.to) ? '' : `<small>${fmt(o.to)}</small>`}</button>`).join('')}
          <button class="pill allin ${isAllin ? 'on' : ''}" data-a="r-set" data-v="${sz.max}">All-in<small>${fmt(sz.max)}</small></button>
        </div>
        <button class="act raise full" data-a="r-ok">${isAllin ? `All-in ${fmt(sz.max)} BB` : `${verb} à ${fmt(raiseTo)} BB`}</button>
      </div>` : ''}`;
  } else if (st.status === 'fold') {
    const w = st.winner === h.heroPos ? 'Je gagne le pot' : `${st.winner} gagne le pot`;
    panel = `<div class="done"><b>${w}</b> (${fmt(st.pot)} BB)<span class="net ${st.net >= 0 ? 'win' : 'loss'}">${signed(st.net)} BB</span></div>`;
  } else if (st.status === 'showdown') {
    const heroIn = !st.folded.has(h.heroPos);
    const auto = st.auto;
    const res = auto ? auto.result : h.result;
    const autoTxt = auto
      ? (auto.result === 'lose' ? `${auto.winners.join(', ')} gagne avec ${auto.bestHand.toLowerCase()} (moi : ${auto.heroHand.toLowerCase()})` : `${auto.result === 'split' ? 'Partagé' : 'Gagné'} avec ${auto.heroHand.toLowerCase()}`)
      : '';
    panel = `<div class="done"><b>Abattage</b>${heroIn ? '' : ' (je suis couché)'}
        ${st.net != null ? `<span class="net ${st.net >= 0 ? 'win' : 'loss'}">${signed(st.net)} BB</span>` : ''}</div>
      ${heroIn ? `<div class="acts">
        ${['win', 'split', 'lose'].map((r) => `<button class="act ${res === r ? 'main' : ''}" data-a="result" data-v="${r}" ${auto ? 'disabled' : ''}>${{ win: 'Gagné', split: 'Partagé', lose: 'Perdu' }[r]}</button>`).join('')}
      </div>` : ''}
      <p class="hint">${auto ? `Rempli automatiquement : ${esc(autoTxt)}.` : 'Ajoute les cartes montrées par les adversaires : le résultat se remplira tout seul.'}</p>`;
  }

  $('#title').textContent = h.id ? 'Modifier la main' : 'Nouvelle main';
  $('#view').innerHTML = `
    <button class="session" data-a="session">${esc(sessionTxt)}</button>
    ${sessionOpen ? sessionForm() : ''}
    <section class="row top">
      <div class="col">
        <span class="lbl">Mes cartes</span>
        <div class="hero-cards">
          ${[0, 1].map((i) => `<button class="slot" data-a="card" data-k="hero" data-i="${i}" aria-label="Ma carte ${i + 1}">${h.heroCards[i] ? cardHTML(h.heroCards[i]) : '+'}</button>`).join('')}
        </div>
      </div>
      <div class="col grow">
        <span class="lbl">Mon tapis (BB)</span>
        <div class="stepper">
          <button class="pill" data-a="stack" data-v="-1" aria-label="Moins 1">−</button>
          <input inputmode="decimal" data-f="herostack" value="${esc(h.heroStack)}" aria-label="Mon tapis en BB">
          <button class="pill" data-a="stack" data-v="1" aria-label="Plus 1">+</button>
        </div>
      </div>
    </section>
    ${h.actions.length && !seatsOpen ? `<section class="seats">
      <div class="recap-row">${recap}<button class="pill" data-a="seats-edit">Modifier</button></div>
      ${oppRows ? `<div class="opps">${oppRows}</div>` : ''}
    </section>` : `<section class="seats">
      <div class="seg" role="tablist">
        <button class="${mode === 'me' ? 'on me' : ''}" data-a="posmode" data-v="me" role="tab" aria-selected="${mode === 'me'}">1. Ma position</button>
        <button class="${mode === 'op' ? 'on op' : ''}" data-a="posmode" data-v="op" role="tab" aria-selected="${mode === 'op'}">2. Adversaires</button>
      </div>
      <p class="seat-hint">${mode === 'me' ? 'Touche <b class="me">ta</b> position.' : 'Touche chaque adversaire <b class="op">encore dans le coup</b>. Re-touche pour l’enlever.'}</p>
      <div class="pos-grid">${posGrid}</div>
      ${recap}
      ${oppRows ? `<div class="opps">${oppRows}</div>` : ''}
    </section>`}
    ${ps.length >= 2 ? `<section>${boardVisible ? board : ''}${log}</section>` : ''}
    <section class="extra">
      <label class="check"><input type="checkbox" data-f="review" ${h.review ? 'checked' : ''}> À revoir</label>
      <textarea data-f="note" rows="2" placeholder="Note (lecture adverse, doute…)">${esc(h.note)}</textarea>
    </section>`;

  if (scrollEnd) { scrollEnd = false; requestAnimationFrame(() => { const v = $('#view'); v.scrollTop = v.scrollHeight; }); }
  $('#actionbar').innerHTML = panel;
  $('#actionbar').hidden = !panel;
  $('#footer').innerHTML = `
    <button class="act" data-a="undo" ${h.actions.length ? '' : 'disabled'}>Annuler</button>
    <button class="act" data-a="reset">Vider</button>
    <button class="act save" data-a="save">Enregistrer</button>`;
  $('#footer').hidden = false;
}

function actText(e, h) {
  const who = e.pos === h.heroPos ? 'Moi' : e.pos;
  const verb = e.allin ? 'all-in' : e.act;
  const amt = e.to != null && e.act !== 'call' ? ' ' + fmt(e.to) : e.act === 'call' ? ' ' + fmt(e.amount) : '';
  const cls = e.pos === h.heroPos ? 'me' : '';
  return `<span class="${cls}">${who} <b>${verb}${amt}</b></span>`;
}

let sessionOpen = false;
function sessionForm() {
  const lv = draft.level || {};
  const tags = store.get('tags', []);
  return `<div class="session-form">
    <label>Tournoi / tag<input data-f="tag" list="tags" value="${esc(draft.tag)}" placeholder="ex. WSOP Main"></label>
    <datalist id="tags">${tags.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    <div class="lv">
      <label>SB<input inputmode="numeric" data-f="sb" value="${esc(lv.sb)}"></label>
      <label>BB<input inputmode="numeric" data-f="bb" value="${esc(lv.bb)}"></label>
      <label>Ante<input inputmode="numeric" data-f="ante" value="${esc(lv.ante)}"></label>
    </div>
    <button class="pill" data-a="session">OK</button>
  </div>`;
}

/* ---------- Actions sur la saisie ---------- */
function changed() { saveDraft(); render(); }

// Mode de sélection des positions : 'me' (ma position) ou 'op' (adversaires)
let posModeSel = null;
let seatsOpen = false;
let scrollEnd = false;
let lastTapped = null;
function posMode() { return posModeSel || (draft.heroPos ? 'op' : 'me'); }
function buzz() { try { navigator.vibrate?.(12); } catch { /* pas de vibration */ } }

function togglePos(p) {
  const h = draft;
  const before = players(h).join();
  if (posMode() === 'me') {
    delete h.opponents[p];
    h.heroPos = p;
    posModeSel = 'op'; // enchaîne directement sur les adversaires
  } else if (p === h.heroPos) {
    toast('C’est ta position. Touche « 1. Ma position » pour la changer.');
    return;
  } else if (h.opponents[p]) {
    delete h.opponents[p];
  } else {
    h.opponents[p] = { stack: h.heroStack, cards: [null, null] };
  }
  lastTapped = p;
  buzz();
  if (before !== players(h).join() && h.actions.length) { h.actions = []; h.result = null; toast('Joueurs modifiés : actions effacées'); }
}

// Montant de relance en cours d'édition (null = panneau fermé)
let raiseTo = null;
function clampRaise(x, st) {
  const max = st.sizes.max;
  const min = r1(Math.min(max, st.currentBet + (st.currentBet > 0 ? 0.1 : 0.5)));
  return r1(Math.max(min, Math.min(max, x)));
}

function addAction(a) {
  const st = replay(draft);
  if (st.status !== 'action') return;
  draft.actions.push({ pos: st.next, ...a });
  raiseTo = null;
  seatsOpen = false;
  scrollEnd = true;
  const after = replay(draft);
  // Ouvre le choix des cartes du board au changement de street
  if (after.streetIdx > st.streetIdx || (after.status === 'showdown' && st.status === 'action')) {
    const need = after.status === 'showdown' ? 5 : [0, 3, 4, 5][after.streetIdx];
    const i = draft.board.findIndex((c, k) => !c && k < need);
    if (i >= 0) { changed(); openPicker({ kind: 'board', i }); return; }
  }
  changed();
}

async function save() {
  const h = draft;
  if (!h.heroPos && !h.heroCards.some(Boolean)) { toast('Rien à enregistrer'); return; }
  const st = replay(h);
  // Net, pot et résultat sont toujours recalculés à partir du coup tel qu'il est maintenant,
  // pour que la liste, le détail et le replayer reflètent la dernière modification.
  const result = st.status === 'showdown' ? (st.auto ? st.auto.result : h.result) : null;
  const hand = { ...h, net: st.net, pot: st.pot, result, updatedAt: Date.now() };
  try {
    Object.assign(hand, await saveHand(hand));
  } catch (e) {
    toast("Erreur d'enregistrement : stockage indisponible");
    return;
  }
  const wasEdit = !!h.id;
  // Pré-remplissage de la main suivante. Quand on corrige une ancienne main, on ne touche pas
  // au tapis ni au niveau actuels ; seule la dernière main enregistrée les met à jour.
  const prefs = store.get('prefs', {});
  if (!wasEdit || prefs.lastId === h.id) {
    prefs.lastId = hand.id;
    prefs.tag = h.tag;
    prefs.level = h.level;
    prefs.heroStack = st.net != null ? r1(Math.max(0, num(h.heroStack) + st.net)) : h.heroStack;
    store.set('prefs', prefs);
  }
  if (h.tag) store.set('tags', [h.tag, ...store.get('tags', []).filter((t) => t !== h.tag)].slice(0, 12));
  draft = freshHand();
  posModeSel = null; raiseTo = null;
  saveDraft();
  toast(wasEdit ? 'Main modifiée' : 'Main enregistrée');
  if (wasEdit) location.hash = '#hand-' + hand.id; else render();
}

/* ---------- Écran : liste ---------- */
let filter = { q: '', tag: null, review: false };
let cache = [];

function matches(hd, q) {
  if (!q) return true;
  const hay = [comboText(hd.heroCards), cardsText(hd.heroCards), hd.heroPos, ...Object.keys(hd.opponents || {}), hd.tag, hd.note, cardsText(hd.board)].join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

async function renderList() {
  $('#title').textContent = 'Mes mains';
  $('#footer').hidden = true;
  cache = await listHands().catch(() => []);
  const tags = [...new Set(cache.map((x) => x.tag).filter(Boolean))].slice(0, 8);
  const shown = cache.filter((x) => (!filter.tag || x.tag === filter.tag) && (!filter.review || x.review) && matches(x, filter.q));
  const groups = [];
  for (const x of shown) {
    const d = new Date(x.createdAt);
    const key = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' }) + (x.tag ? ' · ' + x.tag : '');
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) groups.push((g = { key, items: [] }));
    g.items.push(x);
  }
  $('#view').innerHTML = `
    <input class="search" type="search" id="q" placeholder="Chercher : AK, BTN, bluff…" value="${esc(filter.q)}" aria-label="Chercher">
    <div class="chips">
      <button class="pill ${!filter.tag && !filter.review ? 'on' : ''}" data-a="f-all">Toutes</button>
      <button class="pill ${filter.review ? 'on' : ''}" data-a="f-review">À revoir</button>
      ${tags.map((t) => `<button class="pill ${filter.tag === t ? 'on' : ''}" data-a="f-tag" data-v="${esc(t)}">${esc(t)}</button>`).join('')}
    </div>
    <div id="rows">
    ${groups.length ? groups.map((g) => `
      <h3 class="lbl">${esc(g.key)}</h3>
      ${g.items.map(rowHTML).join('')}`).join('')
      : `<p class="hint big">${cache.length ? 'Aucune main ne correspond.' : 'Aucune main pour l’instant. Enregistre ta première main depuis « Nouvelle main ».'}</p>`}
    </div>
    <details class="backup">
      <summary>Sauvegarde (${cache.length} mains)</summary>
      <p class="hint">Les mains sont stockées uniquement sur ce téléphone. Exporte-les de temps en temps.</p>
      <div class="acts">
        <button class="act" data-a="export">Exporter</button>
        <label class="act file">Importer<input type="file" accept=".json,application/json" id="import" hidden></label>
      </div>
    </details>`;
}

function rowHTML(x) {
  const opps = POSITIONS.filter((p) => x.opponents?.[p]);
  const vs = opps.length ? ' vs ' + opps.join(', ') : '';
  const net = x.net != null ? `<span class="net ${x.net >= 0 ? 'win' : 'loss'}">${signed(x.net)}</span>` : '';
  return `<a class="hand-row" href="#hand-${esc(x.id)}">
    <span class="hc">${cardHTML(x.heroCards?.[0], 'mc')}${cardHTML(x.heroCards?.[1], 'mc')}</span>
    <span class="txt"><b>${esc(x.heroPos || '?')}${esc(vs)} · ${fmt(x.heroStack)} BB ${x.review ? '<em class="tag-review">à revoir</em>' : ''}</b>
      <small>${esc(cardsText(x.board) || 'Préflop')}${x.note ? ' · ' + esc(x.note) : ''}</small></span>
    ${net}
  </a>`;
}

/* ---------- Écran : détail ---------- */
let confirmDelete = false;
async function renderHand(id) {
  const x = await getHand(id).catch(() => null);
  $('#footer').hidden = true;
  if (!x) { $('#title').textContent = 'Main introuvable'; $('#view').innerHTML = `<p class="hint big"><a href="#list">Retour à la liste</a></p>`; return; }
  const st = replay(x);
  const lv = x.level || {};
  const opps = POSITIONS.filter((p) => x.opponents?.[p]);
  $('#title').textContent = `${x.heroPos || '?'}${opps.length ? ' vs ' + opps.join(', ') : ''}`;
  const when = new Date(x.createdAt).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const streets = STREETS.map((s, k) => {
    const items = st.log.filter((e) => e.street === s);
    const cards = s === 'flop' ? x.board.slice(0, 3) : s === 'turn' ? [x.board[3]] : s === 'river' ? [x.board[4]] : [];
    if (!items.length && !cards.some(Boolean)) return '';
    return `<div class="street"><div class="street-h"><span class="lbl">${STREET_LABEL[s]}</span> ${cards.filter(Boolean).map((c) => cardHTML(c, 'mc')).join('')}</div>
      <div>${items.map((e) => actText(e, x)).join(' · ') || '<span class="muted">—</span>'}</div></div>`;
  }).join('');
  const shown = opps.filter((p) => x.opponents[p].cards?.some(Boolean));
  $('#view').innerHTML = `
    <a class="back" href="#list">‹ Mes mains</a>
    <p class="muted">${esc(x.tag || 'Sans tag')} · ${lv.bb ? `${esc(lv.sb)}/${esc(lv.bb)}${lv.ante ? ' a' + esc(lv.ante) : ''} · ` : ''}${esc(when)}</p>
    <section class="row top">
      <span class="hero-cards">${cardHTML(x.heroCards?.[0])}${cardHTML(x.heroCards?.[1])}</span>
      <span class="grow muted">Moi ${esc(x.heroPos || '?')} · ${fmt(x.heroStack)} BB<br>${opps.map((p) => `${p} · ${fmt(x.opponents[p].stack)} BB`).join('<br>')}</span>
      ${x.net != null ? `<span class="net big ${x.net >= 0 ? 'win' : 'loss'}">${signed(x.net)}</span>` : ''}
    </section>
    ${streets}
    ${shown.length ? `<div class="street"><span class="lbl">Cartes montrées</span><div class="shown">${shown.map((p) => `<span class="shown-p"><b>${p}</b><span class="hc">${x.opponents[p].cards.map((c) => cardHTML(c, 'mc')).join('')}</span></span>`).join('')}</div></div>` : ''}
    <p class="muted">Pot final ${fmt(st.pot)} BB${x.result ? ' · ' + { win: 'gagné', split: 'partagé', lose: 'perdu' }[x.result] : ''}</p>
    ${x.note || x.review ? `<div class="note">${x.review ? '<em class="tag-review">à revoir</em> ' : ''}${esc(x.note)}</div>` : ''}
    <a class="act replay-btn" href="#replay-${esc(x.id)}">▶ Rejouer la main</a>
    <div class="acts">
      <button class="act" data-a="edit" data-v="${esc(x.id)}">Modifier</button>
      <button class="act danger" data-a="delete" data-v="${esc(x.id)}">${confirmDelete ? 'Confirmer' : 'Supprimer'}</button>
    </div>`;
}

/* ---------- Écran : replayer ---------- */
let rp = { id: null, hand: null, step: 0, timer: null };

function stopPlay() { clearInterval(rp.timer); rp.timer = null; }

async function renderReplay(id) {
  $('#footer').hidden = true;
  // On relit toujours la main depuis le stockage : si elle a été modifiée entre-temps,
  // le replayer affiche la nouvelle version (et repart du début).
  const hand = await getHand(id).catch(() => null);
  const changedHand = rp.id !== id || !rp.hand || !hand || (hand.updatedAt || 0) !== (rp.hand.updatedAt || 0);
  if (changedHand) {
    stopPlay();
    rp = { id, hand, step: 0, timer: null };
  } else {
    rp.hand = hand;
  }
  const x = rp.hand;
  if (!x) { $('#title').textContent = 'Main introuvable'; $('#view').innerHTML = `<p class="hint big"><a href="#list">Retour à la liste</a></p>`; return; }
  $('#title').textContent = 'Replayer';
  drawReplay();
}

function drawReplay() {
  const x = rp.hand;
  const total = x.actions.length;
  const last = total + 1; // dernière étape : résultat
  rp.step = Math.max(0, Math.min(last, rp.step));
  const k = Math.min(rp.step, total);
  const st = replay({ ...x, actions: x.actions.slice(0, k) });
  const final = rp.step === last;
  const full = replay(x);
  const lastAct = k > 0 ? st.log[st.log.length - 1] : null;
  // Board visible selon la street atteinte
  const shownBoard = st.status === 'showdown' || final ? 5 : [0, 3, 4, 5][st.streetIdx];
  const board = x.board.map((c, i) => (i < shownBoard && c ? cardHTML(c, 'rc') : `<span class="rc back${i < shownBoard ? '' : ' ghost'}"></span>`)).join('');
  const heroIdx = POSITIONS.indexOf(x.heroPos);
  const seats = players(x).map((p) => {
    const rel = (POSITIONS.indexOf(p) - heroIdx + 9) % 9;
    const ang = (Math.PI / 2) + rel * (2 * Math.PI / 9);
    const sx = 50 + 41 * Math.cos(ang), sy = 50 + 41 * Math.sin(ang);
    const bx = 50 + 23 * Math.cos(ang), by = 50 + 25 * Math.sin(ang);
    const isHero = p === x.heroPos;
    const cards = isHero ? x.heroCards : (final ? x.opponents[p]?.cards : null);
    const cardsHTML = cards && cards.some(Boolean)
      ? cards.map((c) => cardHTML(c, 'rc sm')).join('')
      : '<span class="rc sm back"></span><span class="rc sm back"></span>';
    const folded = st.folded.has(p);
    const acting = !final && st.next === p;
    const justActed = lastAct && lastAct.pos === p && !final;
    const bet = st.committed[p] || 0;
    const winner = final && (full.status === 'fold' ? full.winner === p : full.auto ? full.auto.winners.includes(p) : (isHero && x.result === 'win'));
    return `<div class="seat ${isHero ? 'hero' : ''} ${folded ? 'folded' : ''} ${acting ? 'acting' : ''} ${winner ? 'winner' : ''}" style="left:${sx}%;top:${sy}%">
        <div class="seat-cards">${cardsHTML}</div>
        <div class="seat-box"><b>${isHero ? 'Moi' : p}</b><span>${fmt(st.remaining[p])}</span></div>
        ${justActed ? `<span class="bubble">${esc(actLabel(lastAct))}</span>` : ''}
      </div>
      ${bet > 0 && !final ? `<span class="bet" style="left:${bx}%;top:${by}%">${fmt(bet)}</span>` : ''}`;
  }).join('');

  let caption;
  if (final) {
    caption = full.status === 'fold'
      ? `${full.winner === x.heroPos ? 'Je gagne' : full.winner + ' gagne'} ${fmt(full.pot)} BB`
      : full.auto ? (full.auto.result === 'lose' ? `${full.auto.winners.join(', ')} gagne avec ${full.auto.bestHand.toLowerCase()}` : `${full.auto.result === 'split' ? 'Partagé' : 'Je gagne'} avec ${full.auto.heroHand.toLowerCase()}`)
      : x.result ? { win: 'Je gagne', split: 'Pot partagé', lose: 'Je perds' }[x.result] : 'Fin du coup';
    if (full.net != null) caption += ` · ${signed(full.net)} BB pour moi`;
  } else if (lastAct) {
    caption = `${STREET_LABEL[lastAct.street]} : ${lastAct.pos === x.heroPos ? 'Moi' : lastAct.pos} ${actLabel(lastAct)}`;
  } else {
    caption = 'Début du coup : blindes posées';
  }

  $('#view').innerHTML = `
    <a class="back" href="#hand-${esc(x.id)}">‹ Détail de la main</a>
    <div class="table-wrap">
      <div class="felt"></div>
      <div class="center">
        <div class="rboard">${board}</div>
        <div class="rpot">Pot ${fmt(st.pot)} BB</div>
      </div>
      ${seats}
    </div>
    <p class="caption">${esc(caption)}</p>
    <div class="progress"><span style="width:${(rp.step / last) * 100}%"></span></div>
    <div class="controls">
      <button class="ctl" data-a="rp-first" aria-label="Début">⏮</button>
      <button class="ctl" data-a="rp-prev" aria-label="Précédent">◀</button>
      <button class="ctl play" data-a="rp-play" aria-label="${rp.timer ? 'Pause' : 'Lecture'}">${rp.timer ? '❚❚' : '▶'}</button>
      <button class="ctl" data-a="rp-next" aria-label="Suivant">▶▶</button>
      <button class="ctl" data-a="rp-last" aria-label="Fin">⏭</button>
    </div>
    <p class="hint" style="text-align:center">Étape ${rp.step} / ${last}</p>`;
}

function actLabel(e) {
  const verb = e.allin ? 'all-in' : e.act;
  if (e.act === 'call') return `${verb} ${fmt(e.amount)}`;
  if (e.to != null) return `${verb} ${fmt(e.to)}`;
  return verb;
}

function togglePlay() {
  if (rp.timer) { stopPlay(); drawReplay(); return; }
  if (rp.step >= rp.hand.actions.length + 1) rp.step = 0;
  rp.timer = setInterval(() => {
    rp.step += 1;
    if (rp.step >= rp.hand.actions.length + 1) stopPlay();
    drawReplay();
  }, 1100);
  drawReplay();
}

/* ---------- Rendu ---------- */
async function render() {
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.route === (route === 'hand' ? 'list' : route)));
  if (route !== 'new') $('#actionbar').hidden = true;
  if (route !== 'replay') stopPlay();
  if (route === 'list') await renderList();
  else if (route === 'hand') await renderHand(routeArg);
  else if (route === 'replay') await renderReplay(routeArg);
  else renderNew();
  renderPicker();
}

/* ---------- Évènements ---------- */
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-a]');
  if (!b || b.disabled) return;
  const a = b.dataset.a, v = b.dataset.v;
  switch (a) {
    case 'pos': togglePos(v); changed(); break;
    case 'stack': draft.heroStack = r1(Math.max(0, num(draft.heroStack) + Number(v))); changed(); break;
    case 'card': openPicker({ kind: b.dataset.k, i: Number(b.dataset.i), pos: b.dataset.pos }); break;
    case 'pick-close': closePicker(); break;
    case 'pick-go': picker = { target: { ...picker.target, i: Number(b.dataset.i) }, rank: null }; renderPicker(); break;
    case 'pick-clear': setCard(picker.target, null); saveDraft(); closePicker(); render(); break;
    case 'pick-rank': picker.rank = v; renderPicker(); break;
    case 'pick-suit': {
      const t = picker.target;
      setCard(t, picker.rank + v);
      saveDraft();
      const n = nextTarget(t);
      picker = n ? { target: n, rank: null } : null;
      await render();
      break;
    }
    case 'act': addAction({ act: v }); break;
    case 'posmode': posModeSel = v; render(); break;
    case 'seats-edit': seatsOpen = true; render(); break;
    case 'r-open': {
      const st = replay(draft);
      raiseTo = raiseTo != null ? null : clampRaise(st.sizes.list[0]?.to ?? st.currentBet * 2, st);
      render();
      break;
    }
    case 'r-set': raiseTo = Number(v); render(); break;
    case 'r-step': {
      const st = replay(draft);
      const step = raiseTo < 10 ? 0.5 : raiseTo < 40 ? 1 : 5;
      raiseTo = clampRaise(r1(raiseTo + step * Number(v)), st);
      render();
      break;
    }
    case 'r-ok': {
      const st = replay(draft);
      const x = clampRaise(raiseTo, st);
      if (x >= st.sizes.max) addAction({ act: 'allin' });
      else addAction({ act: st.sizes.isBet ? 'bet' : 'raise', to: x });
      break;
    }
    case 'result': draft.result = v; changed(); break;
    case 'undo': draft.actions.pop(); draft.result = null; raiseTo = null; changed(); break;
    case 'reset':
      if (b.dataset.confirm) { draft = freshHand(); posModeSel = null; raiseTo = null; changed(); toast('Main vidée'); }
      else { b.dataset.confirm = '1'; b.textContent = 'Sûr ?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.confirm; b.textContent = 'Vider'; } }, 2500); }
      break;
    case 'save': save(); break;
    case 'session': sessionOpen = !sessionOpen; render(); break;
    case 'f-all': filter = { q: filter.q, tag: null, review: false }; render(); break;
    case 'f-review': filter.review = !filter.review; render(); break;
    case 'f-tag': filter.tag = filter.tag === v ? null : v; render(); break;
    case 'edit': {
      const x = await getHand(v);
      if (x) { draft = JSON.parse(JSON.stringify(x)); delete draft.net; delete draft.pot; saveDraft(); location.hash = '#new'; }
      break;
    }
    case 'delete':
      if (!confirmDelete) { confirmDelete = true; render(); setTimeout(() => { confirmDelete = false; if (route === 'hand') render(); }, 3000); }
      else {
        confirmDelete = false; await deleteHand(v);
        if (rp.id === v) { stopPlay(); rp = { id: null, hand: null, step: 0, timer: null }; }
        if (draft.id === v) { draft = freshHand(); saveDraft(); }
        toast('Main supprimée'); location.hash = '#list';
      }
      break;
    case 'export': exportHands(); break;
    case 'rp-first': stopPlay(); rp.step = 0; drawReplay(); break;
    case 'rp-prev': stopPlay(); rp.step -= 1; drawReplay(); break;
    case 'rp-next': stopPlay(); rp.step += 1; drawReplay(); break;
    case 'rp-last': stopPlay(); rp.step = rp.hand.actions.length + 1; drawReplay(); break;
    case 'rp-play': togglePlay(); break;
  }
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'ramt') { raiseTo = num(ev.target.value); render(); return; }
  const f = ev.target.dataset?.f;
  if (!f) return;
  const v = ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value;
  if (f === 'herostack') draft.heroStack = r1(num(v));
  else if (f === 'oppstack') draft.opponents[ev.target.dataset.pos].stack = r1(num(v));
  else if (f === 'tag') draft.tag = v.trim();
  else if (['sb', 'bb', 'ante'].includes(f)) draft.level = { ...draft.level, [f]: v.trim() };
  else if (f === 'review') draft.review = v;
  else if (f === 'note') { draft.note = v; saveDraft(); return; }
  changed();
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'q') {
    filter.q = ev.target.value;
    const shown = cache.filter((x) => (!filter.tag || x.tag === filter.tag) && (!filter.review || x.review) && matches(x, filter.q));
    $('#rows').innerHTML = shown.map(rowHTML).join('') || '<p class="hint big">Aucune main ne correspond.</p>';
  } else if (ev.target.dataset?.f === 'note') {
    draft.note = ev.target.value; saveDraft();
  }
});

document.addEventListener('change', async (ev) => {
  if (ev.target.id !== 'import') return;
  const file = ev.target.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : data.hands;
    let n = 0;
    for (const x of list || []) { if (x && x.id && x.createdAt) { await saveHand(x); n++; } }
    toast(`${n} main(s) importée(s)`);
    render();
  } catch {
    toast('Fichier illisible');
  }
});

async function exportHands() {
  const hands = await listHands();
  const blob = new Blob([JSON.stringify({ app: 'poker-live-tracker', v: 1, exportedAt: new Date().toISOString(), hands }, null, 1)], { type: 'application/json' });
  const d = new Date();
  const name = `mains-poker-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch { /* annulé : on télécharge */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- Démarrage ---------- */
parseRoute();
render();
requestPersistence();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Quand une nouvelle version de l'appli est installée, on recharge une fois pour l'utiliser tout de suite.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => reg.update()).catch(() => {});
}
