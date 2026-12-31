import { baseUrl, launchBrowser } from './local-browser.mjs'
const browser = await launchBrowser()
const failures = []
const details = []
const fail = message => failures.push(message)

async function openPage(ui, view, viewport = { width: 1680, height: 1050 }) {
  const page = await browser.newPage({ viewport })
  await page.goto(`${baseUrl}?view=${view}&theme=light&ui=${ui}`, { waitUntil: 'domcontentloaded' })
  await page.locator("html[data-visual-ready='true'] .app-header").waitFor({ state: 'visible', timeout: 45000 })
  await page.waitForTimeout(450)
  return page
}

async function activeStyle(page, key) {
  return page.evaluate(currentKey => {
    const button = document.querySelector(`button[data-main-nav-key='${currentKey}']`)
    if (!button) return null
    const style = getComputedStyle(button)
    return {
      color: style.color,
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      borderColor: style.borderColor,
      borderRadius: style.borderRadius,
      boxShadow: style.boxShadow,
      height: button.getBoundingClientRect().height,
      width: button.getBoundingClientRect().width,
    }
  }, key)
}

function compareStyles(ui, left, right, properties) {
  if (!left || !right) {
    fail(`${ui}: 无法读取同级导航样式`)
    return
  }
  for (const property of properties) {
    if (left[property] !== right[property]) fail(`${ui}: 期刊中心 ${property} 与同级按钮不一致`)
  }
}

