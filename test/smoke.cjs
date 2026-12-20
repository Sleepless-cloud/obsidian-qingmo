const assert = require('node:assert/strict')
const fs = require('node:fs')
const load = require('./load.cjs')
const connect = require('./connect.cjs')
connect(async (pg, root) => {
  const errors = []
  pg.on('pageerror', (e) => errors.push(e.message))
  pg.setDefaultTimeout(3000)
  await pg.evaluate(async () => {
    const file = app.vault.getAbstractFileByPath('测试.md')
    if (!file || app.vault.getMarkdownFiles().length !== 1) throw Error('Unexpected test vault')
    await app.workspace.getLeaf().openFile(file)
  })
  await load(pg, root)
  const pause = async () => pg.waitForTimeout(80)
  const raw = () => pg.evaluate(() => ed.getValue())
  const visible = () => pg.evaluate(() => cm.contentDOM.innerText.trim())
  const select = async (a, b = a) => {
    await pg.evaluate(
      ([a, b]) => {
        ed.focus()
        cm.dispatch({ selection: { anchor: a, head: b } })
      },
      [a, b],
    )
    await pause()
  }
  const set = async (s, a = 0, b = a) => {
    await pg.evaluate((t) => ed.setValue(t), s)
    await select(a, b)
  }
  const key = async (k) => {
    await pg.keyboard.press(k)
    await pause()
  }
  const click = async (sel) => {
    await pg.locator(sel).first().click()
    await pause()
  }
  const say = (msg) => console.log('✓', msg)
  const check = async (text) => assert.equal(await visible(), text)
  assert.equal(await pg.evaluate(() => qm.settings.toolbar), true)
  await require('./color-transition.cjs')(pg)
  say('光标和选区离开字色、底色和嵌套格式时逐帧检查标签')
  await set('你好', 0, 1)
  await key('Meta+b')
  await select(5, 6)
  await click('.qm-bar [aria-label^="加粗"]')
  assert.equal(await raw(), '**你好**')
  await check('你好')
  assert.equal(await pg.evaluate(() => ed.getSelection()), '好')
  await key('Meta+b')
  assert.equal(await raw(), '**你**好')
  await set('你好', 1, 2)
  await key('Meta+b')
  await select(0, 3)
  await key('Meta+b')
  assert.equal(await raw(), '**你好**')
  await set('**你**啊**好**', 5, 6)
  await key('Meta+b')
  assert.equal(await raw(), '**你啊好**')
  say('分开加粗、反向加粗、夹在两段粗体之间和局部取消')
  const mixed =
    '打开 `notes` 文件夹（共三篇，含日记、周报和计划），在 `设置 / 外观 / 主题` 中修改选项（`dark_mode=False`，`font_size=16`）后保存。'
  await set(mixed, mixed.indexOf('，'), mixed.indexOf('='))
  await key('Meta+b')
  await check(mixed.replaceAll('`', ''))
  const weights = await pg.evaluate(() =>
    Object.fromEntries(
      [...cm.contentDOM.querySelectorAll('code,.cm-inline-code')].map((e) => [
        e.innerText,
        Number(getComputedStyle(e).fontWeight),
      ]),
    ),
  )
  assert.ok(weights['设置 / 外观 / 主题'] > weights.notes && weights.dark_mode > weights['=False'])
  await key('Meta+b')
  assert.equal(await raw(), mixed)
  await set('含 `a_b` 正文', 0, 10)
  await key('Meta+b')
  assert.equal(await raw(), '**含 `a_b` 正文**')
  await check('含 a_b 正文')
  await set('`a < b`', 1, 6)
  await key('Meta+b')
  assert.equal(await raw(), '**`a < b`**')
  await check('a < b')
  await set('前`abc`后', 3, 4)
  await key('Meta+b')
  await check('前abc后')
  await key('Meta+b')
  assert.equal(await raw(), '前`abc`后')
  say('跨行内代码、只选中代码的一部分、取消加粗还原原文')
  await set('示例', 0, 2)
  await pg.waitForTimeout(450)
  await pg.mouse.move(15, 15)
  await pause()
  const button = '.qm-bar [aria-label^="行内代码"]'
  await pg.locator(button).hover()
  await pg.locator('.tooltip').filter({ hasText: '⌘⇧E' }).waitFor({ state: 'visible' })
  assert.deepEqual(
    await pg.evaluate(() =>
      ['bold', 'italic', 'code', 'color', 'palette', 'clear', 'reset'].map((k) => qm.shortcut(k, false)),
    ),
    ['Ctrl+B', 'Ctrl+I', 'Ctrl+Shift+E', 'Ctrl+Shift+L', 'Ctrl+Shift+K', 'Ctrl+Shift+X', 'Ctrl+Shift+Y'],
  )
  await click(button)
  assert.equal(await raw(), '`示例`')
  await key('Meta+Shift+e')
  assert.equal(await raw(), '示例')
  await select(2)
  await key('Meta+Shift+e')
  await pg.keyboard.type('abc')
  await key('Meta+Shift+e')
  await pg.keyboard.type('xyz')
  await pause()
  assert.equal(await raw(), '示例`abc`xyz')
  say('行内代码按钮、快捷键、连续输入、悬停提示和 Windows 键名')
  await set('部分文字', 0, 2)
  await click('.qm-bar [aria-label^="加粗"]')
  assert.equal(await raw(), '**部分**文字')
  await key('Meta+i')
  assert.equal(await raw(), '***部分***文字')
  await check('部分文字')
  await click('.qm-arrow')
  await click('.qm-bar [aria-label^="字色 · 蓝色"]')
  assert.match(await raw(), /color="#3685ed"/)
  await check('部分文字')
  await key('Meta+Shift+k')
  await key('Shift+1')
  assert.match(await raw(), /background:#e5484d42/)
  await check('部分文字')
  await key('Meta+Shift+x')
  assert.equal(await raw(), '***部分***文字')
  await key('Meta+z')
  assert.match(await raw(), /background:/)
  await key('Meta+Shift+z')
  assert.equal(await raw(), '***部分***文字')
  say('快捷键、鼠标、混合格式、去色保留粗斜体、撤销重做')
  await set('前文<font color="red">内容测试</font>后文')
  await click('.cm-html-embed font')
  assert.equal(await pg.evaluate(() => ed.getSelection()), '')
  await check('前文内容测试后文')
  await click('.qm-bar [aria-label^="去掉字色"]')
  assert.equal(await raw(), '前文内容测试后文')
  await set('前文<font color="red">内容测试</font>后文', 21, 23)
  await key('Meta+Shift+x')
  assert.equal(await raw(), '前文<font color="red">内</font>容测<font color="red">试</font>后文')
  await check('前文内容测试后文')
  await set('前<span style="color:var(--color-blue)">蓝色</span>后', 40)
  await check('前蓝色后')
  await key('Meta+Shift+x')
  assert.equal(await raw(), '前蓝色后')
  say('点击旧颜色标签、光标去色、局部去色、主题变量')
  await set('正文', 2)
  await key('Meta+b')
  const cdp = await pg.context().newCDPSession(pg)
  await cdp.send('Input.imeSetComposition', { text: 'han', selectionStart: 3, selectionEnd: 3 })
  await cdp.send('Input.insertText', { text: '汉字' })
  await pause()
  assert.equal(await raw(), '正文**汉字**')
  await key('Meta+b')
  await key('a')
  assert.equal(await raw(), '正文**汉字**a')
  say('中文输入法组合与粗体开关')
  await set('aa**abc**z', 9)
  for (let i = 0; i < 3; i++) await key('Backspace')
  assert.equal(await raw(), 'aaz')
  await set('a<font color="red">abc</font>z', 1)
  for (let i = 0; i < 3; i++) await key('Delete')
  assert.equal(await raw(), 'az')
  await set('a<font color="red">abc</font>z', 20)
  await key('Enter')
  assert.equal(await raw(), 'a<font color="red">a</font>\n<font color="red">bc</font>z')
  await set('前**粗体**后', 5)
  await key('Space')
  assert.doesNotMatch(await visible(), /[*<>]/)
  say('格式边界退格、正向删除、换行、空格')
  await set(
    '前面 <strong><font color="red">加粗</font></strong><strong>中文</strong><strong><font color="red">以后</font></strong> 正常',
  )
  for (const i of [3, 30, 47, 57, 66, 100, 110]) {
    await select(i)
    await check('前面 加粗中文以后 正常')
  }
  say('相邻 HTML 样式切换不丢字')
  const comment =
    '<!--c:a1-->**目标**<!--/c:a1-->\n<!--co:a1 by:me at:2025-01-01T00:00:00.000Z status:open quote:"目标"\nme (2025-01-01T00:00:00.000Z): 批注\n-->'
  await set(comment, 13, 15)
  await key('Meta+i')
  assert.equal(await raw(), comment.replace('**目标**', '***目标***'))
  const code = '```html\n<font color="red">**示例**</font>\n```'
  await set(code, 27, 29)
  assert.match(await visible(), /<font color="red">/)
  await key('Meta+Shift+x')
  assert.equal(await raw(), code)
  say('批注标记和代码块保护')
  const toggleBar = async () => {
    await pg.evaluate(() => {
      app.setting.open()
      app.setting.openTabById('qingmo')
    })
    await pg.waitForTimeout(500)
    const page =
      pg
        .context()
        .pages()
        .find((p) => p !== pg) ?? pg
    try {
      await page
        .locator('.setting-item')
        .filter({ hasText: '选中时显示浮动工具栏' })
        .locator('.checkbox-container')
        .click({ timeout: 2500 })
      await pause()
    } finally {
      if (page === pg) await pg.keyboard.press('Escape')
      else await page.close()
    }
    await pause()
  }
  const noBar = async () => assert.equal(await pg.locator('.qm-bar').count(), 0)
  await toggleBar()
  try {
    await load(pg, root)
    assert.equal(await pg.evaluate(() => qm.settings.toolbar), false)
    await require('./color-transition.cjs')(pg)
    await set('键盘模式', 0, 2)
    await noBar()
    await key('Meta+b')
    await key('Meta+i')
    assert.equal(await raw(), '***键盘***模式')
    await key('Meta+Shift+e')
    assert.equal(await raw(), '<strong><em><code>键盘</code></em></strong>模式')
    await noBar()
    await key('Meta+Shift+k')
    await noBar()
    await key('6')
    assert.match(await raw(), /color="#3685ed"/)
    await check('键盘模式')
    await noBar()
    await key('Meta+Shift+x')
    assert.equal(await raw(), '<strong><em><code>键盘</code></em></strong>模式')
    await key('Meta+Shift+l')
    assert.match(await raw(), /color="#3685ed"/)
    await key('Meta+Shift+y')
    assert.equal(await raw(), '键盘模式')
    await noBar()
    await set('前<font color="red">内容</font>后', 20)
    await noBar()
    await key('Meta+Shift+k')
    await key('Escape')
    assert.equal(await pg.evaluate(() => ui.colors), false)
  } finally {
    if (!(await pg.evaluate(() => qm.settings.toolbar))) await toggleBar()
  }
  await set('恢复', 0, 2)
  assert.equal(await pg.locator('.qm-bar').count(), 1)
  say('关闭工具栏、重载、快捷键排版与选色、恢复工具栏')
  await set('**样式** 和 <font color="red">颜色</font>', 3)
  const sample = await raw()
  await pg.evaluate(() => {
    app.setting.open()
    app.setting.openTabById('qingmo')
  })
  await pg.waitForTimeout(500)
  const settings =
    pg
      .context()
      .pages()
      .find((p) => p !== pg) ?? pg
  await settings.getByRole('button', { name: '切换到源码模式' }).click({ timeout: 4000 })
  if (settings === pg) await pg.keyboard.press('Escape')
  else await settings.close()
  await pause()
  assert.equal(await visible(), sample)
  assert.equal(await pg.evaluate(() => qm.settings.clean), false)
  await click('.qm-status')
  await check('样式 和 颜色')
  assert.equal(await raw(), sample)
  assert.equal(
    JSON.parse(fs.readFileSync(root + '/test-vault/.obsidian/plugins/qingmo/data.json', 'utf8')).clean,
    true,
  )
  say('设置页、状态栏、源码显示与持久化')
  assert.deepEqual(errors, [])
})
