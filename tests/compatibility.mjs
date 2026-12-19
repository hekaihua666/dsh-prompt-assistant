import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

// 在外部目录安装待测 DSH 与 playwright-core。不读取或修改桌面端的 profile。
const root = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json')))
const external = createRequire(resolve(process.argv[2], 'package.json'))
const { chromium } = external('playwright-core')
const desktop = process.argv[3]
const cli = !desktop && external.resolve('@deepseek-ai/dsh/package.json')
const host = !desktop && JSON.parse(readFileSync(cli))
// 可选第三个参数是 Windows 桌面版安装目录，使用它自带的运行时和 CLI。
const executable = desktop ? join(desktop, 'DeepSeek Harness.exe') : process.execPath
const args = desktop
  ? ['--expose-internals', join(desktop, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')]
  : [resolve(cli, '..', host.bin.dsh)]
// 0.3 提供了与插件管理器一致的检查函数，避免只靠本地装载跳过版本校验。
if (host && host.version.startsWith('0.3.')) {
  const { evaluatePluginCompatibility } = external('@deepseek-ai/dsh-app-boot')
  assert.equal(evaluatePluginCompatibility(pkg, {}, host.version), undefined, '版本声明不兼容')
}
const home = mkdtempSync(join(tmpdir(), 'prompt-assistant-qa-'))
const profile = join(home, 'profiles', 'check')
const plugin = join(profile, 'node_modules', pkg.name)
const adapter = join(profile, 'node_modules', 'local-preview')
mkdirSync(join(plugin, 'locale'), { recursive: true })
mkdirSync(adapter, { recursive: true })
for (const file of ['package.json', 'cordis.patch.yml', 'index.js', 'client.js', 'icon.svg', 'locale/zh.json', 'locale/en.json']) {
  copyFileSync(join(root, file), join(plugin, file))
}
writeFileSync(join(profile, 'package.json'), JSON.stringify({
  name: 'dsh-profile-check', private: true, dependencies: { [pkg.name]: pkg.version },
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', pkg.name] } }
}))
writeFileSync(join(profile, 'cordis.yml'), '[]')
writeFileSync(join(profile, 'cordis.patch.yml'), `
- id: workspace-controller
  config:
    documentsDirectory: ${JSON.stringify(home)}
- id: agent-default-model
  config: { provider: local-preview, model: demo }
- insert:
    - id: local-preview
      name: local-preview
- id: ui-settings-general
  name: "@deepseek-ai/dsh-client-ui-settings-general"
  config: { welcomeNoticeVersion: 2026-09-28.1 }
`)
writeFileSync(join(adapter, 'package.json'), JSON.stringify({
  name: 'local-preview', version: '1.0.0', type: 'module', main: './index.js'
}))
copyFileSync(join(import.meta.dirname, 'preview-model.js'), join(adapter, 'index.js'))

// 只允许本机访问。启动 URL 包含临时认证信息，不打印、不写入项目。
const child = spawn(executable, [...args,
  '--profile', 'check', '--no-open', '--port', '0'], {
  cwd: home, env: { ...process.env, DSH_HOME: home, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit']
})
const timeout = setTimeout(() => child.kill(), 120000)
let browser
try {
  console.log('DSH', desktop ? '桌面自带版本' : host.version, '插件', pkg.version)
  let url
  for await (const line of createInterface({ input: child.stdout })) {
    url = line.match(/http:\/\/127\.0\.0\.1:\d+\/\S*/)?.[0]
    if (url) break
  }
  assert.ok(url, '宿主未启动')
  clearTimeout(timeout)
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage()
  page.setDefaultTimeout(45000)
  page.on('pageerror', e => console.error(e.message))
  await page.goto(url)
  // 首次打开时，0.3 可能先渲染不可编辑的空工作区。等输入框和本地模型都就绪。
  const editor = page.locator('[data-composer-input][contenteditable=true]').last()
  const hint = page.locator('[data-prompt-hint]').last()
  const key = k => page.keyboard.press(k)
  // 先测同一会话的一轮真实交互，再测历史、逐词和整句采纳。
  await editor.waitFor()
  await wait(550)
  await page.getByText('本地测试').last().waitFor()
  await editor.click({position:{x:12,y:10}})
  await page.keyboard.insertText('用一句话说明什么是递归')
  await wait(250)
  assert.equal(await editor.textContent(), '用一句话说明什么是递归')
  await key('Enter')
  await hint.filter({ hasText: '缓存' }).waitFor()
  await editor.focus()
  await key('ArrowDown')
  await hint.filter({ hasText: '第二条' }).waitFor()
  await key('ArrowUp')
  await hint.filter({ hasText: '缓存' }).waitFor()
  await page.keyboard.insertText('用一句话')
  await hint.filter({ hasText: '说明什么是递归' }).waitFor()
  await key('ArrowRight')
  await hint.filter({ hasText: /^什么是递归/ }).waitFor()
  assert.equal(await editor.textContent(), '用一句话说明')
  await key('Tab')
  await hint.waitFor({ state: 'hidden' })
  assert.equal(await editor.textContent(), '用一句话说明什么是递归')
  // 仅在隔离测试页开启模型续写。模拟模型始终返回固定后缀。
  await page.evaluate(name => localStorage.setItem(name, JSON.stringify({ continueDraft: true })), pkg.name)
  await page.reload()
  await editor.waitFor()
  await wait(550)
  await page.getByText('本地测试').last().waitFor()
  await editor.click({position:{x:12,y:10}})
  await key('Control+a')
  await key('Backspace')
  await wait(180)
  await page.keyboard.insertText('帮我详细')
  await wait(180)
  assert.equal(await editor.textContent(), '帮我详细')
  await hint.filter({ hasText: '解释一下' }).waitFor()
  await key('Escape')
  await hint.waitFor({ state: 'hidden' })
  console.log('通过：整句、候选、历史、逐词、Tab、停顿续写、Esc')
} finally {
  clearTimeout(timeout)
  await browser?.close()
  child.kill()
}
