/** 系统通知文案与时长格式：跟随 DSH 界面语言（zh / en），没有页面连接时回退中文。 */

export const NOTIFY_LANGUAGES = Object.freeze(['zh', 'en'])

export function normalizeLanguage(value) {
  return String(value || '').toLowerCase().startsWith('en') ? 'en' : 'zh'
}

export function formatDuration(seconds, language = 'zh') {
  const s = Math.max(0, Math.round(Number(seconds) || 0))
  const lang = normalizeLanguage(language)
  if (lang === 'en') {
    if (s < 60) return `${s} sec`
    const h = Math.floor(s / 3600)
    const m = Math.round((s % 3600) / 60)
    if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`
    return `${m} min`
  }
  if (s < 60) return `${s} 秒`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h > 0) return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`
  return `${m} 分钟`
}

/**
 * @param {string} language
 * @param {{repeat: boolean, listenedSeconds: number, restSeconds: number}} input
 */
export function reminderCopy(language, { repeat, listenedSeconds, restSeconds }) {
  const lang = normalizeLanguage(language)
  const listened = formatDuration(listenedSeconds, lang)
  const rest = formatDuration(restSeconds, lang)
  if (lang === 'en') {
    return {
      title: 'Listening break reminder',
      body: repeat
        ? `You've listened for ${listened} and you're still playing music. Take ${rest} first and let your ears rest.`
        : `You've been listening for ${listened}. Stand up, stretch and give your ears ${rest} of rest.`,
    }
  }
  return {
    title: '听歌休息提醒',
    body: repeat
      ? `已经听了 ${listened}，还在听呀？先休息 ${rest} 吧，让耳朵歇一会儿。`
      : `已经连续听了 ${listened}，起来走走，让耳朵休息 ${rest} 吧。`,
  }
}

/**
 * 「休息完成」系统通知文案（提醒之后真的停播休息满 restSeconds 才发送）。
 * @param {string} language
 * @param {{restSeconds: number}} input
 */
export function restDoneCopy(language, { restSeconds }) {
  const lang = normalizeLanguage(language)
  const rest = formatDuration(restSeconds, lang)
  if (lang === 'en') {
    return {
      title: 'Break complete',
      body: `You've rested for ${rest}. Your ears are ready when you are — carry on whenever you like.`,
    }
  }
  return {
    title: '休息完成',
    body: `已经休息满 ${rest}，耳朵缓过来了。可以回去继续学习或听歌啦。`,
  }
}
