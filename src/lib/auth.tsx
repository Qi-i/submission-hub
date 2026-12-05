import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase, supabaseUrl, supabaseAnonKey } from './supabase'
import type { UserProfile } from './types'
import { ADMIN_ID } from './types'
import { DEMO_PROFILE } from './demo-data'
import { createAuthSessionFence, createAuthOwnerWriteQueue, updateOwnerBoundAuthUser } from './auth-session-fence.mjs'
import { activateAcademicReadOwner } from './academic-read'

export type AccountThemeMode = 'light' | 'dark' | 'system'
export type AccountUiMode = 'luminous' | 'luminous-x'

export interface ExperiencePreferences {
  mode?: AccountThemeMode
  uiMode?: AccountUiMode
  onboardingVersion?: string
}

interface AuthState {
  user: UserProfile | null
  loading: boolean
  isDemo: boolean
  experiencePreferences: ExperiencePreferences
  signInWithGithub: () => Promise<string | null>
  signInWithEmail: (email: string, password: string) => Promise<string | null>
  signUpWithEmail: (email: string, password: string, username: string) => Promise<string | null>
  linkGithubIdentity: () => Promise<string | null>
  setAccountPassword: (password: string) => Promise<string | null>
  getLinkedProviders: () => Promise<string[]>
  signOut: () => Promise<void>
  enterDemo: () => void
  exitDemo: () => void
  updateAuthorName: (name: string) => Promise<boolean>
  updateExperiencePreferences: (patch: ExperiencePreferences) => Promise<boolean>
}

type AuthUserLike = {
  id: string
  email?: string | null
  created_at?: string
  user_metadata?: Record<string, any>
}

const AuthContext = createContext<AuthState>({
  user: null,
  loading: true,
  isDemo: false,
  experiencePreferences: {},
  signInWithGithub: async () => null,
  signInWithEmail: async () => null,
  signUpWithEmail: async () => null,
  linkGithubIdentity: async () => null,
  setAccountPassword: async () => null,
  getLinkedProviders: async () => [],
  signOut: async () => {},
  enterDemo: () => {},
  exitDemo: () => {},
  updateAuthorName: async () => false,
  updateExperiencePreferences: async () => false,
})

const EXPERIENCE_META = {
  mode: 'submission_hub_theme_mode',
  uiMode: 'submission_hub_ui_mode',
  onboardingVersion: 'submission_hub_onboarding_version',
} as const

function isAccountThemeMode(value: unknown): value is AccountThemeMode {
  return value === 'light' || value === 'dark' || value === 'system'
}

function isAccountUiMode(value: unknown): value is AccountUiMode {
  return value === 'luminous' || value === 'luminous-x'
}

function readExperiencePreferences(metadata?: Record<string, any>): ExperiencePreferences {
  const mode = metadata?.[EXPERIENCE_META.mode]
  const rawUiMode = metadata?.[EXPERIENCE_META.uiMode]
  const uiMode = rawUiMode === 'classic' ? 'luminous' : rawUiMode
  const onboardingVersion = metadata?.[EXPERIENCE_META.onboardingVersion]
  return {
    ...(isAccountThemeMode(mode) ? { mode } : {}),
    ...(isAccountUiMode(uiMode) ? { uiMode } : {}),
    ...(typeof onboardingVersion === 'string' && onboardingVersion ? { onboardingVersion } : {}),
  }
}

function usernameFromUser(user: AuthUserLike) {
  const meta = user.user_metadata || {}
  return meta.username || meta.user_name || meta.preferred_username || meta.name || user.email?.split('@')[0] || 'user'
}

function fallbackProfile(user: AuthUserLike): UserProfile {
  const username = usernameFromUser(user)
  return {
    id: user.id,
    username,
    display_name: username,
    avatar_url: user.user_metadata?.avatar_url || null,
    author_name: null,
    created_at: user.created_at || new Date().toISOString(),
    is_admin: user.id === ADMIN_ID,
  }
}

