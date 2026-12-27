# dsh-music-rest 状态

更新时间：2026-12-27 19:04（Asia/Shanghai）

## 已完成

- 仓库：https://github.com/Whisper634/dsh-music-rest（public，main @ b03870a）
- 最新发布：**v1.0.1**（适配 DSH 0.4.0-rc.1）— https://github.com/Whisper634/dsh-music-rest/releases/tag/v1.0.1
  - 资产 `dsh-music-rest-1.0.1.tgz`（30166 B，sha256 `5fc0dbd325e79147399695708fbe77aa9d164bded5fc213037f9f197d0541d9e`）+ `SHA256SUMS`
  - 变更：version 1.0.1、`engines.dsh: ^0.4.0-rc.1`；README 安装链接与 awesome 条目 tarball 同步到 v1.0.1
- v1.0.0 仍在（DSH 0.3.0-rc.5 上验证过完整提醒流程）；34/34 单测通过。
- **DSH 0.4.0-rc.1 升级后实测（12-27 19:00）**：
  - 升级前 `dsh-music-rest 1.0.0` 因 engines 过期被启动检查跳过（不是启用状态丢失）。
  - 改 package.json 后，用 `plugin_manager set_bundle dsh-music-rest enabled=true` 触达并激活（`set_plugin` 对该跳过行报 unknown-plugin）。
  - state 接口 200：listening true、已听 3324s、耳机检测 MOONDROP EDGE（bluetooth-headset）。
  - 客户端槽位 active：`conversation.composer.dock` 的 `dsh-music-rest-dock`(order 5)、`shell.overlay` 的 `dsh-music-rest-overlay`(order 45)。
  - 19:03:47 到点实测通过：listenedSeconds 3604 时 `breakDue:true`、`overlayVisible:true`、reminderCount 1；系统通知 `ok:true, via:"osascript", kind:"remind"`（标题「听歌休息提醒」）。
  - 0.4.0-rc.1 上未重新跑“休息完成”的那一段；该流程在 0.3.0-rc.5 实测通过，状态机单测本轮全通过。
- **同次升级顺带修复的插件**：
  - `@deepseek-ai/dsh-subagent-claude-code`：0.3.0-rc.5 → 0.4.0-rc.1（remove_bundle 后 install_bundle），bundle 无 error，2 个 row active。
  - `@deepseek-ai/dsh-subagent-codex`：0.3.0-rc.5 → 0.4.0-rc.1，bundle 无 error，2 个 row active。
  - 操作前备份：`/Users/lsh/.dsh/backups/upgrade-repair-20261227-185922/`；安装日志在 profile `.plugin-manager/logs`。
  - 仍未解决：`@ggboy123/dsh-paper-reader` 1.20.2（registry latest 仍不支持 0.4.x）、`dsh-mnemon` 1.0.6（latest 1.0.7 仅支持到 0.4.0-alpha.1）；`dsh-computer-use-ng` 0.4.1 本身不支持 0.3+ 且此前已被用户禁用（现用官方内置 cua）。
  - 全量回读：profile 共 30 个 bundle，27 个无 error；`list_plugins` 的 292 行中所有 `enabled: true` 的行 `fiberPhase` 均为 active。
- 本机运行中的插件为 link 到本目录的 1.0.1。

## 未完成 / 下一步

- **自动化跟进已设置**：DSH 定时任务 `schedule-46af3c70-71ff-47d7-95fb-945c897ab31f`
  （标题「dsh-music-rest 插件市场收录跟进」）。首次 2026-12-27 22:20 CST，
  之后每天 22:20，共 14 次；仓库满 1 天后向 awesome-dsh-plugin 提交收录 PR。
  投稿条目：`docs/awesome-dsh-plugin-entry.yml`（category: notify，tarball 已指向 v1.0.1）。
- **npm**：不适用——用户没有 npm 账号，使用 GitHub Release 预构建包安装。
- **awesome-dsh-plugin 收录**：尚未提交；规则要求仓库创建满 1 天（2026-12-27 22:10 CST 后）。
- 真机 UI 截图尚未补充（CUA 之前未获授权超时）。

## 关键文件

- 代码：`index.js`、`client.js`、`lib/{config,state,detector,audio,notify,messages}.js`
- 测试：`test/{state,audio,notify,index.http}.test.mjs`（34 个）
- 文档：`README.md`、`CHANGELOG.md`、`LICENSE`（MIT）、`docs/awesome-dsh-plugin-entry.yml`
- 本地构建产物：`dist/dsh-music-rest-1.0.1.tgz`、`dist/SHA256SUMS`

## 常用命令

```bash
cd /Users/lsh/Documents/deepseek-harness/plugins/dsh-music-rest
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test test/*.test.mjs
```
