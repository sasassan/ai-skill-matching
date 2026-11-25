import Link from "next/link"
import { MessageCircle } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { isDemoMode } from "@/lib/env"
import { createServerSupabaseClient, getServerProfile } from "@/lib/supabase-server"
import { listConversationsForRequest } from "@/lib/conversations"
import { listCraftsmanProfilesWithUserByIds } from "@/lib/craftsmen"
import { formatDate } from "@/lib/utils"
import { RequestMessagesClient } from "./request-messages-client"

export default async function RequestMessagesPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  if (isDemoMode()) {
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

  const supabase = await createServerSupabaseClient()
  const { data: request } = await supabase
    .from("requests")
    .select("id, title, requester_id")
    .eq("id", id)
    .maybeSingle()

  if (!request) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">依頼が見つかりません</h1>
      </div>
    )
  }

  if (request.requester_id !== profile.id) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">この依頼を閲覧する権限がありません</h1>
      </div>
    )
  }

  const conversations = await listConversationsForRequest(id)
  const craftsmen =
    conversations.length > 0
      ? await listCraftsmanProfilesWithUserByIds(conversations.map((c) => c.craftsmanId))
      : []

  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <div className="mb-8">
        <p className="text-sm text-muted-foreground">{request.title}</p>
        <h1 className="font-serif text-2xl font-bold">相談中の技能者</h1>
        <p className="mt-2 text-muted-foreground">
          会話を選んでメッセージのやり取りを続けましょう。
        </p>
      </div>

      <div className="space-y-4">
        {conversations.map((conversation) => {
          const craftsman = craftsmen.find((c) => c.id === conversation.craftsmanId)
          return (
            <Card key={conversation.id} className="rounded-2xl">
              <CardHeader className="flex-row items-center justify-between">
                <div className="flex items-center gap-3">
                  <Avatar className="h-10 w-10">
                    <AvatarImage
                      src={craftsman?.userAvatar ?? undefined}
                      alt={craftsman?.userName ?? "職人"}
                    />
                    <AvatarFallback>{(craftsman?.userName ?? "職人").slice(0, 2)}</AvatarFallback>
                  </Avatar>
                  <div>
                    <CardTitle className="font-serif text-base">
                      {craftsman?.userName ?? "職人"}
                    </CardTitle>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDate(conversation.createdAt)} に開始
                    </p>
                  </div>
                </div>
                <Badge variant="secondary">相談中</Badge>
              </CardHeader>
              <CardContent className="flex justify-end">
                <Button size="sm" asChild className="gap-1">
                  <Link href={`/request/${id}/messages/${conversation.id}`}>
                    <MessageCircle className="h-4 w-4" />
                    開く
                  </Link>
                </Button>
              </CardContent>
            </Card>
          )
        })}

        {conversations.length === 0 && (
          <Card className="rounded-2xl">
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
              <MessageCircle className="h-10 w-10 text-muted-foreground" />
              <p className="text-muted-foreground">まだ相談を開始した技能者がいません。</p>
              <Button asChild size="sm">
                <Link href={`/request/${id}/matches`}>マッチング候補を見る</Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
