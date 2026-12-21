import { atom, Button, read, plugin, Row, set, Stack, Text, Textarea } from 'orca'

const destinations = [
  { value: 'local', label: 'ローカル' },
  { value: 'drive', label: 'Google Drive' },
] as const
type Storage = typeof destinations[number]['value']

const syncLabels = new Map([
  ['ok', '前回の同期は成功しました'],
  ['error', '同期エラー'],
  ['conflict', '同期の競合'],
  ['retry', '同期の再試行待ち'],
])

const email = atom('')
const pending = atom(false)
const draft = atom('')
const original = atom<string | null>(null)
const storage = atom<Storage>('local')
const syncStatus = atom('')
const ready = atom(false)
const busy = atom(false)
const status = atom('')
const failed = atom(false)

async function google(action: 'login' | 'disconnect' | 'status') {
  if (read(pending)) return
  set(pending, true)
  set(failed, false)
  try {
    while (true) {
      const result = await plugin.request('google-' + action) as { auth: string, email: string, storage: Storage }
      if (result.auth === 'pending') {
        set(status, 'ブラウザで Google アカウントを選択してください')
        action = 'status'
        continue
      }
      set(email, result.email)
      set(storage, result.storage)
      set(syncStatus, '')
      if (result.auth === 'unconfigured') {
        set(failed, true)
        set(status, 'Google 連携の初期設定が必要です（drive-client.json）')
      } else if (result.auth === 'connected') {
        if (read(draft) === (read(original) ?? '')) {
          set(pending, false)
          await run('read')
        } else set(status, '接続しました。未保存の入力があります')
      } else if (action === 'disconnect') {
        set(status, 'この端末の接続を解除しました')
      } else {
        set(failed, true)
        set(status, '接続できませんでした。もう一度お試しください')
      }
      return
    }
  } catch {
    set(failed, true)
    set(status, 'Google との接続処理に失敗しました')
  } finally {
    set(pending, false)
  }
}

async function run(action: 'read' | 'save' | Storage) {
  if (read(busy) || read(pending)) return
  if (action === 'drive' && !read(email)) return google('login')
  set(busy, true)
  set(failed, false)
  set(status, action === 'read' ? '読み込み中…' : '保存中…')
  try {
    if (action === 'read') {
      const result = await plugin.request('read') as {
        email: string
        auth: string
        text: string | null
        storage: Storage
        syncStatus: string | null
      }
      set(email, result.email)
      if (result.auth === 'pending') void google('status')
      set(original, result.text)
      set(draft, result.text ?? '')
      set(storage, result.storage)
      set(syncStatus, syncLabels.get(result.syncStatus ?? '') ?? '同期状態の記録なし')
      set(ready, true)
      set(status, '読み込みました')
    } else if (action === 'save') {
      const text = read(draft)
      const result = await plugin.request('save', { text, original: read(original) })
      if (result === 'changed') {
        set(failed, true)
        set(status, '読み込み後に禁止語が更新されました。下書きを控えてから再読込してください')
        return
      }
      if (result !== 'saved' && !syncLabels.has(String(result))) throw new Error('Unexpected save result')
      set(original, text)
      set(syncStatus, syncLabels.get(String(result)) ?? '')
      set(status, '端末に保存しました')
    } else {
      const result = await plugin.request('set-storage', { storage: action })
      if (result === 'credentials-required') {
        return google('login')
      }
      if (result !== 'saved' && !syncLabels.has(String(result))) throw new Error('Unexpected storage result')
      set(storage, action)
      set(syncStatus, syncLabels.get(String(result)) ?? '')
      set(status, '保存先を変更しました')
    }
  } catch {
    set(failed, true)
    set(status, action === 'read' ? '読み込めませんでした' : '保存できませんでした')
  } finally {
    set(busy, false)
  }
}

export function setup() {
  void run('read')
}

export default function Panel() {
  const editingDisabled = read(pending) || read(busy) || !read(ready)
  return (
    <Stack gap="sm">
      <Text size="sm" muted>1行に1語。置換先は「禁止語 → 置換先」と入力します。</Text>
      <Text size="sm">保存先</Text>
      <Stack gap="xs">
        {destinations.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant="outline"
            disabled={editingDisabled || read(storage) === value}
            onPress={() => run(value)}
          >
            {value === 'drive' && !read(email) ? 'Google Drive にログイン' : label}{read(ready) && read(storage) === value ? '（選択中）' : ''}
          </Button>
        ))}
      </Stack>
      {read(email) && (
        <Stack gap="xs">
          <Text size="sm">{read(email)}</Text>
          <Button size="sm" variant="outline" disabled={editingDisabled} onPress={() => google('login')}>アカウントを切り替える</Button>
          <Button size="sm" variant="outline" disabled={editingDisabled} onPress={() => google('disconnect')}>接続を解除</Button>
        </Stack>
      )}
      <Text size="sm" tone={read(failed) ? 'danger' : 'neutral'}>{read(status)}</Text>
      <Text size="sm" muted>{read(storage) === 'local' ? 'この端末のみ' : read(syncStatus)}</Text>
      <Textarea
        label="禁止語"
        labelHidden
        rows={8}
        value={read(draft)}
        disabled={editingDisabled}
        onChange={(text) => set(draft, text)}
      />
      <Row gap="xs">
        <Button size="sm" disabled={editingDisabled} onPress={() => run('save')}>保存</Button>
        <Button size="sm" variant="outline" disabled={read(busy) || read(pending)} onPress={() => run('read')}>再読込</Button>
      </Row>
    </Stack>
  )
}
