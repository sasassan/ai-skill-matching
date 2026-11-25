import { createServerClient } from "@supabase/ssr"
import { cookies } from "next/headers"
import type { SupabaseClient } from "@supabase/supabase-js"

import { supabaseUrl, supabaseKey } from "@/lib/supabase"
import type { UserRole } from "@/lib/demo-data"

/**
 * Server Component / Route Handler / Server Action から利用するSupabaseクライアント。
 * Cookieベースのセッションを読み取るため、サーバー側での認証済みユーザー判定に使用する。
 *
 * 注意: Server Component内ではCookieの書き込みができないため、
 * セッションのトークンリフレッシュはmiddleware側で行う前提とする。
 */
export async function createServerSupabaseClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies()

  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options)
          }
        } catch {
          // Server Componentからの呼び出し時はCookie書き込みができないため無視する。
          // セッションのリフレッシュはmiddleware側で行われる。
        }
      },
    },
  })
}

export interface ServerProfile {
  id: string
  name: string
  role: UserRole
  avatarUrl: string | null
  verified: boolean
  email: string | undefined
}

/**
 * サーバー側で認証済みユーザーとそのprofileを取得する。
 * 未認証の場合はnullを返す。
 */
export async function getServerProfile(): Promise<ServerProfile | null> {
  const supabase = await createServerSupabaseClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return null

  const { data: profile } = await supabase
    .from("profiles")
    .select("name, role, avatar_url, verified")
    .eq("id", user.id)
    .maybeSingle()

  return {
    id: user.id,
    name: profile?.name ?? user.email ?? "ユーザー",
    role: (profile?.role as UserRole) ?? "requester",
    avatarUrl: profile?.avatar_url ?? null,
    verified: profile?.verified ?? false,
    email: user.email,
  }
}
