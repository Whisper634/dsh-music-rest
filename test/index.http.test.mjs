import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../index.js'

const T0 = 1_800_000_000_000
const STATE_ROUTE = '/dsh-music-rest/state.json'
const ACK_ROUTE = '/dsh-music-rest/ack'
const ACK_REST_DONE_ROUTE = '/dsh-music-rest/ack-rest-done'
const REMINDERS_ROUTE = '/dsh-music-rest/reminders'

function flush(ms = 20) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function makeContext() {
  const routes = new Map()
  let cleanup = null
  const ctx = {
    effect(fn) {
      const off = fn()
      cleanup = typeof off === 'function' ? off : cleanup
      return off
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
  }
  return { ctx, routes, cleanup: () => cleanup && cleanup() }
}

function callRoute(route, { method = 'GET', url, headers, remoteAddress = '127.0.0.1' } = {}) {
  const requestHeaders = { host: 'localhost:61672', ...(headers || {}) }
  const req = {
    method,
    url: url || route.path,
    headers: requestHeaders,
    socket: { remoteAddress },
  }
  let status = 0
  let responseHeaders = {}
  let body = ''
  const res = {
    writeHead(code, hdrs) {
      status = code
      responseHeaders = hdrs || {}
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) body += String(chunk)
    },
  }
  route.handler(req, res)
  return {
    status,
    headers: responseHeaders,
    body,
    get json() {
      return JSON.parse(body)
    },
    req,
  }
}

