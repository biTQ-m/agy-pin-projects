# Project Pinboard (`agy-pin-projects`)

[![Mentioned in Awesome Antigravity Plugins](https://img.shields.io/badge/Awesome-Antigravity%20Plugins-6366f1?logo=google&logoColor=white)](https://github.com/biTQ-m/awesome-antigravity-plugins) [![Plugin Directory](https://img.shields.io/badge/Directory-bitq--m.github.io-0ea5e9)](https://bitq-m.github.io/awesome-antigravity-plugins/zh/)

专为 **Antigravity 2.0 Desktop** 打造的**置顶项目启动台与自定义项目图标插件**（同时注册右侧辅助栏 `AUX_PANE` 与左侧导航栏 `SIDEBAR` 视图），弥补原生侧边栏缺少独立 `Pinned Projects` 置顶区与个性化项目图标的痛点。

## 核心特性

1. **置顶高频项目、可视化项目分组 & 跨组拖拽排序**
   - 自动扫描 Antigravity 本地会话库（只读 `conversation_summaries.db`）聚合所有工作区项目，并支持手动添加尚未产生对话的本地目录。
   - **可视化项目分组（Groups）**：支持自定义分组名称、Emoji 图标与主题色，提供分组独立折叠/展开、上下调序、顶部胶囊快速过滤以及「按分组折叠 / 全局平铺」一键切换。
   - **跨组拖拽归类**：直接将任意项目卡片拖入目标分组（或通过卡片快捷文件夹菜单一键移入 / 新建分组），顺序持久锁定，绝不随其他项目的消息刷新而乱跳。
   - 支持 **紧凑列表（List）** 与 **Launchpad 磁贴宫格（Grid）** 双视图切换。

2. **四合一自定义项目图标工坊（Custom Icon Studio）**
   - **32 款内置开发矢量图标**：涵盖 AI、插件、终端、分支、容器、数据库、云服务等高清 SVG 图标。
   - **Emoji 与字母徽章**：内置快捷 Emoji 面板，同时支持输入任意 Emoji 或 1～3 位缩写徽章（如 `AGY`、`API`、`FE`）。
   - **本地图片上传 / `⌘V` 剪贴板粘贴 / SVG 源码直贴**：支持拖入或粘贴 `.svg`、`.png`、`.jpg`、`.webp`、`.gif`、`.ico` 图标，持久保存在 `~/.gemini/antigravity/plugin_data/agy-pin-projects/icons/`。
   - **仓库自带 Logo 自动嗅探**：自动检测项目目录下的 `plugin.json` `logo`、`assets/logo.svg`、`assets/icon.png`、`public/favicon.svg` 等图标文件，搭配 **磨砂柔光（Soft）**、**实心渐变（Solid）**、**无框原图（Raw）** 三种底板质感与 10 套主题色 + 自定义取色器。

3. **毫秒级会话切换 & AI Skill 双向联动**
   - 点击项目卡片即刻通过官方 `window.sidecar.ui.toggleConversation`（`<5ms`）切入该项目最近活跃会话，或展开抽屉任选历史对话、一键在 Finder 中打开目录。
   - 内置 `pin-projects` Skill 与 `scripts/pinboard-cli.mjs`，在对话中直接说 *“把当前项目置顶并换成火箭图标”* 即可实时同步面板。

## 快速安装

```bash
git clone https://github.com/biTQ-m/agy-pin-projects.git
cd agy-pin-projects
chmod +x ./install.sh && ./install.sh
```

## 运行测试

```bash
node --test tests/pinboard.test.mjs
```

## License

[MIT](./LICENSE) © [biTQ-m](https://github.com/biTQ-m)
