/**
 * dsh-music-rest — 网易云音乐听歌休息提醒（DSH 插件宿主侧）。
 *
 * 职责：轮询 pmset 播放断言 → 状态机累计已听时间 → 到点发系统通知，
 * 并通过 /dsh-music-rest/state.json 给客户端浮层与状态条提供数据。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { normalizeConfig, publicConfig } from './lib/config.js'
import {
  acknowledge as markAcknowledged,
  acknowledgeRestDone as markRestDoneAcknowledged,
  describe,
  restoreState,
  setRemindersEnabled,
  step,
} from './lib/state.js'
import { detectNetease } from './lib/detector.js'
import { detectHeadphones } from './lib/audio.js'
import { sendSystemNotification } from './lib/notify.js'
import { reminderCopy, restDoneCopy } from './lib/messages.js'
export { formatDuration } from './lib/messages.js'

const STATE_DIR = path.join(os.homedir(), '.dsh')
const STATE_FILE = path.join(STATE_DIR, 'dsh-music-rest.json')
const ROUTE_STATE = '/dsh-music-rest/state.json'
const ROUTE_ACK = '/dsh-music-rest/ack'
const ROUTE_ACK_REST_DONE = '/dsh-music-rest/ack-rest-done'
const ROUTE_REMINDERS = '/dsh-music-rest/reminders'

/** 播放期间最多每 20 秒落一次盘；状态转折（提醒/确认/清零/卸载）立即写。 */
const SAVE_EVERY_MS = 20000

export const name = 'dsh-music-rest'
export const inject = ['webServer']

function headerValue(req, name) {
  const headers = (req && req.headers) || {}
  if (typeof headers.get === 'function') return String(headers.get(name) || '')
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name)
  if (!key) return ''
  const value = headers[key]
  return String(Array.isArray(value) ? value[0] || '' : value || '')
}

/** `localhost` / 127.0.0.0/8 / ::1（可带端口）。只接受字面量，不做 DNS 解析。 */
export function isLoopbackHostname(value) {
  let hostname = String(value || '').trim().toLowerCase()
  if (!hostname) return false
  if (hostname.startsWith('[')) {
    const end = hostname.indexOf(']')
    if (end === -1) return false
    hostname = hostname.slice(1, end)
  } else if (hostname.indexOf(':') === hostname.lastIndexOf(':')) {
    hostname = hostname.replace(/:\d+$/, '')
  }
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '::1') return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname)
  return !!m && Number(m[1]) === 127 && m.slice(2).every((x) => Number(x) <= 255)
}

/** 浏览器跨站请求会带 Origin；只允许本机页面（或没有 Origin 的本地 curl / 测试）。 */
export function isAllowedOrigin(req) {
  const origin = headerValue(req, 'origin')
  if (!origin) return true
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    return isLoopbackHostname(url.host)
  } catch {
    return false
  }
}

function isLoopbackRemote(req) {
  // DSH 的 WebAuthRequest 可能不带 socket；此时只靠 Host/Origin 判断。Node 请求一定有。
  const remote = String((req && req.socket && req.socket.remoteAddress) || '').toLowerCase()
  if (!remote) return true
  const addr = remote.startsWith('::ffff:') ? remote.slice(7) : remote
  return addr === '::1' || addr === '127.0.0.1' || (addr.startsWith('127.') && isLoopbackHostname(addr))
}

/** 路由鉴权：Host 是本机地址、来源是本机、直连地址也是本机。 */
export function isLoopbackRequest(req) {
  try {
    return (
      isLoopbackHostname(headerValue(req, 'host')) && isAllowedOrigin(req) && isLoopbackRemote(req)
    )
  } catch {
    return false
  }
}

function sendJson(res, code, body, headOnly = false) {
  const text = JSON.stringify(body)
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Length': String(Buffer.byteLength(text)),
  })
  res.end(headOnly ? undefined : text)
}

