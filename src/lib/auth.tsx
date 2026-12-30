import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { UserProfile } from './types'
import { ADMIN_ID } from './types'
import { DEMO_PROFILE } from './demo-data'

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
  const [sessionUser, setUser] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [guestMode, setIsDemo] = useState(false)
  const isDemo = guestMode && !sessionUser
  const user = sessionUser || (isDemo ? DEMO_PROFILE : null)
  const [experiencePreferences, setExperiencePreferences] = useState<ExperiencePreferences>({})

  const enterDemo = () => {
    if (sessionUser) return
    setExperiencePreferences({})
    setIsDemo(true)
  }

  const exitDemo = () => {
    setExperiencePreferences({})
    setIsDemo(false)
  }

  useEffect(() => {
    let active = true
    let revision = 0
    let currentIdentity:string|null=null

    const applySessionUser = async (authUser: AuthUserLike, currentRevision: number) => {
      if (!active || revision !== currentRevision) return
      // Switch the visible identity before any asynchronous profile read.
      // Guest data and a real session are never represented as the same user.
      currentIdentity=authUser.id
      setIsDemo(false)
      setUser(current => current?.id === authUser.id ? current : fallbackProfile(authUser))
      setExperiencePreferences(readExperiencePreferences(authUser.user_metadata))
      const username = usernameFromUser(authUser)
      await ensureProfile(authUser.id, username, authUser.user_metadata?.avatar_url)
      const profile = await fetchProfile(authUser.id)
      if (active && revision === currentRevision) {
        setExperiencePreferences(readExperiencePreferences(authUser.user_metadata))
        setUser(profile || fallbackProfile(authUser))
      }
    }

    const loadSession = async () => {
      const currentRevision = ++revision
      try {
        const { data: { session }, error } = await supabase.auth.getSession()
        if (error) console.error('Load auth session error:', error)
        if (!active || revision !== currentRevision) return
        if (session?.user) await applySessionUser(session.user, currentRevision)
        else {
          setUser(null)
          setExperiencePreferences({})
        }
      } catch (error) {
        console.error('Load auth session failed:', error)
        if (active && revision === currentRevision) {
          setUser(null)
          setExperiencePreferences({})
        }
      } finally {
        if (active && revision === currentRevision) setLoading(false)
      }
    }

    void loadSession()

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if(session?.user&&session.user.id===currentIdentity&&(event==='SIGNED_IN'||event==='TOKEN_REFRESHED'||event==='INITIAL_SESSION'))return
      currentIdentity=session?.user?.id??null
      const currentRevision = ++revision
      // Clear the prior identity immediately on sign-out or account change.
      if (!session?.user) {
        setUser(null)
        setExperiencePreferences({})
      } else {
        setIsDemo(false)
        setUser(current => current?.id === session.user.id ? current : fallbackProfile(session.user))
        setExperiencePreferences(readExperiencePreferences(session.user.user_metadata))
      }
      window.setTimeout(async () => {
        if (!active || revision !== currentRevision) return
        try {
          if (session?.user) await applySessionUser(session.user, currentRevision)
          else {
            setUser(null)
            setExperiencePreferences({})
          }
        } catch (error) {
          console.error('Apply auth state failed:', error)
          if (session?.user && active && revision === currentRevision) {
            setExperiencePreferences(readExperiencePreferences(session.user.user_metadata))
            setUser(fallbackProfile(session.user))
          }
        } finally {
          if (active && revision === currentRevision) setLoading(false)
        }
      }, 0)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  async function fetchProfile(userId: string): Promise<UserProfile | null> {
    const { data, error } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle()
    if (error || !data) {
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

  async function ensureProfile(userId: string, username: string, avatarUrl?: string) {
    const { data: existing, error: readError } = await supabase
      .from('user_profiles')
      .select('id')
      .eq('id', userId)
      .maybeSingle()

    if (readError) console.error('Check profile error:', readError)
    if (existing) return

    const profile = {
      id: userId,
      username,
      display_name: username,
      avatar_url: avatarUrl || null,
    }
    const { error } = await supabase.from('user_profiles').insert(profile as any)
    if (!error || error.code === '23505' && error.message?.toLocaleLowerCase().includes('id')) return

    if (error.code === '23505') {
      const uniqueName = `${username}-${userId.slice(0, 4)}`
      const { error: retryError } = await supabase.from('user_profiles').insert({ ...profile, username: uniqueName, display_name: uniqueName } as any)
      if (retryError && retryError.code !== '23505') console.error('Create unique profile error:', retryError)
      return
    }
    console.error('Create profile error:', error)
  }

  const signInWithGithub = async () => {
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

  const setAccountPassword = async (password: string) => {
    if (password.length < 6) return '密码至少需要 6 位。'
    try {
      const { error } = await supabase.auth.updateUser({ password })
      return error?.message || null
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
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error) return error.message
      if (data.user) await ensureProfile(data.user.id, usernameFromUser(data.user), data.user.user_metadata?.avatar_url)
      return null
    } catch (error) {
      return errorMessage(error, '邮箱登录失败，请稍后重试。')
    }
  }

  const signUpWithEmail = async (email: string, password: string, username: string) => {
    const cleanedUsername = username.trim()
    if (!cleanedUsername) return '请输入用户名。'
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { username: cleanedUsername, name: cleanedUsername } },
      })
      if (error) return error.message
      if (data.user && !data.session) return '注册成功！请检查邮箱完成验证后再登录。'
      if (data.user) await ensureProfile(data.user.id, cleanedUsername)
      return null
    } catch (error) {
      return errorMessage(error, '注册失败，请稍后重试。')
    }
  }

  const signOut = async () => {
    try {
      const { error } = await supabase.auth.signOut()
      if (error) console.error('Sign out error:', error)
    } finally {
      setUser(null)
      setExperiencePreferences({})
      setIsDemo(false)
    }
  }

  const updateAuthorName = async (name: string): Promise<boolean> => {
    if (!sessionUser || isDemo) return false
    const cleanedName = name.trim()
    const { error } = await ((supabase.from('user_profiles') as any).update({ author_name: cleanedName || null })).eq('id', sessionUser.id)
    if (error) {
      console.error('updateAuthorName error:', error)
      return false
    }
    setUser(current => current?.id === sessionUser.id ? { ...current, author_name: cleanedName || null } : current)
    return true
  }

  const updateExperiencePreferences = useCallback(async (patch: ExperiencePreferences): Promise<boolean> => {
    if (!user || isDemo) return false
    const metadata: Record<string, string> = {}
    if (patch.mode) metadata[EXPERIENCE_META.mode] = patch.mode
    if (patch.uiMode) metadata[EXPERIENCE_META.uiMode] = patch.uiMode
    if (patch.onboardingVersion) metadata[EXPERIENCE_META.onboardingVersion] = patch.onboardingVersion
    if (!Object.keys(metadata).length) return true

    const { data, error } = await supabase.auth.updateUser({ data: metadata })
    if (error) {
      console.error('Update experience preferences error:', error)
      return false
    }
    setExperiencePreferences(data.user
      ? readExperiencePreferences(data.user.user_metadata)
      : current => ({ ...current, ...patch }))
    return true
  }, [user, isDemo])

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