const dashboard = await openPage('luminous-x', 'dashboard')
try {
  const geometry = await dashboard.evaluate(() => {
    const rect = selector => document.querySelector(selector)?.getBoundingClientRect().toJSON() || null
    const labels = Array.from(document.querySelectorAll('.header-utility-grid > button, .header-utility-grid > .project-feedback .project-feedback-trigger'))
      .filter(element => {
        const style = getComputedStyle(element)
        const bounds = element.getBoundingClientRect()
        return style.display !== 'none' && style.visibility !== 'hidden' && bounds.width > 0 && bounds.height > 0
      })
      .map(element => (element.textContent || '').replace(/\s+/g, '').trim())
    return {
      labels,
      theme: rect(".header-utility-grid > button[data-utility-key='theme']"),
      settings: rect(".header-utility-grid > button[data-utility-key='settings']"),
      imported: rect(".header-utility-grid > button[data-utility-key='import']"),
      exported: rect(".header-utility-grid > button[data-utility-key='export']"),
      feedback: rect('.project-feedback-trigger'),
      utility: rect('.header-utility-grid'),
      primary: rect('.lx-new-paper'),
      filter: rect('.header-toolbox'),
    }
  })

  for (const label of ['主题', '设置', '导入', '导出', '反馈']) {
    if (!geometry.labels.some(item => item.includes(label))) fail(`luminous-x/dashboard: 工具区缺少“${label}”文字`)
  }
  if (!geometry.imported || !geometry.exported || Math.abs(geometry.imported.top - geometry.exported.top) > 1) fail('luminous-x/dashboard: 导入与导出未处于同一行')
  if (!geometry.feedback || !geometry.utility || geometry.feedback.width < geometry.utility.width - 2) fail('luminous-x/dashboard: 项目反馈按钮未填满工具区空白行')
  if (!geometry.primary || !geometry.filter || geometry.primary.bottom > geometry.filter.top + 1) fail('luminous-x/dashboard: 新建投稿未移动到检索筛选上方')

  const trigger = dashboard.getByRole('button', { name: '项目与反馈' })
  await trigger.click()
  const menu = dashboard.locator('.project-feedback-menu')
  await menu.waitFor({ state: 'visible', timeout: 10000 })
  const popup = await dashboard.evaluate(() => {
    const menu = document.querySelector('.project-feedback-menu')?.getBoundingClientRect()
    const trigger = document.querySelector('.project-feedback-trigger')?.getBoundingClientRect()
    return menu && trigger ? { menu: menu.toJSON(), trigger: trigger.toJSON(), viewport: { width: window.innerWidth, height: window.innerHeight } } : null
  })
  if (!popup) fail('luminous-x/dashboard: 项目与反馈弹窗未渲染')
  else {
    if (popup.menu.top < 0 || popup.menu.left < 0 || popup.menu.right > popup.viewport.width || popup.menu.bottom > popup.viewport.height) fail('luminous-x/dashboard: 项目与反馈弹窗仍被视口裁切')
    if (popup.menu.bottom > popup.trigger.top + 2) fail('luminous-x/dashboard: 项目与反馈弹窗未向上展开')
  }
  details.push(`dashboard utility labels=${geometry.labels.join('|')}`)
} catch (error) {
  fail(`luminous-x/dashboard: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  await dashboard.close()
}

const preparationX = await openPage('luminous-x', 'preparation')
try {
  const portal = preparationX.locator('.prep-command-bar-portal:visible').first()
  await portal.waitFor({ state: 'visible', timeout: 10000 })
  const primary = portal.locator('.prep-command-primary:visible').first()
  await primary.waitFor({ state: 'visible', timeout: 10000 })
  const initial = (await primary.textContent() || '').replace(/\s+/g, '')
  if (!initial.includes('新建草稿')) fail(`luminous-x/preparation: 总览主操作错误（${initial}）`)
  if (await preparationX.locator('.header-context-primary').count()) fail('luminous-x/preparation: 已退役的动态主操作代理仍存在')

  const portalGeometry = await portal.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const slot = element.closest('.lx-preparation-actions-slot')?.getBoundingClientRect()
    return { rect: rect.toJSON(), slot: slot?.toJSON() || null, overflow: element.scrollWidth - element.clientWidth }
  })
  if (!portalGeometry.slot) fail('luminous-x/preparation: React 页面操作未挂载到 Luminous X 控制栏')
  else if (portalGeometry.rect.left < portalGeometry.slot.left - 1 || portalGeometry.rect.right > portalGeometry.slot.right + 1) fail('luminous-x/preparation: 页面操作越出 Luminous X 控制栏')
  if (portalGeometry.overflow > 2) fail(`luminous-x/preparation: 页面操作横向溢出 ${portalGeometry.overflow}px`)

  const preparationActive = await activeStyle(preparationX, 'preparation')
  await preparationX.locator("button[data-main-nav-key='journals']").click()
  await preparationX.locator('.journal-center-workspace').waitFor({ state: 'visible', timeout: 15000 })
  const journalPrimary = preparationX.locator('.journal-center-toolbar__actions > button.primary:visible').first()
  await journalPrimary.waitFor({ state: 'visible', timeout: 10000 })
  const journalLabel = (await journalPrimary.textContent() || '').replace(/\s+/g, '')
  if (!journalLabel.includes('新增期刊')) fail(`luminous-x/journals: 期刊中心主操作错误（${journalLabel}）`)
  const journalActive = await activeStyle(preparationX, 'journals')
  compareStyles('luminous-x active navigation', journalActive, preparationActive, ['color', 'backgroundColor', 'backgroundImage', 'borderColor', 'borderRadius', 'boxShadow', 'height', 'width'])
  details.push(`luminous-x preparation primary=${initial}; journal primary=${journalLabel}`)
} catch (error) {
  fail(`luminous-x/preparation: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  await preparationX.close()
}

const preparationLuminous = await openPage('luminous', 'preparation')
try {
  const railGeometry = await preparationLuminous.evaluate(() => {
    const rail = document.querySelector('.prep-command-bar .preparation-business-rail')
    if (!rail) return null
    const buttons = Array.from(rail.querySelectorAll(':scope > button')).map(element => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()
      return {
        key: element.getAttribute('data-section-key'),
        display: style.display,
        visibility: style.visibility,
        pointerEvents: style.pointerEvents,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        backgroundImage: style.backgroundImage,
      }
    })
    return { buttons, rail: rail.getBoundingClientRect().toJSON(), overflow: rail.scrollWidth - rail.clientWidth }
  })

  if (!railGeometry || railGeometry.buttons.length !== 5) fail(`luminous/preparation: 核心工作区可见按钮数量错误（${railGeometry?.buttons.length ?? 0}）`)
  else {
    const tops = railGeometry.buttons.map(item => item.top)
    const heights = railGeometry.buttons.map(item => item.height)
    if (Math.max(...tops) - Math.min(...tops) > 1) fail('luminous/preparation: 五个核心工作区未处于同一行')
    if (Math.max(...heights) - Math.min(...heights) > 1 || Math.max(...heights) > 36) fail(`luminous/preparation: 核心工作区按钮高度异常（${heights.join(', ')}）`)
    for (const item of railGeometry.buttons) {
      if (item.display === 'none' || item.visibility === 'hidden' || item.pointerEvents === 'none') fail(`luminous/preparation: ${item.key} 核心工作区不可交互`)
      if (item.backgroundImage !== 'none') fail(`luminous/preparation: ${item.key} 仍使用装饰性渐变背景`)
    }
    if (railGeometry.rail.height > 44) fail(`luminous/preparation: 核心工作区 rail 高度异常（${railGeometry.rail.height}px）`)
    if (railGeometry.overflow > 2) fail(`luminous/preparation: 核心工作区 rail 横向溢出 ${railGeometry.overflow}px`)
  }

  const routes = ['paper', 'materials', 'match', 'check']
  for (const section of routes) {
    await preparationLuminous.locator(`.preparation-business-rail > button[data-section-key='${section}']`).click()
    await preparationLuminous.locator(`.preparation-workspace[data-section='${section}']`).waitFor({ state: 'visible', timeout: 10000 })
    if (section === 'match') await preparationLuminous.locator('.journal-match-layout').waitFor({ state: 'visible', timeout: 10000 })
    await preparationLuminous.locator(".preparation-business-rail > button[data-section-key='overview']").click()
    await preparationLuminous.locator(".preparation-workspace[data-section='overview']").waitFor({ state: 'visible', timeout: 10000 })
  }

  const figureEntry = preparationLuminous.locator('.prep-figure-tool-entry:visible').first()
  await figureEntry.waitFor({ state: 'visible', timeout: 10000 })
  await figureEntry.click()
  await preparationLuminous.locator('.figure-composer').waitFor({ state: 'visible', timeout: 10000 })
  await preparationLuminous.getByRole('button', { name: /返回投稿准备/ }).click()
  await preparationLuminous.locator(".preparation-workspace[data-section='overview']").waitFor({ state: 'visible', timeout: 10000 })

  const preparationActive = await activeStyle(preparationLuminous, 'preparation')
  await preparationLuminous.locator("button[data-main-nav-key='journals']").click()
  await preparationLuminous.locator('.journal-center-workspace').waitFor({ state: 'visible', timeout: 15000 })
  const journalActive = await activeStyle(preparationLuminous, 'journals')
  compareStyles('luminous active navigation', journalActive, preparationActive, ['color', 'backgroundColor', 'backgroundImage', 'borderColor', 'borderRadius', 'boxShadow', 'height'])
  details.push('luminous compact business rail, Journal Match workspace and Figure Composer entry remain clickable')
} catch (error) {
  fail(`luminous/preparation: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  await preparationLuminous.close()
}

await browser.close()
if (failures.length) {
  console.error('Header action coherence regression check failed:')
  failures.forEach(item => console.error(`- ${item}`))
  process.exit(1)
}
console.log('Header action coherence regression check passed.')
details.forEach(item => console.log(`- ${item}`))
