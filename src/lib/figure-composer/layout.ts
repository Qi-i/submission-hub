import type { FigurePanel, FigureProject } from './types'
import { solveTiling } from '../ratioTiling.mjs'

interface GridPlacement {
  row: number
  column: number
  rowSpan: number
  colSpan: number
}

function gridDimensions(count: number, requestedColumns: number) {
  const columns = requestedColumns > 0
    ? requestedColumns
    : Math.max(1, Math.ceil(Math.sqrt(Math.max(1, count))))
  return { columns }
}

function normalizedSpan(value: number, max: number) {
  return Math.max(1, Math.min(max, Math.round(Number(value) || 1)))
}

/** Pack panels into the first available grid cells while respecting rowSpan/colSpan. */
export function buildGridPlacements(panels: FigurePanel[], columns: number): { placements: GridPlacement[]; rows: number } {
  const occupied: boolean[][] = []
  const placements: GridPlacement[] = []
  const ensureRows = (count: number) => {
    while (occupied.length < count) occupied.push(Array(columns).fill(false))
  }

  panels.forEach((panel, index) => {
    const colSpan = normalizedSpan(panel.colSpan, columns)
    const rowSpan = normalizedSpan(panel.rowSpan, 5)
    let placed = false

    for (let row = 0; !placed; row += 1) {
      ensureRows(row + rowSpan)
      for (let column = 0; column <= columns - colSpan; column += 1) {
        let free = true
        for (let r = row; r < row + rowSpan && free; r += 1) {
          for (let c = column; c < column + colSpan; c += 1) {
            if (occupied[r][c]) { free = false; break }
          }
        }
        if (!free) continue
        for (let r = row; r < row + rowSpan; r += 1) {
          for (let c = column; c < column + colSpan; c += 1) occupied[r][c] = true
        }
        placements[index] = { row, column, rowSpan, colSpan }
        placed = true
        break
      }
    }
  })

  return { placements, rows: Math.max(1, occupied.length) }
}

export function applyHeroRightStack(panels: FigurePanel[]) {
  return panels.map((panel, index) => {
    if (index === 0) return { ...panel, gridRow: 0, gridColumn: 0, rowSpan: 2, colSpan: 1 }
    if (index === 1) return { ...panel, gridRow: 0, gridColumn: 1, rowSpan: 1, colSpan: 1 }
    if (index === 2) return { ...panel, gridRow: 1, gridColumn: 1, rowSpan: 1, colSpan: 1 }
    const offset = index - 3
    return { ...panel, gridRow: 2 + Math.floor(offset / 2), gridColumn: offset % 2, rowSpan: 1, colSpan: 1 }
  })
}

function explicitHeroPlacements(panels: FigurePanel[]): { placements: GridPlacement[]; rows: number } {
  const placements = panels.map(panel => ({
    row: panel.gridRow,
    column: panel.gridColumn,
    rowSpan: Math.max(1, panel.rowSpan),
    colSpan: Math.max(1, panel.colSpan),
  }))
  const rows = Math.max(1, ...placements.map(item => item.row + item.rowSpan))
  return { placements, rows }
}

function desiredPanelHeight(panel: FigurePanel, width: number) {
  if (!panel.lockAspectRatio) return Math.max(20, panel.height)
  const ratio = panel.originalAspectRatio > 0 ? panel.originalAspectRatio : panel.width / Math.max(1, panel.height)
  return width / Math.max(0.0001, ratio)
}

export function applyGridLayout(project: FigureProject, preset = project.canvas.layoutPreset): FigureProject {
  if (!project.panels.length) return project
  if(preset==='ratio-slicing') return applyRatioSlicingLayout(project)

  let columns = preset === 'hero-right-stack'
    ? 2
    : gridDimensions(project.panels.length, preset === 'auto' ? 0 : project.canvas.gridColumns).columns
  columns = Math.max(1, Math.min(5, columns))

  const sourcePanels = preset === 'hero-right-stack'
    ? applyHeroRightStack(project.panels)
    : project.panels.map(panel => ({
      ...panel,
      rowSpan: normalizedSpan(panel.rowSpan, 5),
      colSpan: normalizedSpan(panel.colSpan, columns),
    }))

  const packed = preset === 'hero-right-stack' ? explicitHeroPlacements(sourcePanels) : buildGridPlacements(sourcePanels, columns)
  const { placements, rows } = packed

  const scale = Math.max(.25, Math.min(4, project.canvas.layoutScale / 100))
  const margin = Math.max(0, project.canvas.margin) * scale
  const gap = Math.max(0, project.canvas.gap) * scale
  const cellWidth = Math.max(100, project.canvas.panelWidth) * scale
  const canvasWidth = margin * 2 + cellWidth * columns + gap * Math.max(0, columns - 1)

  const panelWidths = placements.map(place => cellWidth * place.colSpan + gap * (place.colSpan - 1))
  const panelHeights = sourcePanels.map((panel, index) => desiredPanelHeight(panel, panelWidths[index]))
  const rowHeights = Array(rows).fill(0) as number[]

  placements.forEach((place, index) => {
    if (place.rowSpan === 1) rowHeights[place.row] = Math.max(rowHeights[place.row], panelHeights[index])
  })

  placements.forEach((place, index) => {
    if (place.rowSpan <= 1) return
    const current = rowHeights.slice(place.row, place.row + place.rowSpan).reduce((sum, height) => sum + height, 0) + gap * (place.rowSpan - 1)
    const deficit = panelHeights[index] - current
    if (deficit <= 0) return
    const extra = deficit / place.rowSpan
    for (let row = place.row; row < place.row + place.rowSpan; row += 1) rowHeights[row] += extra
  })

  const fallbackHeight = Math.max(20, cellWidth * .72)
  for (let row = 0; row < rowHeights.length; row += 1) if (rowHeights[row] <= 0) rowHeights[row] = fallbackHeight

  const rowTops: number[] = []
  let cursorY = margin
  rowHeights.forEach((height, row) => {
    rowTops[row] = cursorY
    cursorY += height + gap
  })

  const panels = sourcePanels.map((panel, index) => {
    const place = placements[index]
    return {
      ...panel,
      gridRow: place.row,
      gridColumn: place.column,
      rowSpan: place.rowSpan,
      colSpan: place.colSpan,
      x: margin + place.column * (cellWidth + gap),
      y: rowTops[place.row],
      width: panelWidths[index],
      height: panelHeights[index],
    }
  })

  const contentHeight = rowHeights.reduce((sum, height) => sum + height, 0) + gap * Math.max(0, rows - 1)
  return {
    ...project,
    canvas: {
      ...project.canvas,
      width: canvasWidth,
      height: contentHeight + margin * 2,
      layoutMode: 'grid',
      layoutPreset: preset,
      gridColumns: columns,
      gridRows: rows,
    },
    panels,
    updatedAt: new Date().toISOString(),
  }
}

