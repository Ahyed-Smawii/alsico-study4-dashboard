import { STUDY4_DB_NAME, STUDY4_DB_VERSION } from '../config/appMetadata.js';
import { applySchemaMigrations } from './schema.js';

let dbPromise = null;

export function requestAsPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

export function openStudy4Database() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }

    const request = indexedDB.open(STUDY4_DB_NAME, STUDY4_DB_VERSION);
    request.onupgradeneeded = (event) => {
      applySchemaMigrations(
        request.result,
        event.oldVersion,
        event.newVersion,
        request.transaction,
      );
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Failed to open Study 4 IndexedDB.'));
    };
  });

  return dbPromise;
}

export async function withTransaction(storeNames, mode, fn) {
  const db = await openStudy4Database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    let result;
    let settled = false;

    const fail = (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    };

    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    tx.onabort = () => fail(tx.error || new Error('Transaction aborted.'));
    tx.onerror = () => fail(tx.error || new Error('Transaction error.'));

    Promise.resolve()
      .then(() => fn(tx))
      .then((res) => {
        result = res;
      })
      .catch((err) => {
        try {
          tx.abort();
        } catch {
          // ignore if already finished
        }
        fail(err);
      });
  });
}
