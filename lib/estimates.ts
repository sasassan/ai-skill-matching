"use server"

import { revalidatePath } from "next/cache"

import { createServerSupabaseClient } from "@/lib/supabase-server"
import { getServerProfile } from "@/lib/supabase-server"
import type {
  DbEstimate,
  DbEstimateItem,
  DbTransaction,
  TransactionStatus,
  TransactionViewerRole,
} from "@/lib/types"

export interface EstimateItemInput {
  name: string
  quantity: number
  unitPrice: number
  note?: string
}

export interface CreateEstimateInput {
  conversationId: string
  requestId: string
  items: EstimateItemInput[]
  description: string
  notes?: string
  validUntil: string // ISO date string
}

const TAX_RATE = 0.1

/**
 * 見積を作成する。金額・税額はクライアント入力を信用せず、サーバー側で再計算する。
 * craftsman_idはログイン職人のプロフィールIDから導出する。
 */
export async function createEstimate(
  input: CreateEstimateInput
): Promise<{ id: string }> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")
  if (input.items.length === 0) throw new Error("見積明細が1件も入力されていません")

  const supabase = await createServerSupabaseClient()

  const { data: craftsmanProfile, error: craftsmanError } = await supabase
    .from("craftsman_profiles")
    .select("id")
    .eq("user_id", profile.id)
    .maybeSingle()

  if (craftsmanError || !craftsmanProfile) {
    throw new Error("職人プロフィールが見つかりません")
  }

  const itemsWithAmount = input.items.map((item) => {
    if (item.quantity <= 0) throw new Error("数量は1以上を指定してください")
    if (item.unitPrice < 0) throw new Error("単価は0以上を指定してください")
    return { ...item, amount: Math.round(item.quantity * item.unitPrice) }
  })

  const subtotal = itemsWithAmount.reduce((sum, item) => sum + item.amount, 0)
  const tax = Math.round(subtotal * TAX_RATE)
  const total = subtotal + tax

  const { data: estimate, error } = await supabase
    .from("estimates")
    .insert({
      conversation_id: input.conversationId,
      request_id: input.requestId,
      craftsman_id: craftsmanProfile.id,
      subtotal,
      tax,
      total,
      description: input.description,
      notes: input.notes || null,
      valid_until: input.validUntil,
    })
    .select("id")
    .single()

  if (error) throw new Error(`見積の作成に失敗しました: ${error.message}`)

  const { error: itemsError } = await supabase.from("estimate_items").insert(
    itemsWithAmount.map((item) => ({
      estimate_id: estimate.id,
      name: item.name,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      amount: item.amount,
      note: item.note || null,
    }))
  )

  if (itemsError) throw new Error(`見積明細の保存に失敗しました: ${itemsError.message}`)

  revalidatePath(`/request/${input.requestId}/estimates`)
  return { id: estimate.id as string }
}

interface EstimateRow {
  id: string
  conversation_id: string
  request_id: string
  craftsman_id: string
  subtotal: number
  tax: number
  total: number
  description: string
  notes: string | null
  valid_until: string
  status: DbEstimate["status"]
  created_at: string
  updated_at: string
  estimate_items: {
    id: string
    name: string
    quantity: number
    unit_price: number
    amount: number
    note: string | null
  }[]
}

function mapEstimateRow(row: EstimateRow): DbEstimate {
  const items: DbEstimateItem[] = (row.estimate_items ?? []).map((i) => ({
    id: i.id,
    name: i.name,
    quantity: i.quantity,
    unitPrice: i.unit_price,
    amount: i.amount,
    note: i.note,
  }))

  return {
    id: row.id,
    conversationId: row.conversation_id,
    requestId: row.request_id,
    craftsmanId: row.craftsman_id,
    subtotal: row.subtotal,
    tax: row.tax,
    total: row.total,
    description: row.description,
    notes: row.notes,
    validUntil: row.valid_until,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items,
  }
}

export async function listEstimatesForRequest(requestId: string): Promise<DbEstimate[]> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("estimates")
    .select("*, estimate_items(*)")
    .eq("request_id", requestId)
    .order("created_at", { ascending: false })

  if (error) throw new Error(`見積一覧の取得に失敗しました: ${error.message}`)
  return ((data ?? []) as unknown as EstimateRow[]).map(mapEstimateRow)
}

export async function getEstimateById(estimateId: string): Promise<DbEstimate | null> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("estimates")
    .select("*, estimate_items(*)")
    .eq("id", estimateId)
    .maybeSingle()

  if (error) throw new Error(`見積の取得に失敗しました: ${error.message}`)
  return data ? mapEstimateRow(data as unknown as EstimateRow) : null
}

export interface AcceptEstimateResult {
  transactionId: string
}

/**
 * 見積を承認する。accept_estimate RPC（SECURITY DEFINER）を呼び出し、
 * 行ロック・期限検証・一意制約により同時承認・二重クリックでも取引が1件のみになることを保証する。
 * RPCのエラーはユーザー向けメッセージに変換して返す。
 */
