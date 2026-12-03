import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { automaticPanelLabel, type FigurePanel, type FigureProject, type FigureSnapGuide, type RuntimeFigureAsset } from '../../lib/figure-composer/types'
import type { FigureInteractionMode } from './FigureToolbar'
import { planPreviewRaster } from '../../lib/figure-composer/preview-raster'

type DragState = {
  kind: 'panel'
  id: string
  dx: number
  dy: number
} | {
  kind: 'text'
  id: string
  dx: number
  dy: number
} | {
  kind: 'marquee'
  startX: number
  startY: number
  currentX: number
  currentY: number
  additive: boolean
} | {
  kind: 'pan'
  startClientX: number
  startClientY: number
  startScrollLeft: number
  startScrollTop: number
} | null

type MarqueeDrag = Extract<NonNullable<DragState>, { kind: 'marquee' }>

interface Props {
  project: FigureProject
  assets: Map<string, RuntimeFigureAsset>
  zoom: number
  guides: FigureSnapGuide[]
  interactionMode: FigureInteractionMode
  viewportRef?: RefObject<HTMLDivElement>
  onSelectPanel: (id: string, mode: 'replace' | 'toggle' | 'range') => void
  onSelectPanels: (ids: string[], mode: 'replace' | 'add') => void
  onSelectText: (id: string) => void
  onClearSelection: () => void
  onMovePanel: (id: string, x: number, y: number) => void
  onMoveText: (id: string, x: number, y: number) => void
  onFinishMove: () => void
}

function pointFor(event: ReactPointerEvent<HTMLCanvasElement>, project: FigureProject) {
  const rect = event.currentTarget.getBoundingClientRect()
  return {
    x: (event.clientX - rect.left) * project.canvas.width / Math.max(1, rect.width),
    y: (event.clientY - rect.top) * project.canvas.height / Math.max(1, rect.height),
  }
}

function hitPanel(panels: FigurePanel[], x: number, y: number) {
  return [...panels].reverse().find(panel => x >= panel.x && x <= panel.x + panel.width && y >= panel.y && y <= panel.y + panel.height) || null
}

function marqueeBounds(drag: MarqueeDrag) {
  return {
    left: Math.min(drag.startX, drag.currentX),
    top: Math.min(drag.startY, drag.currentY),
    right: Math.max(drag.startX, drag.currentX),
    bottom: Math.max(drag.startY, drag.currentY),
  }
}

