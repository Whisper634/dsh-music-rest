/** 配置归一化：不接受非法值；单位对外是分钟/秒，内部统一成秒/毫秒。 */

export const DEFAULT_CONFIG = Object.freeze({
  listenMinutes: 60,
  restMinutes: 10,
  restStartMinutes: 1,
  resumeWindowMinutes: 5,
  pollSeconds: 10,
  sound: 'Glass',
  notifyLanguage: 'auto',
})

export const NOTIFY_LANGUAGES = Object.freeze(['auto', 'zh', 'en'])

/** 单次配置最长 24 小时，同时挡住 `1e308 * 60 → Infinity` 这类溢出。 */
const MAX_MINUTES = 24 * 60

function clampMinutes(value, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(n, MAX_MINUTES)
}

function clampSeconds(value, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(120, Math.max(1, n))
}

export function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const listenMinutes = clampMinutes(src.listenMinutes, DEFAULT_CONFIG.listenMinutes)
  // 测试时允许 1 秒轮询；生产默认 10 秒。
  const pollSeconds = clampSeconds(src.pollSeconds, DEFAULT_CONFIG.pollSeconds)
  // 休息窗口必须大于一次轮询间隔：否则连续播放时每个 tick 的 gap 都会超过 restMs，
  // 状态机会误以为“休眠了一整段休息”，把进度反复清零。至少留 2 倍余量。
  const requestedRestMinutes = clampMinutes(src.restMinutes, DEFAULT_CONFIG.restMinutes)
  const restSec = Math.max(requestedRestMinutes * 60, pollSeconds * 2)
  const restMinutes = restSec / 60
  // 暂停到第 1 分钟就显示休息倒计时（那 1 分钟算进 10 分钟里）；
  // 暂停不超过 5 分钟又回来听，接着累计已听时间。两者都不能超过休息总时长。
  const requestedRestStartMinutes = clampMinutes(src.restStartMinutes, DEFAULT_CONFIG.restStartMinutes)
  const requestedResumeWindowMinutes = clampMinutes(src.resumeWindowMinutes, DEFAULT_CONFIG.resumeWindowMinutes)
  const restStartSec = Math.min(requestedRestStartMinutes * 60, restSec)
  const resumeWindowSec = Math.min(Math.max(requestedResumeWindowMinutes * 60, restStartSec), restSec)
  const restStartMinutes = restStartSec / 60
  const resumeWindowMinutes = resumeWindowSec / 60

  // sound: 未给 → 默认 Glass；false / null / '' → 静音。
  let sound = DEFAULT_CONFIG.sound
  if (src.sound === false || src.sound === null || src.sound === '') sound = null
  else if (typeof src.sound === 'string') sound = src.sound.trim() || null
  else if (typeof src.sound === 'number') sound = String(src.sound)

  const notifyLanguage = NOTIFY_LANGUAGES.includes(src.notifyLanguage)
    ? src.notifyLanguage
    : DEFAULT_CONFIG.notifyLanguage

  return {
    listenMinutes,
    restMinutes,
    restStartMinutes,
    resumeWindowMinutes,
    pollSeconds,
    sound,
    notifyLanguage,
    listenSec: listenMinutes * 60,
    restSec: restMinutes * 60,
    restStartSec,
    resumeWindowSec,
    pollMs: pollSeconds * 1000,
  }
}

/** 配置 JSON 里给人看的那部分（不带派生字段）。 */
export function publicConfig(config) {
  return {
    listenMinutes: config.listenMinutes,
    restMinutes: config.restMinutes,
    restStartMinutes: config.restStartMinutes,
    resumeWindowMinutes: config.resumeWindowMinutes,
    pollSeconds: config.pollSeconds,
    sound: config.sound,
    notifyLanguage: config.notifyLanguage,
  }
}