export async function acceptEstimateAction(
  estimateId: string
): Promise<AcceptEstimateResult> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase.rpc("accept_estimate", {
    target_estimate_id: estimateId,
  })

  if (error) {
    const message = error.message || ""
    if (message.includes("not pending")) {
      throw new Error("この見積は既に処理済みです。ページを再読み込みしてください。")
    }
    if (message.includes("expired")) {
      throw new Error("この見積の有効期限が切れています。")
    }
    if (message.includes("already exists")) {
      throw new Error("この案件は既に別の見積で契約済みです。")
    }
    if (message.includes("not authorized")) {
      throw new Error("この見積を承認する権限がありません。")
    }
    throw new Error(`見積の承認に失敗しました: ${message}`)
  }

  revalidatePath(`/request`)
  return { transactionId: data as string }
}

export async function rejectEstimateAction(estimateId: string): Promise<void> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()
  const { error } = await supabase
    .from("estimates")
    .update({ status: "rejected" })
    .eq("id", estimateId)
    .eq("status", "pending")

  if (error) throw new Error(`見積の却下に失敗しました: ${error.message}`)
}

interface TransactionRow {
  id: string
  request_id: string
  craftsman_id: string
  estimate_id: string | null
  amount: number
  status: TransactionStatus
  created_at: string
  updated_at: string
}

function mapTransactionRow(row: TransactionRow): DbTransaction {
  return {
    id: row.id,
    requestId: row.request_id,
    craftsmanId: row.craftsman_id,
    estimateId: row.estimate_id,
    amount: row.amount,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function getTransactionByIdDb(id: string): Promise<DbTransaction | null> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("id", id)
    .maybeSingle()

  if (error) throw new Error(`取引の取得に失敗しました: ${error.message}`)
  return data ? mapTransactionRow(data as TransactionRow) : null
}

export async function listMyTransactions(): Promise<DbTransaction[]> {
  const profile = await getServerProfile()
  if (!profile) return []

  const supabase = await createServerSupabaseClient()

  // 依頼者・職人どちらの立場でもRLSが絞り込みを行うため、両方の条件でOR検索する。
  const { data, error } = await supabase
    .from("transactions")
    .select("*, requests!inner(requester_id), craftsman_profiles!inner(user_id)")
    .order("created_at", { ascending: false })

  if (error) throw new Error(`取引一覧の取得に失敗しました: ${error.message}`)
  return ((data ?? []) as unknown as TransactionRow[]).map(mapTransactionRow)
}

const ALLOWED_TRANSITIONS: Record<
  string,
  { requester: TransactionStatus[]; craftsman: TransactionStatus[] }
> = {
  contracted: { requester: [], craftsman: ["in_progress"] },
  in_progress: { requester: [], craftsman: ["delivered"] },
  delivered: { requester: ["completed"], craftsman: [] },
}

/**
 * ログイン中ユーザーが指定の取引において依頼者・職人どちらの立場かを判定する。
 * どちらでもない（権限なし）場合は "none" を返す。
 */
export async function getTransactionViewerRole(
  transactionId: string
): Promise<TransactionViewerRole> {
  const profile = await getServerProfile()
  if (!profile) return "none"

  const supabase = await createServerSupabaseClient()
  const { data: tx, error } = await supabase
    .from("transactions")
    .select("id, requests(requester_id), craftsman_profiles(user_id)")
    .eq("id", transactionId)
    .maybeSingle()

  if (error || !tx) return "none"

  const requesterId = (tx as unknown as { requests: { requester_id: string } }).requests
    ?.requester_id
  const craftsmanUserId = (tx as unknown as { craftsman_profiles: { user_id: string } })
    .craftsman_profiles?.user_id

  if (requesterId === profile.id) return "requester"
  if (craftsmanUserId === profile.id) return "craftsman"
  return "none"
}

/**
 * 取引ステータスを更新する。依頼者は完了確認のみ、職人は作業開始・納品のみ可能。
 */
export async function updateTransactionStatus(
  transactionId: string,
  nextStatus: TransactionStatus
): Promise<void> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()

  const { data: tx, error: fetchError } = await supabase
    .from("transactions")
    .select("id, status, request_id, craftsman_id, requests(requester_id), craftsman_profiles(user_id)")
    .eq("id", transactionId)
    .maybeSingle()

  if (fetchError || !tx) throw new Error("取引が見つかりません")

  const requesterId = (tx as unknown as { requests: { requester_id: string } }).requests?.requester_id
  const craftsmanUserId = (tx as unknown as { craftsman_profiles: { user_id: string } }).craftsman_profiles
    ?.user_id

  const isRequester = requesterId === profile.id
  const isCraftsman = craftsmanUserId === profile.id
  if (!isRequester && !isCraftsman) throw new Error("この取引を更新する権限がありません")

  const allowed = ALLOWED_TRANSITIONS[tx.status as string]
  const allowedNext = isRequester ? allowed?.requester : allowed?.craftsman
  if (!allowed || !allowedNext?.includes(nextStatus)) {
    throw new Error(`現在のステータス（${tx.status}）から${nextStatus}へは遷移できません`)
  }

  const { error } = await supabase
    .from("transactions")
    .update({ status: nextStatus, updated_at: new Date().toISOString() })
    .eq("id", transactionId)
    .eq("status", tx.status) // 楽観ロック：取得時点のstatusのままであることを確認してから更新

  if (error) throw new Error(`取引ステータスの更新に失敗しました: ${error.message}`)

  revalidatePath(`/transactions/${transactionId}`)
}
