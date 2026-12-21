import { openDrive } from './drive.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, rmdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const hash = text => createHash('sha256').update(text).digest('hex')

function write(path, text) {
  const temp = path + '.' + randomUUID()
  try {
    writeFileSync(temp, text, { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}

function optional(path) {
  try { return readFileSync(path, 'utf8') } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}

function replaceWords(dir, target, expected, text, current = () => true) {
  const lock = join(dir, '.words-lock')
  mkdirSync(lock)
  try {
    const file = join(dir, 'words.txt')
    if (!current() || storage(dir) !== target || (optional(file) ?? '') !== expected) return false
    write(file, text)
    return true
  } finally {
    rmdirSync(lock)
  }
}

function storage(dir) {
  return optional(join(dir, 'storage'))?.trim() === 'drive' ? 'drive' : 'local'
}

export async function synchronize(dir, send) {
  const target = storage(dir)
  if (target === 'local') return 'ok'
  const file = join(dir, 'words.txt')
  const path = join(dir, 'drive-credentials.json')
  const raw = readFileSync(path, 'utf8')
  const credentials = JSON.parse(raw)
  const current = () => optional(path) === raw
  const suffix = credentials.account ? '-' + hash(credentials.client_id + ':' + credentials.account) : ''
  const base = join(dir, 'drive-last-sync' + suffix)
  const local = optional(file) ?? ''
  const previous = JSON.parse(optional(base) ?? 'null')
  const drive = await openDrive(credentials, send)
  if (!current() || storage(dir) !== target || (optional(file) ?? '') !== local) return 'retry'
  let id = drive.id
  let result = local
  if (!id) {
    if (previous) return 'conflict'
    id = await drive.create(local)
    if (!id) throw Error('Drive creation failed')
  } else if (local !== drive.text) {
    if ((!previous && !local) || (previous?.id === id && previous.hash === hash(local))) {
      if (!replaceWords(dir, target, local, drive.text, current)) return 'retry'
      result = drive.text
    } else if (previous?.id === id && previous.hash === hash(drive.text)) {
      await drive.update(local)
    } else {
      write(join(dir, 'drive-conflict.txt'), drive.text)
      return 'conflict'
    }
  }
  const state = JSON.stringify({ id, hash: hash(result) })
  if (optional(base) !== state) write(base, state)
  return 'ok'
}
