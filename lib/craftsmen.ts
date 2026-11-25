"use server"

import type { CraftsmanProfile, Skill } from "@/lib/demo-data"
import { createServerSupabaseClient } from "@/lib/supabase-server"

interface CraftsmanRow {
  id: string
  user_id: string
  bio: string | null
  location: string | null
  service_areas: string[] | null
  equipment: string[] | null
  special_skills: string[] | null
  rating: number | null
  review_count: number | null
  completed_orders: number | null
  hourly_rate: number | null
  craftsman_skills: { skills: { id: string; name: string; category: string } | null }[] | null
}

function mapRowToProfile(row: CraftsmanRow): CraftsmanProfile {
  const skills: Skill[] = (row.craftsman_skills ?? [])
    .map((cs) => cs.skills)
    .filter((s): s is { id: string; name: string; category: string } => Boolean(s))
    .map((s) => ({ id: s.id, name: s.name, category: s.category }))

  return {
    id: row.id,
    userId: row.user_id,
    bio: row.bio ?? "",
    location: row.location ?? "",
    prefecture: row.location ?? "",
    coordinates: { lat: 0, lng: 0 },
    serviceAreas: row.service_areas ?? [],
    skills,
    equipment: row.equipment ?? [],
    materials: [],
    specialSkills: row.special_skills ?? [],
    rating: row.rating ?? 0,
    reviewCount: row.review_count ?? 0,
    completedOrders: row.completed_orders ?? 0,
    hourlyRate: row.hourly_rate ?? undefined,
  }
}

/** 実データの職人プロフィール一覧を取得し、デモと同じCraftsmanProfile型で返す。 */
export async function listCraftsmanProfiles(): Promise<CraftsmanProfile[]> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("craftsman_profiles")
    .select(
      "id, user_id, bio, location, service_areas, equipment, special_skills, rating, review_count, completed_orders, hourly_rate, craftsman_skills(skills(id, name, category))"
    )

  if (error) throw new Error(`職人プロフィールの取得に失敗しました: ${error.message}`)
  return ((data ?? []) as unknown as CraftsmanRow[]).map(mapRowToProfile)
}

/** craftsman_profiles.id を指定して複数の職人プロフィールをまとめて取得する（マッチング候補表示用）。 */
export async function listCraftsmanProfilesByIds(
  craftsmanIds: string[]
): Promise<CraftsmanProfile[]> {
  if (craftsmanIds.length === 0) return []

  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("craftsman_profiles")
    .select(
      "id, user_id, bio, location, service_areas, equipment, special_skills, rating, review_count, completed_orders, hourly_rate, craftsman_skills(skills(id, name, category))"
    )
    .in("id", craftsmanIds)

  if (error) throw new Error(`職人プロフィールの取得に失敗しました: ${error.message}`)
  return ((data ?? []) as unknown as CraftsmanRow[]).map(mapRowToProfile)
}

export interface CraftsmanProfileWithUser extends CraftsmanProfile {
  userName: string
  userAvatar: string | null
}

interface CraftsmanWithUserRow extends CraftsmanRow {
  profiles: { name: string | null; avatar_url: string | null } | null
}

/**
 * craftsman_profiles.id を指定して、profilesの表示名・アバターを含めた職人情報を取得する。
 * マッチング候補カードや会話一覧の表示に使う。
 */
export async function listCraftsmanProfilesWithUserByIds(
  craftsmanIds: string[]
): Promise<CraftsmanProfileWithUser[]> {
  if (craftsmanIds.length === 0) return []

  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("craftsman_profiles")
    .select(
      "id, user_id, bio, location, service_areas, equipment, special_skills, rating, review_count, completed_orders, hourly_rate, craftsman_skills(skills(id, name, category)), profiles(name, avatar_url)"
    )
    .in("id", craftsmanIds)

  if (error) throw new Error(`職人プロフィールの取得に失敗しました: ${error.message}`)

  return ((data ?? []) as unknown as CraftsmanWithUserRow[]).map((row) => ({
    ...mapRowToProfile(row),
    userName: row.profiles?.name ?? "職人",
    userAvatar: row.profiles?.avatar_url ?? null,
  }))
}

/** 単一のcraftsman_profiles.idから、profilesの表示名・アバターを含めた職人情報を取得する。 */
export async function getCraftsmanProfileWithUserById(
  craftsmanId: string
): Promise<CraftsmanProfileWithUser | null> {
  const results = await listCraftsmanProfilesWithUserByIds([craftsmanId])
  return results[0] ?? null
}

/** 単一の職人プロフィールをcraftsman_profiles.idから取得する。見つからない場合はnull。 */
export async function getCraftsmanProfileById(
  craftsmanId: string
): Promise<CraftsmanProfile | null> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("craftsman_profiles")
    .select(
      "id, user_id, bio, location, service_areas, equipment, special_skills, rating, review_count, completed_orders, hourly_rate, craftsman_skills(skills(id, name, category))"
    )
    .eq("id", craftsmanId)
    .maybeSingle()

  if (error) throw new Error(`職人プロフィールの取得に失敗しました: ${error.message}`)
  return data ? mapRowToProfile(data as unknown as CraftsmanRow) : null
}

/** ログイン中ユーザー（auth uid）に紐づくcraftsman_profiles.idを取得する。職人プロフィール未登録ならnull。 */
export async function getCraftsmanProfileIdForUser(userId: string): Promise<string | null> {
  const supabase = await createServerSupabaseClient()
  const { data, error } = await supabase
    .from("craftsman_profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle()

  if (error) throw new Error(`職人プロフィールの取得に失敗しました: ${error.message}`)
  return data ? (data.id as string) : null
}

/**
 * マッチング候補の簡易フィルタ:
 * ① 必要技能が1つ以上合致 かつ ② 依頼の対応エリアがservice_areasに含まれる職人を対象とする。
 * フィルタ後の候補が2人未満の場合は、条件を緩めて全職人を対象にフォールバックする。
 */
export async function filterCandidateCraftsmen(
  requiredSkills: string[],
  serviceArea: string | null
): Promise<CraftsmanProfile[]> {
  const all = await listCraftsmanProfiles()
  const normalizedSkills = requiredSkills.map((s) => s.trim().toLowerCase())

  const filtered = all.filter((c) => {
    const skillMatch =
      normalizedSkills.length === 0 ||
      c.skills.some((s) => normalizedSkills.includes(s.name.trim().toLowerCase()))
    const areaMatch =
      !serviceArea ||
      c.serviceAreas.some((a) => a.trim() === serviceArea.trim()) ||
      c.location.includes(serviceArea.trim())
    return skillMatch && areaMatch
  })

  if (filtered.length >= 2) return filtered
  return all
}
