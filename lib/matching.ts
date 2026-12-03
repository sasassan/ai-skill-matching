"use server"

import { revalidatePath } from "next/cache"

import { scoreMatching, type StructuredRequest } from "@/lib/ai"
import { filterCandidateCraftsmen } from "@/lib/craftsmen"
import { createServerSupabaseClient } from "@/lib/supabase-server"
import { getServerProfile } from "@/lib/supabase-server"
import type { DbMatch } from "@/lib/types"

interface SpecificationRow {
  title: string
  category: string
  summary: string
  required_skills: string[]
  materials: string[]
  budget: string | null
  deadline: string | null
  notes: string | null
}

/**
 * 案件のマッチング候補を生成し matches テーブルへ保存する（既存行はUPSERTで更新）。
 * 表示の度にAIを呼ばないよう、案件ごとに1回生成してキャッシュする設計とし、
 * 再生成は呼び出し側（「再マッチング」操作）でのみ行う。
 */
export async function generateMatches(requestId: string): Promise<DbMatch[]> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()

  const { data: request, error: requestError } = await supabase
    .from("requests")
    .select("id, requester_id, service_area")
    .eq("id", requestId)
    .maybeSingle()

  if (requestError || !request) throw new Error("案件が見つかりません")
  if (request.requester_id !== profile.id) throw new Error("この案件を操作する権限がありません")

  const { data: spec, error: specError } = await supabase
    .from("specifications")
    .select("title, category, summary, required_skills, materials, budget, deadline, notes")
    .eq("request_id", requestId)
    .maybeSingle()

  if (specError || !spec) throw new Error("仕様書が未作成のためマッチングできません")

  const specRow = spec as SpecificationRow
  const structured: StructuredRequest = {
    title: specRow.title,
    category: specRow.category,
    summary: specRow.summary,
    requiredSkills: specRow.required_skills ?? [],
    materials: specRow.materials ?? [],
    budget: specRow.budget ?? "未定",
    deadline: specRow.deadline ?? "未定",
    notes: specRow.notes ?? "",
  }

  const candidates = await filterCandidateCraftsmen(
    structured.requiredSkills,
    request.service_area as string | null
  )

  if (candidates.length === 0) {
    return []
  }

  const scores = await scoreMatching(
    structured,
    candidates.map((c) => c.id)
  )

  const { error: upsertError } = await supabase.from("matches").upsert(
    scores.map((s) => ({
      request_id: requestId,
      craftsman_id: s.craftsmanId,
      score: s.score,
      reason: s.reason,
    })),
    { onConflict: "request_id,craftsman_id" }
  )

  if (upsertError) throw new Error(`マッチング結果の保存に失敗しました: ${upsertError.message}`)

  revalidatePath(`/request/${requestId}/matches`)
  return listMatchesForRequest(requestId)
}

interface MatchRow {
  id: string
  request_id: string
  craftsman_id: string
  score: number
  reason: string | null
  status: DbMatch["status"]
  created_at: string
}

export async function listMatchesForRequest(requestId: string): Promise<DbMatch[]> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("matches")
    .select("*")
    .eq("request_id", requestId)
    .order("score", { ascending: false })

  if (error) throw new Error(`マッチング結果の取得に失敗しました: ${error.message}`)
  return ((data ?? []) as MatchRow[]).map((row) => ({
    id: row.id,
    requestId: row.request_id,
    craftsmanId: row.craftsman_id,
    score: row.score,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
  }))
}
