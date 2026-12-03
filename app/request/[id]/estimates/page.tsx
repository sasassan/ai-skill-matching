import { notFound } from "next/navigation"

import { isDemoMode } from "@/lib/env"
import { createServerSupabaseClient, getServerProfile } from "@/lib/supabase-server"
import { listEstimatesForRequest } from "@/lib/estimates"
import { getCraftsmanProfileWithUserById } from "@/lib/craftsmen"
import { EstimatesClient, RealEstimatesClient } from "./estimates-client"

export default async function EstimatesPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  if (isDemoMode()) {
    const { getRequestById } = await import("@/lib/demo-data")
    const request = getRequestById(id)
    if (!request) return notFound()
    return <EstimatesClient id={id} />
  }

  const profile = await getServerProfile()
  if (!profile) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">ログインが必要です</h1>
      </div>
    )
  }

  const supabase = await createServerSupabaseClient()
  const { data: request } = await supabase
    .from("requests")
    .select("id, title, requester_id")
    .eq("id", id)
    .maybeSingle()

  if (!request) return notFound()

  if (request.requester_id !== profile.id) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">この依頼を閲覧する権限がありません</h1>
      </div>
    )
  }

  const estimates = await listEstimatesForRequest(id)
  const craftsmen = await Promise.all(
    estimates.map((estimate) => getCraftsmanProfileWithUserById(estimate.craftsmanId))
  )

  const items = estimates.map((estimate, i) => ({
    estimate,
    craftsman: craftsmen[i],
  }))

  return <RealEstimatesClient requestId={id} requestTitle={request.title} items={items} />
}
