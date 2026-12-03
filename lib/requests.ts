"use server"

import { revalidatePath } from "next/cache"

import { createServerSupabaseClient } from "@/lib/supabase-server"
import { getServerProfile } from "@/lib/supabase-server"
import type { VehicleRequestDraft, DbRequest } from "@/lib/types"

function mapRowToRequest(row: Record<string, unknown>): DbRequest {
  return {
    id: row.id as string,
    requesterId: row.requester_id as string,
    title: (row.title as string) ?? "",
    description: (row.description as string) ?? "",
    status: row.status as DbRequest["status"],
    imageUrl: (row.image_url as string | null) ?? null,
    serviceArea: (row.service_area as string | null) ?? null,
    vehicleMake: (row.vehicle_make as string | null) ?? null,
    vehicleModel: (row.vehicle_model as string | null) ?? null,
    vehicleYear: (row.vehicle_year as string | null) ?? null,
    installPosition: (row.install_position as string | null) ?? null,
    dimensionWidth: (row.dimension_width as string | null) ?? null,
    dimensionDepth: (row.dimension_depth as string | null) ?? null,
    dimensionHeight: (row.dimension_height as string | null) ?? null,
    usagePurpose: (row.usage_purpose as string | null) ?? null,
    removalCondition: (row.removal_condition as string | null) ?? null,
    budgetText: (row.budget_text as string | null) ?? null,
    deadlineText: (row.deadline_text as string | null) ?? null,
    draftPayload: (row.draft_payload as VehicleRequestDraft | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }
}

/**
 * ログイン中ユーザーの既存下書き（status='draft'）を1件取得する。
 * 別デバイス・別セッションでの下書き復元に使用する。
 */
export async function getMyDraftRequest(): Promise<DbRequest | null> {
  const profile = await getServerProfile()
  if (!profile) return null

  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("requests")
    .select("*")
    .eq("requester_id", profile.id)
    .eq("status", "draft")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw new Error(`下書きの取得に失敗しました: ${error.message}`)
  return data ? mapRowToRequest(data) : null
}

/**
 * 下書きを作成または更新する（ログイン済みユーザーのみ）。
 * requestIdが指定された場合は既存行を更新し、所有権をサーバー側で再検証する。
 */
export async function saveDraftRequest(
  requestId: string | null,
  draft: Partial<VehicleRequestDraft>
): Promise<{ id: string }> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()

  const payload = {
    requester_id: profile.id,
    title: draft.title || "下書き",
    description: draft.description ?? "",
    status: "draft" as const,
    service_area: draft.serviceArea || null,
    vehicle_make: draft.vehicleMake || null,
    vehicle_model: draft.vehicleModel || null,
    vehicle_year: draft.vehicleYear || null,
    install_position: draft.installPosition || null,
    dimension_width: draft.dimensionWidth || null,
    dimension_depth: draft.dimensionDepth || null,
    dimension_height: draft.dimensionHeight || null,
    usage_purpose: draft.usagePurpose || null,
    removal_condition: draft.removalCondition || null,
    budget_text: draft.budget || null,
    deadline_text: draft.deadline || null,
    draft_payload: draft,
    updated_at: new Date().toISOString(),
  }

  if (requestId) {
    const { data: existing, error: fetchError } = await supabase
      .from("requests")
      .select("id, requester_id, status")
      .eq("id", requestId)
      .maybeSingle()

    if (fetchError) throw new Error(`下書きの確認に失敗しました: ${fetchError.message}`)
    if (!existing || existing.requester_id !== profile.id) {
      throw new Error("この下書きを編集する権限がありません")
    }
    if (existing.status !== "draft") {
      // 既に提出済みの案件は上書きしない。新規下書きとして扱う。
      requestId = null
    } else {
      const { error } = await supabase.from("requests").update(payload).eq("id", requestId)
      if (error) throw new Error(`下書きの更新に失敗しました: ${error.message}`)
      return { id: requestId }
    }
  }

  const { data, error } = await supabase
    .from("requests")
    .insert(payload)
    .select("id")
    .single()

  if (error) throw new Error(`下書きの保存に失敗しました: ${error.message}`)
  return { id: data.id as string }
}

export interface SubmitRequestInput {
  requestId: string
  structured: {
    title: string
    category: string
    requiredSkills: string[]
    materials: string[]
    budget: string
    deadline: string
    notes: string
  }
  markdownContent: string
}

/**
 * 下書きを正式な案件として提出する。
 * status を draft -> structured に遷移し、specifications行を作成する。
 * 成功時は作成済みの案件ID（既存のrequestId）を返す。失敗時は例外を投げ、
 * 呼び出し側（クライアント）の入力stateは変更しない。
 */
export async function submitRequest(input: SubmitRequestInput): Promise<{ id: string }> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()

  const { data: existing, error: fetchError } = await supabase
    .from("requests")
    .select("id, requester_id")
    .eq("id", input.requestId)
    .maybeSingle()

  if (fetchError) throw new Error(`案件の確認に失敗しました: ${fetchError.message}`)
  if (!existing || existing.requester_id !== profile.id) {
    throw new Error("この案件を編集する権限がありません")
  }

  const { error: updateError } = await supabase
    .from("requests")
    .update({
      title: input.structured.title,
      status: "structured",
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.requestId)

  if (updateError) throw new Error(`案件の提出に失敗しました: ${updateError.message}`)

  const { error: specError } = await supabase.from("specifications").insert({
    request_id: input.requestId,
    title: input.structured.title,
    summary: input.structured.category,
    category: input.structured.category,
    required_skills: input.structured.requiredSkills,
    materials: input.structured.materials,
    budget: input.structured.budget,
    deadline: input.structured.deadline,
    notes: input.structured.notes,
    markdown_content: input.markdownContent,
    edited_by_user: false,
  })

  if (specError) throw new Error(`仕様書の保存に失敗しました: ${specError.message}`)

  revalidatePath(`/request/${input.requestId}/spec`)
  return { id: input.requestId }
}
