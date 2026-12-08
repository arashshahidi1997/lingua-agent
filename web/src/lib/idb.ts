// A small IndexedDB store for offline use (OFF, docs/adr/0001-offline-first.md). No library: four object
// stores and get/put/delete/list are all lingua needs.
//
//   reads   API GET responses (JSON), keyed by the normalised path: what the app shows with no connection
//   outbox  progress and answers waiting to sync, in order (autoIncrement seq)
//   meta    small records: downloads, answer packs, refused changes
//   dict    dictionary entries for downloaded courses, keyed `${lang}:${word}`

const DB = 'lingua'
const VERSION = 1
export type StoreName = 'reads' | 'outbox' | 'meta' | 'dict'

let opening: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return }
    let req: IDBOpenDBRequest
    try { req = indexedDB.open(DB, VERSION) } catch { resolve(null); return }
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('reads')) db.createObjectStore('reads')
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true })
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta')
      if (!db.objectStoreNames.contains('dict')) db.createObjectStore('dict')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)        // private mode or blocked: run without a store
    req.onblocked = () => resolve(null)
  })
  return opening
}

function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then((db) => new Promise<T | undefined>((resolve, reject) => {
    if (!db) { resolve(undefined); return }
    const tx = db.transaction(store, mode)
    const req = fn(tx.objectStore(store))
    tx.oncomplete = () => resolve(req ? req.result : undefined)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  }))
}

export const idb = {
  available: () => open().then((db) => db !== null),
  get: <T>(store: StoreName, key: IDBValidKey) => run<T>(store, 'readonly', (s) => s.get(key) as IDBRequest<T>),
  put: (store: StoreName, value: unknown, key?: IDBValidKey) =>
    run<IDBValidKey>(store, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key))),
  del: (store: StoreName, key: IDBValidKey | IDBKeyRange) => run<undefined>(store, 'readwrite', (s) => s.delete(key)),
  all: <T>(store: StoreName) => run<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>).then((r) => r ?? []),
  keys: (store: StoreName) => run<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys()).then((r) => r ?? []),
  clear: (store: StoreName) => run<undefined>(store, 'readwrite', (s) => s.clear()),
  /** Many puts in one transaction (a download writes thousands of dictionary entries). */
  putMany: (store: StoreName, entries: [IDBValidKey, unknown][]) =>
    run<undefined>(store, 'readwrite', (s) => { for (const [k, v] of entries) s.put(v, k) }),
}
