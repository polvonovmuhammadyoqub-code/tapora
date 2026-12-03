import type { ReceiptInput } from '@tapora/shared';

export interface Entry {
  key: string;
  sale: ReceiptInput;
  createdAt: number;
  blockedReason?: string;
}

async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const opened = indexedDB.open('tapora-synthetic-outbox', 1);
    opened.onupgradeneeded = () => {
      const store = opened.result.createObjectStore('sales', { keyPath: 'key' });
      store.createIndex('terminal', 'sale.terminalId');
    };
    opened.onsuccess = () => resolve(opened.result);
    opened.onerror = () => reject(opened.error);
    opened.onblocked = () => reject(new Error('Close other Agent tabs and try again.'));
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('sales', mode);
      const operation = run(tx.objectStore('sales'));
      tx.oncomplete = () => resolve(operation.result);
      tx.onabort = () => reject(tx.error ?? new Error('Outbox update was interrupted.'));
    });
  } finally {
    db.close();
  }
}

export async function list(terminalId: string) {
  const entries: Entry[] = await transaction('readonly', (store) => store.index('terminal').getAll(terminalId));
  return entries.sort((a, b) => a.createdAt - b.createdAt);
}

export const save = (entry: Entry) => transaction('readwrite', (store) => store.put(entry));
export const remove = (key: string) => transaction('readwrite', (store) => store.delete(key));
