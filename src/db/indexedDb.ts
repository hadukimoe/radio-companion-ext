export const DEFAULT_DB_NAME = 'radio-companion-db';
export const DB_VERSION = 2;

export const STORE_STATIONS = 'stations';
export const STORE_PROGRAMS = 'programs';
export const STORE_USER_ENTRIES = 'user_entries';
export const STORE_WATCH_KEYWORDS = 'watch_keywords';
export const STORE_FAVORITE_SERIES = 'favorite_series';

export function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function openRadioDb(
  dbName = DEFAULT_DB_NAME,
  factory: IDBFactory = globalThis.indexedDB,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(dbName, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains(STORE_STATIONS)) {
        db.createObjectStore(STORE_STATIONS, { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains(STORE_PROGRAMS)) {
        const programs = db.createObjectStore(STORE_PROGRAMS, { keyPath: 'id' });
        programs.createIndex('stationId', 'stationId', { unique: false });
        programs.createIndex('expiresAt', 'expiresAt', { unique: false });
        programs.createIndex('startAt', 'startAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_USER_ENTRIES)) {
        const entries = db.createObjectStore(STORE_USER_ENTRIES, { keyPath: 'programId' });
        entries.createIndex('status', 'status', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_WATCH_KEYWORDS)) {
        db.createObjectStore(STORE_WATCH_KEYWORDS, {
          keyPath: 'id',
          autoIncrement: true,
        });
      }

      if (!db.objectStoreNames.contains(STORE_FAVORITE_SERIES)) {
        db.createObjectStore(STORE_FAVORITE_SERIES, {
          keyPath: 'key',
        });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}
