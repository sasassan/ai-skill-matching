import { notFound, redirect } from "next/navigation"

import { getServerProfile } from "@/lib/supabase-server"
import { isDemoMode } from "@/lib/env"

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // デモモードでは、UIのロールプレビューで管理者画面にアクセスできる想定のため、
  // サーバー側のロール検証をスキップする（デモ全体の既存動作を維持）。
  if (isDemoMode()) {
    return <>{children}</>
  }

  const profile = await getServerProfile()

  if (!profile) {
    redirect("/login")
  }

  if (profile.role !== "admin") {
    notFound()
  }

  return <>{children}</>
}
