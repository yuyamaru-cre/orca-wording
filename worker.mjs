import { synchronize } from './sync.mjs'
import { login } from './google.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdirSync, rmdirSync, readFileSync, renameSync } from 'node:fs'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const storageOptions = ['local', 'drive']

function readOptional(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function writeAtomically(directory, name, text, canReplace = () => true) {
  await mkdir(directory, { recursive: true })
  const temporaryDirectory = await mkdtemp(join(directory, '.' + name + '-'))
  try {
    const temporaryFile = join(temporaryDirectory, name)
    await writeFile(temporaryFile, text, { encoding: 'utf8', mode: 0o600 })
    const destination = join(directory, name)
    const lock = join(directory, '.words-lock')
    mkdirSync(lock)
    try {
      if (!canReplace(destination)) return false
      renameSync(temporaryFile, destination)
      return true
    } finally {
      rmdirSync(lock)
    }
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true })
  }
}

export default function activate(orca, transport) {
  const directory = join(homedir(), '.config', 'ai-wording')

  const credentials = join(directory, 'drive-credentials.json')
  const storagePath = join(directory, 'storage')
  const storageValue = () => readOptional(storagePath)?.trim() === 'drive' ? 'drive' : 'local'
  let queue = Promise.resolve()
  function refresh() {
    queue = queue.then(async () => {
      if (storageValue() !== 'drive') return
      const result = await synchronize(directory, transport?.send).catch(() => 'error')
      await writeAtomically(directory, 'sync-status.txt', result)
    }).catch(() => {})
    return queue
  }
  if (!transport?.send) setInterval(refresh, 60000).unref()

  let auth = 'idle'
  const account = () => ({
    auth, storage: storageValue(),
    email: JSON.parse(readOptional(credentials) ?? '{}').email ?? ''
  })

  orca.panels.handle('google-login', async () => {
    if (auth === 'pending') return account()
    const config = readOptional(new URL('./drive-client.json', import.meta.url)) ?? readOptional(join(directory, 'drive-client.json'))
    const client = config ? JSON.parse(config).installed : JSON.parse(readOptional(credentials) ?? '{}')
    if (!client?.client_id || !client.client_secret) return { ...account(), auth: 'unconfigured' }
    auth = 'pending'
    try {
      await login(client, async data => {
        await writeAtomically(directory, 'drive-credentials.json', JSON.stringify(data))
        await writeAtomically(directory, 'storage', 'drive')
        await refresh()
      }, result => { auth = result }, transport)
    } catch {
      auth = 'failed'
    }
    return account()
  })

  orca.panels.handle('google-status', async () => {
    if (auth === 'pending') await delay(1000)
    return account()
  })

  orca.panels.handle('google-disconnect', async () => {
    if (auth === 'pending') return account()
    if (storageValue() === 'drive') await writeAtomically(directory, 'storage', 'local')
    await rm(credentials, { force: true })
    auth = 'idle'
    return account()
  })

  orca.panels.handle('read', async () => {
    await refresh()
    const storage = storageValue()
    if (!storageOptions.includes(storage)) throw new Error('Invalid storage setting')
    return {
      ...account(),
      text: readOptional(join(directory, 'words.txt')),
      storage,
      syncStatus: readOptional(join(directory, 'sync-status.txt'))?.trim() ?? null,
    }
  })

  orca.panels.handle('save', async (input) => {
    if (typeof input?.text !== 'string' ||
        (input.original !== null && typeof input.original !== 'string')) {
      throw new TypeError('Invalid draft')
    }
    if (!await writeAtomically(directory, 'words.txt', input.text,
      path => readOptional(path) === input.original)) return 'changed'
    await refresh()
    return storageValue() === 'drive' ? readOptional(join(directory, 'sync-status.txt')) : 'saved'
  })

  orca.panels.handle('set-storage', async (input) => {
    if (auth === 'pending') throw Error('Login pending')
    if (!storageOptions.includes(input?.storage)) throw new TypeError('Invalid storage')
    if (input.storage === 'drive') {
      try {
        if (!(await stat(join(directory, 'drive-credentials.json'))).isFile()) {
          return 'credentials-required'
        }
      } catch (error) {
        if (error.code === 'ENOENT') return 'credentials-required'
        throw error
      }
    }
    await writeAtomically(directory, 'storage', input.storage)
    await refresh()
    return storageValue() === 'drive' ? readOptional(join(directory, 'sync-status.txt')) : 'saved'
  })
}
