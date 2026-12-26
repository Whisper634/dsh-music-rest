/**
 * 系统通知：优先 Electron 原生 Notification（与 DSH 同一个 App 身份），
 * 不在 Electron 里或原生不可用时退回 macOS osascript。
 * 标题/正文/声音名都通过 argv 传给 osascript，不拼进脚本源码。
 */
import { execFile } from 'node:child_process'

const OSA_SOUND = [
  'on run argv',
  'set theTitle to item 1 of argv',
  'set theBody to item 2 of argv',
  'set theSound to item 3 of argv',
  'display notification theBody with title theTitle sound name theSound',
  'end run',
].join('\n')

const OSA_SILENT = [
  'on run argv',
  'set theTitle to item 1 of argv',
  'set theBody to item 2 of argv',
  'display notification theBody with title theTitle',
  'end run',
].join('\n')

/** 保住 Notification 引用直到它关闭，避免被 GC 提前回收。 */
const liveNotifications = new Set()

function viaElectron({ title, body, sound }) {
  return import('electron').then((mod) => {
    const electron = mod && mod.Notification ? mod : mod && mod.default ? mod.default : null
    const Notification = electron && electron.Notification
    if (!Notification) return { ok: false, via: 'electron', error: 'electron Notification unavailable' }
    if (typeof Notification.isSupported === 'function' && !Notification.isSupported()) {
      return { ok: false, via: 'electron', error: 'Notification is not supported' }
    }
    const options = { title, body, silent: !sound }
    if (sound) options.sound = sound
    const note = new Notification(options)
    liveNotifications.add(note)
    const release = () => {
      liveNotifications.delete(note)
    }
    if (typeof note.once === 'function') {
      note.once('close', release)
      note.once('failed', release)
    }
    try {
      note.show()
    } catch (err) {
      release()
      return { ok: false, via: 'electron', error: String((err && err.message) || err) }
    }
    const timer = setTimeout(release, 60000)
    if (timer && typeof timer.unref === 'function') timer.unref()
    return { ok: true, via: 'electron' }
  })
}

function viaOsascript({ title, body, sound }) {
  return new Promise((resolve) => {
    const args = ['-e', sound ? OSA_SOUND : OSA_SILENT, '--', title, body]
    if (sound) args.push(sound)
    execFile('/usr/bin/osascript', args, { timeout: 10000 }, (error, _stdout, stderr) => {
      if (error) {
        const detail = String(stderr || '').trim().split('\n').slice(-1)[0]
        resolve({ ok: false, via: 'osascript', error: detail || String(error.message || error) })
        return
      }
      resolve({ ok: true, via: 'osascript' })
    })
  })
}

/**
 * @param {{title:string, body:string, sound?: string|null, notifier?: 'auto'|'electron'|'osascript'}} input
 * @returns {Promise<{ok:boolean, via:string, error?:string}>}
 */
export async function sendSystemNotification({ title, body, sound = null, notifier = 'auto' }) {
  const attempts = []
  const record = (result) => {
    attempts.push({ via: result.via, ok: result.ok === true, error: result.error || null })
    return result
  }

  if (notifier === 'osascript') {
    const result = record(await viaOsascript({ title, body, sound }))
    return { ...result, attempts }
  }
  if (notifier === 'electron') {
    try {
      const result = record(await viaElectron({ title, body, sound }))
      return { ...result, attempts }
    } catch (err) {
      const result = record({ ok: false, via: 'electron', error: String((err && err.message) || err) })
      return { ...result, attempts }
    }
  }

  // auto：先原生，失败再用 osascript 补一次。
  let first = null
  try {
    first = record(await viaElectron({ title, body, sound }))
    if (first.ok) return { ...first, attempts }
  } catch (err) {
    first = record({ ok: false, via: 'electron', error: String((err && err.message) || err) })
  }
  const fallback = record(await viaOsascript({ title, body, sound }))
  if (!fallback.ok && first && first.error) fallback.error = fallback.error + ' / ' + first.error
  return { ...fallback, attempts }
}
