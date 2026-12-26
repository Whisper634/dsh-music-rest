/**
 * macOS 系统通知：通过 osascript 的 display notification 发出。
 *
 * DSH Desktop 的宿主以 ELECTRON_RUN_AS_NODE=1 运行，Electron 的 Notification 不可用，
 * 因此不保留那条永远走不通的分支；通知中心里来源显示为「脚本编辑器」。
 * 标题 / 正文 / 声音名全部通过 argv 传入，不拼进脚本源码。
 */
import { execFile } from 'node:child_process'

export const OSA_SOUND = [
  'on run argv',
  'set theTitle to item 1 of argv',
  'set theBody to item 2 of argv',
  'set theSound to item 3 of argv',
  'display notification theBody with title theTitle sound name theSound',
  'end run',
].join('\n')

export const OSA_SILENT = [
  'on run argv',
  'set theTitle to item 1 of argv',
  'set theBody to item 2 of argv',
  'display notification theBody with title theTitle',
  'end run',
].join('\n')

/** 纯函数：构造 osascript 的 argv；文案永远只作为 `--` 之后的位置参数。 */
export function buildOsascriptArgs({ title, body, sound = null }) {
  const args = ['-e', sound ? OSA_SOUND : OSA_SILENT, '--', String(title ?? ''), String(body ?? '')]
  if (sound) args.push(String(sound))
  return args
}

function errorMessage(error, stderr) {
  const detail = String(stderr || (error && error.stderr) || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-1)[0]
  return detail || String((error && error.message) || error)
}

function runOsascript(args, run) {
  return new Promise((resolve) => {
    try {
      run('/usr/bin/osascript', args, { timeout: 10000 }, (error, _stdout, stderr) => {
        if (error) {
          resolve({ ok: false, via: 'osascript', error: errorMessage(error, stderr) })
          return
        }
        resolve({ ok: true, via: 'osascript' })
      })
    } catch (error) {
      resolve({ ok: false, via: 'osascript', error: errorMessage(error) })
    }
  })
}

/**
 * @param {{title: string, body: string, sound?: string|null}} input
 * @param {{run?: Function}} [options] 测试可注入一个 execFile 风格的 runner
 * @returns {Promise<{ok: boolean, via: 'osascript', error?: string, attempts: Array<{via: string, ok: boolean, error: string|null}>}>}
 */
export async function sendSystemNotification({ title, body, sound = null } = {}, options = {}) {
  const run = options && typeof options.run === 'function' ? options.run : execFile
  const result = await runOsascript(buildOsascriptArgs({ title, body, sound }), run)
  const attempts = [{ via: 'osascript', ok: result.ok === true, error: result.error || null }]
  return { ...result, attempts }
}
