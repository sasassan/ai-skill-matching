"use client"

import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from "react"

import { currentUser, users, type User, type UserRole } from "@/lib/demo-data"
import { isDemoMode } from "@/lib/env"
import { supabase } from "@/lib/supabase"

interface SessionContextValue {
  user: User
  role: UserRole
  switchRole: (role: UserRole) => void
  logout: () => void
  demoMode: boolean
  authenticated: boolean
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined)

const FALLBACK_AVATAR = "/avatar-placeholder.png"

function profileToUser(
  authUserId: string,
  email: string | undefined,
  profile: { name: string; role: UserRole; avatar_url: string | null; verified: boolean } | null
): User {
  return {
    id: authUserId,
    name: profile?.name ?? email ?? "ユーザー",
    email: email ?? "",
    role: profile?.role ?? "requester",
    avatar: profile?.avatar_url ?? FALLBACK_AVATAR,
    verified: profile?.verified ?? false,
  }
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const demoMode = useMemo(() => isDemoMode(), [])

  // --- デモモード用の状態（ロール切替プレビュー） ---
  const [demoRole, setDemoRole] = useState<UserRole>(currentUser.role)
  const demoUser = useMemo(() => {
    return users.find((u) => u.role === demoRole) ?? currentUser
  }, [demoRole])

  // --- 実運用モード用の状態（Supabase認証セッション連動） ---
  const [authUser, setAuthUser] = useState<User | null>(null)
  const [authenticated, setAuthenticated] = useState(false)

  useEffect(() => {
    if (demoMode) return

    let active = true

    async function loadProfile(uid: string, email: string | undefined) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("name, role, avatar_url, verified")
        .eq("id", uid)
        .maybeSingle()
      if (!active) return
      setAuthUser(profileToUser(uid, email, profile))
    }

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      const session = data.session
      setAuthenticated(!!session)
      if (session?.user) {
        void loadProfile(session.user.id, session.user.email)
      } else {
        setAuthUser(null)
      }
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthenticated(!!session)
      if (session?.user) {
        void loadProfile(session.user.id, session.user.email)
      } else {
        setAuthUser(null)
      }
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [demoMode])

  const switchRole = useCallback(
    (next: UserRole) => {
      if (!demoMode) return
      setDemoRole(next)
    },
    [demoMode]
  )

  const logout = useCallback(() => {
    if (demoMode) {
      setDemoRole("requester")
      return
    }
    void supabase.auth.signOut()
  }, [demoMode])

  const value: SessionContextValue = demoMode
    ? {
        user: demoUser,
        role: demoRole,
        switchRole,
        logout,
        demoMode: true,
        authenticated: true,
      }
    : {
        user: authUser ?? currentUser,
        role: authUser?.role ?? "requester",
        switchRole,
        logout,
        demoMode: false,
        authenticated,
      }

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error("useSession must be used within SessionProvider")
  return ctx
}
