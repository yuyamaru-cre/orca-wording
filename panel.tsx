import { atom, Button, read, plugin, Row, set, Stack, Text, Textarea } from 'orca'

const draft = atom('')
const ready = atom(false)
const busy = atom(false)
const status = atom('')
const failed = atom(false)

async function run(action: 'read' | 'save') {
  if (read(busy)) return
  set(busy, true)
  set(failed, false)
  set(status, action === 'read' ? '読み込み中…' : '保存中…')
  try {
    if (action === 'read') {
      const text = await plugin.request('read')
      if (typeof text !== 'string') throw new Error('Expected text')
      set(draft, text)
      set(ready, true)
      set(status, '読み込みました')
    } else {
      await plugin.request('save', { text: read(draft) })
      set(status, '保存しました')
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
  const editingDisabled = read(busy) || !read(ready)
  return (
    <Stack gap="sm">
      <Text size="sm" muted>1行に1語。置換先は「禁止語 → 置換先」と入力します。</Text>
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
        <Button size="sm" variant="outline" disabled={read(busy)} onPress={() => run('read')}>再読込</Button>
      </Row>
      <Text size="sm" tone={read(failed) ? 'danger' : 'neutral'}>{read(status)}</Text>
    </Stack>
  )
}
