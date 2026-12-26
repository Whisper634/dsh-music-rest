import test from 'node:test'
import assert from 'node:assert/strict'
import { buildOsascriptArgs, sendSystemNotification, OSA_SILENT, OSA_SOUND } from '../lib/notify.js'

test('buildOsascriptArgs passes text only as argv after --, never inside the script', () => {
  const payload = 'T "quoted" $(whoami)\nline 2'
  const withSound = buildOsascriptArgs({ title: payload, body: '正文', sound: 'Glass' })
  assert.equal(withSound[0], '-e')
  assert.equal(withSound[1], OSA_SOUND)
  assert.ok(!withSound[1].includes(payload))
  assert.deepEqual(withSound.slice(2), ['--', payload, '正文', 'Glass'])

  const silent = buildOsascriptArgs({ title: 'T', body: 'B', sound: null })
  assert.equal(silent[1], OSA_SILENT)
  assert.deepEqual(silent.slice(2), ['--', 'T', 'B'])
})

test('sendSystemNotification succeeds through the injected runner and reports one attempt', async () => {
  let seen
  const runner = (command, args, options, callback) => {
    seen = { command, args, options }
    callback(null, '', '')
  }
  const result = await sendSystemNotification(
    { title: '标题', body: '正文', sound: 'Glass' },
    { run: runner }
  )
  assert.equal(seen.command, '/usr/bin/osascript')
  assert.deepEqual(seen.args.slice(-4), ['--', '标题', '正文', 'Glass'])
  assert.equal(seen.options.timeout, 10000)
  assert.deepEqual(result, {
    ok: true,
    via: 'osascript',
    attempts: [{ via: 'osascript', ok: true, error: null }],
  })
})

test('sendSystemNotification surfaces the last stderr line on failure', async () => {
  const runner = (_command, _args, _options, callback) => {
    const error = new Error('Command failed: osascript')
    error.stderr = 'first line\n  not authorized to send Apple events  \n'
    callback(error, '', error.stderr)
  }
  const result = await sendSystemNotification({ title: 'T', body: 'B', sound: null }, { run: runner })
  assert.equal(result.ok, false)
  assert.equal(result.via, 'osascript')
  assert.equal(result.error, 'not authorized to send Apple events')
  assert.deepEqual(result.attempts, [
    { via: 'osascript', ok: false, error: 'not authorized to send Apple events' },
  ])
})

test('a synchronously throwing runner becomes a failed result instead of rejecting', async () => {
  const runner = () => {
    throw new Error('spawn ENOENT')
  }
  const result = await sendSystemNotification({ title: 'T', body: 'B', sound: null }, { run: runner })
  assert.equal(result.ok, false)
  assert.equal(result.error, 'spawn ENOENT')
  assert.equal(result.attempts.length, 1)
  assert.equal(result.attempts[0].ok, false)
})
