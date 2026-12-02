import { lazy, Suspense, useLayoutEffect, type ReactNode } from 'react'
import { activateAcademicReadOwner } from './lib/academic-read'
import { ThemeProvider } from './lib/theme'
import { AuthProvider, useAuth } from './lib/auth'
import Login from './components/Login'
import ApcAutoConverter from './components/ApcAutoConverter'
import NavigationMemory from './components/NavigationMemory'
import AccountLinkResult from './components/AccountLinkResult'
const Dashboard = lazy(() => import('./components/Dashboard'))
const OnlineFirstRunGuideGate = lazy(() => import('./components/FirstRunGuide').then(module => ({ default: module.OnlineFirstRunGuideGate })))
const loadingWorkspace = <div className="loading-screen" role="status"><div className="spinner" /><span>正在加载工作区…</span></div>

function AccountThemeProvider({ children }: { children: ReactNode }) {
  const { user, isDemo, experiencePreferences, updateExperiencePreferences } = useAuth()
  const accountKey = user && !isDemo ? user.id : undefined

  return (
    <ThemeProvider
      accountKey={accountKey}
      accountPreferences={accountKey ? experiencePreferences : undefined}
      onAccountPreferencesChange={accountKey ? updateExperiencePreferences : undefined}
    >
      {children}
    </ThemeProvider>
  )
}

function AppContent() {
  const { user, loading, isDemo } = useAuth()
  const owner=!loading&&user&&!isDemo?user.id:null
  useLayoutEffect(()=>{
    activateAcademicReadOwner(owner)
    return ()=>activateAcademicReadOwner(null)
  },[owner])

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <span style={{ fontSize: 13 }}>加载中...</span>
      </div>
    )
  }

  if (!user) return <Login />
  return <>
    <NavigationMemory scope={`online:${user.id}`} disabled={isDemo} />
    <Suspense fallback={loadingWorkspace}><Dashboard key={`${isDemo?'demo':'online'}:${user.id}`} /></Suspense>
    <AccountLinkResult />
    <Suspense fallback={null}><OnlineFirstRunGuideGate /></Suspense>
  </>
}

export default function App() {
  return (
    <AuthProvider>
      <AccountThemeProvider>
        <ApcAutoConverter />
        <AppContent />
      </AccountThemeProvider>
    </AuthProvider>
  )
}