test('HTTP routes serve state, apply ack, enforce auth/method and persist state', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-music-rest-http-'))
  const stateFile = path.join(tmp, 'nested', 'state.json')
  let clock = T0
  const notifications = []
  const { ctx, routes, cleanup } = makeContext()

  try {
    apply(
      ctx,
      { listenMinutes: 60, restMinutes: 10, pollSeconds: 10 },
      {
        now: () => clock,
        detectNetease: async () => ({ ok: true, playing: true, elapsedSeconds: 3600, pid: 42 }),
        detectHeadphones: async () => ({
          ok: true,
          headphones: true,
          deviceName: 'Test Headphones',
          transport: 'coreaudio_device_type_bluetooth',
          source: '',
          reason: 'bluetooth-headset',
        }),
        sendSystemNotification: async (input) => {
          notifications.push(input)
          return { ok: true, via: 'stub', attempts: [{ via: 'stub', ok: true, error: null }] }
        },
        stateFile,
        pollMs: 60_000,
      }
    )
    await flush()

    const stateRoute = routes.get(STATE_ROUTE)
    const ackRoute = routes.get(ACK_ROUTE)
    const restDoneRoute = routes.get(ACK_REST_DONE_ROUTE)
    assert.ok(stateRoute && ackRoute && restDoneRoute)

    assert.equal(stateRoute.auth({ headers: { host: 'localhost:61672' }, socket: { remoteAddress: '127.0.0.1' } }), 'anonymous')
    assert.equal(
      stateRoute.auth({
        headers: { host: 'localhost:61672', origin: 'https://evil.example' },
        socket: { remoteAddress: '127.0.0.1' },
      }),
      'deny'
    )

    const state = callRoute(stateRoute)
    assert.equal(state.status, 200)
    assert.equal(state.json.ok, true)
    assert.equal(state.json.breakDue, true)
    assert.equal(state.json.overlayVisible, true)
    assert.equal(state.json.reminderCount, 1)
    assert.equal(state.json.detection.mediaPlaying, true)
    assert.equal(state.json.detection.headphones, true)
    assert.equal(state.json.detection.output.deviceName, 'Test Headphones')
    assert.equal(state.json.notification.ok, true)
    assert.equal(state.json.notification.kind, 'remind')
    assert.equal(notifications.length, 1)
    assert.equal(notifications[0].title, '听歌休息提醒')

    const head = callRoute(stateRoute, { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(head.body, '')
    assert.ok(Number(head.headers['Content-Length']) > 0)
    assert.equal(callRoute(stateRoute, { method: 'POST' }).status, 405)
    assert.equal(callRoute(ackRoute).status, 405)
    assert.equal(callRoute(restDoneRoute).status, 405)

    assert.equal(callRoute(stateRoute, { headers: { origin: 'https://evil.example' } }).status, 403)
    assert.equal(callRoute(ackRoute, { method: 'POST', headers: { origin: 'https://evil.example' } }).status, 403)
    assert.equal(callRoute(stateRoute, { remoteAddress: '192.168.1.9' }).status, 403)
    assert.equal(callRoute(stateRoute, { headers: { host: 'localhost.evil.example' } }).status, 403)

    const acked = callRoute(ackRoute, { method: 'POST' })
    assert.equal(acked.status, 200)
    assert.equal(acked.json.acknowledged, true)
    assert.equal(acked.json.overlayVisible, false)
    assert.equal(acked.json.breakDue, true)
    assert.equal(callRoute(stateRoute).json.acknowledged, true)
    assert.equal(callRoute(ackRoute, { method: 'POST' }).status, 200)

    const persisted = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    assert.equal(persisted.schema, 2)
    assert.equal(persisted.acknowledged, true)
    assert.equal(persisted.savedAt, T0)
    assert.equal(fs.statSync(stateFile).mode & 0o777, 0o600)

    // 停播后进入休息倒计时；休息完成相关的 ack 路由只接受 POST。
    assert.equal(callRoute(restDoneRoute, { method: 'POST' }).status, 200)
  } finally {
    cleanup()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  assert.equal(routes.size, 0)
})

test('the headphone probe is skipped while NetEase is not playing', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-music-rest-http-'))
  const stateFile = path.join(tmp, 'state.json')
  let audioCalls = 0
  const { ctx, routes, cleanup } = makeContext()
  try {
    apply(
      ctx,
      {},
      {
        now: () => T0,
        detectNetease: async () => ({ ok: true, playing: false }),
        detectHeadphones: async () => {
          audioCalls += 1
          throw new Error('must not be called while paused')
        },
        sendSystemNotification: async () => ({ ok: true, via: 'stub', attempts: [] }),
        stateFile,
        pollMs: 60_000,
      }
    )
    await flush()
    assert.equal(audioCalls, 0)
    const state = callRoute(routes.get(STATE_ROUTE))
    assert.equal(state.status, 200)
    assert.equal(state.json.detection.ok, true)
    assert.equal(state.json.detection.mediaPlaying, false)
    assert.equal(state.json.detection.headphones, null)
    assert.equal(state.json.detection.output, null)
  } finally {
    cleanup()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})

test('HTTP reminders endpoint turns reminders off and back on, validates input and persists the choice', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-music-rest-http-'))
  const stateFile = path.join(tmp, 'state.json')
  let clock = T0
  const notifications = []
  const { ctx, routes, cleanup } = makeContext()
  try {
    apply(
      ctx,
      {},
      {
        now: () => clock,
        detectNetease: async () => ({ ok: true, playing: true, elapsedSeconds: 3600, pid: 42 }),
        detectHeadphones: async () => ({
          ok: true,
          headphones: true,
          deviceName: 'Test Headphones',
          transport: 'coreaudio_device_type_bluetooth',
          source: '',
          reason: 'bluetooth-headset',
        }),
        sendSystemNotification: async (input) => {
          notifications.push(input)
          return { ok: true, via: 'stub', attempts: [{ via: 'stub', ok: true, error: null }] }
        },
        stateFile,
        pollMs: 30,
      }
    )
    await flush(35)

    const stateRoute = routes.get(STATE_ROUTE)
    const remindersRoute = routes.get(REMINDERS_ROUTE)
    assert.ok(stateRoute && remindersRoute)
    const before = callRoute(stateRoute).json
    assert.equal(before.remindersEnabled, true)
    assert.equal(before.overlayVisible, true)
    assert.equal(before.reminderCount, 1)
    assert.equal(notifications.length, 1)

    // Method, query and cross-site checks stay strict.
    assert.equal(callRoute(remindersRoute).status, 405)
    assert.equal(callRoute(remindersRoute, { method: 'POST' }).status, 400)
    assert.equal(callRoute(remindersRoute, { method: 'POST', url: REMINDERS_ROUTE + '?enabled=maybe' }).status, 400)
    assert.equal(
      callRoute(remindersRoute, {
        method: 'POST',
        url: REMINDERS_ROUTE + '?enabled=false',
        headers: { origin: 'https://evil.example' },
      }).status,
      403
    )
    assert.equal(callRoute(remindersRoute, { method: 'POST', url: REMINDERS_ROUTE + '?enabled=false', remoteAddress: '192.168.1.9' }).status, 403)

    clock = T0 + 5_000
    const off = callRoute(remindersRoute, { method: 'POST', url: REMINDERS_ROUTE + '?enabled=false' })
    assert.equal(off.status, 200)
    assert.equal(off.json.remindersEnabled, false)
    assert.equal(off.json.listenedSeconds, 0)
    assert.equal(off.json.breakDue, false)
    assert.equal(off.json.overlayVisible, false)
    assert.equal(off.json.restDoneVisible, false)
    let saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    assert.equal(saved.remindersEnabled, false)
    assert.equal(saved.listenedSeconds, 0)

    // Going quiet for a long time must not fire a rest-complete reminder while off.
    clock = T0 + 11 * 60 * 1000
    await flush(80)
    const far = callRoute(stateRoute).json
    assert.equal(far.remindersEnabled, false)
    assert.equal(far.listenedSeconds, 0)
    assert.equal(far.reminderCount, 0)
    assert.equal(far.restDoneVisible, false)
    assert.equal(notifications.length, 1)
    saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    assert.equal(saved.remindersEnabled, false)

    // Turning it back on starts at zero: the old 3600s pmset elapsed must not be bootstrapped.
    clock = T0 + 11 * 60 * 1000 + 50
    const on = callRoute(remindersRoute, { method: 'POST', url: REMINDERS_ROUTE + '?enabled=true' })
    assert.equal(on.status, 200)
    assert.equal(on.json.remindersEnabled, true)
    assert.equal(on.json.listenedSeconds, 0)
    assert.equal(on.json.breakDue, false)
    assert.equal(on.json.overlayVisible, false)
    await flush(80)
    const resumed = callRoute(stateRoute).json
    assert.equal(resumed.remindersEnabled, true)
    assert.equal(resumed.listenedSeconds, 0)
    assert.equal(resumed.reminderCount, 0)
    assert.equal(resumed.overlayVisible, false)
    assert.equal(notifications.length, 1)
    saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    assert.equal(saved.remindersEnabled, true)
  } finally {
    cleanup()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
