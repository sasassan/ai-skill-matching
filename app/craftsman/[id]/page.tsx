import Link from "next/link"
import { Star, MapPin, Wrench, Award, ArrowLeft } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Separator } from "@/components/ui/separator"
import { CraftsmanMap } from "@/components/craftsman-map"
import {
  getCraftsmanById,
  getUserById,
  getPortfolioForCraftsman,
  getReviewsForUser,
  getAverageCategoryScores,
  type CraftsmanProfile,
  type PortfolioItem,
} from "@/lib/demo-data"
import { ReviewStars } from "@/components/review-stars"
import { isDemoMode } from "@/lib/env"
import {
  getCraftsmanProfileWithUserById,
  listPortfolioForCraftsman,
  listReviewsForUser,
  type SimpleReview,
} from "@/lib/craftsmen"

interface ProfileView {
  craftsman: CraftsmanProfile
  displayName: string
  avatar: string | undefined
  hasCoordinates: boolean
}

export default async function CraftsmanDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  let view: ProfileView | null = null
  let portfolio: PortfolioItem[] = []
  let reviews: { id: string; reviewerName: string; rating: number; comment: string | null; photos?: string[] }[] = []
  let categoryScores: ReturnType<typeof getAverageCategoryScores> | undefined

  if (isDemoMode()) {
    const craftsman = getCraftsmanById(id)
    const user = craftsman ? getUserById(craftsman.userId) : undefined
    if (craftsman && user) {
      view = {
        craftsman,
        displayName: user.name,
        avatar: user.avatar,
        hasCoordinates: true,
      }
      portfolio = getPortfolioForCraftsman(craftsman.id)
      categoryScores = getAverageCategoryScores(craftsman.userId)
      reviews = getReviewsForUser(craftsman.userId).map((r) => {
        const reviewer = getUserById(r.reviewerId)
        return {
          id: r.id,
          reviewerName: reviewer?.name ?? "依頼者",
          rating: r.rating,
          comment: r.comment,
          photos: r.photos,
        }
      })
    }
  } else {
    const craftsman = await getCraftsmanProfileWithUserById(id)
    if (craftsman) {
      view = {
        craftsman,
        displayName: craftsman.userName,
        avatar: craftsman.userAvatar ?? undefined,
        hasCoordinates: false,
      }
      const [portfolioData, reviewData] = await Promise.all([
        listPortfolioForCraftsman(craftsman.id),
        listReviewsForUser(craftsman.userId),
      ])
      portfolio = portfolioData
      reviews = (reviewData as SimpleReview[]).map((r) => ({
        id: r.id,
        reviewerName: r.reviewerName,
        rating: r.rating,
        comment: r.comment,
      }))
      // 実データのreviewsテーブルにはカテゴリ別評価がないため、総合評価のみ表示する
      categoryScores = undefined
    }
  }

  if (!view) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <h1 className="font-serif text-2xl font-bold">職人プロフィールが見つかりません</h1>
      </div>
    )
  }

  const { craftsman, displayName, avatar, hasCoordinates } = view

  return (
    <div className="container mx-auto max-w-4xl px-4 py-10">
      <Button variant="ghost" size="sm" asChild className="mb-4">
        <Link href="/craftsmen">
          <ArrowLeft className="mr-1 h-4 w-4" />
          職人一覧に戻る
        </Link>
      </Button>

      <Card className="rounded-2xl">
        <CardContent className="p-6 md:p-8">
          <div className="flex flex-col gap-6 md:flex-row">
            <Avatar className="h-24 w-24 md:h-32 md:w-32">
              <AvatarImage src={avatar} alt={displayName} />
              <AvatarFallback className="text-2xl">{displayName.slice(0, 2)}</AvatarFallback>
            </Avatar>
            <div className="flex-1">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h1 className="font-serif text-2xl font-bold">{displayName}</h1>
                  <p className="flex items-center gap-1 text-sm text-muted-foreground">
                    <MapPin className="h-4 w-4" aria-hidden="true" />{craftsman.location}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="default" className="gap-1">
                    <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                    {craftsman.rating}
                  </Badge>
                  <Badge variant="secondary">
                    レビュー {craftsman.reviewCount}件
                  </Badge>
                </div>
              </div>

              <p className="mt-4 leading-relaxed">{craftsman.bio}</p>

              <div className="mt-6 flex flex-wrap gap-2">
                {craftsman.skills.map((skill) => (
                  <Badge key={skill.id} variant="secondary">
                    {skill.name}
                  </Badge>
                ))}
              </div>

              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <Button asChild className="gap-2">
                  <Link href="/request/new">
                    <Wrench className="h-4 w-4" aria-hidden="true" />
                    この職人に依頼する
                  </Link>
                </Button>
                <Button variant="outline" asChild>
                  <a href="#portfolio">施工例を見る</a>
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-8 rounded-2xl">
        <CardHeader>
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-primary" aria-hidden="true" />
            <CardTitle className="font-serif">所在地・対応地域</CardTitle>
          </div>
          <CardDescription>
            所在地: {craftsman.location || "未登録"} / 対応地域:{" "}
            {craftsman.serviceAreas.length > 0 ? craftsman.serviceAreas.join("・") : "未登録"}
          </CardDescription>
        </CardHeader>
        {hasCoordinates && (
          <CardContent className="p-3">
            <CraftsmanMap
              markers={[
                {
                  id: craftsman.id,
                  lat: craftsman.coordinates.lat,
                  lng: craftsman.coordinates.lng,
                  name: displayName,
                  location: craftsman.location,
                  rating: craftsman.rating,
                },
              ]}
              height={320}
            />
          </CardContent>
        )}
      </Card>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-primary" aria-hidden="true" />
              <CardTitle className="font-serif">設備・機材</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            {craftsman.equipment.length > 0 ? (
              <ul className="space-y-2">
                {craftsman.equipment.map((item) => (
                  <li key={item} className="flex items-center gap-2 text-sm">
                    <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">登録されていません。</p>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Award className="h-5 w-5 text-primary" aria-hidden="true" />
              <CardTitle className="font-serif">対応車種・こんなこともできます</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            {craftsman.specialSkills.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {craftsman.specialSkills.map((skill) => (
                  <Badge key={skill} variant="outline">{skill}</Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">登録されていません。</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Separator className="my-10" />

      <section aria-labelledby="reviews-heading">
        <div className="mb-6">
          <h2 id="reviews-heading" className="font-serif text-2xl font-bold">評価・レビュー</h2>
          <p className="mt-1 text-muted-foreground">
            {reviews.length > 0
              ? `${reviews.length}件のレビュー`
              : "まだレビューはありません"}
          </p>
        </div>
        {reviews.length > 0 ? (
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="rounded-2xl lg:col-span-1">
              <CardHeader>
                <CardTitle className="font-serif text-base">
                  総合評価
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-3">
                  <ReviewStars rating={craftsman.rating} size="lg" />
                  <span className="font-serif text-3xl font-bold">
                    {craftsman.rating.toFixed(1)}
                  </span>
                </div>
                {categoryScores && (
                  <div className="mt-4 space-y-2">
                    <div>
                      <p className="text-xs text-muted-foreground">品質</p>
                      <ReviewStars
                        rating={categoryScores.quality}
                        size="sm"
                        showValue
                      />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        コミュニケーション
                      </p>
                      <ReviewStars
                        rating={categoryScores.communication}
                        size="sm"
                        showValue
                      />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        納期遵守
                      </p>
                      <ReviewStars
                        rating={categoryScores.deadline}
                        size="sm"
                        showValue
                      />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">コスパ</p>
                      <ReviewStars
                        rating={categoryScores.costPerformance}
                        size="sm"
                        showValue
                      />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="space-y-4 lg:col-span-2">
              {reviews.map((review) => (
                <Card key={review.id} className="rounded-2xl">
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="font-serif text-base">
                        {review.reviewerName}
                      </CardTitle>
                      <ReviewStars
                        rating={review.rating}
                        size="sm"
                        showValue
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm text-muted-foreground">
                      {review.comment}
                    </p>
                    {review.photos && review.photos.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {review.photos.map((photo, idx) => (
                          <img
                            key={idx}
                            src={photo}
                            alt={`レビュー写真 ${idx + 1}`}
                            className="h-20 w-20 rounded-xl object-cover"
                          />
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground">
            まだレビューが投稿されていません。
          </p>
        )}
      </section>

      <Separator className="my-10" />

      <section id="portfolio" aria-labelledby="portfolio-heading">
        <div className="mb-6">
          <h2 id="portfolio-heading" className="font-serif text-2xl font-bold">施工例</h2>
          <p className="mt-1 text-muted-foreground">
            これまでの制作実績をご紹介します。
          </p>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          {portfolio.map((item) => (
            <Card key={item.id} className="overflow-hidden rounded-2xl">
              {item.image && (
                <img
                  src={item.image}
                  alt={item.title}
                  className="aspect-video w-full object-cover"
                />
              )}
              <CardHeader className="pt-4">
                <CardTitle className="font-serif text-base">{item.title}</CardTitle>
                <CardDescription>{item.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {item.tags.map((tag) => (
                    <Badge key={tag} variant="secondary">{tag}</Badge>
                  ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        {portfolio.length === 0 && (
          <p className="text-muted-foreground">施工例はまだ登録されていません。</p>
        )}
      </section>
    </div>
  )
}
