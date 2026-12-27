# dsh-music-rest 状态

更新：2026-12-27 22:31 CST

## 最新（v1.0.3）

- 仓库 https://github.com/Whisper634/dsh-music-rest（public，main @ 14c80d1，tag v1.0.3）
- Release：https://github.com/Whisper634/dsh-music-rest/releases/tag/v1.0.3（id 499640273）
  - 资产 `dsh-music-rest-1.0.3.tgz`（34757 B，sha256 `f0b85c62…9a0e3e67a`）+ `SHA256SUMS`；本地 `dist/`
  - 临时 profile `tarballtest103` 从 Release URL 安装 exit 0（6.4s，pnpm 11.28.5）
  - GitHub Actions 单测 run 52122878743 success；38/38 本地单测通过
- 新增「关闭提醒」开关：dock 与提醒卡片均可关/开，持久保存；关闭后清零停机，开启从 0 计时。
- **用户当前提醒已关闭**：`remindersEnabled:false`，已落盘（remindersChangedAt 1798381704456）；未重新开启。
- 本机 desktop profile link 本目录，重载后运行 1.0.3，两个 slot（dock/overlay）active；未实拍 UI。

## 已合并的旧规则（v1.0.2）

- 暂停/停播满 1 分钟开始休息倒计时；满 10 分钟清零并「休息完成」；暂停 5 分钟内回来继续累计；外放不算休息。
- 配置：listenMinutes=60、restMinutes=10、pollSeconds=10、restStartMinutes=1、resumeWindowMinutes=5、sound=Glass、notifyLanguage=auto；`engines.dsh=^0.4.0-rc.1`。

## 插件市场 PR

- PR #27228（open）https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/27228
  - 分支 Whisper634:add-dsh-music-rest；条目已更新为 v1.0.3（commit e9740ca）
  - 22:30 UTC+8 复核：e9740ca 的 PR check 正在运行（in_progress，run 52123094107），mergeable_state 暂为 unstable；更新前 3d909be 为 clean
- 定时任务 `schedule-46af3c70-71ff-47d7-95fb-945c897ab31f` 继续跟踪 PR（每日 22:20）。
- npm 不适用：用户无 npm 账号，只用 GitHub Release 预构建包。
- 0.4.0-rc.1 升级后其它已处理：subagent-claude-code/codex 已装 0.4.0-rc.1 后按用户要求卸载；仍不兼容 dsh-paper-reader 1.20.2、dsh-mnemon 1.0.6、dsh-computer-use-ng 0.4.1（禁用）。