export function autoWrapProject(project: FigureProject): FigureProject {
  if (!project.panels.length && !project.texts.length) return project
  const margin = Math.max(0, project.canvas.margin)
  const panelBounds = project.panels.map(panel => ({ left: panel.x, top: panel.y, right: panel.x + panel.width, bottom: panel.y + panel.height }))
  const textBounds = project.texts.map(text => ({
    left: text.x,
    top: text.y,
    right: text.x + Math.max(text.fontSize, text.text.length * text.fontSize * .62),
    bottom: text.y + text.fontSize * 1.25,
  }))
  const bounds = [...panelBounds, ...textBounds]
  const minX = Math.min(...bounds.map(item => item.left))
  const minY = Math.min(...bounds.map(item => item.top))
  const maxX = Math.max(...bounds.map(item => item.right))
  const maxY = Math.max(...bounds.map(item => item.bottom))
  const dx = margin - minX
  const dy = margin - minY
  const width = Math.max(1, maxX - minX + margin * 2)
  const height = Math.max(1, maxY - minY + margin * 2)

  return {
    ...project,
    canvas: { ...project.canvas, width, height, autoWrap: true },
    panels: project.panels.map(panel => ({ ...panel, x: panel.x + dx, y: panel.y + dy })),
    texts: project.texts.map(text => ({ ...text, x: text.x + dx, y: text.y + dy })),
    updatedAt: new Date().toISOString(),
  }
}

export const autoWrap = autoWrapProject

/** Explicit opt-in: scientific panels keep their order, actual aspect ratio and
 * asset bytes. No clipping, forced stretching, rasterization or label renumbering.
 * Coordinates are persisted, so all export formats and undo use the same geometry. */
export function applyRatioSlicingLayout(project:FigureProject):FigureProject{
  if(!project.panels.length)return project
  const scale=Math.max(.25,Math.min(4,project.canvas.layoutScale/100))
  const margin=Math.max(0,project.canvas.margin)*scale
  const gap=Math.max(0,project.canvas.gap)*scale
  const columns=Math.max(1,Math.min(5,Math.ceil(Math.sqrt(project.panels.length))))
  const width=Math.max(100,project.canvas.panelWidth)*scale*columns+gap*(columns-1)
  const ratio=project.exportSettings.physicalHeight&&project.exportSettings.physicalWidth
    ?project.exportSettings.physicalWidth/project.exportSettings.physicalHeight
    :Math.max(.5,Math.min(2.4,project.canvas.width/Math.max(1,project.canvas.height)))
  const result=solveTiling(project.panels.map(panel=>({
    id:panel.id,ratio:panel.originalAspectRatio>0?panel.originalAspectRatio:panel.width/Math.max(1,panel.height),
  })),{width,targetAspect:ratio,gap,balance:.85,iterations:200})
  const byId=new Map(result.rects.map(rect=>[rect.id,rect]))
  const panels=project.panels.map((panel,index)=>{
    const rect=byId.get(panel.id)!
    return {...panel,x:margin+rect.x,y:margin+rect.y,width:rect.width,height:rect.height,
      lockAspectRatio:true,fit:'contain' as const,gridRow:Math.floor(index/columns),gridColumn:index%columns,rowSpan:1,colSpan:1}
  })
  return {...project,panels,canvas:{...project.canvas,width:result.width+margin*2,height:result.height+margin*2,
    layoutMode:'grid',layoutPreset:'ratio-slicing',gridColumns:columns,gridRows:Math.ceil(panels.length/columns)},updatedAt:new Date().toISOString()}
}