function readStateFile(file = STATE_FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * @param {object} ctx DSH Cordis context（需要 webServer 与 effect）
 * @param {object} rawConfig 用户配置
 * @param {object} [deps] 仅测试注入：now / detectNetease / detectHeadphones /
 *   sendSystemNotification / stateFile / pollMs。生产调用不传。
 */
export function apply(ctx, rawConfig, deps) {
  const options = deps && typeof deps === 'object' ? deps : {}
  const config = normalizeConfig(rawConfig)
  const clock = typeof options.now === 'function' ? options.now : Date.now
  const detectPlayer = typeof options.detectNetease === 'function' ? options.detectNetease : detectNetease
  const detectAudio = typeof options.detectHeadphones === 'function' ? options.detectHeadphones : detectHeadphones
  const notify = typeof options.sendSystemNotification === 'function' ? options.sendSystemNotification : sendSystemNotification
  const stateFile = typeof options.stateFile === 'string' && options.stateFile ? options.stateFile : STATE_FILE
  const stateDir = path.dirname(stateFile)
  const intervalMs = Number.isFinite(options.pollMs) && options.pollMs > 0 ? options.pollMs : config.pollMs
  const restoredFrom = readStateFile(stateFile)
  let state = restoreState(restoredFrom, clock(), config)
  const savedAtRaw = restoredFrom && typeof restoredFrom === 'object' ? Number(restoredFrom.savedAt) : NaN
  let lastSavedAt = Number.isFinite(savedAtRaw) ? savedAtRaw : 0

  let detection = {
    ok: true,
    error: null,
    checkedAt: null,
    mediaPlaying: null,
    headphones: null,
    output: null,
  }
  let lastNotification = null
  // DSH 页面每次轮询状态时顺带上报当前界面语言，这里只影响通知文案。
  let uiLanguage = 'zh'
  let disposed = false
  let ticking = false
  let poller = null

  const hasProgress = () => state.listenedSeconds > 0 || state.lastReminderListened != null

  function persist(force) {
    const now = clock()
    if (!force) {
      if (!hasProgress()) return
      if (now - lastSavedAt < SAVE_EVERY_MS) return
    }
    lastSavedAt = now
    try {
      fs.mkdirSync(stateDir, { recursive: true })
      const tmp = stateFile + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify({ ...state, savedAt: now }, null, 2), { mode: 0o600 })
      fs.renameSync(tmp, stateFile)
    } catch {
      /* 落盘失败不影响计时；下一次再试 */
    }
  }

  function snapshot(now = clock()) {
    return {
      ok: true,
      ...describe(state, now, config),
      detection: { ...detection },
      notification: lastNotification,
      config: publicConfig(config),
      now,
    }
  }

  function sendNotification(kind, title, body, now) {
    const record = { ok: null, via: null, error: null, at: now, kind, title, body }
    lastNotification = record
    notify({ title, body, sound: config.sound })
      .then((result) => {
        lastNotification = {
          ...record,
          ok: result.ok === true,
          via: result.via || null,
          error: result.error || null,
          attempts: Array.isArray(result.attempts) ? result.attempts : null,
        }
      })
      .catch((err) => {
        lastNotification = { ...record, ok: false, via: null, error: String((err && err.message) || err) }
      })
  }

  function notificationLanguage() {
    return config.notifyLanguage === 'auto' ? uiLanguage : config.notifyLanguage
  }

  function fireReminder(event, now) {
    const { title, body } = reminderCopy(notificationLanguage(), {
      repeat: event.repeat,
      listenedSeconds: event.listenedSeconds,
      restSeconds: config.restSec,
    })
    sendNotification('remind', title, body, now)
  }

  function fireRestDone(event, now) {
    const { title, body } = restDoneCopy(notificationLanguage(), { restSeconds: event.restSeconds })
    sendNotification('rest-done', title, body, now)
  }

  async function tick() {
    if (disposed || ticking) return
    ticking = true
    try {
      const obs = await detectPlayer()
      if (disposed) return
      if (!obs.ok) {
        detection = {
          ok: false,
          error: obs.error || 'pmset failed',
          checkedAt: clock(),
          mediaPlaying: null,
          headphones: null,
          output: null,
        }
        return
      }
      // 只有网易云真的在播放时才查音频输出：闲置/仅戴耳机时不启动 system_profiler。
      let audio = {
        ok: true,
        headphones: null,
        deviceName: null,
        transport: null,
        source: null,
        reason: 'not-playing',
      }
      if (obs.playing === true) {
        audio = await detectAudio()
        if (disposed) return
      }
      const now = clock()
      if (!audio.ok) {
        // 不知道当前是不是耳机时不要硬算：冻结计时，让 UI 显示检测失败。
        detection = {
          ok: false,
          error: 'audio output: ' + (audio.error || 'unknown error'),
          checkedAt: now,
          mediaPlaying: obs.playing === true,
          headphones: null,
          output: null,
        }
        return
      }
      const mediaPlaying = obs.playing === true
      const headphones = mediaPlaying && audio.headphones === true
      detection = {
        ok: true,
        error: null,
        checkedAt: now,
        mediaPlaying,
        headphones: mediaPlaying ? headphones : null,
        output: mediaPlaying
          ? {
              deviceName: audio.deviceName || null,
              transport: audio.transport || null,
              source: audio.source || null,
              reason: audio.reason || null,
            }
          : null,
      }
      // 只有「网易云在放 + 默认输出是耳机」才算有效听歌；外放只用来让状态机知道
      // 用户没有真的停下来休息（避免外放满 10 分钟后误发“休息完成”）。
      const effective = {
        ...obs,
        playing: mediaPlaying && headphones,
        mediaPlaying,
      }
      const before = state
      const { state: next, events } = step(state, effective, now, config)
      state = next
      const resetHappened = next.lastResetAt !== before.lastResetAt
      const restDoneChanged =
        next.restDoneAt !== before.restDoneAt || next.restDoneAcknowledged !== before.restDoneAcknowledged
      for (const event of events) {
        if (event.type === 'remind') fireReminder(event, now)
        else if (event.type === 'rest-done') fireRestDone(event, now)
      }
      persist(resetHappened || events.length > 0 || restDoneChanged)
    } catch (err) {
      detection = { ok: false, error: String((err && err.message) || err), checkedAt: clock() }
    } finally {
      ticking = false
    }
  }

  ctx.effect(() => {
    const auth = (request) => (isLoopbackRequest(request) ? 'anonymous' : 'deny')

    const offState = ctx.webServer.register({
      kind: 'exact',
      path: ROUTE_STATE,
      auth,
      handler: (req, res) => {
        if (!isLoopbackRequest(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
        if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
          return sendJson(res, 405, { ok: false, error: 'method not allowed' })
        }
        try {
          const requested = new URL(req.url || '/', 'http://localhost').searchParams.get('lang')
          if (requested === 'zh' || requested === 'en') uiLanguage = requested
        } catch {
          /* 不带 lang 或 URL 异常时沿用上一次的语言 */
        }
        try {
          return sendJson(res, 200, snapshot(), req.method === 'HEAD')
        } catch (err) {
          return sendJson(res, 500, { ok: false, error: String((err && err.message) || err) })
        }
      },
    })

    const offAck = ctx.webServer.register({
      kind: 'exact',
      path: ROUTE_ACK,
      auth,
      handler: (req, res) => {
        if (!isLoopbackRequest(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
        const now = clock()
        const before = state
        state = markAcknowledged(state, now)
        if (state !== before) persist(true)
        return sendJson(res, 200, snapshot(now))
      },
    })

    const offAckRestDone = ctx.webServer.register({
      kind: 'exact',
      path: ROUTE_ACK_REST_DONE,
      auth,
      handler: (req, res) => {
        if (!isLoopbackRequest(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
        const now = clock()
        const before = state
        state = markRestDoneAcknowledged(state, now)
        if (state !== before) persist(true)
        return sendJson(res, 200, snapshot(now))
      },
    })

    const offReminders = ctx.webServer.register({
      kind: 'exact',
      path: ROUTE_REMINDERS,
      auth,
      handler: (req, res) => {
        if (!isLoopbackRequest(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
        let raw = ''
        try {
          raw = String(new URL(req.url || '/', 'http://localhost').searchParams.get('enabled') || '').toLowerCase()
        } catch {
          raw = ''
        }
        if (raw !== 'true' && raw !== 'false') {
          return sendJson(res, 400, { ok: false, error: 'enabled must be true or false' })
        }
        const now = clock()
        const before = state
        state = setRemindersEnabled(state, raw === 'true', now)
        if (state !== before) persist(true)
        return sendJson(res, 200, snapshot(now))
      },
    })

    try {
      poller = setInterval(() => {
        void tick()
      }, intervalMs)
      if (poller && typeof poller.unref === 'function') poller.unref()
    } catch {
      poller = null
    }
    void tick()

    return () => {
      disposed = true
      try {
        if (poller) clearInterval(poller)
      } catch {
        /* ignore */
      }
      try {
        offState()
      } catch {
        /* ignore */
      }
      try {
        offAck()
      } catch {
        /* ignore */
      }
      try {
        offAckRestDone()
      } catch {
        /* ignore */
      }
      try {
        offReminders()
      } catch {
        /* ignore */
      }
      persist(true)
    }
  }, 'dsh-music-rest: listen loop')
}
