"use server"

import { createServerSupabaseClient } from "@/lib/supabase-server"
import { getServerProfile } from "@/lib/supabase-server"
import type { DbConversation, DbMessage, DbMessageAttachment } from "@/lib/types"

/**
 * 案件×職人の会話を取得または作成する（start_conversation RPC経由）。
 * RPC側で依頼者本人であることとUNIQUE制約による重複防止を保証する。
 */
export async function startConversation(
  requestId: string,
  craftsmanId: string
): Promise<{ conversationId: string }> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase.rpc("start_conversation", {
    target_request_id: requestId,
    target_craftsman_id: craftsmanId,
  })

  if (error) throw new Error(`会話の開始に失敗しました: ${error.message}`)
  return { conversationId: data as string }
}

export async function getConversation(conversationId: string): Promise<DbConversation | null> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("conversations")
    .select("*")
    .eq("id", conversationId)
    .maybeSingle()

  if (error) throw new Error(`会話の取得に失敗しました: ${error.message}`)
  if (!data) return null

  return {
    id: data.id,
    requestId: data.request_id,
    craftsmanId: data.craftsman_id,
    createdAt: data.created_at,
  }
}

interface MessageRow {
  id: string
  conversation_id: string
  sender_id: string
  text: string
  created_at: string
  read_at: string | null
  message_attachments: {
    id: string
    message_id: string
    storage_path: string
    file_name: string
    mime_type: string | null
    size_bytes: number | null
  }[]
}

export async function listMessages(conversationId: string): Promise<DbMessage[]> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("messages")
    .select("*, message_attachments(*)")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })

  if (error) throw new Error(`メッセージの取得に失敗しました: ${error.message}`)

  const rows = (data ?? []) as unknown as MessageRow[]
  const messages: DbMessage[] = []

  for (const row of rows) {
    const attachments: DbMessageAttachment[] = []
    for (const att of row.message_attachments ?? []) {
      const { data: signed } = await supabase.storage
        .from("chat-attachments")
        .createSignedUrl(att.storage_path, 60 * 10)
      attachments.push({
        id: att.id,
        messageId: att.message_id,
        storagePath: att.storage_path,
        fileName: att.file_name,
        mimeType: att.mime_type,
        sizeBytes: att.size_bytes,
        signedUrl: signed?.signedUrl,
      })
    }
    messages.push({
      id: row.id,
      conversationId: row.conversation_id,
      senderId: row.sender_id,
      text: row.text,
      createdAt: row.created_at,
      readAt: row.read_at,
      attachments,
    })
  }

  return messages
}

export interface SendMessageAttachmentInput {
  storagePath: string
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
}

export async function sendMessage(
  conversationId: string,
  text: string,
  attachments: SendMessageAttachmentInput[] = []
): Promise<{ id: string }> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  if (!text.trim() && attachments.length === 0) {
    throw new Error("メッセージ本文または添付ファイルが必要です")
  }

  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: profile.id,
      text: text.trim(),
    })
    .select("id")
    .single()

  if (error) throw new Error(`メッセージの送信に失敗しました: ${error.message}`)

  if (attachments.length > 0) {
    const { error: attError } = await supabase.from("message_attachments").insert(
      attachments.map((a) => ({
        message_id: data.id,
        storage_path: a.storagePath,
        file_name: a.fileName,
        mime_type: a.mimeType,
        size_bytes: a.sizeBytes,
      }))
    )
    if (attError) throw new Error(`添付ファイルの保存に失敗しました: ${attError.message}`)
  }

  return { id: data.id as string }
}

/** 相手から届いたメッセージを既読にする。自分の送信メッセージは対象外（RLSでも保証）。 */
export async function markMessagesRead(conversationId: string): Promise<void> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()
  const { error } = await supabase
    .from("messages")
    .update({ read_at: new Date().toISOString() })
    .eq("conversation_id", conversationId)
    .neq("sender_id", profile.id)
    .is("read_at", null)

  if (error) throw new Error(`既読化に失敗しました: ${error.message}`)
}

/** チャット添付用の署名付きアップロードURLを発行する。 */
export async function createChatAttachmentUploadUrl(
  conversationId: string,
  fileName: string
): Promise<{ path: string; signedUrl: string; token: string }> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()
  const safeName = fileName.replace(/[^\w.\-]/g, "_")
  const path = `${conversationId}/${Date.now()}-${safeName}`

  const { data, error } = await supabase.storage
    .from("chat-attachments")
    .createSignedUploadUrl(path)

  if (error) throw new Error(`アップロードURLの発行に失敗しました: ${error.message}`)

  return { path, signedUrl: data.signedUrl, token: data.token }
}

export interface ConversationSummary {
  conversation: DbConversation
  requestTitle: string
  requestStatus: string
  lastMessage: { text: string; createdAt: string; senderId: string } | null
  unreadCount: number
}

interface ConversationForCraftsmanRow {
  id: string
  request_id: string
  craftsman_id: string
  created_at: string
  requests: { title: string; status: string } | null
}

/**
 * ログイン中職人（craftsman_profiles.id）に紐づく会話一覧を、
 * 依頼タイトル・最新メッセージ・未読数つきで取得する。
 */
export async function listConversationsForCraftsman(
  craftsmanId: string
): Promise<ConversationSummary[]> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("conversations")
    .select("id, request_id, craftsman_id, created_at, requests(title, status)")
    .eq("craftsman_id", craftsmanId)
    .order("created_at", { ascending: false })

  if (error) throw new Error(`会話一覧の取得に失敗しました: ${error.message}`)

  const rows = (data ?? []) as unknown as ConversationForCraftsmanRow[]

  const summaries: ConversationSummary[] = []
  for (const row of rows) {
    const { data: lastMessages } = await supabase
      .from("messages")
      .select("text, created_at, sender_id")
      .eq("conversation_id", row.id)
      .order("created_at", { ascending: false })
      .limit(1)

    const { count } = await supabase
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", row.id)
      .neq("sender_id", profile.id)
      .is("read_at", null)

    const last = lastMessages?.[0]

    summaries.push({
      conversation: {
        id: row.id,
        requestId: row.request_id,
        craftsmanId: row.craftsman_id,
        createdAt: row.created_at,
      },
      requestTitle: row.requests?.title ?? "依頼",
      requestStatus: row.requests?.status ?? "matching",
      lastMessage: last
        ? { text: last.text as string, createdAt: last.created_at as string, senderId: last.sender_id as string }
        : null,
      unreadCount: count ?? 0,
    })
  }

  return summaries
}

interface ConversationForRequestRow {
  id: string
  request_id: string
  craftsman_id: string
  created_at: string
}

/** 案件に紐づく、開始済みの会話一覧を取得する（依頼者の「会話を選ぶ」一覧用）。 */
export async function listConversationsForRequest(requestId: string): Promise<DbConversation[]> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("conversations")
    .select("id, request_id, craftsman_id, created_at")
    .eq("request_id", requestId)
    .order("created_at", { ascending: false })

  if (error) throw new Error(`会話一覧の取得に失敗しました: ${error.message}`)

  return ((data ?? []) as unknown as ConversationForRequestRow[]).map((row) => ({
    id: row.id,
    requestId: row.request_id,
    craftsmanId: row.craftsman_id,
    createdAt: row.created_at,
  }))
}
