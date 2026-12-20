# 清墨 Qingmo

让你的Obsidian笔记操作起来和飞书云文档一样

[下载清墨](https://github.com/Sleepless-cloud/obsidian-qingmo/releases/latest/download/qingmo.zip) · [安装步骤](#安装) · [快捷键](#快捷键) · [反馈问题](https://github.com/Sleepless-cloud/obsidian-qingmo/issues)

![在 Obsidian 中选中文字，使用清墨浮动工具栏加粗、设置字色和底色](preview.png)

选中文字，点一下 **B** 就能加粗，点 **T** 旁的箭头就能挑颜色。把光标放进彩色文字里继续写，再点到其他段落，星号和颜色标签都会保持隐藏。

## English

Qingmo keeps inline formatting marks hidden while you edit, even when the cursor is inside styled text. Select text to open the toolbar, or use the keyboard shortcuts below. The interface is in Simplified Chinese.

On desktop, extract [qingmo.zip](https://github.com/Sleepless-cloud/obsidian-qingmo/releases/latest/download/qingmo.zip) into your vault’s `.obsidian/plugins/` folder and enable **Qingmo** under **Settings → Community plugins**. Click **清墨** in the status bar to switch between clean editing and source mode.

Qingmo runs offline. It saves formatting directly in Markdown files, using inline HTML for colors and some mixed styles. It is free, requires no account, and collects no telemetry.

## 安装

适用于 **Obsidian 桌面版 1.10.0 及以上**。已在 macOS 的 Obsidian 1.15.1 上测试。

1. 从 [最新版本](https://github.com/Sleepless-cloud/obsidian-qingmo/releases/latest) 下载 **`qingmo.zip`** 并解压。GitHub 自动生成的 `Source code` 压缩包供开发使用。
2. 把解压出来的 `qingmo` 文件夹放进笔记库的 `.obsidian/plugins/`。在 Mac 访达中按 `⌘ Shift .` 可显示隐藏文件夹。
3. 重新启动 Obsidian，打开「设置 → 第三方插件」，启用「Qingmo」。

安装后，三个运行文件应当直接放在同一层。

```text
你的笔记库/
└── .obsidian/
    └── plugins/
        └── qingmo/
            ├── main.js
            ├── manifest.json
            └── styles.css
```

**更新**时，先关闭清墨，用新版覆盖上面三个文件，再启用插件。保留原有的 `data.json` 即可沿用自己的设置。

## 写一段试试

- **设置标题**　在空行或现有段落内按标题快捷键，也可以一次选中多行。数字 1–6 对应一至六级标题，0 恢复正文。多行选区中的空行保持原样。
- **移动标题**　在标题第一个字前按 `Enter`，整行标题下移一行，光标跟随标题。按退格键可删除上方一行空白。标题紧邻上一段或位于文档开头时，保留标题和段落。空标题上方没有空行时，退格回到正文。
- **加粗和斜体**　选中文字，点击 **B** 或 *I*。再次点击即可取消。分别加粗「你」和「好」，清墨会自动合并为 `**你好**`。
- **行内代码**　选中变量名或命令，点击 `<>`。一段话里夹着行内代码，也可以整段选中加粗。
- **字色和底色**　点击 **T** 旁的箭头选色，直接点 **T** 可复用上次的字色。
- **快速去色**　光标点进彩色文字，点击橡皮擦可去掉整段字色和底色，保留粗体、斜体和行内代码。选中几个字就只清除这几个字的颜色。
- **切换源码**　默认开启「纯净编辑」。点击底部状态栏的「清墨」，或打开「设置 → Qingmo → 编辑模式」，可随时切换到源码模式。

只想用键盘？在「设置 → Qingmo」关闭「选中时显示浮动工具栏」。快捷键仍然可用。

## 快捷键

鼠标悬停在工具栏按钮上，可查看当前系统对应的快捷键。

| 操作 | macOS | Windows / Linux |
| --- | --- | --- |
| 一至六级标题 | `⌘⌥1` 至 `⌘⌥6` | `Ctrl+Alt+1` 至 `Ctrl+Alt+6` |
| 恢复正文 | `⌘⌥0` | `Ctrl+Alt+0` |
| 加粗 | `⌘B` | `Ctrl+B` |
| 斜体 | `⌘I` | `Ctrl+I` |
| 行内代码 | `⌘⇧E` | `Ctrl+Shift+E` |
| 选择字色或底色 | `⌘⇧K` | `Ctrl+Shift+K` |
| 应用上次字色 | `⌘⇧L` | `Ctrl+Shift+L` |
| 去掉字色和底色 | `⌘⇧X` | `Ctrl+Shift+X` |
| 清除粗体、斜体、行内代码和颜色 | `⌘⇧Y` | `Ctrl+Shift+Y` |

**用键盘选色**　按选色快捷键，松开后按 `6` 就能把文字变蓝，按 `Shift+6` 则添加蓝色底色。关闭浮动工具栏时，请在 5 秒内按第二个键。

| 键 | `1` | `2` | `3` | `4` | `5` | `6` | `7` | `8` | `9` | `0` | `-` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 颜色 | 朱红 | 橙 | 金 | 绿 | 青 | 蓝 | 靛蓝 | 紫 | 玫红 | 灰 | 去色 |

按 `Esc` 退出选色。若快捷键冲突，可在「设置 → 快捷键」里搜索「Qingmo」重新绑定。加粗和斜体默认沿用 Obsidian 的快捷键。

## 笔记如何保存

笔记仍是本地 Markdown 文件。清墨在本地运行，切换编辑模式只改变显示方式。简单的粗体、斜体和行内代码使用 Markdown 语法，颜色和部分混合格式使用 HTML 标签。停用插件后，原生编辑器仍能打开这些笔记。

清墨主要处理正文中的行内格式。数学公式、链接、表格、多行代码块、笔记属性和复杂 HTML 由 Obsidian 原生编辑器处理。遇到包含这些内容的选区，清墨可能跳过排版操作。手动输入尚未闭合的 Markdown 标记时，符号仍会显示。

## 开发与测试

安装 Node.js 和 npm 后，在项目根目录运行以下命令。开发环境使用 Node.js 24。

```sh
npm ci
npm run build
```

构建生成 `main.js`。将它与 `manifest.json`、`styles.css` 一起复制到测试库的 `.obsidian/plugins/qingmo/` 即可加载。

<details>
<summary>在 macOS 上运行编辑器回归测试</summary>

本机需已安装 `/Applications/Obsidian.app`。运行 `node test/launch.cjs` 会启动独立的临时配置和测试库。等测试窗口加载完成后，运行 `npm test`。

测试会改写临时库中的 `测试.md`，检查格式切换、中文输入、撤销重做、快捷键以及光标离开彩色文字时的显示。测试结束后关闭临时实例。

</details>

如遇显示问题，欢迎[提交 Issue](https://github.com/Sleepless-cloud/obsidian-qingmo/issues)，附上操作系统、Obsidian 版本、主题和一小段能复现问题的示例文字。请先移除私人内容。

## 开源协议

[MIT License](LICENSE) · Copyright © 2026 Sleepless-cloud