export default function FigureCanvas({ project, assets, zoom, guides, interactionMode, viewportRef, onSelectPanel, onSelectPanels, onSelectText, onClearSelection, onMovePanel, onMoveText, onFinishMove }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fallbackViewportRef = useRef<HTMLDivElement>(null)
  const activeViewportRef = viewportRef || fallbackViewportRef
  const dragRef = useRef<DragState>(null)
  const [marquee, setMarquee] = useState<MarqueeDrag | null>(null)
  const [imageVersion, setImageVersion] = useState(0)
  const imageCache = useRef(new Map<string, { url: string; image: HTMLImageElement; ready: boolean }>())

  useEffect(() => {
    // Keep a single pending/decoded image for each unchanged source, even
    // when another asset is added or a project is edited during a decode.
    for (const [id, entry] of imageCache.current) {
      if (assets.get(id)?.objectUrl !== entry.url) {
        entry.image.onload = null
        entry.image.onerror = null
        imageCache.current.delete(id)
      }
    }
    for (const asset of assets.values()) {
      if (imageCache.current.has(asset.id)) continue
      const image = new Image()
      const entry = { url: asset.objectUrl, image, ready: false }
      imageCache.current.set(asset.id, entry)
      image.decoding = 'async'
      image.onload = () => {
        if (imageCache.current.get(asset.id) !== entry) return
        entry.ready = true
        setImageVersion(value => value + 1)
      }
      image.onerror = () => {
        if (imageCache.current.get(asset.id) !== entry) return
        entry.ready = false
        setImageVersion(value => value + 1)
      }
      image.src = asset.objectUrl
    }
  }, [assets])

  useEffect(() => () => {
    for (const entry of imageCache.current.values()) {
      entry.image.onload = null
      entry.image.onerror = null
    }
    imageCache.current.clear()
  }, [])

  const selected = useMemo(() => new Set(project.selectedPanelIds), [project.selectedPanelIds])

  useEffect(() => {
    void imageVersion
    const canvas = canvasRef.current
    if (!canvas) return
    // Only the latest committed geometry is rendered in a browser frame.
    // Reuse the bitmap allocation until the viewport raster size changes.
    const frame = requestAnimationFrame(() => {
      const raster = planPreviewRaster(project.canvas.width, project.canvas.height, zoom, window.devicePixelRatio || 1)
      if (canvas.width !== raster.width) canvas.width = raster.width
      if (canvas.height !== raster.height) canvas.height = raster.height
      const context = canvas.getContext('2d')
      if (!context) return
      context.setTransform(raster.scaleX, 0, 0, raster.scaleY, 0, 0)
      context.clearRect(0, 0, project.canvas.width, project.canvas.height)
      context.fillStyle = project.canvas.background
      context.fillRect(0, 0, project.canvas.width, project.canvas.height)

      project.panels.forEach((panel, index) => {
        const entry = imageCache.current.get(panel.assetId)
        const image = entry?.ready ? entry.image : null
        if (image) {
          const sourceRatio = image.naturalWidth / Math.max(1, image.naturalHeight)
          const boxRatio = panel.width / Math.max(1, panel.height)
          context.save()
          context.beginPath()
          context.rect(panel.x, panel.y, panel.width, panel.height)
          context.clip()
          if (panel.fit === 'cover') {
            if (sourceRatio > boxRatio) {
              const sourceWidth = image.naturalHeight * boxRatio
              context.drawImage(image, (image.naturalWidth - sourceWidth) / 2, 0, sourceWidth, image.naturalHeight, panel.x, panel.y, panel.width, panel.height)
            } else {
              const sourceHeight = image.naturalWidth / boxRatio
              context.drawImage(image, 0, (image.naturalHeight - sourceHeight) / 2, image.naturalWidth, sourceHeight, panel.x, panel.y, panel.width, panel.height)
            }
          } else {
            let width = panel.width
            let height = panel.height
            if (sourceRatio > boxRatio) height = width / sourceRatio
            else width = height * sourceRatio
            context.drawImage(image, panel.x + (panel.width - width) / 2, panel.y + (panel.height - height) / 2, width, height)
          }
          context.restore()
        }

        if (panel.border.enabled) {
          context.save()
          context.strokeStyle = panel.border.color
          context.lineWidth = panel.border.width
          context.setLineDash(panel.border.style === 'dashed' ? [panel.border.width * 4, panel.border.width * 3] : [])
          context.strokeRect(panel.x, panel.y, panel.width, panel.height)
          context.restore()
        }

        if (panel.label.visible) {
          const label = panel.label.textOverride || automaticPanelLabel(index, panel.label.style)
          context.save()
          context.fillStyle = panel.label.color
          context.font = `${panel.label.fontWeight} ${panel.label.fontSize}px "${panel.label.fontFamily}", serif`
          context.textBaseline = 'top'
          const metrics = context.measureText(label)
          const right = panel.label.position.endsWith('right')
          const bottom = panel.label.position.startsWith('bottom')
          const x = right ? panel.x + panel.width - metrics.width - panel.label.offsetX : panel.x + panel.label.offsetX
          const y = bottom ? panel.y + panel.height - panel.label.fontSize - panel.label.offsetY : panel.y + panel.label.offsetY
          context.fillText(label, x, y)
          context.restore()
        }

        if (selected.has(panel.id)) {
          context.save()
          context.strokeStyle = '#2563eb'
          context.lineWidth = 1.5 / zoom
          context.setLineDash([5 / zoom, 3 / zoom])
          const inset = 2 / zoom
          context.strokeRect(panel.x - inset, panel.y - inset, panel.width + 2 * inset, panel.height + 2 * inset)
          context.restore()
        }
      })

      project.texts.forEach(text => {
        context.save()
        context.fillStyle = text.color
        context.font = `${text.fontWeight} ${text.fontSize}px "${text.fontFamily}", sans-serif`
        context.textBaseline = 'top'
        context.fillText(text.text, text.x, text.y)
        if (project.selectedTextId === text.id) {
          const width = Math.max(text.fontSize, context.measureText(text.text).width)
          context.strokeStyle = '#7c3aed'
          context.lineWidth = 1.5 / zoom
          context.setLineDash([5 / zoom, 4 / zoom])
          const inset = 3 / zoom
          context.strokeRect(text.x - inset, text.y - inset, width + 2 * inset, text.fontSize * 1.25 + 2 * inset)
        }
        context.restore()
      })

      guides.forEach(guide => {
        context.save()
        context.strokeStyle = guide.kind === 'gap' ? '#7c3aed' : '#0ea5e9'
        context.lineWidth = 1 / zoom
        context.setLineDash(guide.kind === 'center' ? [5 / zoom, 4 / zoom] : [])
        context.beginPath()
        if (guide.axis === 'x') {
          context.moveTo(guide.position, guide.from)
          context.lineTo(guide.position, guide.to)
        } else {
          context.moveTo(guide.from, guide.position)
          context.lineTo(guide.to, guide.position)
        }
        context.stroke()
        context.restore()
      })

      if (marquee) {
        const box = marqueeBounds(marquee)
        context.save()
        context.fillStyle = 'rgba(37,99,235,.08)'
        context.strokeStyle = '#2563eb'
        context.lineWidth = 1.5 / zoom
        context.setLineDash([5 / zoom, 4 / zoom])
        context.fillRect(box.left, box.top, box.right - box.left, box.bottom - box.top)
        context.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top)
        context.restore()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [project.canvas.width, project.canvas.height, project.canvas.background, project.panels, project.texts, project.selectedTextId, selected, guides, imageVersion, marquee, assets, zoom])

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (interactionMode === 'pan') {
      const viewport = activeViewportRef.current
      if (!viewport) return
      dragRef.current = {
        kind: 'pan',
        startClientX: event.clientX,
        startClientY: event.clientY,
        startScrollLeft: viewport.scrollLeft,
        startScrollTop: viewport.scrollTop,
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }

    const point = pointFor(event, project)
    const context = canvasRef.current?.getContext('2d')
    if (context) {
      const text = [...project.texts].reverse().find(item => {
        context.font = `${item.fontWeight} ${item.fontSize}px "${item.fontFamily}", sans-serif`
        const width = Math.max(item.fontSize, context.measureText(item.text).width)
        return point.x >= item.x && point.x <= item.x + width && point.y >= item.y && point.y <= item.y + item.fontSize * 1.25
      })
      if (text) {
        onSelectText(text.id)
        if (interactionMode === 'move') {
          dragRef.current = { kind: 'text', id: text.id, dx: point.x - text.x, dy: point.y - text.y }
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        return
      }
    }

    const panel = hitPanel(project.panels, point.x, point.y)
    if (panel) {
      const mode = event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'replace'
      onSelectPanel(panel.id, mode)
      if (interactionMode === 'move') {
        dragRef.current = { kind: 'panel', id: panel.id, dx: point.x - panel.x, dy: point.y - panel.y }
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      return
    }

    if (interactionMode !== 'select') return
    const nextMarquee: MarqueeDrag = { kind: 'marquee', startX: point.x, startY: point.y, currentX: point.x, currentY: point.y, additive: event.ctrlKey || event.metaKey }
    dragRef.current = nextMarquee
    setMarquee(nextMarquee)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === 'pan') {
      const viewport = activeViewportRef.current
      if (!viewport) return
      viewport.scrollLeft = drag.startScrollLeft - (event.clientX - drag.startClientX)
      viewport.scrollTop = drag.startScrollTop - (event.clientY - drag.startClientY)
      return
    }

    const point = pointFor(event, project)
    if (drag.kind === 'text') onMoveText(drag.id, point.x - drag.dx, point.y - drag.dy)
    else if (drag.kind === 'panel') onMovePanel(drag.id, point.x - drag.dx, point.y - drag.dy)
    else {
      const next: MarqueeDrag = {
        kind: 'marquee',
        startX: drag.startX,
        startY: drag.startY,
        currentX: point.x,
        currentY: point.y,
        additive: drag.additive,
      }
      dragRef.current = next
      setMarquee(next)
    }
  }

  const finish = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    if (drag.kind === 'marquee') {
      const box = marqueeBounds(drag)
      const width = box.right - box.left
      const height = box.bottom - box.top
      if (width < 3 && height < 3) {
        if (!drag.additive) onClearSelection()
      } else {
        const ids = project.panels.filter(panel => panel.x < box.right && panel.x + panel.width > box.left && panel.y < box.bottom && panel.y + panel.height > box.top).map(panel => panel.id)
        onSelectPanels(ids, drag.additive ? 'add' : 'replace')
      }
      setMarquee(null)
    } else if (drag.kind !== 'pan') {
      onFinishMove()
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return <div ref={activeViewportRef} className="figure-composer__canvas-viewport" data-testid="figure-canvas-viewport" data-interaction-mode={interactionMode}>
    <div className="figure-composer__canvas-scale" style={{ width: project.canvas.width * zoom, height: project.canvas.height * zoom }}>
      <canvas
        ref={canvasRef}
        className="figure-composer__canvas"
        style={{ width: project.canvas.width * zoom, height: project.canvas.height * zoom }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        aria-label="科研组图 Canvas 工作区"
      />
    </div>
  </div>
}
