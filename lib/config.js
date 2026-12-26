/** 配置归一化：不接受非法值；单位对外是分钟/秒，内部统一成秒/毫秒。 */

export const DEFAULT_CONFIG = Object.freeze({
  listenMinutes: 60,
  restMinutes: 10,
  pollSeconds: 10,
  sound: 'Glass',
  notifier: 'auto',
  notifyLanguage: 'auto',
})

export const NOTIFIERS = Object.freeze(['auto', 'electron', 'osascript'])
export const NOTIFY_LANGUAGES = Object.freeze(['auto', 'zh', 'en'])

function positive(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const listenMinutes = positive(src.listenMinutes, DEFAULT_CONFIG.listenMinutes)
  const restMinutes = positive(src.restMinutes, DEFAULT_CONFIG.restMinutes)

  // 测试时允许 1 秒轮询；生产默认 10 秒。
  const pollSeconds = Math.min(120, Math.max(1, positive(src.pollSeconds, DEFAULT_CONFIG.pollSeconds)))

  // sound: 未给 → 默认 Glass；false / null / '' → 静音。
  let sound = DEFAULT_CONFIG.sound
  if (src.sound === false || src.sound === null || src.sound === '') sound = null
  else if (typeof src.sound === 'string') sound = src.sound.trim() || null
  else if (typeof src.sound === 'number') sound = String(src.sound)

  const notifier = NOTIFIERS.includes(src.notifier) ? src.notifier : DEFAULT_CONFIG.notifier
  const notifyLanguage = NOTIFY_LANGUAGES.includes(src.notifyLanguage)
    ? src.notifyLanguage
    : DEFAULT_CONFIG.notifyLanguage

  return {
    listenMinutes,
    restMinutes,
    pollSeconds,
    sound,
    notifier,
    notifyLanguage,
    listenSec: listenMinutes * 60,
    restSec: restMinutes * 60,
    pollMs: pollSeconds * 1000,
  }
}

/** 配置 JSON 里给人看的那部分（不带派生字段）。 */
export function publicConfig(config) {
  return {
    listenMinutes: config.listenMinutes,
    restMinutes: config.restMinutes,
    pollSeconds: config.pollSeconds,
    sound: config.sound,
    notifier: config.notifier,
    notifyLanguage: config.notifyLanguage,
  }
}
