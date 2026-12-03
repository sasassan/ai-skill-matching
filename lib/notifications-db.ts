"use server"

import { createServerSupabaseClient } from "@/lib/supabase-server"
import { getServerProfile } from "@/lib/supabase-server"
import type { DbNotification } from "@/lib/types"

interface NotificationRow {
  id: string
  user_id: string
  title: string
  body: string
  read: boolean
  type: string
  request_id: string | null
  conversation_id: string | null
  estimate_id: string | null
  created_at: string
}

function mapRow(row: NotificationRow): DbNotification {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    body: row.body,
    read: row.read,
    type: row.type,
    requestId: row.request_id,
    conversationId: row.conversation_id,
    estimateId: row.estimate_id,
    createdAt: row.created_at,
  }
}

export async function listMyNotifications(): Promise<DbNotification[]> {
  const profile = await getServerProfile()
  if (!profile) return []

  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("user_id", profile.id)
    .order("created_at", { ascending: false })
    .limit(50)

  if (error) throw new Error(`通知の取得に失敗しました: ${error.message}`)
  return ((data ?? []) as NotificationRow[]).map(mapRow)
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()
  const { error } = await supabase
    .from("notifications")
    .update({ read: true })
    .eq("id", notificationId)
    .eq("user_id", profile.id)

  if (error) throw new Error(`通知の既読化に失敗しました: ${error.message}`)
}

export async function markAllNotificationsRead(): Promise<void> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()
  const { error } = await supabase
    .from("notifications")
    .update({ read: true })
    .eq("user_id", profile.id)
    .eq("read", false)

  if (error) throw new Error(`通知の既読化に失敗しました: ${error.message}`)
}
