import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const file = resolve(process.argv[2])
const demo = file === resolve('dist/demo/preview.html')
const out = dirname(file)
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH }
  : existsSync(chromium.executablePath()) ? { executablePath: chromium.executablePath() } : { channel: 'chrome' })
const errors = []
async function check(width, height, name) {
  const phone = width <= 600
  const page = await browser.newPage({ viewport: { width, height }, isMobile: phone, hasTouch: phone,
    reducedMotion: phone ? 'reduce' : 'no-preference', colorScheme: name === 'tablet' ? 'dark' : 'light' })
  page.setDefaultTimeout(12000)
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 600)) })
  page.on('pageerror', e => errors.push(e.message))
  await page.route(/^https?:/, route => { errors.push('预览尝试访问网络'); return route.abort() })
  const find = s => page.locator(s)
  const press = async s => phone ? find(s).tap() : find(s).click()
  const shot = async suffix => {
    // Wait for the camera to settle before saving a review image.
    await page.waitForTimeout(phone ? 160 : 700)
    await page.screenshot({ path: out + '/' + name + suffix + '.png' })
  }
  try {
    await page.goto(pathToFileURL(file).href)
    await find('#scene canvas').waitFor()
    await find('#loading').waitFor({ state: 'hidden' })
    const rect = await find('#scene').boundingBox()
    assert.ok(rect.width > 180 && rect.height > 160)
    assert.ok(await find('main').evaluate(m => m.scrollWidth <= m.clientWidth + 1))
    if (demo) {
      assert.equal(await find('#panel article').count(), 12)
      assert.equal(await find('button[data-energy]').count(), 4)
      assert.equal(await find('#sunTime').isVisible(), true)
      assert.equal(await find('.sun-readout small').innerText(), '模拟')
      assert.match(await find('.sun-clock').innerText(), /^1[01234]:/)
    }
    await shot('')
    await press('[data-act=view]')
    assert.equal(await find('#scene').getAttribute('data-view'), 'perspective')
    await shot('-3d')
    await press('[data-act=view]')
    if (await find('[data-act=tour]').isVisible()) {
      await press('[data-act=tour]')
      await find('.tour[data-ready=true]').waitFor()
      await press('.tour footer button:last-child')
      await page.keyboard.press('ArrowRight')
      await shot('-tour')
      await press('.tour [data-close]')
      await find('.tour').waitFor({ state: 'detached' })
    }
    if (phone) {
      const grip = find('.drawer-handle')
      await grip.tap()
      assert.equal(await grip.getAttribute('aria-expanded'), 'false')
      await grip.tap()
      assert.equal(await grip.getAttribute('aria-expanded'), 'true')
      assert.equal(await find('#panel.single').count(), 0, '抽屉展开时不应误选设备')
      if (demo) assert.equal(await find('#panel [data-do=power][data-value=off]').count(), 6)
    }
    if (await find('#rooms option').count() > 1) {
      await find('#rooms').selectOption({ index: 1 })
      assert.ok(await find('#summary .scope').isVisible())
      await press('#summary .scope')
    }
    if (!demo) return
    await press('[data-filter="照明"]')
    assert.equal(await find('#list article').count(), 6)
    await press('[data-pick="LivingLight"]')
    await find('#bubble').waitFor()
    const power = '#panel [data-do=power]'
    assert.equal(await find(power).getAttribute('data-value'), 'off')
    await press(power)
    await find('#panel [data-do=power][data-value=on]').waitFor()
    await press(power)
    await find('#panel [data-do=power][data-value=off]').waitFor()
    await find('#panel [data-do=brightness]').press('ArrowLeft')
    await find('#panel label:has([data-do=brightness]) output').getByText('74 %').waitFor()
    await press('#panel [data-act=dismiss]')
    await find('#kinds').selectOption('全部')
    await press('[data-pick=LivingState]')
    assert.equal(await find('#panel [data-do]').count(), 0)
    await press('#panel [data-act=dismiss]')
    await press('[data-pick=LivingBlind]')
    await press('#panel [data-do=close]')
    await find('#panel .back small').getByText('开度 0%').waitFor()
    await press('#panel [data-act=dismiss]')
    await find('#sunTime').press('Home')
    await find('main.night').waitFor()
    await press('.sun-reset')
    await find('main:not(.night)').waitFor()
    await press('button[data-energy=home]')
    await press('.usage-link:not(.daily-link)')
    await find('dialog.usage-sheet[open] .ud-expand').first().click()
    assert.ok(await find('.ud-grid').isVisible())
    await press('[data-scale=year]')
    await press('.ud-close')
    await press('[aria-label="关闭能源详情"]')
    await press('[data-act=full]')
    await find('main.immersive').waitFor()
    await press('[data-act=full]')
  } finally {
    await page.close()
    if (errors.length) console.error(errors)
  }
}
try {
  for (const view of [[1360,850,'desktop'],[800,1050,'tablet'],[390,844,'mobile']]) {
    await check(...view)
    assert.deepEqual(errors, [])
    console.log(view[2] + ' 通过')
  }
} finally { await browser.close() }
