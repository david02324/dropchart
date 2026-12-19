const NAME = 'dropchart'
const STORE = 'files'

export interface StoredFile {
  id: number
  name: string
  bytes: Uint8Array
}

export const known = new Set<string>()

let opening: Promise<IDBDatabase> | undefined

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 4)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true })
      if (!db.objectStoreNames.contains('scores')) db.createObjectStore('scores', { autoIncrement: true })
      if (!db.objectStoreNames.contains('skins')) db.createObjectStore('skins', { autoIncrement: true })
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return opening
}

export function run<T>(
  name: string,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(name, mode)
        const request = work(transaction.objectStore(name))
        transaction.oncomplete = () => resolve(request.result)
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      }),
  )
}

export async function storeFile(name: string, bytes: Uint8Array): Promise<number | undefined> {
  try {
    void navigator.storage?.persist?.()
    const id = await run(STORE, 'readwrite', (store) => store.add({ name, bytes, added: Date.now() }))
    return Number(id)
  } catch {
    return undefined
  }
}

export async function storedIds(): Promise<number[]> {
  try {
    return (await run(STORE, 'readonly', (store) => store.getAllKeys())) as number[]
  } catch {
    return []
  }
}

export async function storedFile(id: number): Promise<StoredFile | undefined> {
  try {
    return (await run(STORE, 'readonly', (store) => store.get(id))) as StoredFile | undefined
  } catch {
    return undefined
  }
}

export async function forgetFile(id: number): Promise<void> {
  try {
    await run(STORE, 'readwrite', (store) => store.delete(id))
    await run('meta', 'readwrite', (store) => store.delete(id))
  } catch {
    return
  }
}

export function replaceAll(
  files: { name: string; bytes: Uint8Array; added: number }[],
  scores: unknown[],
  skins: { name: string; bytes: Uint8Array }[],
): Promise<{ files: number[]; skins: number[] }> {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const transaction = db.transaction([STORE, 'scores', 'skins', 'meta'], 'readwrite')
        const ids = { files: [] as number[], skins: [] as number[] }
        for (const name of [STORE, 'scores', 'skins', 'meta']) transaction.objectStore(name).clear()
        files.forEach((file, at) => {
          const request = transaction.objectStore(STORE).add(file)
          request.onsuccess = () => (ids.files[at] = Number(request.result))
        })
        for (const score of scores) transaction.objectStore('scores').add(score)
        skins.forEach((skin, at) => {
          const request = transaction.objectStore('skins').add(skin)
          request.onsuccess = () => (ids.skins[at] = Number(request.result))
        })
        transaction.oncomplete = () => resolve(ids)
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      }),
  )
}

export interface Usage {
  used: number
  quota: number
  persistent: boolean
}

export async function usage(): Promise<Usage | undefined> {
  try {
    const estimate = await navigator.storage.estimate()
    return {
      used: estimate.usage ?? 0,
      quota: estimate.quota ?? 0,
      persistent: await navigator.storage.persisted(),
    }
  } catch {
    return undefined
  }
}
