import { notFound } from "next/navigation"

import { isDemoMode } from "@/lib/env"
import { createServerSupabaseClient, getServerProfile } from "@/lib/supabase-server"
import { getConversation, listMessages } from "@/lib/conversations"
import { getCraftsmanProfileWithUserById } from "@/lib/craftsmen"
import { ChatClient } from "./chat-client"
import { RequestMessagesClient } from "../request-messages-client"

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ id: string; conversationId: string }>
}) {
  const { id, conversationId } = await params

  if (isDemoMode()) {
    // デモモードでは会話IDの区別がないため、既存の案件単位チャット表示をそのまま流用する。
    return <RequestMessagesClient id={id} />
  }

  const profile = await getServerProfile()
  if (!profile) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">ログインが必要です</h1>
      </div>
    )
  }

  const conversation = await getConversation(conversationId)
  if (!conversation || conversation.requestId !== id) {
    notFound()
  }

  const supabase = await createServerSupabaseClient()
  const { data: request } = await supabase
    .from("requests")
    .select("id, title, requester_id, status")
    .eq("id", id)
    .maybeSingle()

  if (!request) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">依頼が見つかりません</h1>
      </div>
    )
  }

  const craftsman = await getCraftsmanProfileWithUserById(conversation.craftsmanId)
  const isRequester = request.requester_id === profile.id
  const isCraftsman = craftsman?.userId === profile.id

  if (!isRequester && !isCraftsman) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">この会話を閲覧する権限がありません</h1>
      </div>
    )
  }

  const { data: requesterProfile } = await supabase
    .from("profiles")
    .select("name, avatar_url")
    .eq("id", request.requester_id)
    .maybeSingle()

  const initialMessages = await listMessages(conversationId)

  return (
    <ChatClient
      conversationId={conversationId}
      requestId={id}
      requestTitle={request.title}
      currentUserId={profile.id}
      counterpartName={isRequester ? craftsman?.userName ?? "職人" : requesterProfile?.name ?? "依頼者"}
      counterpartAvatar={
        isRequester ? craftsman?.userAvatar ?? null : requesterProfile?.avatar_url ?? null
      }
      initialMessages={initialMessages}
      isCraftsman={isCraftsman}
    />
  )
}
