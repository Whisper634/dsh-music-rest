/**
 * 判断「网易云音乐此刻是否真的在播放」。
 *
 * 依据 macOS 的电源断言：网易云在播放音频时持有
 *   PreventUserIdleSystemSleep named: "NetEase CloudMusic is playing music"
 * 这条断言的出现/消失与播放/暂停同步，且其中的时长就是本次连续播放的时长。
 * 因此暂停时断言消失，我们不需要猜 App 内部状态。
 */
import { execFile } from 'node:child_process'

export const PMSET_BIN = '/usr/bin/pmset'

const NETEASE_LINE = /pid\s+(\d+)\(NeteaseMusic\):[^\n]*?\s((?:\d+-)?\d+:\d{2}:\d{2})\s+PreventUserIdleSystemSleep\s+named:\s+"NetEase CloudMusic is playing music"/

export function parseElapsed(text) {
  const m = /^(?:(\d+)-)?(\d+):(\d{2}):(\d{2})$/.exec(String(text).trim())
  if (!m) return null
  const days = m[1] ? Number(m[1]) : 0
  return days * 86400 + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4])
}

/** 从 `pmset -g assertions` 的文本里找网易云的播放断言。 */
export function parsePmsetAssertions(text) {
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.includes('NeteaseMusic')) continue
    const m = NETEASE_LINE.exec(line)
    if (!m) continue
    return { playing: true, elapsedSeconds: parseElapsed(m[2]), pid: Number(m[1]) }
  }
  return { playing: false, elapsedSeconds: null, pid: null }
}

/**
 * 真实探测（异步、带超时）。
 * @returns {Promise<{ok:boolean, playing?:boolean, elapsedSeconds?:number|null, pid?:number|null, error?:string}>}
 *   ok=false 只代表这轮没测到（pmset 失败/超时）；调用方应冻结状态，不要当成暂停。
 */
export function detectNetease({ pmset = PMSET_BIN, timeoutMs = 4000 } = {}) {
  return new Promise((resolve) => {
    try {
      execFile(
        pmset,
        ['-g', 'assertions'],
        { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
        (error, stdout) => {
          if (error) {
            resolve({ ok: false, error: String((error && error.message) || error).split('\n')[0] })
            return
          }
          resolve({ ok: true, ...parsePmsetAssertions(stdout) })
        },
      )
    } catch (err) {
      resolve({ ok: false, error: String((err && err.message) || err) })
    }
  })
}
