/**
 * 听歌休息状态机（纯函数，不碰 IO）。
 *
 * 语义：
 *  - listenedSeconds 只在「正在播放」的 tick 之间累加；暂停不计时。
 *  - 暂停满 restStartSeconds → 开始展示休息倒计时（从暂停那一刻算起，含刚过去的等待）。
 *  - 暂停不足 resumeWindowSeconds → 已听时间保留，恢复播放后接着算；
 *    超过该窗口才恢复播放 → 本次听歌清零重来（尚未休满，不发“休息完成”）。
 *  - 暂停满 restSeconds → 视为完成一次休息：已听清零、本次提醒结束，并产生休息完成提醒。
 *  - listened >= listenSeconds 且正在播放 → 触发提醒；
 *    之后每「继续听」满 restSeconds 再提醒一次，直到真正休息满 restSeconds。
 *  - 点「知道了」只隐藏本次浮层（acknowledged=true），不结束 breakDue；
 *    下一次提醒会重新 acknowledged=false。
 *  - 提醒之后（或平时）真的停播并休息满 restSeconds → 已听清零，并产生一次 rest-done 提醒
 *    （restDoneAt 记下完成时刻，restDoneAcknowledged 表示用户已关闭/已回去听歌）。
 *  - remindersEnabled=false 是用户的“关闭提醒”开关：清空本次进度并停止计时，直到重新开启；
 *    关闭状态会落盘，重启 DSH 后仍保持关闭，直到用户主动开启。
 */

// v2：只有“耳机中的播放”才计入 listenedSeconds。v1 的累计可能混入了外放时间，
// 升级后直接作废旧状态，不用那些分数立刻触发提醒。
export const STATE_SCHEMA = 2

export function createState(now = 0) {
  return {
    schema: STATE_SCHEMA,
    listenedSeconds: 0,
    playing: false,
    /** 网易云是否在放（不管默认输出是不是耳机）；用于区分“暂停”与“外放中”。 */
    mediaPlaying: false,
    /** 上一次成功观测的时刻；null 表示刚起步/刚从磁盘恢复，下一 tick 走 bootstrap。 */
    lastSeenAt: null,
    /** 连续未播放的起点（仅当 listened>0 或提醒激活时有意义）。 */
    pausedSince: null,
    /** 最近一次提醒时的 listenedSeconds；null 表示当前没有待休息的提醒。 */
    lastReminderListened: null,
    lastReminderAt: null,
    reminderCount: 0,
    acknowledged: false,
    acknowledgedAt: null,
    lastResetAt: null,
    /** 最近一次「提醒后休息满」的时刻；null 表示没有休息完成提醒。 */
    restDoneAt: null,
    restDoneAcknowledged: false,
    restDoneAcknowledgedAt: null,
    /** 用户是否允许听歌休息提醒；false 时不计时、不提醒，但可以在 UI 里重新开启。 */
    remindersEnabled: true,
    remindersChangedAt: null,
    updatedAt: now,
  }
}

function hasProgress(state) {
  return state.listenedSeconds > 0 || state.lastReminderListened != null || state.acknowledged
}

function applyReset(state, now) {
  state.listenedSeconds = 0
  state.lastReminderListened = null
  state.acknowledged = false
  state.acknowledgedAt = null
  state.reminderCount = 0
  state.lastResetAt = now
  state.restDoneAt = null
  state.restDoneAcknowledged = false
  state.restDoneAcknowledgedAt = null
}

/**
 * 把配置里的两个暂停门槛转成毫秒。旧测试/调用方没给新字段时退回产品默认值；
 * 并保证 restStart <= resumeWindow <= rest，避免出现怪顺序。
 */
function pauseTimings(cfg) {
  const restMs = cfg.restSec * 1000
  const rawStart = Number.isFinite(Number(cfg.restStartSec)) ? Number(cfg.restStartSec) : 60
  const rawResume = Number.isFinite(Number(cfg.resumeWindowSec)) ? Number(cfg.resumeWindowSec) : 300
  const startSec = Math.min(Math.max(0, rawStart), cfg.restSec)
  const resumeSec = Math.min(Math.max(rawResume, startSec), cfg.restSec)
  return { restMs, restStartMs: startSec * 1000, resumeWindowMs: resumeSec * 1000 }
}

