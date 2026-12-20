const assert = require('node:assert/strict')

// Inspect intermediate renders. Checking only after the HTML widget settles
// misses the short interval when the raw Markdown used to be visible.
module.exports = async function colorTransition(pg) {
  const cases = [
    '<font color="#e5484d">彩色文字</font>',
    '<span style="color:blue">彩色文字</span>',
    '<mark style="background:#ffe877">彩色文字</mark>',
    '<strong><font color="red">彩色文字</font></strong>',
  ]
  const target = pg.locator('.cm-line').filter({ hasText: '其他段落' })
  // Use distinct click positions so the two exits don't become a double-click.
  const last = pg.locator('.cm-line').filter({ hasText: '最后一段' })
  const widget = pg.locator('.cm-html-embed').filter({ hasText: '彩色文字' })
  for (const html of cases) {
    const source = '前文' + html + '后文\n\n\n\n其他段落\n\n最后一段'
    await pg.evaluate((text) => {
      ed.setValue(text)
      ed.focus()
      cm.dispatch({ selection: { anchor: text.length } })
    }, source)
    await widget.waitFor({ state: 'visible' })
    await pg.evaluate(() => {
      const root = cm.contentDOM
      const seen = new Set()
      const observe = () => seen.add(root.firstElementChild.innerText)
      const observer = new MutationObserver(observe)
      observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true })
      let frame
      const tick = () => {
        observe()
        frame = requestAnimationFrame(tick)
      }
      tick()
      window.finishTransition = () => {
        cancelAnimationFrame(frame)
        observer.disconnect()
        delete window.finishTransition
        return [...seen]
      }
    })
    try {
      await widget.click()
      await pg.waitForFunction(
        () =>
          cm.state.selection.main.empty &&
          cm.state.selection.main.head === ed.getValue().indexOf('彩色文字') + 2,
      )
      await target.click()
      await widget.waitFor({ state: 'visible' })
      await pg.evaluate(() => {
        const i = ed.getValue().indexOf('彩色文字')
        cm.dispatch({ selection: { anchor: i + 1, head: i + 3 } })
      })
      await last.click()
      await widget.waitFor({ state: 'visible' })
      assert.equal(await pg.evaluate(() => ed.getValue()), source)
    } finally {
      const seen = await pg.evaluate(() => finishTransition())
      assert.deepEqual(seen, ['前文彩色文字后文'], html + ' 切换中出现了 ' + JSON.stringify(seen))
    }
  }
}
