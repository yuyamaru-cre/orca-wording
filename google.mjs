import { execFile } from 'node:child_process'
import { randomBytes, createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { promisify } from 'node:util'

const scope = 'https://www.googleapis.com/auth/drive.appdata'
const random = () => randomBytes(32).toString('base64url')

function openBrowser(url) {
  if (process.platform === 'win32') return promisify(execFile)('rundll32.exe', ['url.dll,FileProtocolHandler', url])
  return promisify(execFile)(process.platform === 'darwin' ? 'open' : 'xdg-open', [url])
}

export async function login(client, save, finish, { open = openBrowser, send = fetch } = {}) {
  const { client_id, client_secret } = client
  const state = random()
  const verifier = random()
  let redirect, timer, done = false
  const server = createServer(async (req, res) => {
    const url = URL.parse(req.url, redirect)
    const reply = (status, message) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer', Connection: 'close' })
      res.end(message)
    }
    if (!url || done || req.method !== 'GET' || url.origin !== redirect || url.pathname !== '/' ||
        url.searchParams.get('state') !== state) return reply(400, '無効なリクエストです')
    done = true
    clearTimeout(timer)
    server.close()
    try {
      const code = url.searchParams.get('code')
      if (!code || url.searchParams.has('error')) throw Error('Authorization denied')
      const response = await send('https://oauth2.googleapis.com/token', {
        method: 'POST', signal: AbortSignal.timeout(20000),
        body: new URLSearchParams({ code, client_id, client_secret, redirect_uri: redirect + '/',
          code_verifier: verifier, grant_type: 'authorization_code' })
      })
      if (!response.ok) throw Error('Token exchange failed')
      const { refresh_token, access_token } = await response.json()
      if (!refresh_token || !access_token) throw Error('Missing tokens')
      const about = await send('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,permissionId)', {
        headers: { Authorization: 'Bearer ' + access_token }, signal: AbortSignal.timeout(20000)
      })
      if (!about.ok) throw Error('Drive access denied')
      const { user } = await about.json()
      if (!user?.emailAddress || !user.permissionId) throw Error('Missing identity')
      await save({ client_id, client_secret, refresh_token, email: user.emailAddress, account: user.permissionId })
      finish('connected')
      reply(200, 'Google Drive に接続しました。Orca に戻ってください。')
    } catch {
      finish('failed')
      reply(400, '接続できませんでした。Orca から再度お試しください。')
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  redirect = 'http://127.0.0.1:' + server.address().port
  const params = new URLSearchParams({ client_id, redirect_uri: redirect + '/', response_type: 'code',
    scope, state, access_type: 'offline', prompt: 'select_account consent',
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') })
  timer = setTimeout(() => {
    done = true
    server.close()
    finish('failed')
  }, 180000)
  try {
    await open('https://accounts.google.com/o/oauth2/v2/auth?' + params)
  } catch {
    clearTimeout(timer)
    server.close()
    throw Error('Browser unavailable')
  }
}