/**
 * 推进一个观测 tick。
 * @param {object} prev 上一状态
 * @param {{ok:boolean, playing?:boolean, mediaPlaying?:boolean, elapsedSeconds?:number|null}|null} obs 观测
 *   playing 是“戴着耳机有效听歌”（只有它才累计和提醒）；mediaPlaying 是网易云是否在放，
 *   即使在外放也要据此判断用户并没有真的停下来休息。ok=false 时冻结，不推进。
 * @param {number} now 毫秒时间戳
 * @param {{listenSec:number, restSec:number, restStartSec?:number, resumeWindowSec?:number}} cfg 归一化配置
 * @returns {{state: object, events: Array<{type:'remind', listenedSeconds:number, repeat:boolean}|{type:'rest-done', restSeconds:number}>}}
 */
export function step(prev, obs, now, cfg) {
  const events = []
  if (!obs || obs.ok === false) return { state: prev, events }
  if (!prev || prev.remindersEnabled === false) return { state: prev, events }

  const playing = obs.playing === true
  // 旧调用方/测试没有 mediaPlaying 时按 playing 处理，保持原有行为。
  const mediaPlaying = typeof obs.mediaPlaying === 'boolean' ? obs.mediaPlaying : playing
  const state = { ...prev }
  const { restMs, resumeWindowMs } = pauseTimings(cfg)
  const first = state.lastSeenAt == null
  let mustReset = false

  if (first) {
    // 起步/恢复后的第一眼：不知道上一个 tick 在哪，只能依靠 pausedSince 与实测 elapsed。
    if (playing) {
      if (state.pausedSince != null && now - state.pausedSince >= resumeWindowMs) mustReset = true
      state.pausedSince = null
    } else {
      if (state.pausedSince == null) state.pausedSince = now
      if (now - state.pausedSince >= restMs) mustReset = true
    }
  } else {
    const gap = Math.max(0, now - state.lastSeenAt)
    if (playing) {
      if (state.pausedSince != null) {
        // 超过 resumeWindow 才回来听：不再接着上一次的累计，静默清零。
        // 仍不足 resumeWindow：暂停的空档不计入，但已听时间继续累计。
        // 上一次观测（lastSeenAt）时还没在播：只要那一刻仍在窗口内，就认为这次恢复
        // 发生在窗口内（否则 4:59 按播放、5:00 那一轮才观测到就会被误清零）。
        if (state.lastSeenAt - state.pausedSince >= resumeWindowMs) mustReset = true
        state.pausedSince = null
      }
      if (state.playing) {
        if (gap > restMs) {
          // 超过一个完整休息时长都没有观测（例如合盖睡眠）→ 按休息处理，不补计这段。
          mustReset = true
        } else {
          state.listenedSeconds += gap / 1000
        }
      }
      // 上一 tick 未播放、这一 tick 播放：中间暂停的 gap 不计入。
    } else {
      if (state.playing || state.pausedSince == null) state.pausedSince = now
      if (now - state.pausedSince >= restMs) mustReset = true
    }
  }

  // 没在玩的空转 tick 也会进入 mustReset，但没进度就不重复写 lastResetAt。
  if (mustReset && hasProgress(state)) {
    applyReset(state, now)
    // 靠真正停播休满 restSeconds 的才算完成一次休息（平时暂停满 10 分钟也算）；
    // 播放中断（合盖）导致的重置、或超过暂停窗口后重新播放导致的清零，不发休息完成提醒。
    if (!playing && !mediaPlaying) {
      state.restDoneAt = now
      state.restDoneAcknowledged = false
      state.restDoneAcknowledgedAt = null
      events.push({ type: 'rest-done', restSeconds: cfg.restSec })
    }
  }

  if (first && playing) {
    // 插件启动前可能已经听了很久：用 pmset 断言的已持续时间补齐，但只增不减。
    const elapsed = Number(obs.elapsedSeconds)
    if (Number.isFinite(elapsed) && elapsed > state.listenedSeconds) state.listenedSeconds = elapsed
  }

  state.playing = playing
  state.mediaPlaying = mediaPlaying
  state.lastSeenAt = now
  state.updatedAt = now

  // 休息完成提醒还挂着时又开始听歌 → 用户已经回来了，自动收起这条提醒。
  if (playing && state.restDoneAt != null && !state.restDoneAcknowledged) {
    state.restDoneAcknowledged = true
    state.restDoneAcknowledgedAt = now
  }

  if (playing && state.listenedSeconds >= cfg.listenSec) {
    const last = state.lastReminderListened
    if (last == null || state.listenedSeconds - last >= cfg.restSec - 1e-9) {
      state.lastReminderListened = state.listenedSeconds
      state.lastReminderAt = now
      state.reminderCount = (Number(state.reminderCount) || 0) + 1
      state.acknowledged = false
      state.acknowledgedAt = null
      events.push({
        type: 'remind',
        listenedSeconds: state.listenedSeconds,
        repeat: last != null,
      })
    }
  }

  return { state, events }
}

