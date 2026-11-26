import Link from "next/link"
import { ArrowRight, Sparkles, Users, MessageCircle, Wrench } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { craftsmanProfiles, getUserById } from "@/lib/demo-data"
import { HeroRequestInput } from "@/components/hero-request-input"
import { isDemoMode } from "@/lib/env"
import { listAllCraftsmanProfilesWithUser } from "@/lib/craftsmen"

interface FeaturedCraftsman {
  id: string
  name: string
  avatar: string | undefined
  location: string
  bio: string
  rating: number
  skills: { id: string; name: string }[]
}

export default async function Page() {
  let featured: FeaturedCraftsman[]
  if (isDemoMode()) {
    featured = craftsmanProfiles.slice(0, 2).map((craftsman) => {
      const user = getUserById(craftsman.userId)
      return {
        id: craftsman.id,
        name: user?.name ?? "職人",
        avatar: user?.avatar,
        location: craftsman.location,
        bio: craftsman.bio,
        rating: craftsman.rating,
        skills: craftsman.skills,
      }
    })
  } else {
    const profiles = await listAllCraftsmanProfilesWithUser()
    featured = profiles.slice(0, 2).map((craftsman) => ({
      id: craftsman.id,
      name: craftsman.userName,
      avatar: craftsman.userAvatar ?? undefined,
      location: craftsman.location,
      bio: craftsman.bio,
      rating: craftsman.rating,
      skills: craftsman.skills,
    }))
  }

  return (
    <div className="flex flex-col">
      {/* Hero */}
      <section className="border-b border-border">
        <div className="container mx-auto px-4 py-20 md:py-28">
          <div className="mx-auto max-w-3xl text-center">
            <p className="mb-4 text-sm font-medium text-primary">
              車載収納・車両内装カスタムの相談サービス
            </p>
            <h1 className="font-serif text-4xl font-bold leading-tight text-foreground md:text-5xl lg:text-6xl">
              作りたいと、できるをつなぐ。
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">
              着脱式収納から車両内装カスタムまで、あなたの作りたいをAIが仕様に整理し、対応可能な職人とつなぎます。
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" className="gap-2">
                <Link href="/request/new">
                  無料で依頼を作成
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button variant="outline" size="lg" asChild>
                <Link href="/craftsmen">職人を探す</Link>
              </Button>
              <Button variant="ghost" size="lg" asChild>
                <Link href="#craftsman-recruit">職人の方はこちら</Link>
              </Button>
            </div>
          </div>

          {/* Natural language input card */}
          <div className="mx-auto mt-14 max-w-2xl">
            <HeroRequestInput />
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="container mx-auto px-4 py-20">
        <div className="mb-12 text-center">
          <h2 className="font-serif text-2xl font-bold md:text-3xl">
            3つの強み
          </h2>
          <p className="mt-3 text-muted-foreground">
            AI＋職人ネットワークで、車両のカスタム相談をスムーズにします。
          </p>
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          <Card className="rounded-xl">
            <CardHeader>
              <Sparkles className="mb-2 h-8 w-8 text-primary" />
              <CardTitle className="font-serif">AIが仕様を整理</CardTitle>
              <CardDescription>
                曖昧な要望でも、AIが車種・寸法・必要技能・素材を整理した仕様書案に変換します。内容はご自身で確認・編集できます。
              </CardDescription>
            </CardHeader>
          </Card>
          <Card className="rounded-xl">
            <CardHeader>
              <Users className="mb-2 h-8 w-8 text-primary" />
              <CardTitle className="font-serif">対応可能な職人をご紹介</CardTitle>
              <CardDescription>
                登録されている職人のスキル・実績・対応地域から、AIが候補をスコアリングしてご提案します。
              </CardDescription>
            </CardHeader>
          </Card>
          <Card className="rounded-xl">
            <CardHeader>
              <MessageCircle className="mb-2 h-8 w-8 text-primary" />
              <CardTitle className="font-serif">チャットでやり取り・見積り比較</CardTitle>
              <CardDescription>
                候補の職人ごとに分かれたチャットで相談し、届いた見積りを比較できます。決済機能は現在準備中です。
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      </section>

      {/* Featured craftsmen */}
      {featured.length > 0 && (
        <section className="bg-secondary/30 py-20">
          <div className="container mx-auto px-4">
            <div className="mb-12 text-center">
              <h2 className="font-serif text-2xl font-bold md:text-3xl">
                登録職人のご紹介
              </h2>
              <p className="mt-3 text-muted-foreground">
                車両内装カスタム・着脱式収納に対応する職人の一部をご紹介します。
              </p>
            </div>
            <div className="grid gap-6 md:grid-cols-2">
              {featured.map((craftsman) => (
                <Card key={craftsman.id} className="rounded-xl">
                  <CardContent className="p-6">
                    <div className="flex items-start gap-4">
                      <Avatar className="h-16 w-16">
                        <AvatarImage src={craftsman.avatar} alt={craftsman.name} />
                        <AvatarFallback>{craftsman.name.slice(0, 2)}</AvatarFallback>
                      </Avatar>
                      <div className="flex-1">
                        <div className="flex items-center justify-between">
                          <h3 className="font-serif text-lg font-bold">
                            {craftsman.name}
                          </h3>
                          <Badge variant="secondary">
                            ★ {craftsman.rating}
                          </Badge>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {craftsman.location}
                        </p>
                        <p className="mt-3 line-clamp-2 text-sm">{craftsman.bio}</p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          {craftsman.skills.map((skill) => (
                            <Badge key={skill.id} variant="outline">
                              {skill.name}
                            </Badge>
                          ))}
                        </div>
                        <div className="mt-5">
                          <Button variant="outline" size="sm" asChild>
                            <Link href={`/craftsman/${craftsman.id}`}>
                              プロフィールを見る
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Craftsman recruitment */}
      <section id="craftsman-recruit" className="container mx-auto px-4 py-20">
        <div className="mx-auto max-w-3xl">
          <Card className="rounded-2xl border-primary/20 bg-gradient-to-br from-card to-secondary/30">
            <CardContent className="p-6 md:p-10">
              <div className="flex items-start gap-3">
                <Wrench className="mt-1 h-7 w-7 shrink-0 text-primary" />
                <div>
                  <h2 className="font-serif text-xl font-bold md:text-2xl">
                    職人募集
                  </h2>
                  <p className="mt-2 text-muted-foreground">
                    車両内装カスタム・着脱式収納の製作に対応できる職人・工房を募集しています。
                  </p>
                </div>
              </div>
              <div className="mt-6 grid gap-6 sm:grid-cols-2">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">対象</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    木工・レザー加工・縫製・塗装・電装など、車両内装や収納什器の製作スキルをお持ちの方。対応可能な車種や設備は、プロフィール登録時にご自由に記載いただけます。
                  </p>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">応募方法</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    アカウント登録後、プロフィール編集画面から自己紹介・対応エリア・設備・対応可能な車種などを入力してください。登録後、依頼者からの案件に候補として表示されるようになります。
                  </p>
                </div>
              </div>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button asChild size="lg" className="gap-2">
                  <Link href="/craftsman/profile">
                    プロフィールを登録する
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button variant="outline" size="lg" asChild>
                  <Link href="/craftsman/jobs">案件一覧を見る</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  )
}
