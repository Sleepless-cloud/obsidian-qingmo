const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  { spawn } = require('node:child_process')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qingmo-test-'))
const vault = path.join(root, 'test-vault'),
  config = path.join(vault, '.obsidian'),
  profile = path.join(root, 'test-profile')
fs.mkdirSync(profile)
fs.mkdirSync(config, { recursive: true })
fs.writeFileSync(
  path.join(profile, 'obsidian.json'),
  JSON.stringify({
    language: 'zh',
    vaults: { a123b456c789d012: { path: vault, ts: Date.now(), open: true } },
  }),
)
const asar = path.join(os.homedir(), 'Library/Application Support/obsidian/obsidian-1.15.1.asar')
if (fs.existsSync(asar)) fs.copyFileSync(asar, path.join(profile, path.basename(asar)))
fs.writeFileSync(
  path.join(vault, '测试.md'),
  '# 清墨编辑测试\n\n前面 **加粗中文** 然后 *斜体文字* 和 ***合并***\n\n红色 <font color="#e93a35">文字编辑</font> 结束\n\n<span style="color:blue">蓝色</span> <mark style="background:#ffa">黄色</mark>\n\n**<font color="red">加粗且红色</font>**\n\n普通文字测试\n\n公式 $x^2$ 与 `**代码**`\n\n- [ ] 一个任务\n',
)
fs.writeFileSync(path.join(config, 'app.json'), JSON.stringify({ showInlineTitle: false }))
const log = fs.openSync(path.join(root, 'log'), 'a')
let child = spawn(
  '/Applications/Obsidian.app/Contents/MacOS/Obsidian',
  ['--user-data-dir=' + profile, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'],
  { stdio: ['ignore', log, log], detached: true },
)
fs.writeFileSync('.test-profile', root)
console.log(root, child.pid)
child.unref()
