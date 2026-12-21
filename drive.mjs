import { randomUUID } from 'node:crypto'

const host = 'https://www.googleapis.com'
const files = '/drive/v3/files'

export async function openDrive(credentials, send = fetch) {
  const { client_id, client_secret, refresh_token } = credentials
  if (!client_id || !client_secret || !refresh_token) throw Error('Missing Drive credentials')
  const auth = await send('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(20000),
    body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' })
  })
  if (!auth.ok) throw Error('Drive authorization failed')
  const { access_token } = await auth.json()
  if (!access_token) throw Error('Missing access token')
  async function request(path, method = 'GET', headers = {}, body) {
    const response = await send(host + path, {
      method, body, signal: AbortSignal.timeout(20000),
      headers: { ...headers, Authorization: 'Bearer ' + access_token }
    })
    if (!response.ok) throw Error('Drive HTTP ' + response.status)
    return response
  }

  const query = new URLSearchParams({
    spaces: 'appDataFolder', q: "name = 'words.txt' and trashed = false",
    fields: 'nextPageToken,incompleteSearch,files(id)'
  })
  const list = await (await request(files + '?' + query)).json()
  if (list.nextPageToken || list.incompleteSearch || !Array.isArray(list.files) || list.files.length > 1)
    throw Error('Ambiguous Drive files')
  if (!list.files.length) return {
    async create(text) {
      const boundary = randomUUID()
      const metadata = { name: 'words.txt', parents: ['appDataFolder'] }
      const body = ['--' + boundary, 'Content-Type: application/json; charset=UTF-8', '',
        JSON.stringify(metadata), '--' + boundary, 'Content-Type: text/plain; charset=UTF-8',
        '', text, '--' + boundary + '--', ''].join('\r\n')
      return (await (await request('/upload' + files + '?uploadType=multipart', 'POST',
        { 'Content-Type': 'multipart/related; boundary=' + boundary }, body)).json()).id
    }
  }
  const { id } = list.files[0]
  if (!id) throw Error('Missing file ID')
  const path = '/drive/v2/files/' + encodeURIComponent(id)
  const { etag } = await (await request(path + '?fields=etag')).json()
  const media = await request(path + '?alt=media')
  return {
    id, text: await media.text(),
    async update(text) {
      if (!etag) throw Error('Missing Drive ETag')
      await request('/upload' + path + '?uploadType=media', 'PUT',
        { 'Content-Type': 'text/plain; charset=UTF-8', 'If-Match': etag }, text)
    }
  }
}
