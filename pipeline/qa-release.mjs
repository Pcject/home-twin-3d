// Offline integration test for the encrypted demo release. Nothing is served on a socket.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const read = path => readFileSync(path, 'utf8')
const states = JSON.parse(read('demo/mock_states.json'))
const url = 'https://demo.invalid/'
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
const temp = mkdtempSync(join(tmpdir(), 'home-twin-qa-'))
const assets = new Map(), errors = []
try {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block', reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  page.on('pageerror', error => errors.push(error.name))
  await page.route('**/*', route => {
    const request = route.request().url()
    if (request === url) return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><script type="module" src="./public/register.js"></script>',
    })
    if (assets.has(request)) return route.fulfill({ path: assets.get(request) })
    errors.push('意外资源请求')
    return route.abort()
  })

  async function release(dir, checkControls) {
    const dashboard = read(join(dir, 'dashboard.txt'))
    const tag = /^type: custom:(\S+)$/m.exec(dashboard)[1]
    const unlock = /^unlock: "([\w-]+)"$/m.exec(dashboard)?.[1]
    assert.ok(unlock, '请使用已加密的样板间发布包')
    assets.clear()
    for (const file of readdirSync(join(dir, 'public'))) {
      assets.set(url + 'public/' + file, join(dir, 'public', file))
    }
    await page.goto(url)
    await page.evaluate(({ tag, states }) => {
      const card = document.createElement(tag)
      window.calls = []
      card.hass = {
        connected: true, states, config: { latitude: 35, longitude: 120, time_zone: 'Etc/GMT-8' },
        async callService(domain, service, data) {
          window.calls.push([domain, service, data])
          const id = data.entity_id
          this.states[id] = { ...this.states[id], state: 'off' }
          card.hass = this
        },
      }
      document.body.append(card)
    }, { tag, states })
    const card = page.locator(tag)
    if (checkControls) {
      await card.evaluate(el => el.setConfig({ unlock: 'A'.repeat(43) }))
      await card.getByRole('button', { name: '重试' }).waitFor()
      assert.equal(await card.locator('canvas').count(), 0)
    }
    await card.evaluate((el, unlock) => el.setConfig({ unlock }), unlock)
    await card.locator('#scene canvas').waitFor()
    await card.locator('#loading').waitFor({ state: 'hidden' })
    if (checkControls) {
      const power = '#list [data-key=LivingLight][data-do=power]'
      await card.locator(power + '[data-value=off]').click()
      await card.locator(power + '[data-value=on]').waitFor()
      assert.deepEqual(await page.evaluate(() => window.calls), [
        ['light', 'turn_off', { entity_id: 'light.demo_living' }],
      ])
    } else {
      await card.locator('#rooms').selectOption('客餐厅')
      assert.equal(await card.locator('[data-pick="LivingLight"]').count(), 1, '房间别名筛选应保留所属设备')
      await compare()
    }
    assert.ok(await card.evaluate(el => {
      const { signal } = el.request
      el.remove()
      return signal.aborted && !el.app && !el.shadowRoot.childNodes.length
    }), '卡片卸载后应中止请求并清空视图')
  }

  async function compare() {
    await page.locator('[data-act=tour]').click()
    const button = page.locator('.tour[data-ready=true] [data-compare]')
    await button.click()
    await page.locator('.tour[data-quality=full][data-model=false]').waitFor()
    // Verify the rendered centre pixel as well as the UI state.
    const image = await page.locator('#scene canvas').screenshot()
    const pixel = await page.evaluate(async bytes => {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const ctx = new OffscreenCanvas(1, 1).getContext('2d')
      ctx.drawImage(bitmap, Math.floor(bitmap.width / 2), Math.floor(bitmap.height / 2), 1, 1, 0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data]
    }, new Uint8Array(image))
    assert.ok(pixel[0] > 200 && pixel[1] < 70 && pixel[2] > 140, '全景未显示预期色块')
    await button.click()
    await page.locator('.tour[data-model=true]').waitFor()
    await page.locator('.tour [data-close]').click()
    await page.locator('.tour').waitFor({ state: 'detached' })
  }

  await release(process.argv[2] || 'dist/demo', true)
  console.log('发布入口、错误与正确解锁、模拟灯控回读、卸载通过')

  const home = join(temp, 'sample'), packed = join(temp, 'release')
  cpSync('demo', home, { recursive: true })
  const homePath = join(home, 'config/home.json')
  const site = JSON.parse(read(homePath))
  site.aliases = { '客餐厅': 'Living' }
  site.areas.Living = site.areas['客餐厅']
  delete site.areas['客餐厅']
  for (const f of site.fixtures) if (f[2] === '客餐厅') f[2] = 'Living'
  writeFileSync(homePath, JSON.stringify(site))
  const tourPath = join(home, 'config/tour.json')
  const tour = JSON.parse(read(tourPath))
  for (const field of ['preview', 'file']) {
    const jpeg = await page.evaluate(preview => {
      const canvas = document.createElement('canvas')
      canvas.width = preview ? 128 : 256
      canvas.height = canvas.width / 2
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = preview ? '#3366cc' : '#ee2299'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/jpeg').split(',')[1]
    }, field === 'preview')
    const file = field + '.jpg'
    writeFileSync(join(home, file), Buffer.from(jpeg, 'base64'))
    tour.stations[0][field] = file
  }
  writeFileSync(tourPath, JSON.stringify(tour))
  const preview = join(temp, 'preview.html')
  for (const [command, out] of [['preview', preview], ['pack', packed]]) {
    execFileSync(process.env.PYTHON || 'python3', ['-B', 'pipeline/' + command + '.py', '--home', home, '--out', out])
  }
  assets.set(url + 'preview.html', preview)
  await page.goto(url + 'preview.html')
  await compare()
  console.log('本地预览全景对照通过')
  await release(packed, false)
  assert.deepEqual(errors, [])
  console.log('加密发布全景对照通过')
} finally {
  rmSync(temp, { recursive: true, force: true })
  await browser.close()
}
