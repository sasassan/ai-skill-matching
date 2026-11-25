import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

import { supabaseUrl, supabaseKey } from "@/lib/supabase"
import { isDemoMode } from "@/lib/env"

// 未認証では一切アクセスさせないパス（role問わず認証必須）
const AUTH_REQUIRED_PREFIXES = [
  "/admin",
  "/mypage",
  "/transactions",
  "/craftsman/dashboard",
  "/craftsman/jobs",
  "/craftsman/orders",
  "/craftsman/portfolio",
  "/craftsman/profile",
  "/craftsman/messages",
  "/craftsman/estimates",
  "/notifications",
]

// 管理者ロールが必須のパス（認証必須パスの中でさらに絞り込む）
const ADMIN_ONLY_PREFIXES = ["/admin"]

function matchesPrefix(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // デモモードでは、ロールプレビューがUI側で機能するためルート保護をスキップする。
  if (isDemoMode()) {
    return NextResponse.next()
  }

  const requiresAuth = matchesPrefix(pathname, AUTH_REQUIRED_PREFIXES)
  if (!requiresAuth) {
    return NextResponse.next()
  }

  let response = NextResponse.next({ request })

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value)
        }
        response = NextResponse.next({ request })
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options)
        }
      },
    },
  })

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    const loginUrl = new URL("/login", request.url)
    loginUrl.searchParams.set("redirectTo", pathname)
    return NextResponse.redirect(loginUrl)
  }

  if (matchesPrefix(pathname, ADMIN_ONLY_PREFIXES)) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle()

    if (profile?.role !== "admin") {
      return NextResponse.redirect(new URL("/", request.url))
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * 以下を除く全パスにマッチ:
     * - _next/static, _next/image（静的アセット）
     * - favicon.ico等の静的ファイル
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
}
