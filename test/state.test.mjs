import test from 'node:test'
import assert from 'node:assert/strict'
import {
  acknowledge,
  acknowledgeRestDone,
  createState,
  describe,
  restoreState,
  setRemindersEnabled,
  step,
} from '../lib/state.js'
import { normalizeConfig, publicConfig } from '../lib/config.js'
import { parseElapsed, parsePmsetAssertions } from '../lib/detector.js'
import { formatDuration } from '../index.js'
import { normalizeLanguage, reminderCopy, restDoneCopy } from '../lib/messages.js'

const CFG = { listenSec: 3600, restSec: 600, restStartSec: 60, resumeWindowSec: 300 }
const T0 = 1_700_000_000_000

test('parseElapsed understands h:mm:ss and d-hh:mm:ss', () => {
  assert.equal(parseElapsed('00:09:07'), 547)
  assert.equal(parseElapsed('1-02:03:04'), 93_784)
  assert.equal(parseElapsed('garbage'), null)
})

test('parsePmsetAssertions finds the NetEase playing assertion only', () => {
  const playing = [
    'Assertion status system-wide:',
    '   PreventUserIdleSystemSleep     1',
    'Listed by owning process:',
    '   pid 55631(NeteaseMusic): [0x000584100001a033] 00:10:23 PreventUserIdleSystemSleep named: "NetEase CloudMusic is playing music"',
    '   pid 94686(NeteaseMusic): [0x000584100001a099] 00:00:02 PreventUserIdleDisplaySleep named: "NetEase CloudMusic is playing music"',
  ].join('\n')
  assert.deepEqual(parsePmsetAssertions(playing), { playing: true, elapsedSeconds: 623, pid: 55631 })

  const idle = [
    'Listed by owning process:',
    '   pid 55631(NeteaseMusic): [0x000584100001a033] 00:10:23 PreventUserIdleSystemSleep named: "Other"',
    '   pid 123(SomeOtherPlayer): [0x1] 00:10:23 PreventUserIdleSystemSleep named: "NetEase CloudMusic is playing music"',
  ].join('\n')
  assert.deepEqual(parsePmsetAssertions(idle), { playing: false, elapsedSeconds: null, pid: null })
  assert.deepEqual(parsePmsetAssertions(''), { playing: false, elapsedSeconds: null, pid: null })
})

test('lists for an hour while playing, then reminds once', () => {
  let state = createState(T0)
  const first = step(state, { ok: true, playing: false }, T0, CFG)
  state = first.state
  assert.equal(state.lastSeenAt, T0)

  // Start playing right after being idle — timing accrues from the next tick.
  state = step(state, { ok: true, playing: true }, T0 + 10_000, CFG).state
  let t = T0 + 10_000
  const events = []
  // 59 minutes and 50 seconds of ticks → no reminder yet.
  for (let i = 0; i < 359; i++) {
    t += 10_000
    const result = step(state, { ok: true, playing: true }, t, CFG)
    state = result.state
    events.push(...result.events)
  }
  assert.equal(events.length, 0)
  assert.equal(Math.round(state.listenedSeconds), 3590)

  // Next tick crosses the 3600-second mark → one reminder.
  t += 10_000
  const due = step(state, { ok: true, playing: true }, t, CFG)
  state = due.state
  events.push(...due.events)
  assert.equal(events.length, 1)
  assert.deepEqual(events[0], { type: 'remind', listenedSeconds: 3600, repeat: false })
  assert.equal(state.reminderCount, 1)
  assert.equal(state.acknowledged, false)

  const view = describe(state, t, CFG)
  assert.equal(view.breakDue, true)
  assert.equal(view.overlayVisible, true)
  assert.equal(view.resting, false)
  assert.equal(view.listenedSeconds, 3600)
})

