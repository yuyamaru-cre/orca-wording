import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

export default function activate(orca) {
  const directory = join(homedir(), '.config', 'ai-wording')
  const path = join(directory, 'words.txt')

  orca.panels.handle('read', async () => {
    try {
      return await readFile(path, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return ''
      throw error
    }
  })

  orca.panels.handle('save', async (input) => {
    if (typeof input?.text !== 'string') {
      throw new TypeError('text must be a string')
    }

    await mkdir(directory, { recursive: true })
    const temporaryDirectory = await mkdtemp(join(directory, '.words-'))
    try {
      const temporaryFile = join(temporaryDirectory, 'words.txt')
      await writeFile(temporaryFile, input.text, { encoding: 'utf8', mode: 0o600 })
      await rename(temporaryFile, path)
    } finally {
      await rm(temporaryDirectory, { recursive: true, force: true })
    }
    return null
  })
}
