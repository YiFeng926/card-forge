/* Tiny IndexedDB wrapper. Cards never leave the device. */

const DB_NAME = 'card-forge';
const DB_VERSION = 2;
const CARD_STORE = 'cards';
const LIBRARY_STORE = 'libraries';
const META_STORE = 'meta';

let dbPromise = null;

function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CARD_STORE)) {
        const store = db.createObjectStore(CARD_STORE, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains(LIBRARY_STORE)) {
        const store = db.createObjectStore(LIBRARY_STORE, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open database'));
  });
  return dbPromise;
}

function runTransaction(storeName, mode, operation) {
  return openDatabase().then((db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    let result;
    try {
      result = operation(store);
    } catch (error) {
      reject(error);
      return;
    }
    transaction.oncomplete = () => resolve(result && result.__request ? result.__request.result : result);
    transaction.onerror = () => reject(transaction.error || new Error('Database transaction failed'));
    transaction.onabort = () => reject(transaction.error || new Error('Database transaction aborted'));
  }));
}

function requestResult(request) {
  return { __request: request };
}

export async function saveCard(card) {
  await runTransaction(CARD_STORE, 'readwrite', (store) => store.put(card));
  return card;
}

export async function getCard(id) {
  return runTransaction(CARD_STORE, 'readonly', (store) => requestResult(store.get(id)));
}

export async function getAllCards() {
  const cards = await runTransaction(CARD_STORE, 'readonly', (store) => requestResult(store.getAll()));
  return (cards || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getCardSummaries() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(CARD_STORE, 'readonly');
    const request = transaction.objectStore(CARD_STORE).openCursor();
    const summaries = [];
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(summaries);
        return;
      }
      const value = cursor.value || {};
      summaries.push({
        id: value.id,
        name: value.name,
        number: value.number,
        level: value.level,
        group: value.group,
        template: value.template,
        equipment: value.equipment,
        libraryId: value.libraryId,
        updatedAt: value.updatedAt,
      });
      cursor.continue();
    };
    request.onerror = () => reject(request.error || new Error('Failed to list cards'));
  });
}

export async function deleteCard(id) {
  await runTransaction(CARD_STORE, 'readwrite', (store) => store.delete(id));
}

export async function countCards() {
  return runTransaction(CARD_STORE, 'readonly', (store) => requestResult(store.count()));
}

export async function saveLibrary(library) {
  await runTransaction(LIBRARY_STORE, 'readwrite', (store) => store.put(library));
  return library;
}

export async function getLibrary(id) {
  return runTransaction(LIBRARY_STORE, 'readonly', (store) => requestResult(store.get(id)));
}

export async function getAllLibraries() {
  const libraries = await runTransaction(LIBRARY_STORE, 'readonly', (store) => requestResult(store.getAll()));
  return (libraries || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function deleteLibrary(id) {
  await runTransaction(LIBRARY_STORE, 'readwrite', (store) => store.delete(id));
}

export async function setMeta(key, value) {
  await runTransaction(META_STORE, 'readwrite', (store) => store.put({ key, value }));
}

export async function getMeta(key) {
  const record = await runTransaction(META_STORE, 'readonly', (store) => requestResult(store.get(key)));
  return record ? record.value : undefined;
}

export async function estimateStorage() {
  if (!navigator.storage || !navigator.storage.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    return { usage, quota };
  } catch {
    return null;
  }
}

export async function requestPersistence() {
  if (!navigator.storage || !navigator.storage.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