test('continue listening after a reminder → repeat reminder every rest window', () => {
  let state = createState(T0)
  state.listenedSeconds = 3595
  state.lastSeenAt = T0
  state.playing = true
  const first = step(state, { ok: true, playing: true }, T0 + 5_000, CFG)
  state = first.state
  assert.equal(first.events.length, 1)
  assert.equal(first.events[0].repeat, false)
  state = acknowledge(state, T0 + 6_000)
  assert.equal(describe(state, T0 + 6_000, CFG).overlayVisible, false)

  // 9 minutes 50 seconds more → still no repeat.
  let t = T0 + 5_000
  for (let i = 0; i < 59; i++) {
    t += 10_000
    const result = step(state, { ok: true, playing: true }, t, CFG)
    state = result.state
    assert.equal(result.events.length, 0)
  }
  assert.equal(Math.round(state.listenedSeconds), 4190)

  t += 10_000
  const again = step(state, { ok: true, playing: true }, t, CFG)
  state = again.state
  assert.equal(again.events.length, 1)
  assert.deepEqual(again.events[0], { type: 'remind', listenedSeconds: 4200, repeat: true })
  assert.equal(state.reminderCount, 2)
  assert.equal(state.acknowledged, false)
  assert.equal(describe(state, t, CFG).overlayVisible, true)
})

test('acknowledge hides only the current reminder and never resurrects after rest reset', () => {
  let state = createState(T0)
  state.listenedSeconds = 3600
  state.lastReminderListened = 3600
  state.lastReminderAt = T0
  state.reminderCount = 1
  state.lastSeenAt = T0
  state.playing = true

  const acked = acknowledge(state, T0 + 1000)
  assert.equal(acked.acknowledged, true)
  assert.equal(acked.reminderCount, 1)
  assert.equal(describe(acked, T0 + 2000, CFG).overlayVisible, false)
  assert.equal(describe(acked, T0 + 2000, CFG).breakDue, true)

  // Already acknowledged → a second click is a no-op (same object).
  assert.equal(acknowledge(acked, T0 + 1500), acked)
  // No reminder pending → no-op (same object, nothing acknowledged).
  const idle = createState(T0)
  assert.equal(acknowledge(idle, T0), idle)
  assert.equal(idle.acknowledged, false)
})

test('休息计时在暂停 1 分钟后开始并算上那 1 分钟；5 分钟内回来会接着累计', () => {
  let state = createState(T0)
  state.listenedSeconds = 1800
  state.lastSeenAt = T0
  state.playing = true

  // Stop at T0 + 10s.
  let t = T0 + 10_000
  state = step(state, { ok: true, playing: false }, t, CFG).state
  assert.equal(state.pausedSince, t)

  // 59 秒：还没到 1 分钟，不算休息计时。
  assert.equal(describe(state, t + 59_000, CFG).resting, false)
  // 满 1 分钟：开始显示休息计时；已过去的这 1 分钟算进总休息时长 → 还剩 9 分钟。
  const started = describe(state, t + 60_000, CFG)
  assert.equal(started.resting, true)
  assert.equal(started.breakDue, false)
  assert.equal(started.overlayVisible, false)
  assert.equal(started.restRemainingSeconds, 540)
  // 没有到点提醒时，还不会弹「该休息了」卡片，只在状态条显示倒计时。
  assert.equal(describe(state, t + 299_000, CFG).restRemainingSeconds, 301)
  state = step(state, { ok: true, playing: false }, t + 295_000, CFG).state
  assert.equal(Math.round(state.listenedSeconds), 1800)

  // 4:55 按了播放、下一轮 5:05 才被观测到：上一次观测还在 5 分钟内，
  // 不能因为轮询粒度把人误判成“超过 5 分钟”。空档不计入，58 分钟原进度保留。
  let r = step(state, { ok: true, playing: true }, t + 305_000, CFG)
  state = r.state
  assert.equal(r.events.length, 0)
  assert.equal(state.pausedSince, null)
  assert.equal(Math.round(state.listenedSeconds), 1800)

  r = step(state, { ok: true, playing: true }, t + 315_000, CFG)
  state = r.state
  assert.equal(Math.round(state.listenedSeconds), 1810)

  // 再停一次，这次等满 5 分钟才回来 → 已听时间清零、从头开始，也不算完成休息。
  const stop = t + 315_000
  state = step(state, { ok: true, playing: false }, stop, CFG).state
  // 5 分钟那一轮仍然看到暂停；之后才恢复 → 确定超过窗口。
  state = step(state, { ok: true, playing: false }, stop + 300_000, CFG).state
  const late = step(state, { ok: true, playing: true }, stop + 310_000, CFG)
  assert.equal(late.events.length, 0)
  assert.equal(late.state.listenedSeconds, 0)
  assert.equal(late.state.lastReminderListened, null)
  assert.equal(late.state.restDoneAt, null)
  assert.equal(late.state.lastResetAt, stop + 310_000)
  assert.equal(late.state.pausedSince, null)
})

