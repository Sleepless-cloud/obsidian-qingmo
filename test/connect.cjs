const fs = require('node:fs'),
  { chromium } = require('playwright-core')
module.exports = async (run) => {
  const root = fs.readFileSync('.test-profile', 'utf8')
  const port = fs.readFileSync(root + '/test-profile/DevToolsActivePort', 'utf8').split('\n')[0]
  const b = await chromium.connectOverCDP('http://127.0.0.1:' + port)
  try {
    const pg = b.contexts()[0].pages()[0]
    pg.on('pageerror', (e) => console.log('error', e))
    pg.on('console', (m) => {
      if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 1000))
    })
    const vaultPath = await pg.evaluate(() => window.app?.vault?.adapter?.getBasePath())
    if (!vaultPath || fs.realpathSync(vaultPath) !== fs.realpathSync(root + '/test-vault'))
      throw Error('Test vault not loaded: ' + (await pg.locator('body').innerText()).slice(0, 200))
    await run(pg, root)
  } finally {
    await b.close()
  }
}
