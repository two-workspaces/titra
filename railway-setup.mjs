// First-boot setup for Titra on Railway, run by railway-entrypoint.sh before Titra starts.
//  - waits for MongoDB and turns a wrong MONGO_URL or password into a readable message;
//  - on the first boot (no users yet) checks ADMIN_EMAIL / ADMIN_PASSWORD, starts Titra on
//    127.0.0.1 only, creates the administrator through Titra's own createUser (Titra makes the
//    first user admin and gives them a first project), then stops it again;
//  - on every boot keeps Titra's "disable user registration" setting in line with ALLOW_SIGNUP.
// Exit 0: start Titra. Exit 2: stdout is a message for the notice page.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'

const require = createRequire('/app/bundle/programs/server/npm/node_modules/meteor/npm-mongo/node_modules/')
const { MongoClient } = require('mongodb')
const log = (m) => console.error(`railway: ${m}`)
const fail = (m) => { process.stdout.write(m); process.exit(2) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const url = process.env.MONGO_URL
let client
for (let i = 0; ; i++) {
  try {
    client = new MongoClient(url, { serverSelectionTimeoutMS: 5000 })
    await client.connect()
    await client.db().command({ ping: 1 })
    break
  } catch (e) {
    const m = String(e.message || e).split('\n')[0].replace(/\.+$/, '')
    if (/auth|Authentication|Invalid scheme|URI|malformed|password/i.test(m) || i >= 40) {
      fail(`Titra can't reach MongoDB: ${m}. Check MONGO_URL and that the MongoDB service is running.`)
    }
    if (i % 5 === 0) log(`waiting for MongoDB (${m})`)
    await client.close().catch(() => {})
    await sleep(3000)
  }
}
const db = client.db()
const users = await db.collection('users').countDocuments()

if (users === 0) {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase()
  const password = String(process.env.ADMIN_PASSWORD || '')
  const name = String(process.env.ADMIN_NAME || 'Admin').trim() || 'Admin'
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(`ADMIN_EMAIL must be an email address; it is "${email}". You sign in with it, and the administrator is created once it is fixed.`)
  if (password.length < 12) fail('ADMIN_PASSWORD must be at least 12 characters. Set it back to a long random value, for example ${{secret(24)}}.')

  // Titra on localhost only: nobody outside can reach it while the administrator is created.
  const port = 3999
  const child = spawn('node', ['bundle/main.js'], {
    cwd: '/app',
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, PORT: String(port), BIND_IP: '127.0.0.1', METEOR_SETTINGS: '{}' },
  })
  let exited = false
  child.on('exit', () => { exited = true })
  log('first boot: creating the administrator with Titra on localhost only')
  let up = false
  for (let i = 0; i < 120 && !exited; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/`)).ok) { up = true; break } } catch {}
    await sleep(2000)
  }
  if (!up) { child.kill('SIGKILL'); fail('Titra did not start for its first-boot setup; the deploy logs show why.') }

  // Titra inserts its default settings on start. Since 1.3.3 it refuses to create an account until
  // this one is there, and it is changed below.
  for (let i = 0; i < 30 && !(await db.collection('globalsettings').findOne({ name: 'disableUserRegistration' })); i++) await sleep(1000)

  const result = await new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/websocket`)
    const timer = setTimeout(() => { ws.close(); resolve({ error: 'timed out' }) }, 60000)
    ws.onopen = () => ws.send(JSON.stringify({ msg: 'connect', version: '1', support: ['1'] }))
    ws.onerror = (e) => { clearTimeout(timer); resolve({ error: String(e.message || 'websocket error') }) }
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data)
      if (m.msg === 'ping') ws.send(JSON.stringify({ msg: 'pong', id: m.id }))
      if (m.msg === 'connected') {
        ws.send(JSON.stringify({
          msg: 'method', method: 'createUser', id: '1',
          params: [{
            email,
            password: { digest: createHash('sha256').update(password).digest('hex'), algorithm: 'sha-256' },
            profile: { name, currentLanguageProject: 'My first project', currentLanguageProjectDesc: 'Created with your account; rename or archive it any time.' },
          }],
        }))
      }
      if (m.msg === 'result' && m.id === '1') { clearTimeout(timer); ws.close(); resolve(m) }
    }
  })
  child.kill('SIGTERM')
  for (let i = 0; i < 30 && !exited; i++) await sleep(500)
  if (!exited) child.kill('SIGKILL')
  if (result.error) {
    log(`creating the administrator failed: ${JSON.stringify(result.error)}`)
    fail(`Creating the administrator failed (${result.error.reason || result.error}). The deploy logs show why.`)
  }
  const admin = await db.collection('users').findOne({ 'emails.address': email })
  if (!admin?.isAdmin) fail('The administrator was created but is not marked admin; the deploy logs show why.')
  log(`first boot: created administrator ${email}; sign in at ${process.env.ROOT_URL} with ADMIN_EMAIL and ADMIN_PASSWORD`)
}

const allow = process.env.ALLOW_SIGNUP === 'true'
await db.collection('globalsettings').updateOne({ name: 'disableUserRegistration' }, { $set: { value: !allow } })
await client.close()
process.exit(0)