test('pause for 10 minutes without any reminder completes a rest and notifies', () => {
  let state = createState(T0)
  state.listenedSeconds = 1800
  state.lastSeenAt = T0
  state.playing = true
  const stop = T0 + 10_000
  state = step(state, { ok: true, playing: false }, stop, CFG).state

  const fiveMinutes = describe(state, stop + 300_000, CFG)
  assert.equal(fiveMinutes.resting, true)
  assert.equal(fiveMinutes.restRemainingSeconds, 300)
  assert.equal(fiveMinutes.breakDue, false)

  const after = step(state, { ok: true, playing: false }, stop + 600_000, CFG)
  state = after.state
  assert.equal(state.listenedSeconds, 0)
  assert.equal(state.lastReminderListened, null)
  assert.equal(state.reminderCount, 0)
  assert.equal(state.lastResetAt, stop + 600_000)
  assert.equal(describe(state, stop + 600_000, CFG).breakDue, false)
  assert.deepEqual(after.events, [{ type: 'rest-done', restSeconds: 600 }])
  assert.equal(state.restDoneAt, stop + 600_000)
  assert.equal(describe(state, stop + 600_000, CFG).restDoneVisible, true)
})

test('after a reminder, stopping playback shows the resting countdown', () => {
  let state = createState(T0)
  state.listenedSeconds = 3600
  state.lastReminderListened = 3600
  state.lastReminderAt = T0
  state.reminderCount = 1
  state.lastSeenAt = T0
  state.playing = true

  const pausedAt = T0 + 60_000
  state = step(state, { ok: true, playing: false }, pausedAt, CFG).state

  // 刚停下来的第 1 分钟内，仍然只是「该休息了」的到点提醒，还没开始休息倒计时。
  const soon = describe(state, pausedAt + 1_000, CFG)
  assert.equal(soon.resting, false)
  assert.equal(soon.breakDue, true)
  assert.equal(soon.restRemainingSeconds, 0)
  assert.equal(soon.overlayVisible, true)
  // 满 1 分钟开始休息倒计时，把刚过去的 1 分钟算进去 → 还剩 9 分钟。
  const resting = describe(state, pausedAt + 60_000, CFG)
  assert.equal(resting.resting, true)
  assert.equal(resting.breakDue, true)
  assert.equal(resting.restRemainingSeconds, 540)
  assert.equal(resting.overlayVisible, true)

  const late = describe(state, pausedAt + 600_000, CFG)
  assert.equal(late.breakDue, false)
  assert.equal(late.resting, false)
  assert.equal(late.overlayVisible, false)

  // The next tick actually clears the state.
  const done = step(state, { ok: true, playing: false }, pausedAt + 610_000, CFG)
  assert.equal(done.state.listenedSeconds, 0)
  assert.equal(done.state.lastReminderListened, null)
  assert.equal(done.events.length, 1)
  assert.deepEqual(done.events[0], { type: 'rest-done', restSeconds: 600 })
  assert.equal(done.state.restDoneAt, pausedAt + 610_000)
  const afterDone = describe(done.state, pausedAt + 611_000, CFG)
  assert.equal(afterDone.breakDue, false)
  assert.equal(afterDone.overlayVisible, false)
  assert.equal(afterDone.restDoneVisible, true)
})

test('the rest-complete reminder is dismissed by starting playback or by acknowledging it', () => {
  let state = createState(T0)
  state.listenedSeconds = 3600
  state.lastReminderListened = 3600
  state.lastReminderAt = T0
  state.reminderCount = 1
  state.acknowledged = true
  state.lastSeenAt = T0
  state.playing = true
  const pausedAt = T0 + 1_000
  state = step(state, { ok: true, playing: false }, pausedAt, CFG).state
  const done = step(state, { ok: true, playing: false }, pausedAt + 600_000, CFG)
  state = done.state
  assert.equal(describe(state, pausedAt + 600_000, CFG).restDoneVisible, true)

  // Acknowledge → hidden; a second ack is a no-op.
  const acked = acknowledgeRestDone(state, pausedAt + 601_000)
  assert.notEqual(acked, state)
  assert.equal(acked.restDoneAcknowledged, true)
  assert.equal(acked.restDoneAcknowledgedAt, pausedAt + 601_000)
  assert.equal(describe(acked, pausedAt + 602_000, CFG).restDoneVisible, false)
  assert.equal(acknowledgeRestDone(acked, pausedAt + 603_000), acked)
  assert.equal(acknowledgeRestDone(createState(T0), T0).restDoneAt, null)

  // Or simply start listening again → auto hide, no extra event.
  const resumed = step(state, { ok: true, playing: true, elapsedSeconds: 0 }, pausedAt + 610_000, CFG)
  assert.equal(resumed.events.length, 0)
  assert.equal(resumed.state.restDoneAcknowledged, true)
  assert.equal(describe(resumed.state, pausedAt + 611_000, CFG).restDoneVisible, false)
  assert.equal(resumed.state.lastReminderListened, null)
})