/** 「知道了」：只隐藏当前这一次浮层；有提醒待处理且尚未确认时才改状态。 */
export function acknowledge(prev, now) {
  if (prev.lastReminderListened == null || prev.acknowledged) return prev
  return { ...prev, acknowledged: true, acknowledgedAt: now, updatedAt: now }
}

/** 关闭「休息完成」提醒（只影响休息完成卡片，不改变听歌进度）。 */
export function acknowledgeRestDone(prev, now) {
  if (prev.restDoneAt == null || prev.restDoneAcknowledged) return prev
  return { ...prev, restDoneAcknowledged: true, restDoneAcknowledgedAt: now, updatedAt: now }
}

/**
 * 打开 / 关闭听歌休息提醒。
 * 关闭时清空本次听歌进度并收起所有提醒卡片；重新开启时从当下重新开始，
 * lastSeenAt 设为 now，避免下一 tick 用 pmset 的整段已播放时长（关闭前积累的）直接把进度补满。
 */
export function setRemindersEnabled(prev, enabled, now) {
  const want = enabled === true
  const current = !prev || prev.remindersEnabled !== false
  if (want === current) return prev
  if (!want) {
    return {
      ...createState(now),
      remindersEnabled: false,
      remindersChangedAt: now,
      updatedAt: now,
    }
  }
  return {
    ...prev,
    remindersEnabled: true,
    remindersChangedAt: now,
    lastSeenAt: now,
    updatedAt: now,
  }
}

/** 给 HTTP/UI 的只读投影。 */
export function describe(state, now, cfg) {
  const hasReminder = state.lastReminderListened != null
  const { restMs, restStartMs } = pauseTimings(cfg)
  const hasProgress = state.listenedSeconds > 0 || hasReminder || state.acknowledged === true
  let breakDue = hasReminder
  let restRemainingSeconds = 0
  let resting = false

  // 只有“真的停下来了”才算休息：网易云还在外放时不算休息，也就不显示休息倒计时。
  if (!state.playing && state.mediaPlaying !== true && state.pausedSince != null) {
    const pausedMs = Math.max(0, now - state.pausedSince)
    if (hasReminder) {
      // 计时器还没跑到下一 tick，但从时间上休息已经满了：先按已休息展示。
      if (pausedMs >= restMs) breakDue = false
    }
    // 暂停满 restStartSeconds 就开始展示休息计时；开头等待的这 1 分钟也算在休息时长里。
    if (hasProgress && pausedMs >= restStartMs && pausedMs < restMs) {
      resting = true
      restRemainingSeconds = Math.ceil((restMs - pausedMs) / 1000)
    }
  }

  return {
    listening: state.playing,
    playing: state.playing,
    listenedSeconds: Math.max(0, Math.floor(state.listenedSeconds)),
    listenSeconds: cfg.listenSec,
    restSeconds: cfg.restSec,
    breakDue,
    overlayVisible: breakDue && !state.acknowledged,
    resting,
    restRemainingSeconds: resting ? restRemainingSeconds : 0,
    acknowledged: state.acknowledged,
    reminderCount: Number(state.reminderCount) || 0,
    lastReminderAt: state.lastReminderAt,
    lastResetAt: state.lastResetAt,
    restDoneVisible: state.restDoneAt != null && state.restDoneAcknowledged !== true,
    restDoneAt: state.restDoneAt == null ? null : state.restDoneAt,
    remindersEnabled: state.remindersEnabled !== false,
  }
}