function oauthRedirectUrl() {
  if (typeof window === 'undefined') return undefined
  const base = import.meta.env.BASE_URL || '/'
  return new URL(base, window.location.origin).toString()
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [isDemo, setIsDemo] = useState(false)
  const [experiencePreferences, setExperiencePreferences] = useState<ExperiencePreferences>({})

  const fence=useRef(createAuthSessionFence()).current
  const demoMode=useRef(false)
  const signingOut=useRef(false)
  const accountWriteQueue=useRef(createAuthOwnerWriteQueue()).current
  const preferenceMutationRevision=useRef(0)
  const [authSubscriptionRevision,setAuthSubscriptionRevision]=useState(0)

  const enterDemo = () => {
    if(signingOut.current)return
    fence.block()
    activateAcademicReadOwner(null)
    demoMode.current=true
    setUser(DEMO_PROFILE)
    setExperiencePreferences({})
    setIsDemo(true)
    setLoading(false)
  }

  const exitDemo = () => {
    if (!demoMode.current || signingOut.current) return
    fence.block()
    activateAcademicReadOwner(null)
    demoMode.current=false
    fence.allow()
    setUser(null)
    setExperiencePreferences({})
    setIsDemo(false)
    setLoading(true)
    // INITIAL_SESSION on the replacement subscription restores any real
    // session through the same fence as all other auth events.
    setAuthSubscriptionRevision(revision=>revision+1)
  }

  useEffect(() => {
    let active=true
    const timers=new Set<number>()
    // INITIAL_SESSION is emitted by the same subscription as subsequent
    // sign-in/out events. Avoid an independent getSession result racing it.
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{
      if(!active||demoMode.current||signingOut.current)return
      const authUser=session?.user
      const ticket=fence.begin(authUser?.id||null)
      if(!ticket)return
      if(ticket.changed||!authUser){
        activateAcademicReadOwner(null)
        setUser(null)
        setExperiencePreferences({})
        setLoading(!!authUser)
      }
      if(!authUser){setLoading(false);return}
      const current=()=>active&&fence.current(ticket)
      const preferenceRevision=preferenceMutationRevision.current
      const applyPreferences=(metadata:Record<string,any>|undefined,authoritative:boolean)=>{
        setExperiencePreferences(previous=>{
          if(!current()||preferenceRevision!==preferenceMutationRevision.current)return previous
          // Failed fresh reads must not replace a newer same-owner preference
          // with the SDK's stale persisted metadata.
          if(!authoritative&&!ticket.changed&&Object.keys(previous).length)return previous
          return readExperiencePreferences(metadata)
        })
      }
      const timer=window.setTimeout(async()=>{
        timers.delete(timer)
        if(!current())return
        try{
          const username=usernameFromUser(authUser)
          await ensureProfile(authUser.id,username,authUser.user_metadata?.avatar_url,current)
          if(!current())return
          const profile=await fetchProfile(authUser.id)
          if(!current())return
          // Owner-bound REST updates intentionally do not mutate the SDK's
          // cached session. Read the current server user with the event JWT.
          let freshMetadata:Record<string,any>|undefined
          let authoritative=false
          try {
            const {data,error}=await supabase.auth.getUser(session?.access_token)
            if(!error&&data.user?.id===authUser.id){
              freshMetadata=data.user.user_metadata
              authoritative=true
            }
          } catch { /* retain cached preferences if the network is unavailable */ }
          if(!current())return
          applyPreferences(authoritative?freshMetadata:authUser.user_metadata,authoritative)
          setUser(profile||fallbackProfile(authUser))
        }catch(error){
          if(!current())return
          console.error('Apply auth state failed:',error)
          applyPreferences(authUser.user_metadata,false)
          setUser(fallbackProfile(authUser))
        }finally{
          if(current())setLoading(false)
        }
      },0)
      timers.add(timer)
    })
    return()=>{
      active=false
      fence.begin(null)
      for(const timer of timers)window.clearTimeout(timer)
      subscription.unsubscribe()
    }
  },[fence,authSubscriptionRevision])

  async function fetchProfile(userId: string): Promise<UserProfile | null> {
    const { data, error } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
    if (error || !data || (data as any).id!==userId) {
      if (error) console.error('Fetch profile error:', error)
      return null
    }
    return {
      id: (data as any).id,
      username: (data as any).username,
      display_name: (data as any).display_name,
      avatar_url: (data as any).avatar_url,
      author_name: (data as any).author_name || null,
      created_at: (data as any).created_at,
      is_admin: (data as any).id === ADMIN_ID,
    }
  }

  async function ensureProfile(userId: string, username: string, avatarUrl?: string, current:()=>boolean=()=>true) {
    if(!current())return
    const { data: existing, error: readError } = await supabase
      .from('user_profiles')
      .select('id')
      .eq('id', userId)
      .maybeSingle()

    if(!current())return
    if (readError) {console.error('Check profile error:', readError);return}
    if (existing) return

    const profile = {
      id: userId,
      username,
      display_name: username,
      avatar_url: avatarUrl || null,
    }
    const { error } = await supabase.from('user_profiles').insert(profile as any)
    if (!error || error.code === '23505' && error.message?.toLocaleLowerCase().includes('id')) return

    if (error.code === '23505' && current()) {
      const uniqueName = `${username}-${userId.slice(0, 4)}`
      const { error: retryError } = await supabase.from('user_profiles').insert({ ...profile, username: uniqueName, display_name: uniqueName } as any)
      if (retryError && retryError.code !== '23505') console.error('Create unique profile error:', retryError)
      return
    }
    console.error('Create profile error:', error)
  }

  const signInWithGithub = async () => {
    if(signingOut.current)return '正在退出账号，请稍后重试。'
    fence.allow()
    try {
      const redirectTo = oauthRedirectUrl()
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'github',
        options: redirectTo ? { redirectTo } : undefined,
      })
      return error?.message || null
    } catch (error) {
      return errorMessage(error, 'GitHub 登录启动失败，请稍后重试。')
    }
  }

  const linkGithubIdentity = async () => {
    try {
      const redirectTo = oauthRedirectUrl()
      const { error } = await supabase.auth.linkIdentity({
        provider: 'github',
        options: redirectTo ? { redirectTo } : undefined,
      })
      return error?.message || null
    } catch (error) {
      return errorMessage(error, 'GitHub 绑定启动失败，请稍后重试。')
    }
  }

  const readAuthSession = async () => {
    const {data,error}=await supabase.auth.getSession()
    if(error)throw error
    return data.session
  }

  const setAccountPassword = async (password: string) => {
    if (password.length < 6) return '密码至少需要 6 位。'
    if (!user || isDemo) return '请先登录真实账号。'
    const ticket=fence.capture(user.id)
    if(!ticket)return '账号会话已变化，请重试。'
    try {
      const updated=await accountWriteQueue.run(user.id,()=>updateOwnerBoundAuthUser({
        owner:user.id,readSession:readAuthSession,owns:()=>fence.owns(ticket),
        authUrl:supabaseUrl,anonKey:supabaseAnonKey,attributes:{password},
      }))
      return updated?null:'账号会话已变化，请核对后重试。'
    } catch (error) {
      return errorMessage(error, '密码更新失败，请稍后重试。')
    }
  }

  const getLinkedProviders = async () => {
    const { data, error } = await supabase.auth.getUserIdentities()
    if (error) throw new Error(error.message || '无法读取账户登录方式。')
    return Array.from(new Set(data.identities.map(identity => identity.provider)))
  }

  const signInWithEmail = async (email: string, password: string) => {
    if(signingOut.current)return '正在退出账号，请稍后重试。'
    fence.allow()
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error) return error.message
      return null
    } catch (error) {
      return errorMessage(error, '邮箱登录失败，请稍后重试。')
    }
  }

  const signUpWithEmail = async (email: string, password: string, username: string) => {
    const cleanedUsername = username.trim()
    if (!cleanedUsername) return '请输入用户名。'
    if(signingOut.current)return '正在退出账号，请稍后重试。'
    fence.allow()
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { username: cleanedUsername, name: cleanedUsername } },
      })
      if (error) return error.message
      if (data.user && !data.session) return '注册成功！请检查邮箱完成验证后再登录。'
      return null
    } catch (error) {
      return errorMessage(error, '注册失败，请稍后重试。')
    }
  }

  const signOut = async () => {
    if(signingOut.current)return
    signingOut.current=true
    fence.block()
    activateAcademicReadOwner(null)
    demoMode.current=false
    setUser(null)
    setExperiencePreferences({})
    setIsDemo(false)
    setLoading(true)
    try {
      const {error}=await supabase.auth.signOut()
      if(error)console.error('Sign out error:',error)
    }finally{
      signingOut.current=false
      setLoading(false)
    }
  }

  const updateAuthorName = async (name: string): Promise<boolean> => {
    if(!user||isDemo)return false
    const ticket=fence.capture(user.id)
    if(!ticket)return false
    const cleanedName=name.trim()
    const {data,error}=await ((supabase.from('user_profiles') as any).update({author_name:cleanedName||null})).eq('id',user.id).select('id').maybeSingle()
    if(error||data?.id!==user.id||!fence.owns(ticket))return false
    setUser(current=>fence.owns(ticket)&&current?.id===user.id?{...current,author_name:cleanedName||null}:current)
    return true
  }

  const updateExperiencePreferences = useCallback(async (patch: ExperiencePreferences): Promise<boolean> => {
    if (!user || isDemo) return false
    const ticket=fence.capture(user.id)
    if(!ticket)return false
    const metadata: Record<string, string> = {}
    if (patch.mode) metadata[EXPERIENCE_META.mode] = patch.mode
    if (patch.uiMode) metadata[EXPERIENCE_META.uiMode] = patch.uiMode
    if (patch.onboardingVersion) metadata[EXPERIENCE_META.onboardingVersion] = patch.onboardingVersion
    if (!Object.keys(metadata).length) return true

    return accountWriteQueue.run(user.id,async()=>{
      if(!fence.owns(ticket))return false
      preferenceMutationRevision.current++
      try {
        const updated=await updateOwnerBoundAuthUser({
          owner:user.id,readSession:readAuthSession,owns:()=>fence.owns(ticket),
          authUrl:supabaseUrl,anonKey:supabaseAnonKey,attributes:{data:metadata},
        })
        if(!updated||!fence.owns(ticket))return false
        preferenceMutationRevision.current++
        const preferences=readExperiencePreferences(updated.user_metadata)
        setExperiencePreferences(current=>fence.owns(ticket)?preferences:current)
        return true
      } catch {
        return false
      }
    })
  }, [user, isDemo, fence, accountWriteQueue])

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      isDemo,
      experiencePreferences,
      signInWithGithub,
      signInWithEmail,
      signUpWithEmail,
      linkGithubIdentity,
      setAccountPassword,
      getLinkedProviders,
      signOut,
      enterDemo,
      exitDemo,
      updateAuthorName,
      updateExperiencePreferences,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