test('a rest that completes while DSH was closed fires the completion reminder on the next tick', () => {
  let state = createState(T0)
  state.listenedSeconds = 3600
  state.lastReminderListened = 3600
  state.lastReminderAt = T0
  state.reminderCount = 1
  state.acknowledged = true
  state.lastSeenAt = T0
  state.playing = true
  const stoppedAt = T0 + 10_000
  state = step(state, { ok: true, playing: false }, stoppedAt, CFG).state
  const saved = { ...state, savedAt: T0 + 20_000 }

  const reopenAt = stoppedAt + 600_000 + 5_000
  const restored = restoreState(saved, reopenAt, CFG)
  assert.equal(restored.pausedSince, stoppedAt)
  assert.equal(restored.lastReminderListened, 3600)
  const boot = step(restored, { ok: true, playing: false }, reopenAt, CFG)
  assert.equal(boot.events.length, 1)
  assert.deepEqual(boot.events[0], { type: 'rest-done', restSeconds: 600 })
  assert.equal(boot.state.restDoneAt, reopenAt)
  assert.equal(describe(boot.state, reopenAt, CFG).restDoneVisible, true)

  // Completion still pending but DSH closed again for a long time → do not lose it.
  const savedDone = { ...boot.state, savedAt: reopenAt + 1_000 }
  const farLater = reopenAt + 600_000 + 10_000
  const restoredDone = restoreState(savedDone, farLater, CFG)
  assert.equal(restoredDone.restDoneAt, reopenAt)
  assert.equal(restoredDone.restDoneAcknowledged, false)
  assert.equal(describe(restoredDone, farLater, CFG).restDoneVisible, true)
})

test('playing out loud through speakers never counts, and never fakes a rest-complete reminder', () => {
  // 新会话，网易云断言一直在（mediaPlaying=true），但默认输出不是耳机（playing=false）。
  let state = createState(T0)
  let result = step(state, { ok: true, playing: false, mediaPlaying: true, elapsedSeconds: 120 }, T0, CFG)
  state = result.state
  assert.equal(result.events.length, 0)
  for (let i = 1; i <= 420; i += 1) {
    result = step(state, { ok: true, playing: false, mediaPlaying: true }, T0 + i * 10_000, CFG)
    state = result.state
    assert.equal(result.events.length, 0)
  }
  const d = describe(state, T0 + 420 * 10_000, CFG)
  assert.equal(d.listenedSeconds, 0)
  assert.equal(d.playing, false)
  assert.equal(d.breakDue, false)
  assert.equal(d.overlayVisible, false)
  assert.equal(d.resting, false)
  assert.equal(d.reminderCount, 0)

  // 已经提醒过：用户拔掉耳机但网易云还在外放 → 不能把外放当作“休息”，不发休息完成。
  let reminded = createState(T0)
  reminded.listenedSeconds = 3600
  reminded.lastReminderListened = 3600
  reminded.lastReminderAt = T0
  reminded.reminderCount = 1
  reminded.lastSeenAt = T0
  reminded.playing = true
  const pausedAt = T0 + 60_000
  reminded = step(reminded, { ok: true, playing: false, mediaPlaying: true }, pausedAt, CFG).state
  // 拔掉耳机但网易云还在外放：不算休息，不显示休息倒计时。
  const externalView = describe(reminded, pausedAt + 61_000, CFG)
  assert.equal(externalView.resting, false)
  assert.equal(externalView.restRemainingSeconds, 0)
  assert.equal(externalView.breakDue, true)
  const after = step(reminded, { ok: true, playing: false, mediaPlaying: true }, pausedAt + 610_000, CFG)
  assert.equal(after.events.length, 0)
  assert.equal(after.state.listenedSeconds, 0)
  assert.equal(after.state.restDoneAt, null)
  const afterDone = describe(after.state, pausedAt + 611_000, CFG)
  assert.equal(afterDone.restDoneVisible, false)
  assert.equal(afterDone.overlayVisible, false)
})

