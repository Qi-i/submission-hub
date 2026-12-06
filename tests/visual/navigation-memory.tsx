import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'
import NavigationMemory from '../../src/components/NavigationMemory'

type Page = 'preparation' | 'journals' | 'dashboard' | 'mail' | 'stats'
type Section = 'overview' | 'paper' | 'materials' | 'match' | 'check'
type Layout = 'workflow' | 'board' | 'journal' | 'table'

const scope = new URLSearchParams(window.location.search).get('scope') || 'visual'

function App() {
  const [page, setPage] = useState<Page>('dashboard')
  const [section, setSection] = useState<Section>('overview')
  const [layout, setLayout] = useState<Layout>('workflow')

  return <main data-current-page={page} data-current-layout={layout}>
    <NavigationMemory scope={scope} />
    <nav className="header-tabs" aria-label="主导航">
      <button data-main-nav-key="preparation" className={page === 'preparation' ? 'active' : ''} onClick={() => { setSection('overview'); setPage('preparation') }}>文稿准备室</button>
      <button data-main-nav-key="journals" className={page === 'journals' ? 'active' : ''} onClick={() => setPage('journals')}>期刊库与指标</button>
      <button data-main-nav-key="dashboard" className={page === 'dashboard' ? 'active' : ''} onClick={() => setPage('dashboard')}>投稿管线</button>
    </nav>
    <div className="workspace-utility-menu">
      <button type="button" onClick={event => {
        const menu = event.currentTarget.nextElementSibling as HTMLElement | null
        if (menu) menu.style.display = menu.style.display === 'grid' ? 'none' : 'grid'
      }}>更多工作区</button>
      <div className="workspace-utility-popover" role="menu" style={{ display: 'none' }}>
        <button data-main-nav-key="mail" onClick={() => setPage('mail')}>邮件聚合</button>
        <button data-main-nav-key="stats" onClick={() => setPage('stats')}>个人统计</button>
      </div>
    </div>

    {page === 'dashboard' && <section className="lx-status-bar" data-page="dashboard"><div className="lx-view-switch" role="group" aria-label="投稿记录视图">
      <button className={layout === 'workflow' ? 'active' : ''} onClick={() => setLayout('workflow')}>卡片视图</button>
      <button className={layout === 'board' ? 'active' : ''} onClick={() => setLayout('board')}>看板视图</button>
      <button className={layout === 'journal' ? 'active' : ''} onClick={() => setLayout('journal')}>按期刊视图</button>
      <button className={layout === 'table' ? 'active' : ''} onClick={() => setLayout('table')}>表格视图</button>
    </div></section>}

    {page === 'journals' && <section className="journal-center-workspace" data-page="journals">独立期刊中心</section>}
    {page === 'mail' && <section data-page="mail">邮件聚合工作区</section>}

    {page === 'preparation' && <div className="preparation-workspace" data-section={section}>
      <div className="preparation-business-rail">
        <button data-section-key="overview" onClick={() => setSection('overview')}>总览</button>
        <button data-section-key="paper" onClick={() => setSection('paper')}>论文准备</button>
        <button data-section-key="materials" onClick={() => setSection('materials')}>投稿材料</button>
        <button data-section-key="match" onClick={() => setSection('match')}>期刊匹配</button>
        <button data-section-key="check" onClick={() => setSection('check')}>投稿前检查</button>
      </div>
    </div>}
  </main>
}

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
