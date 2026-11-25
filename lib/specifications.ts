"use server"

import { revalidatePath } from "next/cache"

import { createServerSupabaseClient } from "@/lib/supabase-server"
import { getServerProfile } from "@/lib/supabase-server"
import type { DbSpecification } from "@/lib/types"

interface SpecificationRow {
  id: string
  request_id: string
  title: string
  summary: string
  category: string
  required_skills: string[] | null
  materials: string[] | null
  budget: string | null
  deadline: string | null
  notes: string | null
  markdown_content: string | null
  edited_by_user: boolean
  visibility: DbSpecification["visibility"]
  created_at: string
  updated_at: string
}

function mapRow(row: SpecificationRow): DbSpecification {
  return {
    id: row.id,
    requestId: row.request_id,
    title: row.title,
    summary: row.summary,
    category: row.category,
    requiredSkills: row.required_skills ?? [],
    materials: row.materials ?? [],
    budget: row.budget,
    deadline: row.deadline,
    notes: row.notes,
    markdownContent: row.markdown_content,
    editedByUser: row.edited_by_user,
    visibility: row.visibility,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function getSpecificationByRequestId(
  requestId: string
): Promise<DbSpecification | null> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("specifications")
    .select("*")
    .eq("request_id", requestId)
    .maybeSingle()

  if (error) throw new Error(`仕様書の取得に失敗しました: ${error.message}`)
  return data ? mapRow(data as SpecificationRow) : null
}

export interface SaveSpecificationInput {
  title: string
  category: string
  summary: string
  budget: string
  deadline: string
  notes: string
  visibility: DbSpecification["visibility"]
}

/**
 * 仕様書への人の編集を保存する。edited_by_user=true を立てることで、
 * 以後の自動再生成が上書きしないようにする。
 */
export async function saveSpecification(
  specificationId: string,
  requestId: string,
  input: SaveSpecificationInput
): Promise<void> {
  const profile = await getServerProfile()
  if (!profile) throw new Error("ログインが必要です")

  const supabase = await createServerSupabaseClient()

  const { data: request, error: requestError } = await supabase
    .from("requests")
    .select("requester_id")
    .eq("id", requestId)
    .maybeSingle()

  if (requestError || !request || request.requester_id !== profile.id) {
    throw new Error("この仕様書を編集する権限がありません")
  }

  const { error } = await supabase
    .from("specifications")
    .update({
      title: input.title,
      category: input.category,
      summary: input.summary,
      budget: input.budget,
      deadline: input.deadline,
      notes: input.notes,
      visibility: input.visibility,
      edited_by_user: true,
      updated_at: new Date().toISOString(),
    })
    .eq("id", specificationId)

  if (error) throw new Error(`仕様の保存に失敗しました: ${error.message}`)

  revalidatePath(`/request/${requestId}/spec`)
}