test('rest-complete still fires after quitting DSH before the stop was ever saved', () => {
  // 提醒后用户停了播放，但 DSH 在下一次 tick / 落盘前就退出了：
  // 磁盘上仍是 playing:true、pausedSince:null，只有 savedAt。
  const state = {
    ...createState(T0),
    listenedSeconds: 3600,
    lastReminderListened: 3600,
    lastReminderAt: T0,
    reminderCount: 1,
    acknowledged: true,
    lastSeenAt: T0,
    playing: true,
  }
  const savedAt = T0 + 10_000
  const reopenAt = savedAt + 600_000 + 5_000
  const restored = restoreState({ ...state, savedAt }, reopenAt, CFG)
  assert.equal(restored.listenedSeconds, 3600)
  assert.equal(restored.lastReminderListened, 3600)
  assert.equal(restored.pausedSince, savedAt)

  const boot = step(restored, { ok: true, playing: false, mediaPlaying: false }, reopenAt, CFG)
  assert.equal(boot.events.length, 1)
  assert.deepEqual(boot.events[0], { type: 'rest-done', restSeconds: 600 })
  assert.equal(describe(boot.state, reopenAt, CFG).restDoneVisible, true)
})

test('first observation bootstraps from the pmset elapsed time, never backwards', () => {
  const state = createState(T0)
  const boot = step(state, { ok: true, playing: true, elapsedSeconds: 1234 }, T0, CFG)
  assert.equal(boot.state.listenedSeconds, 1234)
  assert.equal(boot.events.length, 0)

  const almost = createState(T0)
  almost.listenedSeconds = 3500
  const keep = step(almost, { ok: true, playing: true, elapsedSeconds: 100 }, T0, CFG)
  assert.equal(keep.state.listenedSeconds, 3500)

  const huge = step(createState(T0), { ok: true, playing: true, elapsedSeconds: 7200 }, T0, CFG)
  assert.equal(huge.events.length, 1)
  assert.equal(huge.events[0].listenedSeconds, 7200)
})

test('an observation failure freezes the state and emits nothing', () => {
  const state = { ...createState(T0), listenedSeconds: 1234, playing: true, lastSeenAt: T0 }
  const result = step(state, { ok: false, error: 'pmset timed out' }, T0 + 3_600_000, CFG)
  assert.equal(result.state, state)
  assert.deepEqual(result.events, [])
})

test('restoreState keeps recent progress but starts fresh after a long absence', () => {
  const saved = {
    ...createState(T0),
    listenedSeconds: 1800,
    lastReminderListened: null,
    savedAt: T0 + 30_000,
  }
  const recent = restoreState(saved, T0 + 60_000, CFG)
  assert.equal(recent.listenedSeconds, 1800)
  assert.equal(recent.lastSeenAt, null)
  assert.equal(recent.pausedSince, T0 + 30_000)
  assert.equal(recent.playing, false)
  // A pause that started before the last save keeps its original start time.
  const recentPaused = restoreState({ ...saved, pausedSince: T0 - 120_000 }, T0 + 60_000, CFG)
  assert.equal(recentPaused.pausedSince, T0 - 120_000)

  const stale = restoreState(saved, T0 + 30_000 + 600_000, CFG)
  assert.equal(stale.listenedSeconds, 0)
  assert.equal(stale.pausedSince, null)

  const legacy = restoreState({ ...saved, schema: 999 }, T0 + 60_000, CFG)
  assert.equal(legacy.listenedSeconds, 0)
  assert.equal(restoreState(null, T0, CFG).listenedSeconds, 0)

  // After a short app restart, the next sighting resumes from the saved progress.
  const resumed = step(recent, { ok: true, playing: true, elapsedSeconds: 5 }, T0 + 120_000, CFG)
  assert.equal(resumed.state.playing, true)
  assert.equal(resumed.state.pausedSince, null)
  assert.equal(resumed.state.listenedSeconds, 1800)
  const next = step(resumed.state, { ok: true, playing: true }, T0 + 130_000, CFG)
  assert.equal(Math.round(next.state.listenedSeconds), 1810)
})

