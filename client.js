/**
 * dsh-music-rest — browser side of the listening-break reminder.
 *
 * Loaded by the DSH web client as a browser module. It registers two slot
 * occupants sharing one tiny polling store:
 *   - a quiet status chip in the composer dock (conversation.composer.dock)
 *   - a dismissable reminder card in the frame overlay (shell.overlay)
 *
 * The host plugin (index.js) owns detection, timing and notifications; this
 * file only renders the state exposed at /dsh-music-rest/state.json.
 */
window.__ModuleLoader__.load({
  id: "dsh-music-rest",
  factory: (require) => {
    "use strict";

    const module = { exports: {} };
    const exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;

    const NS = "dsh-music-rest";
    const STATE_URL = "/dsh-music-rest/state.json";
    const ACK_URL = "/dsh-music-rest/ack";
    const ACK_REST_DONE_URL = "/dsh-music-rest/ack-rest-done";
    const REMINDERS_URL = "/dsh-music-rest/reminders";
    const POLL_MS = 2000;
    let uiLanguage = "zh";

    const zh = {
      "dock.listening": "正在听 · 已听 {listened} / {total} 分钟",
      "dock.due": "已听 {listened} 分钟 · 该休息一下了",
      "dock.paused": "已暂停 · 已听 {listened} 分钟",
      "dock.error": "听歌状态检测失败",
      "dock.offline": "提醒服务暂时连接不上",
      "dock.resting": "休息中 · 还剩 {remaining}",
      "dock.restDone": "休息完成 · 可以继续啦",
      "dock.external": "外放中 · 不计时",
      "dock.externalHint": "当前在通过扬声器/外放播放；戴上耳机才会计时和提醒",
      "dock.remindersOff": "提醒已关闭",
      "dock.mute": "关闭提醒",
      "dock.enable": "开启提醒",
      "dock.muteHint": "关闭后不再听歌计时、不再弹提醒；随时可以在这里重新开启",
      "dock.enableHint": "重新开始听歌计时和休息提醒",
      "overlay.title": "该休息一下了",
      "overlay.titleRepeat": "还在听呀？该休息了",
      "overlay.body": "已经连续听了 {listened}，起来走走，让耳朵休息 {rest} 吧。",
      "overlay.bodyRepeat": "已经听了 {listened} 了，还在听呀？先休息 {rest} 吧，让耳朵歇一会儿。",
      "overlay.restingTitle": "休息中…",
      "overlay.restingBody": "已停止播放，放松一下。休息满 {rest} 后会自动重新计时。",
      "overlay.restingLabel": "还剩",
      "overlay.restDoneTitle": "休息完成",
      "overlay.restDoneBody": "已经休息满 {rest}，耳朵缓过来了。可以回去继续学习或听歌啦。",
      "overlay.ack": "知道了",
      "overlay.acking": "处理中…",
      "overlay.ackFailed": "没能关掉提醒，请再试一次。",
      "overlay.mute": "关闭提醒",
      "overlay.muting": "正在关闭…",
      "overlay.muteFailed": "没能关闭提醒，请再试一次。",
      "overlay.offline": "暂时连不上提醒服务，这张卡片可能不是最新状态。",
      "a11y.listening": "正在听歌计时：已听 {listened} / {total} 分钟。",
      "a11y.paused": "听歌已暂停，已听 {listened} 分钟。",
      "a11y.due": "该休息了：已听 {listened} 分钟，请休息 {rest}。",
      "a11y.resting": "休息计时开始，还剩 {rest}。",
      "a11y.restDone": "休息完成，已经休息满 {rest}。",
      "a11y.error": "听歌状态检测失败，暂时无法计时。",
      "a11y.offline": "提醒服务暂时连接不上。",
      "a11y.external": "正在外放，未使用耳机，不计时也不提醒。",
      "a11y.remindersOff": "提醒已关闭。",
      "a11y.remindersOn": "提醒已开启。",
      "duration.seconds": "{n} 秒",
      "duration.minutes": "{n} 分钟",
      "duration.hours": "{n} 小时",
      "duration.hoursMinutes": "{h} 小时 {m} 分钟",
      "duration.lessThanMinute": "不到 1 分钟",
    };

    const en = {
      "dock.listening": "Listening · {listened} / {total} min",
      "dock.due": "{listened} min in · time for a break",
      "dock.paused": "Paused · {listened} min listened",
      "dock.error": "Playback detection unavailable",
      "dock.offline": "Reminder service is unreachable",
      "dock.resting": "Resting · {remaining} left",
      "dock.restDone": "Break complete · Ready when you are",
      "dock.external": "Speakers · not counting",
      "dock.externalHint": "Playing through speakers — only headphone listening is counted",
      "dock.remindersOff": "Reminders off",
      "dock.mute": "Turn off",
      "dock.enable": "Turn on",
      "dock.muteHint": "No listening timer or reminders until you turn them back on here",
      "dock.enableHint": "Restart listening tracking and break reminders",
      "overlay.title": "Time for a break",
      "overlay.titleRepeat": "Still listening?",
      "overlay.body": "You've been listening for {listened}. Stand up, stretch, and give your ears {rest} of rest.",
      "overlay.bodyRepeat": "You've listened for {listened}. Take {rest} before carrying on — let your ears rest a little.",
      "overlay.restingTitle": "Taking a break…",
      "overlay.restingBody": "Playback is paused. Relax — your listening timer restarts after {rest}.",
      "overlay.restingLabel": "Remaining",
      "overlay.restDoneTitle": "Break complete",
      "overlay.restDoneBody": "You've rested for {rest}. Your ears are ready — head back whenever you like.",
      "overlay.ack": "Got it",
      "overlay.acking": "Working…",
      "overlay.ackFailed": "Couldn't dismiss the reminder. Please try again.",
      "overlay.mute": "Turn reminders off",
      "overlay.muting": "Turning off…",
      "overlay.muteFailed": "Couldn't turn off reminders. Please try again.",
      "overlay.offline": "Can't reach the reminder service — this card may be out of date.",
      "a11y.listening": "Listening timer: {listened} of {total} minutes.",
      "a11y.paused": "Listening paused. {listened} minutes listened.",
      "a11y.due": "Time for a break. {listened} minutes listened; rest for {rest}.",
      "a11y.resting": "Break started. {rest} remaining.",
      "a11y.restDone": "Break complete. You've rested for {rest}.",
      "a11y.error": "Playback detection is unavailable, so listening time cannot be tracked right now.",
      "a11y.offline": "The reminder service is unreachable.",
      "a11y.external": "Playing through speakers. Headphones are not in use, so listening is not counted.",
      "a11y.remindersOff": "Reminders are off.",
      "a11y.remindersOn": "Reminders are on.",
      "duration.seconds": "{n} sec",
      "duration.minutes": "{n} min",
      "duration.hours": "{n} h",
      "duration.hoursMinutes": "{h} h {m} min",
      "duration.lessThanMinute": "under 1 min",
    };

    const CSS = `
@keyframes dsh-music-rest-in { from { opacity: 0; transform: translateY(-6px) scale(0.985); } to { opacity: 1; transform: none; } }
@keyframes dsh-music-rest-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes dsh-music-rest-pulse {
  0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 32%, transparent); }
  50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 0%, transparent); }
}

.dsh-music-rest-dock {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  height: 24px;
  padding: 0 10px 0 8px;
  border-radius: 999px;
  background: rgba(128, 128, 128, 0.12);
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-secondary, #6b7280);
  font-size: 12px;
  font-weight: 500;
  line-height: 22px;
  letter-spacing: 0.01em;
  white-space: nowrap;
  user-select: none;
  pointer-events: auto;
  cursor: default;
  animation: dsh-music-rest-fade 220ms ease-out both;
}
.dsh-music-rest-dock-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary, #4d6bfe);
}
.dsh-music-rest-dock-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-music-rest-dock[data-tone="due"] {
  color: var(--dsw-alias-label-primary, #1f2329);
  background: rgba(217, 119, 6, 0.12);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 12%, transparent);
}
.dsh-music-rest-dock[data-tone="due"] .dsh-music-rest-dock-dot {
  background: var(--dsw-alias-state-warn-primary, #d97706);
  animation: dsh-music-rest-pulse 2s ease-in-out infinite;
}
.dsh-music-rest-dock[data-tone="rest"] {
  color: var(--dsw-alias-label-primary, #1f2329);
  background: rgba(35, 165, 90, 0.12);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #23a55a) 12%, transparent);
}
.dsh-music-rest-dock[data-tone="rest"] .dsh-music-rest-dock-dot {
  background: var(--dsw-alias-state-success-primary, #23a55a);
}
.dsh-music-rest-dock[data-tone="done"] {
  color: var(--dsw-alias-label-primary, #1f2329);
  background: rgba(35, 165, 90, 0.12);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #23a55a) 12%, transparent);
}
.dsh-music-rest-dock[data-tone="done"] .dsh-music-rest-dock-dot {
  background: var(--dsw-alias-state-success-primary, #23a55a);
}
.dsh-music-rest-dock[data-tone="paused"] .dsh-music-rest-dock-dot {
  background: var(--dsw-alias-state-idle-primary, #9ca3af);
}
.dsh-music-rest-dock[data-tone="error"] {
  color: var(--dsw-alias-label-primary, #1f2329);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #c0392b) 10%, transparent);
}
.dsh-music-rest-dock[data-tone="error"] .dsh-music-rest-dock-dot {
  background: var(--dsw-alias-state-error-primary, #c0392b);
}
.dsh-music-rest-dock[data-tone="off"] {
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-music-rest-dock[data-tone="off"] .dsh-music-rest-dock-dot {
  background: var(--dsw-alias-state-idle-primary, #9ca3af);
}
.dsh-music-rest-dock-action {
  flex: none;
  margin: 0;
  padding: 0 2px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-brand-primary, #4d6bfe);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 22px;
  cursor: pointer;
}
.dsh-music-rest-dock-action:hover:not(:disabled) {
  text-decoration: underline;
}
.dsh-music-rest-dock-action:disabled {
  opacity: 0.5;
  cursor: default;
}
.dsh-music-rest-dock-action:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #4d6bfe);
  outline-offset: 1px;
}
.dsh-music-rest-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

.dsh-music-rest-card {
  position: absolute;
  top: var(--dsh-frame-overlay-top, 68px);
  right: 24px;
  z-index: 2;
  box-sizing: border-box;
  width: min(360px, calc(100vw - 32px));
  padding: 14px 18px 16px;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.25)));
  border-radius: var(--dsw-radius-lg, 16px);
  background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, #ffffff));
  color: var(--dsw-alias-label-primary, #1f2329);
  box-shadow: var(--dsw-shadow-lv3, 0 16px 40px rgba(0, 0, 0, 0.24));
  font-size: 14px;
  line-height: 1.55;
  text-align: left;
  animation: dsh-music-rest-in 200ms cubic-bezier(0.2, 0.8, 0.3, 1) both;
  pointer-events: auto;
}
.dsh-music-rest-bar {
  height: 4px;
  margin: 0 0 14px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.18));
}
.dsh-music-rest-bar-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--dsw-alias-brand-primary, #4d6bfe);
  transition: width 400ms ease;
}
.dsh-music-rest-card[data-resting="true"] .dsh-music-rest-bar-fill,
.dsh-music-rest-card[data-rest-done="true"] .dsh-music-rest-bar-fill {
  background: var(--dsw-alias-state-success-primary, #23a55a);
}
.dsh-music-rest-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.dsh-music-rest-badge {
  flex: none;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
  color: var(--dsw-alias-brand-primary, #4d6bfe);
  background: rgba(77, 107, 254, 0.12);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 13%, transparent);
}
.dsh-music-rest-card[data-resting="true"] .dsh-music-rest-badge,
.dsh-music-rest-card[data-rest-done="true"] .dsh-music-rest-badge {
  color: var(--dsw-alias-state-success-primary, #23a55a);
  background: rgba(35, 165, 90, 0.12);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #23a55a) 13%, transparent);
}
.dsh-music-rest-title {
  margin: 0;
  font-size: 15.5px;
  font-weight: 650;
  line-height: 1.4;
  letter-spacing: 0.005em;
  color: var(--dsw-alias-label-primary, #1f2329);
}
.dsh-music-rest-countdown {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 10px;
}
.dsh-music-rest-count-label {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.dsh-music-rest-count {
  font-size: 30px;
  font-weight: 650;
  line-height: 1.1;
  letter-spacing: -0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-primary, #1f2329);
}
.dsh-music-rest-body {
  margin: 0 0 14px;
  font-size: 13.5px;
  line-height: 1.65;
  color: var(--dsw-alias-label-secondary, #6b7280);
  text-wrap: pretty;
}
.dsh-music-rest-error {
  margin: -4px 0 12px;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.55;
  color: var(--dsw-alias-label-primary, #1f2329);
}
.dsh-music-rest-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}
.dsh-music-rest-ack {
  appearance: none;
  -webkit-appearance: none;
  height: 30px;
  margin: 0;
  padding: 0 16px;
  border: none;
  border-radius: 999px;
  background: var(--dsw-alias-button-primary-fill, #4d6bfe);
  color: var(--dsw-alias-label-primary-foreground, #ffffff);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 30px;
  cursor: pointer;
  transition: background 150ms ease, transform 100ms ease;
}
.dsh-music-rest-mute {
  appearance: none;
  -webkit-appearance: none;
  height: 30px;
  margin: 0;
  padding: 0 13px;
  border: 1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.25)));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #6b7280);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 28px;
  cursor: pointer;
  transition: background 150ms ease, transform 100ms ease;
}
.dsh-music-rest-mute:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-primary, #1f2329);
}
.dsh-music-rest-mute:active {
  transform: scale(0.97);
}
.dsh-music-rest-mute:disabled {
  opacity: 0.6;
  cursor: default;
  transform: none;
}
.dsh-music-rest-mute:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #4d6bfe);
  outline-offset: 2px;
}
.dsh-music-rest-ack:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, #3f5be0);
}
.dsh-music-rest-ack:active {
  transform: scale(0.97);
}
.dsh-music-rest-ack:disabled {
  opacity: 0.65;
  cursor: default;
  transform: none;
}
.dsh-music-rest-ack:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #4d6bfe);
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .dsh-music-rest-dock,
  .dsh-music-rest-card,
  .dsh-music-rest-dock[data-tone="due"] .dsh-music-rest-dock-dot {
    animation: none;
  }
  .dsh-music-rest-bar-fill,
  .dsh-music-rest-ack,
  .dsh-music-rest-mute {
    transition: none;
  }
}
`;

    // ───────────────────────────────────────────────── shared state store

    const store = (() => {
      let current = { loaded: false, data: null, error: null };
      let inflight = null;
      let requestSeq = 0;
      let appliedSeq = 0;
      let timer = null;
      let visibilityBound = false;
      const subscribers = new Set();

      function emit(next) {
        current = next;
        Array.from(subscribers).forEach((fn) => {
          try {
            fn();
          } catch (error) {
            // A broken subscriber must never stop the poller.
          }
        });
      }

      function refresh() {
        if (inflight) return inflight;
        const seq = ++requestSeq;
        const request = (async () => {
          try {
            const res = await fetch(STATE_URL + "?lang=" + (uiLanguage === "en" ? "en" : "zh"), {
              cache: "no-store",
              headers: { Accept: "application/json" },
            });
            if (!res.ok) throw new Error("HTTP " + res.status);
            const data = await res.json();
            if (!data || data.ok !== true) throw new Error((data && data.error) || "invalid state");
            if (seq < appliedSeq) return;
            appliedSeq = seq;
            emit({ loaded: true, data, error: null });
          } catch (error) {
            if (seq < appliedSeq) return;
            emit({ loaded: true, data: current.data, error: String((error && error.message) || error) });
          } finally {
            if (inflight === request) inflight = null;
          }
        })();
        inflight = request;
        return request;
      }

      function onVisibility() {
        if (!document.hidden) void refresh();
      }

      function startTimer() {
        if (timer !== null) return;
        void refresh();
        timer = setInterval(() => {
          if (!document.hidden) void refresh();
        }, POLL_MS);
        if (!visibilityBound) {
          document.addEventListener("visibilitychange", onVisibility);
          visibilityBound = true;
        }
      }

      function stopTimerIfIdle() {
        if (subscribers.size > 0 || timer === null) return;
        clearInterval(timer);
        timer = null;
        if (visibilityBound) {
          document.removeEventListener("visibilitychange", onVisibility);
          visibilityBound = false;
        }
      }

      function subscribe(fn) {
        subscribers.add(fn);
        startTimer();
        return () => {
          subscribers.delete(fn);
          stopTimerIfIdle();
        };
      }

      async function postAck(url) {
        try {
          const res = await fetch(url, { method: "POST", headers: { Accept: "application/json" } });
          if (!res.ok) throw new Error("HTTP " + res.status);
          const data = await res.json();
          if (!data || data.ok !== true) throw new Error((data && data.error) || "invalid state");
          // 确认成功：作废在途 GET，避免旧快照晚到把卡片 / 状态条闪回，并允许马上重新拉取。
          requestSeq += 1;
          appliedSeq = requestSeq;
          inflight = null;
          emit({ loaded: true, data, error: null });
          return true;
        } catch (error) {
          emit({ loaded: true, data: current.data, error: String((error && error.message) || error) });
          void refresh();
          return false;
        }
      }

      function acknowledge() {
        return postAck(ACK_URL);
      }

      function acknowledgeRestDone() {
        return postAck(ACK_REST_DONE_URL);
      }

      function setReminders(enabled) {
        return postAck(REMINDERS_URL + "?enabled=" + (enabled ? "true" : "false"));
      }

      return { get: () => current, subscribe, refresh, acknowledge, acknowledgeRestDone, setReminders };
    })();

    function useRest() {
      const [snap, setSnap] = React.useState(store.get);
      React.useEffect(() => {
        let alive = true;
        const onChange = () => {
          if (alive) setSnap(store.get());
        };
        const off = store.subscribe(onChange);
        onChange();
        return () => {
          alive = false;
          off();
        };
      }, []);
      return snap;
    }

    // ───────────────────────────────────────────────────── formatting aides

    function pad2(value) {
      return value < 10 ? "0" + value : String(value);
    }

    function formatClock(totalSeconds) {
      const seconds = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const rest = seconds % 60;
      return hours > 0 ? hours + ":" + pad2(minutes) + ":" + pad2(rest) : pad2(minutes) + ":" + pad2(rest);
    }

    function formatListened(seconds, t) {
      const total = Math.max(0, Number(seconds) || 0);
      if (total < 60) return t("duration.lessThanMinute");
      const totalMinutes = Math.floor(total / 60);
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      if (hours > 0) {
        return minutes > 0 ? t("duration.hoursMinutes", { h: hours, m: minutes }) : t("duration.hours", { n: hours });
      }
      return t("duration.minutes", { n: totalMinutes });
    }

    function formatSpan(seconds, t) {
      const total = Math.max(0, Math.round(Number(seconds) || 0));
      if (total < 60) return t("duration.seconds", { n: total });
      if (total < 3600) return t("duration.minutes", { n: Math.round(total / 60) });
      const hours = Math.floor(total / 3600);
      const minutes = Math.round((total % 3600) / 60);
      return minutes > 0 ? t("duration.hoursMinutes", { h: hours, m: minutes }) : t("duration.hours", { n: hours });
    }

    // ──────────────────────────────────────────────────────────── components

    function Headphones({ size }) {
      const dimension = size || 20;
      return h(
        "svg",
        {
          width: dimension,
          height: dimension,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.9,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
        },
        h("path", { d: "M4.5 14.2v-2.4a7.5 7.5 0 0 1 15 0v2.4" }),
        h("rect", { x: "3.1", y: "13.2", width: "4.4", height: "7", rx: "2.2", fill: "currentColor", stroke: "none" }),
        h("rect", { x: "16.5", y: "13.2", width: "4.4", height: "7", rx: "2.2", fill: "currentColor", stroke: "none" })
      );
    }

    function Check({ size }) {
      const dimension = size || 20;
      return h(
        "svg",
        {
          width: dimension,
          height: dimension,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 2.1,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
        },
        h("path", { d: "M5 12.6l4.4 4.4L19 7.4" })
      );
    }

    function phaseOf(data) {
      if (!data || data.ok !== true) return "boot";
      if (data.remindersEnabled === false) return "off";
      // 暂停满 1 分钟就开始休息倒计时（不一定到过 60 分钟的提醒），所以 resting 先判。
      if (data.resting === true) return "resting";
      if (data.breakDue === true) return "due";
      if (data.restDoneVisible === true) return "rest-done";
      if (data.detection && data.detection.ok === false) return "detect-error";
      if (
        data.detection &&
        data.detection.ok === true &&
        data.detection.mediaPlaying === true &&
        data.detection.headphones === false
      ) {
        return "external";
      }
      if (data.playing === true) return "listening";
      if (Number(data.listenedSeconds) > 0) return "paused";
      return "idle";
    }

    function compactMinutes(seconds) {
      return String(Math.max(0, Math.floor((Number(seconds) || 0) / 60)));
    }

    function targetMinutes(seconds) {
      return String(Math.max(1, Math.round((Number(seconds) || 0) / 60)));
    }

    function DockChip({ t }) {
      const snap = useRest();
      const data = snap.data;
      const offline = !!snap.error;
      const phase = offline ? "offline" : phaseOf(data);
      // due 要带上本次提醒的时间戳：清零后 reminderCount 会重新从 1 开始，
      // 不能只靠计数判断“是不是新的一次提醒”；语言切换也要重新播报。
      const phaseKey =
        phase +
        "|" +
        uiLanguage +
        (phase === "due" ? "|" + String((data && data.lastReminderAt) || "") : "");
      const [announcement, setAnnouncement] = React.useState("");
      const lastPhase = React.useRef(null);
      const toggleBusyRef = React.useRef(false);
      const [toggling, setToggling] = React.useState(false);

      const toggleReminders = async (enabled) => {
        if (toggleBusyRef.current) return;
        toggleBusyRef.current = true;
        setToggling(true);
        try {
          await store.setReminders(enabled);
        } finally {
          toggleBusyRef.current = false;
          setToggling(false);
        }
      };

      // 无障碍播报只在「阶段」变化时更新（开听/暂停/到点/休息开始/检测失败），
      // 不会跟着每 2 秒一次的倒计时刷屏。
      React.useEffect(() => {
        if (lastPhase.current === phaseKey) return;
        const previousKey = lastPhase.current;
        lastPhase.current = phaseKey;
        if (phase === "listening") {
          setAnnouncement(
            t("a11y.listening", {
              listened: compactMinutes(data.listenedSeconds),
              total: targetMinutes(data.listenSeconds),
            })
          );
        } else if (phase === "paused") {
          setAnnouncement(t("a11y.paused", { listened: compactMinutes(data.listenedSeconds) }));
        } else if (phase === "resting") {
          const remaining = Number(data.restRemainingSeconds) > 0 ? data.restRemainingSeconds : data.restSeconds;
          setAnnouncement(t("a11y.resting", { rest: formatSpan(remaining, t) }));
        } else if (phase === "due") {
          setAnnouncement(
            t("a11y.due", {
              listened: compactMinutes(data.listenedSeconds),
              rest: formatSpan(data.restSeconds, t),
            })
          );
        } else if (phase === "rest-done") {
          setAnnouncement(t("a11y.restDone", { rest: formatSpan(data.restSeconds, t) }));
        } else if (phase === "detect-error") {
          setAnnouncement(t("a11y.error"));
        } else if (phase === "offline") {
          setAnnouncement(t("a11y.offline"));
        } else if (phase === "external") {
          setAnnouncement(t("a11y.external"));
        } else if (phase === "off") {
          setAnnouncement(t("a11y.remindersOff"));
        } else if (phase === "idle") {
          // 从“已关闭”回到空闲（用户点了开启提醒）时播报一次“已开启”。
          setAnnouncement(String(previousKey || "").indexOf("off|") === 0 ? t("a11y.remindersOn") : "");
        } else {
          setAnnouncement("");
        }
      }, [phaseKey]);

      const live = h(
        "span",
        { className: "dsh-music-rest-sr", role: "status", "aria-live": "polite", "aria-atomic": "true" },
        announcement
      );

      if (offline || !data || data.ok !== true) {
        if (!offline) return live;
        return h(
          React.Fragment,
          null,
          live,
          h(
            "div",
            { className: "dsh-music-rest-dock", "data-tone": "error", title: String(snap.error || "") },
            h("span", { className: "dsh-music-rest-dock-dot", "aria-hidden": "true" }),
            h("span", { className: "dsh-music-rest-dock-text" }, t("dock.offline"))
          )
        );
      }

      if (data.remindersEnabled === false) {
        return h(
          React.Fragment,
          null,
          live,
          h(
            "div",
            { className: "dsh-music-rest-dock", "data-tone": "off" },
            h("span", { className: "dsh-music-rest-dock-dot", "aria-hidden": "true" }),
            h("span", { className: "dsh-music-rest-dock-text" }, t("dock.remindersOff")),
            h(
              "button",
              {
                type: "button",
                className: "dsh-music-rest-dock-action",
                onClick: () => {
                  void toggleReminders(true);
                },
                disabled: toggling,
                title: t("dock.enableHint"),
              },
              t("dock.enable")
            )
          )
        );
      }

      const resting = data.resting === true;
      const breakDue = data.breakDue === true;
      const detectionError = !!(data.detection && data.detection.ok === false);
      let tone = "listening";
      let text = "";
      let title;
      if (resting) {
        tone = "rest";
        text = t("dock.resting", { remaining: formatClock(data.restRemainingSeconds) });
      } else if (breakDue) {
        tone = "due";
        text = t("dock.due", { listened: compactMinutes(data.listenedSeconds) });
      } else if (data.restDoneVisible === true) {
        tone = "done";
        text = t("dock.restDone");
      } else if (detectionError) {
        tone = "error";
        text = t("dock.error");
        if (data.detection.error) title = String(data.detection.error);
      } else if (
        data.detection &&
        data.detection.ok === true &&
        data.detection.mediaPlaying === true &&
        data.detection.headphones === false
      ) {
        tone = "paused";
        text = t("dock.external");
        title = t("dock.externalHint");
      } else if (data.playing === true) {
        text = t("dock.listening", {
          listened: compactMinutes(data.listenedSeconds),
          total: targetMinutes(data.listenSeconds),
        });
      } else if (Number(data.listenedSeconds) > 0) {
        tone = "paused";
        text = t("dock.paused", { listened: compactMinutes(data.listenedSeconds) });
      } else {
        return live;
      }

      return h(
        React.Fragment,
        null,
        live,
        h(
          "div",
          { className: "dsh-music-rest-dock", "data-tone": tone, title },
          h("span", { className: "dsh-music-rest-dock-dot", "aria-hidden": "true" }),
          h("span", { className: "dsh-music-rest-dock-text" }, text),
          h(
            "button",
            {
              type: "button",
              className: "dsh-music-rest-dock-action",
              onClick: () => {
                void toggleReminders(false);
              },
              disabled: toggling,
              title: t("dock.muteHint"),
            },
            t("dock.mute")
          )
        )
      );
    }

    function RestCard({ t }) {
      const snap = useRest();
      const data = snap.data;
      const restDone = !!(data && data.ok === true && data.restDoneVisible === true && data.overlayVisible !== true);
      const visible = !!(data && data.ok === true && (data.overlayVisible === true || data.restDoneVisible === true));
      const noticeKey = restDone
        ? "rest-done:" + String(data.restDoneAt)
        : "remind:" + String((data && data.reminderCount) || 0);
      const dialogRef = React.useRef(null);
      const ackButtonRef = React.useRef(null);
      const previousFocusRef = React.useRef(null);
      const busyRef = React.useRef(false);
      const ackHandlerRef = React.useRef(null);
      const [pendingAction, setPendingAction] = React.useState(null);
      const [failedAction, setFailedAction] = React.useState(null);
      const pending = pendingAction !== null;

      const runAction = async (kind, run) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setPendingAction(kind);
        setFailedAction(null);
        let ok = false;
        try {
          ok = await run();
        } catch (error) {
          ok = false;
        }
        busyRef.current = false;
        setPendingAction(null);
        if (!ok) setFailedAction(kind);
      };
      const acknowledgeNow = () => {
        return runAction("ack", () => (restDone ? store.acknowledgeRestDone() : store.acknowledge()));
      };
      const muteNow = () => {
        return runAction("mute", () => store.setReminders(false));
      };
      ackHandlerRef.current = acknowledgeNow;

      React.useEffect(() => {
        if (!visible) return undefined;
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const timer = window.setTimeout(() => {
          if (ackButtonRef.current) ackButtonRef.current.focus();
        }, 0);
        const onKeyDown = (event) => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          const active = document.activeElement;
          const inside = !!(dialogRef.current && active && dialogRef.current.contains(active));
          // 只在自己的提醒卡持有焦点（或焦点落在页面空白处）时响应 Esc，
          // 不打扰用户正在操作的其他弹窗。
          if (active === null || active === document.body || inside) {
            event.preventDefault();
            if (typeof ackHandlerRef.current === "function") void ackHandlerRef.current();
          }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => {
          window.clearTimeout(timer);
          document.removeEventListener("keydown", onKeyDown);
          const previous = previousFocusRef.current;
          previousFocusRef.current = null;
          const active = document.activeElement;
          const inside = !!(dialogRef.current && active && dialogRef.current.contains(active));
          if (
            previous &&
            previous !== document.body &&
            previous.isConnected &&
            typeof previous.focus === "function" &&
            (active === null || active === document.body || inside)
          ) {
            try {
              previous.focus();
            } catch (error) {
              /* 原焦点元素已不可聚焦时忽略 */
            }
          }
        };
      }, [visible]);

      // 换了一条新提醒（继续听歌 10 分钟 / 休息完成）时，清掉上一轮的失败文案，不重新抢焦点。
      React.useEffect(() => {
        setFailedAction(null);
      }, [noticeKey]);

      if (!visible) return null;

      const resting = data.resting === true;
      const repeat = !resting && Number(data.reminderCount) > 1;
      const listened = formatListened(data.listenedSeconds, t);
      const rest = formatSpan(data.restSeconds, t);
      const percent = resting
        ? Math.max(0, Math.min(100, Math.round((Number(data.restRemainingSeconds) / Math.max(1, Number(data.restSeconds))) * 100)))
        : 100;
      const titleId = "dsh-music-rest-title";
      const bodyId = "dsh-music-rest-body";

      let title;
      let body;
      if (restDone) {
        title = t("overlay.restDoneTitle");
        body = t("overlay.restDoneBody", { rest });
      } else if (resting) {
        title = t("overlay.restingTitle");
        body = t("overlay.restingBody", { rest });
      } else if (repeat) {
        title = t("overlay.titleRepeat");
        body = t("overlay.bodyRepeat", { listened, rest });
      } else {
        title = t("overlay.title");
        body = t("overlay.body", { listened, rest });
      }

      return h(
        "section",
        {
          ref: dialogRef,
          className: "dsh-music-rest-card",
          role: "dialog",
          "aria-labelledby": titleId,
          "aria-describedby": bodyId,
          "aria-busy": pending ? "true" : undefined,
          "data-resting": resting ? "true" : undefined,
          "data-rest-done": restDone ? "true" : undefined,
          "data-dsh-music-rest": "",
        },
        h(
          "div",
          { className: "dsh-music-rest-bar", "aria-hidden": "true" },
          h("div", { className: "dsh-music-rest-bar-fill", style: { width: Math.max(3, percent) + "%" } })
        ),
        h(
          "div",
          { className: "dsh-music-rest-head" },
          h("span", { className: "dsh-music-rest-badge", "aria-hidden": "true" }, h(restDone ? Check : Headphones, { size: 20 })),
          h("h2", { id: titleId, className: "dsh-music-rest-title" }, title)
        ),
        resting
          ? h(
              "div",
              { className: "dsh-music-rest-countdown" },
              h("span", { className: "dsh-music-rest-count-label" }, t("overlay.restingLabel")),
              h("span", { className: "dsh-music-rest-count" }, formatClock(data.restRemainingSeconds))
            )
          : null,
        h("p", { id: bodyId, className: "dsh-music-rest-body" }, body),
        failedAction
          ? h(
              "p",
              { className: "dsh-music-rest-error", role: "alert" },
              t(failedAction === "mute" ? "overlay.muteFailed" : "overlay.ackFailed")
            )
          : snap.error
            ? h("p", { className: "dsh-music-rest-error" }, t("overlay.offline"))
            : null,
        h(
          "div",
          { className: "dsh-music-rest-foot" },
          h(
            "button",
            {
              type: "button",
              className: "dsh-music-rest-mute",
              onClick: () => {
                void muteNow();
              },
              disabled: pending,
              "aria-busy": pendingAction === "mute" ? "true" : undefined,
            },
            pendingAction === "mute" ? t("overlay.muting") : t("overlay.mute")
          ),
          h(
            "button",
            {
              ref: ackButtonRef,
              type: "button",
              className: "dsh-music-rest-ack",
              onClick: () => {
                void acknowledgeNow();
              },
              disabled: pending,
              "aria-busy": pendingAction === "ack" ? "true" : undefined,
            },
            pendingAction === "ack" ? t("overlay.acking") : t("overlay.ack")
          )
        )
      );
    }

    // ─────────────────────────────────────────────────────────────── lifecycle

    function apply(ctx) {
      ctx.effect(() => {
        const style = document.createElement("style");
        style.setAttribute("data-dsh-music-rest", "");
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => {
          style.remove();
        };
      }, "dsh-music-rest: styles");

      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-music-rest: dictionaries");

      // 把当前界面语言随状态轮询带给 Host，系统通知文案跟着界面语言（zh / en）。
      ctx.effect(() => {
        const sync = () => {
          const snapshot = ctx.locale.getLocale();
          const active = String((snapshot && snapshot.active) || "").toLowerCase();
          // 与 t 的回退规则保持一致：中文用中文通知，其他语言（含回退英文的小语种）用英文通知。
          uiLanguage = active === "zh" || active.indexOf("zh-") === 0 ? "zh" : "en";
          void store.refresh();
        };
        sync();
        return ctx.locale.subscribe(sync);
      }, "dsh-music-rest: notification language");

      ctx.slots.inject("conversation.composer.dock", () =>
        ctx.slots.register(
          { name: "conversation.composer.dock", id: "dsh-music-rest-dock", order: 5, locale: NS },
          DockChip
        )
      );

      ctx.slots.inject("shell.overlay", () =>
        ctx.slots.register(
          { name: "shell.overlay", id: "dsh-music-rest-overlay", order: 45, locale: NS },
          RestCard
        )
      );
    }

    exports.apply = apply;
    exports.inject = ["slots", "locale"];
    return module.exports;
  },
});
