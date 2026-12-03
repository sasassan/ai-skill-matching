import { notFound } from "next/navigation"

import { isDemoMode } from "@/lib/env"
import { createServerSupabaseClient, getServerProfile } from "@/lib/supabase-server"
import { getEstimateById } from "@/lib/estimates"
import { getCraftsmanProfileWithUserById } from "@/lib/craftsmen"
import { EstimateDetailClient } from "./estimate-detail-client"
import { RealEstimateDetailClient } from "./real-estimate-detail-client"

export default async function EstimateDetailPage({
  params,
}: {
  params: Promise<{ id: string; estimateId: string }>
}) {
  const { id, estimateId } = await params

  if (isDemoMode()) {
    const { getEstimateById: getDemoEstimateById, getRequestById } = await import(
      "@/lib/demo-data"
    )
    const request = getRequestById(id)
    const estimate = getDemoEstimateById(estimateId)
    if (!request || !estimate || estimate.requestId !== id) return notFound()
    return <EstimateDetailClient requestId={id} estimateId={estimateId} />
  }

  const profile = await getServerProfile()
  if (!profile) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">ログインが必要です</h1>
      </div>
    )
  }

  const estimate = await getEstimateById(estimateId)
  if (!estimate || estimate.requestId !== id) return notFound()

  const supabase = await createServerSupabaseClient()
  const { data: request } = await supabase
    .from("requests")
    .select("id, title, requester_id")
    .eq("id", id)
    .maybeSingle()

  if (!request) return notFound()

  const craftsman = await getCraftsmanProfileWithUserById(estimate.craftsmanId)
  const isRequester = request.requester_id === profile.id
  const isCraftsman = craftsman?.userId === profile.id

  if (!isRequester && !isCraftsman) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">この見積もりを閲覧する権限がありません</h1>
      </div>
    )
  }

  return (
    <RealEstimateDetailClient
      requestId={id}
      requestTitle={request.title}
      estimate={estimate}
      craftsmanName={craftsman?.userName ?? "不明"}
      craftsmanLocation={craftsman?.location ?? ""}
      canApprove={isRequester}
    />
  )
}
