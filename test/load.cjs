const fs = require('node:fs')
module.exports = async (pg, root) => {
  const dest = root + '/test-vault/.obsidian/plugins/qingmo/'
  fs.mkdirSync(dest, { recursive: true })
  for (const f of ['main.js', 'manifest.json', 'styles.css']) fs.copyFileSync(f, dest + f)
  await pg.evaluate(async () => {
    if (!app.vault.adapter.getBasePath().endsWith('/test-vault')) throw Error('Test only')
    await app.plugins.setEnable(true)
    await app.plugins.disablePlugin('qingmo')
    await app.plugins.loadManifests()
    await app.plugins.enablePlugin('qingmo')
    window.ed = app.workspace.activeLeaf.view.editor
    window.cm = ed.cm
    window.qm = app.plugins.getPlugin('qingmo')
    if (!qm) throw Error('plugin did not load')
    if (!qm.settings.clean) await qm.switchMode()
    window.ui = qm.views.get(cm)
    ed.focus()
  })
  await pg.waitForTimeout(150)
}
if (require.main === module) require('./connect.cjs')(module.exports)
