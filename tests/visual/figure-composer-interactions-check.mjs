import { chromium } from 'playwright'

const baseUrl = process.env.SUBMISSION_VISUAL_URL || 'http://127.0.0.1:4174/tests/visual/index.html'
const browser = await chromium.launch({ headless: true, ...(process.env.SUBMISSION_BROWSER_EXE ? { executablePath: process.env.SUBMISSION_BROWSER_EXE } : {}) })
const failures = []
const fail = message => failures.push(message)

const svg = (width, height, label) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="white"/><rect x="8" y="8" width="${width - 16}" height="${height - 16}" fill="none" stroke="black"/><text x="20" y="40" font-size="24">${label}</text></svg>`)

async function openComposer(page) {
  await page.goto(`${baseUrl}?view=preparation&theme=light&ui=luminous`, { waitUntil: 'domcontentloaded' })
  await page.locator("html[data-visual-ready='true'] .preparation-workspace").waitFor({ state: 'visible', timeout: 45000 })
  await page.locator(".preparation-business-rail > button[data-section-key='paper']").click()
  await page.locator(".preparation-workspace[data-section='paper']").waitFor({ state: 'visible', timeout: 10000 })
  await page.locator('.prep-figure-tool-entry:visible').first().click()
  await page.locator('.figure-composer').waitFor({ state: 'visible', timeout: 10000 })
}

try {
  const page = await browser.newPage({ viewport: { width: 1680, height: 1050 } })
  await page.addInitScript(() => {
    const resetKey = 'submission-hub.figure-composer.panes.test-reset'
    if (!sessionStorage.getItem(resetKey)) {
      localStorage.removeItem('submission-hub.figure-composer.panes')
      sessionStorage.setItem(resetKey, '1')
    }
    localStorage.removeItem('submission-hub.figure-composer.toolbar')
    localStorage.removeItem('submission-hub.figure-composer.toolbar.v2')
    localStorage.removeItem('submission-hub.figure-composer.toolbar.v3')
    localStorage.removeItem('submission-hub.figure-composer.toolbar.v4')
  })
  await openComposer(page)

  const identity = await page.locator('.figure-composer__identity').evaluate(element => ({
    name: (element.querySelector('[aria-label="工程名称"]') instanceof HTMLInputElement ? element.querySelector('[aria-label="工程名称"]').value : ''),
    description: element.querySelector('p')?.textContent?.trim() || '',
  }))
  const projectNameInput = page.getByLabel('工程名称', { exact: true })
  const projectName = await projectNameInput.inputValue()
  if (identity.name !== '未命名组图' || projectName !== '未命名组图') fail(`neutral project identity was lost (${identity.name} / ${projectName})`)
  if (/Figure\s*1|Supplementary\s*Figure|论文|manuscript/i.test(`${identity.name} ${projectName}`)) fail('new project is polluted by manuscript/publication identity')
  if (/Figure\s*1|Supplementary\s*Figure/i.test(identity.description)) fail(`default description exposes a generated publication number: ${identity.description}`)
  if (!(await projectNameInput.isVisible())) fail('project name is not directly editable in the top-left identity area')

  const firstSection = await page.locator('.figure-composer__left > .figure-composer__section').first().locator('.figure-composer__section-title strong').textContent()
  if (firstSection?.trim() !== '图片与图层') fail(`left rail does not start with 图片与图层 (${firstSection})`)
  const localDraftNote = await page.locator('.figure-composer__local-save-note').textContent()
  if (!/IndexedDB/.test(localDraftNote || '') || !/不会上传/.test(localDraftNote || '')) fail(`local draft semantics are unclear (${localDraftNote})`)

  const gridNumbers = page.locator('.figure-composer__grid-number')
  const gridNumberGeometry = []
  for (let index = 0; index < await gridNumbers.count(); index += 1) {
    const box = await gridNumbers.nth(index).boundingBox()
    if (box) gridNumberGeometry.push(box)
  }
  if (gridNumberGeometry.length !== 2 || gridNumberGeometry.some(box => box.width > 52 || box.height > 31)) fail(`row/column inputs are not compact (${JSON.stringify(gridNumberGeometry)})`)

  const fileInput = page.locator('.figure-composer__left input[type="file"]')
  await fileInput.setInputFiles([
    { name: 'panel-a.svg', mimeType: 'image/svg+xml', buffer: svg(640, 400, 'A') },
    { name: 'panel-b.svg', mimeType: 'image/svg+xml', buffer: svg(640, 400, 'B') },
  ])
  await page.locator('.figure-composer__layer').nth(1).waitFor({ state: 'visible', timeout: 10000 })
  if (await page.locator('.figure-composer__layer').count() !== 2) fail('two imported SVGs did not produce two figure layers')

  const layout = page.locator('.figure-composer__global-layout')
  const widthInput = layout.getByLabel('单图宽度', { exact: true })
  const gapInput = layout.getByLabel('图间距', { exact: true })
  await widthInput.fill('320')
  await gapInput.fill('24')
  await page.waitForTimeout(250)

  const layers = page.locator('.figure-composer__layer-main')
  await layers.nth(0).click()
  const inspector = page.locator('.figure-composer__inspector')
  const widthA = Number(await inspector.getByRole('spinbutton', { name: 'W', exact: true }).inputValue())
  const xA = Number(await inspector.getByRole('spinbutton', { name: 'X', exact: true }).inputValue())
  await layers.nth(1).click()
  const widthB = Number(await inspector.getByRole('spinbutton', { name: 'W', exact: true }).inputValue())
  const xB = Number(await inspector.getByRole('spinbutton', { name: 'X', exact: true }).inputValue())
  if (Math.abs(widthA - 320) > 1 || Math.abs(widthB - 320) > 1) fail(`global single-panel width did not reflow imported panels (${widthA}, ${widthB})`)
  if (Math.abs((xB - xA) - 344) > 3) fail(`24px gap was not reflected in panel geometry (x delta ${xB - xA}, expected ~344)`)

  await page.getByRole('button', { name: '全选', exact: true }).click()
  if (!/已选\s*2/.test(await page.locator('.figure-composer__selection-count').textContent() || '')) fail('select-all did not select both panels')
  await page.getByRole('button', { name: '清空选择', exact: true }).click()
  if (!/未选择/.test(await page.locator('.figure-composer__selection-count').textContent() || '')) fail('clear selection did not clear both panels')

  const canvas = page.locator('.figure-composer__canvas')
  const canvasBox = await canvas.boundingBox()
  if (!canvasBox) throw new Error('Figure Composer canvas is not measurable')
  await page.mouse.move(canvasBox.x + 3, canvasBox.y + 3)
  await page.mouse.down()
  await page.mouse.move(canvasBox.x + canvasBox.width - 3, canvasBox.y + canvasBox.height - 3, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(120)
  if (!/已选\s*2/.test(await page.locator('.figure-composer__selection-count').textContent() || '')) fail('marquee drag did not select both panels')

  const alignCluster = page.locator('[data-tool-cluster="align"]')
  if ((await alignCluster.getAttribute('aria-expanded')) !== 'false') fail('alignment cluster should default collapsed to preserve toolbar space')
  await alignCluster.getByTitle('展开对齐').click()
  if (await alignCluster.getByTitle('左对齐').isDisabled()) fail('alignment controls remain disabled after multi-select')

  const labels = page.locator('.figure-composer__global-labels')
  const globalLabelStyle = labels.getByLabel('标签样式', { exact: true })
  const globalLabelPosition = labels.getByLabel('标签位置', { exact: true })
  const globalLabelFontSize = labels.getByLabel('标签字号', { exact: true })
  await globalLabelFontSize.fill('')
  if (await globalLabelFontSize.inputValue() !== '') fail('global label font-size input cannot be cleared before retyping')
  await globalLabelFontSize.fill('26')
  await globalLabelFontSize.blur()
  if (await globalLabelFontSize.inputValue() !== '26') fail(`global label font-size input did not accept a full replacement (${await globalLabelFontSize.inputValue()})`)
  const labelControlFonts = await labels.locator('select').evaluateAll(elements => elements.map(element => parseFloat(getComputedStyle(element).fontSize)))
  const peerControlFont = await page.locator('.figure-composer__global-layout select').first().evaluate(element => parseFloat(getComputedStyle(element).fontSize))
  // The requirement is parity with same-level layout controls, not making
  // all labels smaller than the application's later 12px workbench scale.
  if (labelControlFonts.length !== 4 || peerControlFont < 11.5 || peerControlFont > 13 ||
      labelControlFonts.some(value => Math.abs(value - peerControlFont) > .25)) {
    fail(`global label selects differ from layout controls (${labelControlFonts.join(', ')}; peer ${peerControlFont})`)
  }
  await globalLabelStyle.selectOption('A')
  await globalLabelPosition.selectOption('top-right')
  await labels.getByRole('button', { name: '标签应用到全部', exact: true }).click()
  await layers.nth(0).click()
  const panelLabelStyle = await inspector.locator('label', { hasText: /^标签/ }).locator('select').first().inputValue()
  if (panelLabelStyle !== 'A') fail(`global label style did not propagate to panels (${panelLabelStyle})`)

  const viewport = page.locator('.figure-composer__canvas-viewport')
  await page.getByRole('button', { name: /适配画布/ }).click()
  await page.waitForTimeout(120)
  const viewportBox = await viewport.boundingBox()
  const fittedCanvasBox = await canvas.boundingBox()
  if (!viewportBox || !fittedCanvasBox) throw new Error('fit-canvas geometry is not measurable')
  if (fittedCanvasBox.width > viewportBox.width - 8 || fittedCanvasBox.height > viewportBox.height - 8) fail(`fit canvas still exceeds viewport (${fittedCanvasBox.width}×${fittedCanvasBox.height} vs ${viewportBox.width}×${viewportBox.height})`)
  const fittedZoom = Number((await page.locator('.figure-composer__zoom-value').textContent() || '0').replace('%', ''))
  await page.getByTitle('放大视图', { exact: true }).click()
  await page.waitForTimeout(250)
  const zoomAfterManualIncrease = Number((await page.locator('.figure-composer__zoom-value').textContent() || '0').replace('%', ''))
  if (zoomAfterManualIncrease <= fittedZoom + 5) fail(`manual zoom snapped back to fitted view (${fittedZoom}% -> ${zoomAfterManualIncrease}%)`)

  const statusBox = await page.locator('.figure-composer__status').boundingBox()
  const composerBox = await page.locator('.figure-composer').boundingBox()
  if (!statusBox || !composerBox) throw new Error('Figure Composer status geometry is not measurable')
  if (statusBox.y + statusBox.height > 1050 || statusBox.y + statusBox.height > composerBox.y + composerBox.height + 1) fail(`bottom status rail is clipped (${JSON.stringify(statusBox)})`)

  await projectNameInput.fill('测试组图')
  await page.getByRole('button', { name: '保存工程名称', exact: true }).click()
  await page.locator('.figure-composer__status').filter({ hasText: '测试组图' }).waitFor({ state: 'visible', timeout: 10000 })
  const downloadPromise = page.waitForEvent('download')
  await page.locator('.figure-composer__header-actions button.primary').click()
  const download = await downloadPromise
  const suggestedFilename = download.suggestedFilename()
  if (!/^测试组图_\d{8}_01\.png$/.test(suggestedFilename)) fail(`unexpected default export filename: ${suggestedFilename}`)
  if (await page.locator('.figure-composer__project-list > button').count() < 1) fail('saved project is not discoverable from the local draft library')

  const left = page.locator('.figure-composer__left')
  const right = page.locator('.figure-composer__right')
  const splitters = page.locator('.figure-composer__splitter')
  const before = {
    left: (await left.boundingBox())?.width || 0,
    right: (await right.boundingBox())?.width || 0,
  }
  const leftSplitter = await splitters.nth(0).boundingBox()
  const rightSplitter = await splitters.nth(1).boundingBox()
  if (!leftSplitter || !rightSplitter) throw new Error('Figure Composer splitters are not measurable')

  await page.mouse.move(leftSplitter.x + leftSplitter.width / 2, leftSplitter.y + 120)
  await page.mouse.down()
  await page.mouse.move(leftSplitter.x + leftSplitter.width / 2 + 54, leftSplitter.y + 120, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(120)

  const movedRightSplitter = await splitters.nth(1).boundingBox()
  if (!movedRightSplitter) throw new Error('right splitter disappeared after left resize')
  await page.mouse.move(movedRightSplitter.x + movedRightSplitter.width / 2, movedRightSplitter.y + 120)
  await page.mouse.down()
  await page.mouse.move(movedRightSplitter.x + movedRightSplitter.width / 2 - 42, movedRightSplitter.y + 120, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(180)

  const after = {
    left: (await left.boundingBox())?.width || 0,
    right: (await right.boundingBox())?.width || 0,
  }
  if (after.left < before.left + 35) fail(`left splitter drag did not resize pane (${before.left} -> ${after.left})`)
  if (after.right < before.right + 25) fail(`right splitter drag did not resize pane (${before.right} -> ${after.right})`)

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('submission-hub.figure-composer.panes') || 'null'))
  if (!stored || Math.abs(stored.left - after.left) > 3 || Math.abs(stored.right - after.right) > 3) fail(`pane widths were not persisted (${JSON.stringify(stored)} vs ${JSON.stringify(after)})`)

  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator("html[data-visual-ready='true'] .preparation-workspace").waitFor({ state: 'visible', timeout: 45000 })
  await page.locator(".preparation-business-rail > button[data-section-key='paper']").click()
  await page.locator('.prep-figure-tool-entry:visible').first().click()
  await page.locator('.figure-composer').waitFor({ state: 'visible', timeout: 10000 })
  const restored = {
    left: Number(await page.locator('.figure-composer__splitter').nth(0).getAttribute('aria-valuenow')),
    right: Number(await page.locator('.figure-composer__splitter').nth(1).getAttribute('aria-valuenow')),
  }
  if (Math.abs(restored.left - stored.left) > 1 || Math.abs(restored.right - stored.right) > 1) fail(`pane widths did not survive reload (${JSON.stringify(restored)} vs ${JSON.stringify(stored)})`)

  let promptMessage = ''
  page.once('dialog', async dialog => {
    promptMessage = dialog.message()
    await dialog.accept('命名测试工程')
  })
  await page.locator('.figure-composer__header-actions').getByRole('button', { name: '新建', exact: true }).click()
  await page.getByLabel('工程名称', { exact: true }).waitFor({ state: 'visible' })
  if (await page.getByLabel('工程名称', { exact: true }).inputValue() !== '命名测试工程') fail('new-project naming prompt did not set the project name')
  if (!/工程名称/.test(promptMessage)) fail(`new-project prompt does not ask for a project name (${promptMessage})`)

  console.log(JSON.stringify({ failures, identity, firstSection, gridNumberGeometry, widthA, widthB, xA, xB, fittedZoom, zoomAfterManualIncrease, suggestedFilename, statusBox, before, after, stored, restored, promptMessage }, null, 2))
  await page.close()
} finally {
  await browser.close()
}

if (failures.length) throw new Error(failures.join(' | '))
