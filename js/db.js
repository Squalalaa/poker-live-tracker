// Stockage local des mains (IndexedDB). Rien ne quitte l'appareil.

const DB_NAME = 'poker-tracker';
const DB_VERSION = 1;
const STORE = 'hands';

/**
 * Forme d'une main :
 * {
 *   id: string,
 *   createdAt: number,              // timestamp ms
 *   tag: string,                    // ex. nom du tournoi
 *   level: { sb, bb, ante },        // niveau de blinds
 *   hero: { cards: ['As','Kd'], pos: 'BTN', stackBB: 25 },
 *   villains: [{ pos: 'BB', stackBB: 40 }],
 *   streets: {                      // actions dans l'ordre
 *     preflop: [{ who: 'hero'|'BB'…, act: 'raise', amountBB: 2.2 }],
 *     flop: [], turn: [], river: []
 *   },
 *   board: ['Qh','7c','2d','Ts','9s'],
 *   note: string
 * }
 */

let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt');
          store.createIndex('tag', 'tag');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
    t.onerror = () => reject(t.error);
  }));
}

export function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
}

export function saveHand(hand) {
  const h = { ...hand, id: hand.id || newId(), createdAt: hand.createdAt || Date.now() };
  return tx('readwrite', (s) => s.put(h)).then(() => h);
}

export function getHand(id) {
  return tx('readonly', (s) => s.get(id));
}

export function deleteHand(id) {
  return tx('readwrite', (s) => s.delete(id));
}

/** Toutes les mains, la plus récente en premier. */
export async function listHands() {
  const all = await tx('readonly', (s) => s.getAll());
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

/** Demande au navigateur de ne pas effacer les données en cas de manque de place. */
export function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) {
    return navigator.storage.persist();
  }
  return Promise.resolve(false);
}
