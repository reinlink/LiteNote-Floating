<!-- markdownlint-disable -->

[简体中文](README.md) · [English](README_EN.md)

<div align="center">

<img src="./src-tauri/icons/icon.png" width="120" alt="LiteNote-Floating 图标">

# LiteNote-Floating

桌面悬浮球待办小部件：一颗贴边的悬浮球，一键展开完整待办面板<br>
基于 [LiteNote（轻签）](https://github.com/SeaZhusp/LiteNote) 定制，Tauri 2 + React

[反馈问题](https://github.com/reinlink/LiteNote-Floating/issues)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-blue?logo=react)
![Tauri v2](https://img.shields.io/badge/Tauri-v2-%2324C8D8?logo=tauri)
![Rust Edition 2021](https://img.shields.io/badge/Rust-2021-%23000000?logo=rust)

<p align="center">
  <img src="./docs/images/preview/light-ball.png" alt="悬浮球（浅色）">
  <img src="./docs/images/preview/light-main.png" alt="主面板（浅色）"><br>
  <img src="./docs/images/preview/dark-ball.png" alt="悬浮球（深色）">
  <img src="./docs/images/preview/dark-main.png" alt="主面板（深色）">
</p>
</div>

---

## 这是什么

LiteNote-Floating 是把 LiteNote 改造成「桌面悬浮球待办」的改版：原来的专注模式被一颗**桌面悬浮球**取代——球贴屏幕边缘四象限自适应、拖拽到边界自动翻转方向；待办临近截止时在球旁自动弹出卡片提醒；点球以角展开动画展开完整待办面板，关闭时收球并**精确回到展开前的位置**。上游的本地 SQLite、多清单、周日历、WebDAV 同步、托盘等能力全部保留并增强。

## 与上游的差异（改版亮点）

### 桌面悬浮球

- **两态切换** — 球态 / 主面板态；球贴边四象限自适应，拖拽近边界自动翻转弹出方向，跨屏拖动按落点屏钳制，展开起点跟随球所在角
- **自动弹出卡片** — 待办临近截止时按重要度分级提前量（可设 0 = 不弹）在球侧弹出卡片，点卡片直接展开
- **收球回原位** — 展开后一键收球，球精确回到展开前的屏幕位置与方向（模块级恢复锚 + 主界面位移比对 ≤10px 才恢复）
- **甩屏防护** — 拖拽松手后延迟校验，按真实窗口位置把球拉回屏内（工作区边界，任务栏不遮球）；窗口尺寸锁定不可手动调整（球态 68×68，卡片态宽 240、高随卡片数计算）
- **快捷键与点击同路径** — 热键与点球展开共用同一套展开编排（展开动画 + 角定位 + 显示器钳制）

### 待办层级与进度

- **子 / 孙层级** — 父项显示子树叶子项完成度进度条；标完成父项则子孙全标完成，子项全完成则父项逐级自动完成
- **内联添加** — 色点 + 内容，Enter 提交，继承父项的时限与重复规则

### 交互与外观

- **创建 / 编辑弹窗** — 内容、备注、重要度、截止（日期 + 可空时间）、重复、多条提醒时间点、置顶、移动、删除；Esc 关闭带未保存警告
- **双主题** — 深色 = 石墨 + 金点缀，浅色 = 纸感 + 蓝紫点缀；统一 R 角体系；无毛玻璃 / 透明度叠加
- **交互细节** — 屏蔽系统右键菜单（输入框保留）；双击才进编辑（单击仅选中）；周日历选中 = 2px 细框；每日刷新时间可设（影响日历「今天」判定）
- **提示音** — 独立提醒时间点响过自动清除；安装目录 `sounds/sounds.wav` 同名替换即可换提示音，无需重新构建

## 功能一览（继承上游并增强）

- **本地待办** — SQLite 存储；重要度四档、置顶、截止时间与循环（每天 / 每周多选 / 每月多选）
- **提醒** — 提前量 1–1440 分钟；弹窗（不抢焦点，带稍后提醒）/ 系统通知 / 提示音；每条待办可设多个独立提醒时间点
- **视图** — 进行中 / 已完成视图（已完成按周分组可折叠）；周日历按日期筛选；拖拽排序与拖到日历设截止；跨清单拖拽移动
- **多清单** — 切换 / 新建 / 重命名 / 删除清单；删除有待办的清单需选接收方
- **同步与导出** — WebDAV 同步（内置坚果云预设）；一键导出当前清单为 txt
- **桌面体验** — 无边框透明面板、窗口置顶、锁定防误拖、关闭隐藏到托盘、窗口位置恢复；时钟 + 农历（可折叠）
- **个性化** — 自定义背景图片、语言（跟随系统 / 简中 / English）、开机自启、快捷键自定义
- **跨平台** — Windows 与 macOS

## 快速上手

1. 启动后桌面出现悬浮球；点球（或按 `Ctrl+Shift+F`）展开完整待办面板
2. 面板底部「添加」新建待办；右键待办打开编辑弹窗（颜色、截止、循环、备注、提醒、移动）
3. 左上角清单名切换 / 新建 / 重命名 / 删除清单；托盘菜单管理显示、模式与置顶
4. 设置里调整主题、背景、提醒方式、悬浮球弹出提前量、语言与快捷键

### 默认快捷键

| 功能 | Windows / Linux | macOS |
| --- | --- | --- |
| 显示 / 隐藏窗口 | `Ctrl+Shift+L` | `⌘+Shift+L` |
| 悬浮球 / 主面板 | `Ctrl+Shift+F` | `⌘+Shift+F` |
| 窗口置顶 | `Ctrl+Shift+P` | `⌘+Shift+P` |

## 从源码构建

### 环境要求

- [Node.js](https://nodejs.org/) 20.19+ 或 22.12+，以及 [pnpm](https://pnpm.io/)
- [Rust](https://www.rust-lang.org/tools/install) stable（Tauri CLI 2 经 `pnpm tauri` 调用）
- **Windows**：Microsoft C++ Build Tools (MSVC) + Windows SDK
- **macOS**：Xcode Command Line Tools

### 步骤

```bash
git clone https://github.com/reinlink/LiteNote-Floating.git
cd LiteNote-Floating

pnpm install

# 开发模式（Tauri + 前端热更新）
pnpm tauri dev

# 构建安装包
pnpm tauri build
```

构建产物位于 `src-tauri/target/release/bundle/`。

> **Windows 用户注意：** 精简版 / 企业版 Windows 10 可能缺少 WebView2 运行时；启动失败请手动安装 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。

## 致谢

本项目是 [LiteNote（轻签）](https://github.com/SeaZhusp/LiteNote)（作者 SeaZhusp）的定制改版。上游为 MIT 许可的开源项目，本改版沿用 MIT 许可并保留上游版权与功能细节；上游的完整说明、发行版下载见上游仓库。

## 许可证

本项目采用 [MIT](LICENSE) 许可证。