/**
 * 从磁盘状态恢复。已离开超过一个 restSeconds → 通常当作休息过了，全新开始；
 * 例外：提醒后已停播、暂停起点记在盘上且按它算已经休满 → 保留这一刻的状态，
 * 下一 tick 会走 mustReset 并补发一次「休息完成」提醒（DSH 关着的时候休满的情况）。
 * 否则保留 listened/提醒/确认状态，lastSeenAt 置 null 让下一 tick 走 bootstrap。
 */
export function restoreState(saved, now, cfg) {
  const fresh = createState(now)
  if (!saved || typeof saved !== 'object' || saved.schema !== STATE_SCHEMA) return fresh

  const savedAt = Number(saved.savedAt)
  if (!Number.isFinite(savedAt) || savedAt <= 0 || savedAt > now + 5000) return fresh

  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
  const remindersChangedAt = saved.remindersChangedAt == null ? null : num(saved.remindersChangedAt)
  // 用户主动关掉提醒后，无论离开多久都保持关闭；不能因为“很久没听”被当作休息完而自动恢复。
  if (saved.remindersEnabled === false) {
    return {
      ...fresh,
      remindersEnabled: false,
      remindersChangedAt,
      updatedAt: now,
    }
  }
  const listened = Math.max(0, num(saved.listenedSeconds))
  const lastRem = saved.lastReminderListened == null ? null : Math.max(0, num(saved.lastReminderListened))
  const restMs = cfg.restSec * 1000
  const pauseStart = saved.pausedSince == null ? null : num(saved.pausedSince)
  const hasPauseStart = pauseStart != null && pauseStart > 0 && pauseStart <= savedAt
  const hasUnackedRestDone = saved.restDoneAt != null && saved.restDoneAcknowledged !== true

  if (now - savedAt >= restMs) {
    // 离开很久了。只有在「提醒后停播休息」并且休息起点（有记录用记录，没有就退回落盘时刻）
    // 已经休满时才保留，让下一 tick 发出休息完成提醒；其余情况当作一切从头开始。
    // 不能用 `saved.playing !== true`：停播后可能还没来得及跑下一次 tick 就退出 DSH，
    // 磁盘上仍是 playing:true、pausedSince:null；从 savedAt 起算同样可能已休满。
    const restStart = hasPauseStart ? pauseStart : savedAt
    const completedWhileAway = lastRem != null && now - restStart >= restMs
    // 还没关掉的「休息完成」提醒本身也要留着，不然重启 DSH 就悄悄丢了。
    if (!completedWhileAway && !hasUnackedRestDone) return fresh
  }

  const state = {
    ...fresh,
    listenedSeconds: listened,
    playing: false,
    mediaPlaying: saved.mediaPlaying === true,
    lastSeenAt: null,
    pausedSince: null,
    lastReminderListened: lastRem,
    lastReminderAt: saved.lastReminderAt == null ? null : num(saved.lastReminderAt),
    reminderCount: Math.max(0, Math.floor(num(saved.reminderCount))),
    acknowledged: saved.acknowledged === true,
    acknowledgedAt: saved.acknowledgedAt == null ? null : num(saved.acknowledgedAt),
    lastResetAt: saved.lastResetAt == null ? null : num(saved.lastResetAt),
    restDoneAt: saved.restDoneAt == null ? null : num(saved.restDoneAt),
    restDoneAcknowledged: saved.restDoneAcknowledged === true,
    restDoneAcknowledgedAt: saved.restDoneAcknowledgedAt == null ? null : num(saved.restDoneAcknowledgedAt),
    remindersChangedAt,
    updatedAt: now,
  }
  // 休息从真正停播那一刻算起（不是最后一次落盘），这样重载/重启不会把倒计时清零重来。
  // 旧状态没记 pausedSince 时退回 savedAt。没进度但「休息完成」还没关，也保留暂停起点。
  if (listened > 0 || lastRem != null || hasUnackedRestDone) {
    state.pausedSince = hasPauseStart ? pauseStart : savedAt
  }
  return state
}