test('turning reminders off clears progress, stops all timers and stays off over a long absence', () => {
  let state = { ...createState(T0), listenedSeconds: 1800, playing: true, lastSeenAt: T0 }
  state = step(state, { ok: true, playing: true }, T0 + 10_000, CFG).state
  assert.equal(describe(state, T0 + 10_000, CFG).remindersEnabled, true)

  const offAt = T0 + 20_000
  const off = setRemindersEnabled(state, false, offAt)
  assert.equal(off.remindersEnabled, false)
  assert.equal(off.remindersChangedAt, offAt)
  assert.equal(off.listenedSeconds, 0)
  assert.equal(off.lastReminderListened, null)
  assert.equal(off.playing, false)
  assert.equal(setRemindersEnabled(off, false, offAt + 1), off)

  // While off, every observation is ignored: no counting, no reminders, no rest-complete.
  const frozen = step(off, { ok: true, playing: true, elapsedSeconds: 4000 }, T0 + 3_600_000, CFG)
  assert.equal(frozen.state, off)
  assert.deepEqual(frozen.events, [])
  const desc = describe(off, T0 + 3_600_000, CFG)
  assert.equal(desc.remindersEnabled, false)
  assert.equal(desc.listenedSeconds, 0)
  assert.equal(desc.listening, false)
  assert.equal(desc.breakDue, false)
  assert.equal(desc.overlayVisible, false)
  assert.equal(desc.resting, false)
  assert.equal(desc.restDoneVisible, false)

  // A long absence must not turn the user's explicit "off" into a fresh resume.
  const restored = restoreState({ ...off, savedAt: offAt }, offAt + 86_400_000, CFG)
  assert.equal(restored.remindersEnabled, false)
  assert.equal(restored.listenedSeconds, 0)
  assert.equal(restored.lastReminderListened, null)
  assert.equal(restored.remindersChangedAt, offAt)
  assert.equal(step(restored, { ok: true, playing: true }, offAt + 86_400_001, CFG).state, restored)

  // Off also dismisses any unanswered rest-complete notice.
  const done = { ...createState(T0), restDoneAt: T0, restDoneAcknowledged: false }
  const silent = setRemindersEnabled(done, false, T0 + 10)
  assert.equal(silent.restDoneAt, null)
  assert.equal(describe(silent, T0 + 11, CFG).restDoneVisible, false)
})

test('re-enabling reminders starts fresh at that moment instead of bootstrapping old pmset time', () => {
  const off = { ...createState(T0), remindersEnabled: false, remindersChangedAt: T0, lastSeenAt: null }
  const onAt = T0 + 60_000
  const on = setRemindersEnabled(off, true, onAt)
  assert.equal(on.remindersEnabled, true)
  assert.equal(on.remindersChangedAt, onAt)
  assert.equal(on.lastSeenAt, onAt)
  assert.equal(on.listenedSeconds, 0)
  assert.equal(setRemindersEnabled(on, true, onAt + 1), on)

  // pmset still reports the pre-toggle elapsed time; the first tick must stay at zero.
  const first = step(on, { ok: true, playing: true, elapsedSeconds: 4000 }, onAt, CFG)
  assert.equal(first.state.listenedSeconds, 0)
  assert.equal(first.state.playing, true)
  assert.deepEqual(first.events, [])
  const next = step(first.state, { ok: true, playing: true, elapsedSeconds: 4001 }, onAt + 10_000, CFG)
  assert.equal(Math.round(next.state.listenedSeconds), 10)
  assert.deepEqual(next.events, [])
})

