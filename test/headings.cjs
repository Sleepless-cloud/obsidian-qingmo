const assert = require('node:assert/strict')
module.exports = async ({ pg, set, key, raw, visible, select, say }) => {
  const caret = () => pg.evaluate(() => cm.state.selection.main.head)
  const heading = (level) => key('Meta+Alt+' + level)
  const title = '# 一、章节内容与 `example.py`\n正文'
  const sample = '前段\n\n' + title
  await set(sample, sample.length)
  const line = await pg.locator('.cm-content .HyperMD-header-1').boundingBox()
  await pg.mouse.click(line.x + 1, line.y + line.height / 2)
  await key('Backspace')
  assert.equal(await raw(), '前段\n' + title)
  assert.equal(await caret(), 5)
  assert.equal(await pg.locator('.cm-content .HyperMD-header-1').count(), 1)
  await key('Backspace')
  assert.equal(await raw(), '前段\n' + title)
  await key('Meta+z')
  assert.equal(await raw(), sample)
  await set(sample, sample.length)
  const first = await pg.locator('.cm-content .HyperMD-header-1').boundingBox()
  await pg.mouse.click(first.x + 1, first.y + first.height / 2)
  await key('Enter')
  assert.equal(await raw(), '前段\n\n\n' + title)
  assert.equal(await caret(), 7)
  assert.equal(await pg.locator('.cm-content .HyperMD-header-1').count(), 1)
  await key('Meta+z')
  assert.equal(await raw(), sample)
  for (const [i, body] of [
    '标题',
    '**标题**',
    '<font color="red">标题</font>',
    '`标题`',
    '标题 `example.py`',
    '*标题*',
  ].entries()) {
    const doc = '#'.repeat(i + 1) + ' ' + body + '\n正文'
    await set(doc, i === 0 ? 0 : doc.indexOf('标题'))
    await key('Enter')
    await key('Enter')
    assert.equal(await raw(), '\n\n' + doc)
    assert.equal(await caret(), doc.indexOf('标题') + 2)
    await key('Backspace')
    await key('Backspace')
    assert.equal(await raw(), doc)
  }
  await set('## 标题', 5)
  await key('Enter')
  assert.equal(await raw(), '## 标题\n')
  await set('## 标题', 4)
  await key('Enter')
  assert.equal(await raw(), '## 标\n题')
  say('标题首字前回车、撤销、连续下移与退格还原、标题中间和末尾换行')
  for (const text of ['**标题**', '<font color="red">标题</font>', '`标题`', '标题']) {
    const s = '前段\n \t\n\n### ' + text
    await set(s, s.indexOf('标题'))
    await key('Backspace')
    assert.equal(await raw(), '前段\n \t\n### ' + text)
    await key('Backspace')
    assert.equal(await raw(), '前段\n### ' + text)
    await key('Backspace')
    assert.equal(await raw(), '前段\n### ' + text)
  }
  await set('## 标题', 3)
  await key('Backspace')
  assert.equal(await raw(), '## 标题')
  await select(4)
  await key('Backspace')
  assert.equal(await raw(), '## 题')
  await set('前段\n\n## 标题', 4)
  await key('Backspace')
  assert.equal(await raw(), '前段\n## 标题')
  say('鼠标点击标题开头、连续退格、嵌套样式、文档首行和撤销')
  await set('标题', 1)
  for (let i = 1; i <= 6; i++) {
    await heading(i)
    assert.equal(await raw(), '#'.repeat(i) + ' 标题')
    assert.equal(await visible(), '标题')
    assert.equal(await caret(), i + 2)
    assert.equal(await pg.locator('.cm-content .HyperMD-header-' + i).count(), 1)
  }
  await heading(0)
  assert.equal(await raw(), '标题')
  assert.equal(await caret(), 1)
  await set('', 0)
  await heading(3)
  assert.equal(await visible(), '')
  await pg.keyboard.insertText('新版')
  assert.equal(await raw(), '### 新版')
  await set('## 标题', 0)
  await heading(4)
  assert.equal(await caret(), 5)
  const multi = '标题一\n\n## **标题二**\n下一段'
  await set(multi, multi.indexOf('下一段'), 0)
  await heading(2)
  assert.equal(await raw(), '## 标题一\n\n## **标题二**\n下一段')
  assert.ok(await pg.evaluate(() => cm.state.selection.main.anchor > cm.state.selection.main.head))
  await heading(0)
  assert.equal(await raw(), '标题一\n\n**标题二**\n下一段')
  await key('Meta+z')
  assert.equal(await raw(), '## 标题一\n\n## **标题二**\n下一段')
  for (let i = 0; i <= 6; i++) {
    assert.deepEqual(
      await pg.evaluate(
        (level) => [qm.shortcut('heading-' + level), qm.shortcut('heading-' + level, false)],
        i,
      ),
      ['⌘⌥' + i, 'Ctrl+Alt+' + i],
    )
  }
  say('一至六级标题、恢复正文、空行输入、多行反选、撤销和跨平台键名')
  for (const s of ['```\n# 内容\n```', '- 内容', '> 内容', '$$\n内容\n$$']) {
    await set(s, s.indexOf('内容'))
    await heading(1)
    assert.equal(await raw(), s)
    await heading(0)
    assert.equal(await raw(), s)
  }
  // Select across the table from the outer Markdown editor, not a nested cell editor.
  const table = '\n\n| 标题 |\n| --- |\n| 内容 |\n\n'
  await set('前文' + table + '后文', 0, table.length + 4)
  await heading(1)
  assert.equal(await raw(), '# 前文' + table + '# 后文')
  const frontmatter = '---\ntitle: 内容\n---\n'
  // Obsidian updates its Properties editor asynchronously when a fixture gains YAML.
  await set(frontmatter + '正文', 0, frontmatter.length + 2)
  await pg.waitForFunction(
    () => app.metadataCache.getFileCache(app.workspace.getActiveFile())?.frontmatter?.title === '内容',
  )
  await select(frontmatter.length, frontmatter.length + 2)
  await heading(1)
  assert.equal(await raw(), frontmatter + '# 正文')
  await set('```\n\n```', 4)
  await pg.waitForFunction(
    () => !app.metadataCache.getFileCache(app.workspace.getActiveFile())?.frontmatter,
  )
  await heading(1)
  assert.equal(await raw(), '```\n\n```')
  say('标题快捷键保护代码块、笔记属性、列表、引用、公式与表格')
}
