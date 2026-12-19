import { Zip, ZipPassThrough, strFromU8, strToU8, unzipSync } from 'fflate'
import { replaceAll, run, storedFile, storedIds } from './library.ts'
import type { Settings } from './settings.ts'

const KEY = 'orbiculus.settings'
const VERSION = 1

interface Manifest {
  app: 'orbiculus' | 'dropchart'
  version: number
  files: { id: number; name: string; added?: number }[]
  skins: { id: number; name: string }[]
}

export interface Backup {
  name: string
  manifest: Manifest
  settings: Partial<Settings>
  scores: unknown[]
  entries: Record<string, Uint8Array>
}

export async function exportAll(): Promise<{ files: number; scores: number; skins: number }> {
  const parts: Blob[] = []
  let failed: unknown
  const zip = new Zip((error, chunk) => {
    if (error) failed = error
    else parts.push(new Blob([chunk as BlobPart]))
  })
  const put = (path: string, bytes: Uint8Array) => {
    const entry = new ZipPassThrough(path)
    zip.add(entry)
    entry.push(bytes, true)
  }
  const manifest: Manifest = { app: 'orbiculus', version: VERSION, files: [], skins: [] }
  for (const id of await storedIds()) {
    const file = (await storedFile(id)) as { id: number; name: string; bytes: Uint8Array; added?: number } | undefined
    if (!file) continue
    put(`files/${manifest.files.length}`, file.bytes)
    manifest.files.push({ id, name: file.name, added: file.added })
  }
  const skinIds = (await run('skins', 'readonly', (store) => store.getAllKeys())) as number[]
  for (const id of skinIds) {
    const skin = (await run('skins', 'readonly', (store) => store.get(id))) as { name: string; bytes: Uint8Array } | undefined
    if (!skin) continue
    put(`skins/${manifest.skins.length}`, skin.bytes)
    manifest.skins.push({ id, name: skin.name })
  }
  const scores = (await run('scores', 'readonly', (store) => store.getAll())) as unknown[]
  put('scores.json', strToU8(JSON.stringify(scores)))
  put('settings.json', strToU8(localStorage.getItem(KEY) ?? '{}'))
  put('manifest.json', strToU8(JSON.stringify(manifest)))
  zip.end()
  if (failed) throw failed
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(parts, { type: 'application/octet-stream' }))
  const now = new Date()
  const two = (value: number) => String(value).padStart(2, '0')
  link.download = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.dcb`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  return { files: manifest.files.length, scores: scores.length, skins: manifest.skins.length }
}

export async function readBackup(file: File): Promise<Backup> {
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const text = (path: string) => {
    const bytes = entries[path]
    if (!bytes) throw new Error('missing')
    return JSON.parse(strFromU8(bytes))
  }
  const manifest = text('manifest.json') as Manifest
  if ((manifest.app !== 'orbiculus' && manifest.app !== 'dropchart') || manifest.version !== VERSION || !Array.isArray(manifest.files) || !Array.isArray(manifest.skins)) throw new Error('format')
  const scores = text('scores.json') as unknown[]
  const settings = text('settings.json') as Partial<Settings>
  if (!Array.isArray(scores) || typeof settings !== 'object' || settings === null) throw new Error('format')
  manifest.files.forEach((_, at) => {
    if (!entries[`files/${at}`]) throw new Error('missing')
  })
  manifest.skins.forEach((_, at) => {
    if (!entries[`skins/${at}`]) throw new Error('missing')
  })
  return { name: file.name, manifest, settings, scores, entries }
}

export async function restore(backup: Backup): Promise<void> {
  const { manifest, entries } = backup
  const ids = await replaceAll(
    manifest.files.map((file, at) => ({ name: file.name, bytes: entries[`files/${at}`], added: file.added ?? Date.now() })),
    backup.scores,
    manifest.skins.map((skin, at) => ({ name: skin.name, bytes: entries[`skins/${at}`] })),
  )
  const fileIds = new Map(manifest.files.map((file, at) => [file.id, ids.files[at]]))
  const skinIds = new Map(manifest.skins.map((skin, at) => [skin.id, ids.skins[at]]))
  const settings = { ...backup.settings }
  settings.skins = (settings.skins ?? []).filter((skin) => skinIds.has(skin.id)).map((skin) => ({ ...skin, id: skinIds.get(skin.id)! }))
  settings.skin = settings.skin === undefined ? undefined : skinIds.get(settings.skin)
  if (settings.last) settings.last = { ...settings.last, stored: settings.last.stored === undefined ? undefined : fileIds.get(settings.last.stored) }
  localStorage.setItem(KEY, JSON.stringify(settings))
}