test('normalizeConfig applies defaults, clamps and rejects nonsense', () => {
  assert.deepEqual(publicConfig(normalizeConfig(undefined)), {
    listenMinutes: 60,
    restMinutes: 10,
    restStartMinutes: 1,
    resumeWindowMinutes: 5,
    pollSeconds: 10,
    sound: 'Glass',
    notifyLanguage: 'auto',
  })
  const config = normalizeConfig({ listenMinutes: 0.2, restMinutes: 0.1, pollSeconds: 1, sound: false })
  assert.equal(config.listenSec, 12)
  assert.equal(config.restSec, 6)
  assert.equal(config.pollMs, 1000)
  assert.equal(config.sound, null)

  assert.equal(normalizeConfig({ pollSeconds: 0 }).pollMs, 10_000)
  assert.equal(normalizeConfig({ pollSeconds: 999 }).pollMs, 120_000)
  assert.equal(normalizeConfig({ listenMinutes: -1 }).listenSec, 3600)
  assert.equal(normalizeConfig({ notifyLanguage: 'bogus' }).notifyLanguage, 'auto')
  assert.equal(normalizeConfig({ notifyLanguage: 'en' }).notifyLanguage, 'en')
  assert.equal(normalizeConfig({ sound: '' }).sound, null)

  // 两个暂停门槛可配置，默认 1 分钟 / 5 分钟。
  const pausedCfg = normalizeConfig({ restStartMinutes: 2, resumeWindowMinutes: 6 })
  assert.equal(pausedCfg.restStartSec, 120)
  assert.equal(pausedCfg.resumeWindowSec, 360)
  assert.equal(pausedCfg.restStartMinutes, 2)
  assert.equal(pausedCfg.resumeWindowMinutes, 6)
})

test('a rest window is never shorter than two poll intervals, and durations are bounded', () => {
  // 6s 的休息窗口配 10s 轮询：不能允许，否则每个 gap 都大于 restMs，进度会被反复清零。
  const shortRest = normalizeConfig({ restMinutes: 0.1, pollSeconds: 10 })
  assert.equal(shortRest.restSec, 20)
  assert.equal(shortRest.restMinutes, 1 / 3)
  assert.equal(normalizeConfig({ restMinutes: 0.2, pollSeconds: 10 }).restSec, 20)
  assert.equal(normalizeConfig({ restMinutes: 0.1, pollSeconds: 1 }).restSec, 6)
  // 休息很短时，两个暂停门槛都会被压到休息时长本身，恢复窗口不小于开始时点。
  const tiny = normalizeConfig({ restMinutes: 0.1, pollSeconds: 1, restStartMinutes: 1, resumeWindowMinutes: 5 })
  assert.equal(tiny.restStartSec, tiny.restSec)
  assert.equal(tiny.resumeWindowSec, tiny.restSec)
  const reversed = normalizeConfig({ restStartMinutes: 7, resumeWindowMinutes: 2 })
  assert.equal(reversed.resumeWindowSec, reversed.restStartSec)

  // watch 出 1440 分钟的上限，且不会在换算秒时溢出成 Infinity。
  assert.equal(normalizeConfig({ listenMinutes: 1e308 }).listenSec, 86_400)
  assert.equal(normalizeConfig({ restMinutes: 1e308 }).restSec, 86_400)
})

test('formatDuration renders compact Chinese durations', () => {
  assert.equal(formatDuration(0), '0 秒')
  assert.equal(formatDuration(59), '59 秒')
  assert.equal(formatDuration(60), '1 分钟')
  assert.equal(formatDuration(3599), '59 分钟')
  assert.equal(formatDuration(3600), '1 小时')
  assert.equal(formatDuration(4320), '1 小时 12 分钟')
})

test('notification copy follows the interface language', () => {
  assert.equal(normalizeLanguage('en-US'), 'en')
  assert.equal(normalizeLanguage('zh-CN'), 'zh')
  assert.equal(normalizeLanguage(undefined), 'zh')

  const zh = reminderCopy('zh', { repeat: false, listenedSeconds: 3600, restSeconds: 600 })
  assert.equal(zh.title, '听歌休息提醒')
  assert.match(zh.body, /已经连续听了 1 小时/)
  assert.match(zh.body, /休息 10 分钟/)

  const en = reminderCopy('en', { repeat: true, listenedSeconds: 4200, restSeconds: 600 })
  assert.equal(en.title, 'Listening break reminder')
  assert.match(en.body, /1 h 10 min/)
  assert.match(en.body, /10 min/)
  assert.ok(!/[\u4e00-\u9fa5]/.test(en.body + en.title))

  const zhDone = restDoneCopy('zh', { restSeconds: 600 })
  assert.equal(zhDone.title, '休息完成')
  assert.match(zhDone.body, /已经休息满 10 分钟/)
  const enDone = restDoneCopy('en', { restSeconds: 600 })
  assert.equal(enDone.title, 'Break complete')
  assert.match(enDone.body, /10 min/)
  assert.ok(!/[\u4e00-\u9fa5]/.test(enDone.body + enDone.title))
})
