"use client"

import { useCallback, useEffect, useState } from "react"
import { notifications as initialNotifications, type Notification } from "@/lib/demo-data"
import { isDemoMode } from "@/lib/env"
import {
  listMyNotifications,
  markNotificationRead as markNotificationReadDb,
  markAllNotificationsRead as markAllNotificationsReadDb,
} from "@/lib/notifications-db"
import type { DbNotification } from "@/lib/types"

const STORAGE_KEY = "skillmatch-notifications"

function loadNotifications(): Notification[] {
  if (typeof window === "undefined") return initialNotifications
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) return initialNotifications
  try {
    const parsed = JSON.parse(raw) as Notification[]
    if (Array.isArray(parsed)) return parsed
  } catch {
    // ignore corrupted storage
  }
  return initialNotifications
}

/** デモモード用の通知フック（既存ロジック。localStorageに永続化する）。 */
function useDemoNotifications() {
  const [items, setItems] = useState<Notification[]>(initialNotifications)

  useEffect(() => {
    setItems(loadNotifications())
  }, [])

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    }
  }, [items])

  const unreadCount = items.filter((n) => !n.read).length

  const markRead = useCallback((id: string) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)))
  }, [])

  const markAllRead = useCallback(() => {
    setItems((prev) => prev.map((n) => ({ ...n, read: true })))
  }, [])

  return {
    items,
    unreadCount,
    markRead,
    markAllRead,
    loading: false,
  }
}

/** 実運用モード用の通知フック。Supabaseのnotificationsテーブルから取得する。 */
function useRealNotifications() {
  const [items, setItems] = useState<DbNotification[]>([])
  const [loading, setLoading] = useState(true)

  const reload = useCallback(() => {
    setLoading(true)
    listMyNotifications()
      .then((data) => setItems(data))
      .catch(() => setItems([]))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  const unreadCount = items.filter((n) => !n.read).length

  const markRead = useCallback((id: string) => {
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)))
    void markNotificationReadDb(id).catch(() => {
      // 既読化の失敗は致命的ではないため、画面上はサイレントに無視する。
    })
  }, [])

  const markAllRead = useCallback(() => {
    setItems((prev) => prev.map((n) => ({ ...n, read: true })))
    void markAllNotificationsReadDb().catch(() => {
      // 既読化の失敗は致命的ではないため、画面上はサイレントに無視する。
    })
  }, [])

  return {
    items,
    unreadCount,
    markRead,
    markAllRead,
    loading,
  }
}

/**
 * 通知一覧フック。isDemoMode()に応じてデモ用（localStorage）/実運用（Supabase）を切り替える。
 * デモモードの戻り値の型は既存のNotification、実運用はDbNotification。
 */
export function useNotifications() {
  const demoMode = isDemoMode()
  const demo = useDemoNotifications()
  const real = useRealNotifications()
  return demoMode ? demo : real
}
