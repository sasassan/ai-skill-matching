import { notFound } from "next/navigation"

import { isDemoMode } from "@/lib/env"
import { getServerProfile, createServerSupabaseClient } from "@/lib/supabase-server"
import {
  getTransactionByIdDb,
  getTransactionViewerRole,
} from "@/lib/estimates"
import { getCraftsmanProfileWithUserById } from "@/lib/craftsmen"
import { TransactionDetailClient } from "./transaction-detail-client"
import { RealTransactionDetailClient } from "./real-transaction-detail-client"

export default async function TransactionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  if (isDemoMode()) {
    const { getTransactionById } = await import("@/lib/demo-data")
    const transaction = getTransactionById(id)
    if (!transaction) return notFound()
    return <TransactionDetailClient id={id} />
  }

  const profile = await getServerProfile()
  if (!profile) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">ログインが必要です</h1>
      </div>
    )
  }

  const transaction = await getTransactionByIdDb(id)
  if (!transaction) return notFound()

  const viewerRole = await getTransactionViewerRole(id)
  if (viewerRole === "none") {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">この取引を閲覧する権限がありません</h1>
      </div>
    )
  }

  const supabase = await createServerSupabaseClient()
  const { data: request } = await supabase
    .from("requests")
    .select("id, title")
    .eq("id", transaction.requestId)
    .maybeSingle()

  const craftsman = await getCraftsmanProfileWithUserById(transaction.craftsmanId)

  return (
    <RealTransactionDetailClient
      transaction={transaction}
      requestTitle={request?.title ?? "依頼"}
      craftsmanName={craftsman?.userName ?? "不明"}
      viewerRole={viewerRole}
    />
  )
}
