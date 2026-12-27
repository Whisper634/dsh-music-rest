# dsh-music-rest · 听歌休息提醒

[![tests](https://github.com/Whisper634/dsh-music-rest/actions/workflows/test.yml/badge.svg)](https://github.com/Whisper634/dsh-music-rest/actions/workflows/test.yml)
[![license](https://img.shields.io/github/license/Whisper634/dsh-music-rest)](LICENSE)

一个给 **DeepSeek Harness（DSH）** 的 macOS 插件：**只在戴着耳机听网易云音乐时计时**。
连续听满 60 分钟，用 macOS 系统通知和 DSH 里的浮层提醒你休息 10 分钟；
暂停满 1 分钟就显示休息倒计时（倒计时从暂停那一刻算起，所以这时还剩 9 分钟），
真的停下来休满 10 分钟，再提醒一次「休息完成」。

> 不是“打开网易云就开始倒计时”：外放不算，拔掉耳机的那一刻暂停计时，也不会把外放当成休息。

## 特性

- **只在“耳机 + 播放”时计时**：每 10 秒检查网易云音乐是否有播放断言，再读取系统默认音频输出。
  3.5mm 耳机孔、蓝牙耳机 / 头戴耳机、USB 耳机才计入；内置扬声器、显示器、蓝牙音箱等外放一律不计时，也不会触发提醒。
  状态条会显示「外放中 · 不计时」或「已暂停 · 已听 N 分钟」。
- **60 分钟到点提醒**：系统通知（默认带 Glass 提示音）+ DSH 右上角卡片 + 输入框下方状态条；
  中文 / 英文界面跟随 DSH，通知文案也跟随界面语言。
- **休息与再提醒**：点「知道了」只收起当前这条卡片。如果继续听，每多听 10 分钟再次提醒。
  暂停 / 停止播放满 1 分钟就显示休息倒计时（从暂停那一刻算起），满 10 分钟自动清零并提醒
  「休息完成」——不管之前有没有到 60 分钟；只拔耳机改外放不算休息，不会显示倒计时。
- **暂停不丢进度**：暂停不足 5 分钟，回来接着算（停的那几分钟不计入已听时间）；
  超过 5 分钟才回来，从 0 开始重新计时，也不算完成休息。
- **一键关闭提醒**：听歌状态条和提醒卡片上都有「关闭提醒」。关闭后立即清空本次进度、
  收起所有卡片、不再计时或发通知；状态条会显示「提醒已关闭 · 开启提醒」，随时可以点一下恢复
  （从当下重新开始）。关闭状态在 DSH 重启 / 升级后仍保持；再次开启不会用关闭前的播放时长补进度。
- **可靠的小细节**：
  - 首次启动或恢复时，如果已经在戴耳机听歌，用系统播放断言的持续时间补齐已听时间；
  - DSH 关闭期间休满 10 分钟，重新打开会补发「休息完成」；
  - pmset 或音频输出读取失败时冻结计时并显示「听歌状态检测失败」，不会假装还在听或没在听；
  - 卡片出现时焦点移到「知道了」，按 Esc 也能确认，关闭后焦点回到原处；
    读屏只在阶段变化时播报，不跟着倒计时刷屏；
  - 卡片按钮有请求中 / 失败提示，提醒服务断开时会显示离线提示。

## 安装

要求：macOS、DeepSeek Harness **0.4.0-rc.1 或更高**（0.4.x）、网易云音乐桌面版、系统自带 `pmset` 与 `system_profiler`。

目前可以用 DSH 命令行安装 GitHub Release 的预构建包（源码与更新见
[Whisper634/dsh-music-rest](https://github.com/Whisper634/dsh-music-rest)）：

```bash
dsh plugin --profile desktop add https://github.com/Whisper634/dsh-music-rest/releases/download/v1.0.3/dsh-music-rest-1.0.3.tgz
```

`desktop` 是桌面版的 profile 名；其他版本 / Web 请换成你的 profile 名。
安装后插件会出现在 DSH 的插件列表里，**无需重启**；用网易云播放音乐后，输入框下方会出现听歌状态条。

## 配置

在 profile 的 bundle patch / 该插件行的 `config` 中覆盖；所有键都可省略。改完重新加载插件（DSH 的插件页停用再启用）生效。

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `listenMinutes` | `60` | 连续听多久提醒（分钟，正数） |
| `restMinutes` | `10` | 休息 / 清零阈值（分钟）；也是提醒后继续听的再提醒间隔。低于 `2 × pollSeconds` 时会自动抬高到该下限 |
| `restStartMinutes` | `1` | 暂停多少分钟后开始显示休息倒计时；倒计时从暂停那一刻算起。不能大于 `restMinutes` |
| `resumeWindowMinutes` | `5` | 暂停多久以内回来还能接着累计已听时间；超过才从 0 开始。范围 `restStartMinutes`–`restMinutes` |
| `pollSeconds` | `10` | 轮询间隔（秒，1–120） |
| `sound` | `Glass` | macOS 系统提示音名称；`false`、`null` 或空串为静音 |
| `notifyLanguage` | `auto` | 系统通知语言：`auto` 跟随 DSH 当前界面语言，或 `zh` / `en` |

示例（`cordis.patch.yml` 中的插件行）：

```yaml
- insert:
    - id: dsh-music-rest
      name: dsh-music-rest
      config:
        listenMinutes: 60
        restMinutes: 10
        restStartMinutes: 1
        resumeWindowMinutes: 5
        pollSeconds: 10
        sound: Glass
        notifyLanguage: auto
```

## 判断耳机的方式

- **网易云是否在放**：`/usr/bin/pmset -g assertions` 中是否有网易云音乐的
  `PreventUserIdleSystemSleep named: "NetEase CloudMusic is playing music"` 断言；
  断言在播放时出现、暂停 / 停止时消失。只读断言，不读曲目信息。
- **默认输出是不是耳机**：`/usr/sbin/system_profiler SPAudioDataType -json` →
  当前带有 `coreaudio_default_audio_output_device: spaudio_yes` 的设备。
  - 内置设备：看当前数据源 `coreaudio_output_source` 是否变成「耳机 / 外接耳机 / Headphones」（3.5mm 耳机孔）；
  - 蓝牙 / USB / 其他设备：看设备名是否含耳机类关键词；蓝牙设备名看不出来时，用 `SPBluetoothDataType -json`
    的已连接设备 `minorType`（Headphones / Headset）判断；
  - 名字含 Speaker / Display / 音箱 / 扬声器等时按外放处理；两者都像时宁可当外放（不误提醒）。

性能上，只有在网易云真的在播放时才调用 `system_profiler`；闲置或仅戴耳机时不启动它。

## 隐私与接口

- 纯本地运行：**不联网、不采集声音、不读取曲目 / 歌单**，不需要任何账号或 API Key。
- 只调用系统自带工具：`/usr/bin/pmset`、`/usr/sbin/system_profiler`、`/usr/bin/osascript`。
- 状态保存在 `~/.dsh/dsh-music-rest.json`（只含进度、提醒时间与少量本机设备名，权限 600）。
- 本地 HTTP 路由只允许回环地址和本机 Origin 的请求：
  - `GET /dsh-music-rest/state.json` — 状态快照（支持 `?lang=zh|en` 与 `HEAD`）
  - `POST /dsh-music-rest/ack` — 确认当前听歌提醒（只收起浮层）
  - `POST /dsh-music-rest/ack-rest-done` — 关闭「休息完成」提醒
  - `POST /dsh-music-rest/reminders?enabled=true|false` — 打开 / 关闭提醒（关闭会清空进度并收起所有提醒）；
    非法的 `enabled` 返回 400，只接受 POST

## 故障排查

- **没有提醒 / 状态条不出现**：先在状态条看网易云是否真的在放、是否显示「外放中」；确认系统「声音 → 输出」里选的是耳机而不是显示器 / 扬声器。
- **显示「听歌状态检测失败」**：手动运行 `pmset -g assertions | grep -i netease` 与
  `system_profiler SPAudioDataType -json | head` 看系统是否报错；插件会冻结计时，下一轮成功采集后自动恢复。
- **系统通知没弹出**：检查 macOS 通知中心里 DSH / 脚本编辑器的通知权限、勿扰模式；默认带 Glass 提示音，可把 `sound` 设为 `false` 静音。
- **通知来源显示「脚本编辑器」**：插件通过 `osascript` 发系统通知，macOS 会把这类通知记在脚本编辑器名下，属正常现象。
  发送失败时可在本地状态快照的 `notification` 字段看到错误（`ok: false` + `error`）。
- **想调短时间测试**：把 `listenMinutes` / `restMinutes` 改成 `0.1` / `0.1`，`pollSeconds` 改成 `1`，
  重新加载插件即可看到到点、休息完成与状态恢复流程；测完记得改回 `60` / `10` / `10`。
  注意 `restMinutes` 低于 `2 × pollSeconds` 秒对应的分钟数时会被自动抬高。
- **想暂时不看提醒**：直接点状态条或提醒卡片上的「关闭提醒」。关闭后状态条会留在输入框下方，
  写着「提醒已关闭 · 开启提醒」；需要时点「开启提醒」即可重新开始计时。

## 限制

- 仅 macOS，仅针对网易云音乐桌面版；其他播放器、网页版、手机播放不会触发。
- 耳机判断看的是「当前默认音频输出」：设备名字和系统类型都认不出来时会保守地当作外放；
  多输出设备 / 聚合设备也可能被当成外放（不误提醒，但可能不计时）。
- 插件依赖 DSH 运行；DSH 退出期间不会弹出通知（重新打开后可按上文补发「休息完成」）。
- 系统通知受 macOS 通知权限、勿扰 / 专注模式影响。
- 如果你的 macOS 版本里 `system_profiler` 的输出字段与本机不同，解析会走「检测失败」而不是乱猜。

## 开发

需要 Node.js 22+。插件没有第三方运行时依赖，全部使用 Node 内置模块：

```bash
npm test
```

在只有 DSH 的机器上（没有单独装 Node）：

```bash
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test test/*.test.mjs
```

目录：

- `index.js` — 宿主插件：轮询、状态机推进、本地 HTTP 路由与持久化启动 / 清理
- `client.js` — DSH Web 客户端：状态条（`conversation.composer.dock`）与右上角卡片（`shell.overlay`）
- `lib/detector.js` — 解析 `pmset` 播放断言；`lib/audio.js` — 识别默认音频输出是否耳机
- `lib/state.js` — 纯函数状态机（计时 / 休息 / 提醒 / 恢复）；`lib/config.js` — 配置归一化
- `lib/messages.js` / `lib/notify.js` — 中英文通知文案、`osascript` 系统通知
- `test/` — 38 个单元测试：状态机、耳机识别、回环 / Origin 校验、HTTP 路由与持久化、通知调用与参数转义

## English summary

**dsh-music-rest** is a macOS plugin for DeepSeek Harness (DSH) 0.4.0-rc.1+.
It counts only headphone listening on NetEase Cloud Music (checked every 10 s via the
`pmset` playback assertion plus the default CoreAudio output). After 60 minutes it shows a
system notification, a card in DSH, and a status chip under the composer, asking you to take a
10-minute break. Once playback has been paused for 1 minute the rest countdown starts
(measured from the moment playback stopped); resuming within 5 minutes keeps the progress,
staying paused for 10 minutes resets it and shows a "break complete" reminder.
Turn reminders off from the status chip or the reminder card (this clears the current session and
silences timers/notifications); turn them back on from the chip to start fresh.
It never records audio, reads track listings, or sends data anywhere; state stays in
`~/.dsh/dsh-music-rest.json`.

Install the prebuilt GitHub Release package (no build step, no restart needed):

```bash
dsh plugin --profile desktop add https://github.com/Whisper634/dsh-music-rest/releases/download/v1.0.3/dsh-music-rest-1.0.3.tgz
```

## License

[MIT](LICENSE) © 2026 Whisper634
