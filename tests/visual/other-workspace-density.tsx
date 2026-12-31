
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import '../../src/app-styles'
import '../../src/styles/other-workspace-density.css'
import {ThemeProvider} from '../../src/lib/theme'
import {DEMO_PAPERS} from '../../src/lib/demo-data'
import {supabase} from '../../src/lib/supabase'
import AdminPanel from '../../src/components/AdminPanel'
import AccountSettingsModal from '../../src/components/AccountSettingsModal'
import JournalCenterWorkspace from '../../src/components/JournalCenterWorkspace'
import PersonalStatsUnified from '../../src/components/PersonalStatsUnified'
import LuminousXStatusBar from '../../src/components/LuminousXStatusBar'
import ActionCenter from '../../src/components/ActionCenter'
import MetricCard from '../../src/components/MetricCard'
const params=new URLSearchParams(location.search)
const view=params.get('view')||'dashboard'
localStorage.setItem('sh-prefs',JSON.stringify({mode:params.get('theme')||'light',uiMode:'luminous-x'}))
const papers=DEMO_PAPERS.map((p,i)=>i===0?{...p,reminder_level:'urgent' as const}:p)
const fakeRows=Array.from({length:8},(_,i)=>({user_id:'synthetic-user-'+i,username:'synthetic-'+i,display_name:'模拟用户 '+i,created_at:'2025-01-01',paper_count:i+1,status_counts:{accepted:2,revision:1}}))
// Isolated fixture only. Browser test additionally blocks every non-local request.
Object.defineProperty(supabase.auth,'getSession',{value:async()=>({data:{session:{access_token:'synthetic-fixture-not-a-token'}},error:null})})
Object.defineProperty(supabase.auth,'getUser',{value:async()=>({data:{user:null},error:null})})
Object.defineProperty(supabase,'functions',{value:{invoke:async()=>({data:fakeRows,error:null})}})
function Fixture(){
  const [open,setOpen]=useState(true)
  const [mode,setMode]=useState<'workflow'|'board'|'journal'>('workflow')
  return <main className="app-layout">
    {view==='dashboard'&&<><LuminousXStatusBar modeLabel="投稿管理" subtitle="不应重复" recordCount={papers.length} layoutMode={mode} onLayoutModeChange={setMode}/><div className="metric-grid dashboard-metrics dashboard-intrinsic-metrics">{Array.from({length:7},(_,i)=><MetricCard key={i} icon="•" label={'状态'+i} value={i} active={i===0} density="compact" onClick={()=>{}}/>)}</div><ActionCenter papers={papers} onOpen={()=>{}}/></>}
    {view==='stats'&&<PersonalStatsUnified papers={papers} currentUsername="demo" authorName="demo"/>}
    {view==='journals'&&<JournalCenterWorkspace userId="synthetic" guest/>}
    {view==='admin'&&<AdminPanel/>}
    {view==='account'&&open&&<AccountSettingsModal onClose={()=>setOpen(false)}/>}
  </main>
}
createRoot(document.getElementById('root')!).render(<ThemeProvider><Fixture/></ThemeProvider>)
