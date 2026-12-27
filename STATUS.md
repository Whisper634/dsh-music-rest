# dsh-music-rest 状态

更新：2026-12-27 20:49 CST

## 最新（v1.0.2）

- 仓库 https://github.com/Whisper634/dsh-music-rest（public，main @ dea4048）
- 最新 Release：https://github.com/Whisper634/dsh-music-rest/releases/tag/v1.0.2
  - 资产 `dsh-music-rest-1.0.2.tgz`（32529 B，sha256 `a3802a57…af9a60`）+ `SHA256SUMS`；本地 `dist/` 有同名文件
  - 临时 profile `tarballtest` 从 Release URL 安装 exit 0（4.5s，pnpm 11.28.5）
  - GitHub Actions 单测 run 52110796964 success
- 35/35 单测通过。本机 desktop profile link 本目录；重载后运行 1.0.2，state 已返回新配置。
- 真机验证：构造 paused 70s、listened 1800 的状态后重载，state 为 `resting:true, restRemainingSeconds:525`（75s 时），无 overlay/提醒；测完已还原原始 state（listened 0、非休息）。未实拍 UI。

## v1.0.2 规则

- 暂停/停播满 1 分钟显示休息倒计时（从暂停那刻算，所以显示 9:00）；满 10 分钟清零并「休息完成」，不要求先到 60 分钟；外放不算休息。
- 暂停 5 分钟内回来继续累计（空档不计入）；超 5 分钟才回来 → 清零重计，不算完成休息。
- 新增配置 `restStartMinutes=1`、`resumeWindowMinutes=5`；`engines.dsh=^0.4.0-rc.1`。

## DSH 0.4.0-rc.1 升级处理

- 1.0.0 曾因 engines 被跳过；改 `^0.4.0-rc.1` 后用 `plugin_manager set_bundle dsh-music-rest enabled=true` 恢复（set_plugin 报 unknown-plugin）。
- 已修 subagent-claude-code/codex（0.4.0-rc.1），后按用户要求卸载两者；dsh-music-rest 正常。
- 仍不兼容：dsh-paper-reader 1.20.2、dsh-mnemon 1.0.6、dsh-computer-use-ng 0.4.1（被禁用）。

## 待办

- 定时任务 `schedule-46af3c70-71ff-47d7-95fb-945c897ab31f` 后续运行：查看下方 PR 的审核 / 合并状态，有变化再更新本文件。
- npm 不适用：用户无 npm 账号，只用 GitHub Release 预构建包。
- UI 截图未补（CUA 授权超时）。

## 插件市场收录

- PR：https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27228 （2026-12-27 22:21 CST 提交）
- 状态：open、mergeable clean、无 review / label；CI `check` 于 2026-12-27 22:24 CST **success**（仅 Node 20 deprecation warning）。等待维护者审核。
- 条目：`data/plugins/Whisper634__dsh-music-rest.yml`（内容与 `docs/awesome-dsh-plugin-entry.yml` 一致，指向 v1.0.2 tarball）。
