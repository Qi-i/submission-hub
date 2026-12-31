import { ArrowUpDown, BookOpen, LayoutGrid } from 'lucide-react'
import type { PreparationSection } from './preparation/PreparationNavigation'
import LuminousXStatsProxy from './LuminousXStatsProxy'

export type LuminousXLayoutMode = 'workflow' | 'board' | 'journal'

type PageKey = 'preparation' | 'journals' | 'dashboard' | 'stats' | 'admin'

interface Props {
  modeLabel: string
  recordCount: number | null
  subtitle: string
  layoutMode?: LuminousXLayoutMode
  onLayoutModeChange?: (mode: LuminousXLayoutMode) => void
  preparationSection?: PreparationSection
}

const VIEW_OPTIONS: Array<{ key: LuminousXLayoutMode; label: string; icon: typeof ArrowUpDown }> = [
  { key: 'workflow', label: '工作流视图', icon: ArrowUpDown },
  { key: 'board', label: '看板视图', icon: LayoutGrid },
  { key: 'journal', label: '按期刊视图', icon: BookOpen },
]

function pageMeta(modeLabel: string): { key: PageKey; label: string } {
  if (modeLabel.includes('期刊')) return { key: 'journals', label: '期刊中心' }
  if (modeLabel.includes('准备')) return { key: 'preparation', label: '投稿准备' }
  if (modeLabel.includes('统计')) return { key: 'stats', label: '个人统计' }
  if (modeLabel.includes('后台')) return { key: 'admin', label: '后台管理' }
  return { key: 'dashboard', label: '投稿管理' }
}

export default function LuminousXStatusBar({
  modeLabel,
  recordCount,
  subtitle,
  layoutMode = 'workflow',
  onLayoutModeChange,
  preparationSection = 'overview',
}: Props) {
  const page = pageMeta(modeLabel)
  const countLabel = page.key === 'journals' ? '期刊档案' : '记录总数'
  const countUnit = page.key === 'journals' ? '本' : '篇'

  return (
    <section
      className={`lx-status-bar${page.key === 'dashboard' ? ' lx-status-business-compact' : ''}`}
      data-page={page.key}
      data-preparation-section={page.key === 'preparation' ? preparationSection : undefined}
      aria-label={`${page.label}页面控制栏`}
    >
      <div className="lx-status-core">
        {page.key !== 'dashboard' && <span className="lx-status-beacon" aria-hidden="true" />}
        <div>
          {page.key !== 'dashboard' && <small>LUMINOUS X · RESEARCH CONTROL</small>}
          <strong>{page.label}</strong>
          {page.key !== 'dashboard' && <p>{subtitle}</p>}
        </div>
      </div>

      <div className="lx-status-controls-host" aria-label={`${page.label}页面操作`}>
        {page.key === 'preparation' && preparationSection !== 'figures' && <div id="lx-preparation-actions-slot" className="lx-preparation-actions-slot" />}
        {onLayoutModeChange && (
          <div className="lx-view-switch" role="group" aria-label="投稿记录视图">
            {VIEW_OPTIONS.map(option => {
              const Icon = option.icon
              return (
                <button
                  key={option.key}
                  type="button"
                  className={layoutMode === option.key ? 'active' : ''}
                  aria-pressed={layoutMode === option.key}
                  onClick={() => onLayoutModeChange(option.key)}
                >
                  <Icon size={14} />
                  <span>{option.label}</span>
                </button>
              )
            })}
          </div>
        )}
        {page.key === 'stats' && <LuminousXStatsProxy />}
      </div>

      {page.key !== 'dashboard' && <div className="lx-status-count">
        <small>{countLabel}</small>
        <span>{recordCount === null ? <b aria-label="数量尚未读取">—</b> : <><b>{recordCount}</b><em>{countUnit}</em></>}</span>
      </div>}
    </section>
  )
}
