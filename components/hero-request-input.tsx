"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Sparkles } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

export const HERO_REQUEST_DRAFT_KEY = "skillmatch-hero-draft"

export function HeroRequestInput() {
  const router = useRouter()
  const [value, setValue] = useState("")

  function handleSubmit() {
    const trimmed = value.trim()
    if (trimmed) {
      sessionStorage.setItem(HERO_REQUEST_DRAFT_KEY, trimmed)
    }
    router.push("/request/new")
  }

  return (
    <Card className="rounded-2xl">
      <CardContent className="p-6 md:p-8">
        <label
          htmlFor="hero-request"
          className="mb-3 block font-serif text-lg font-medium"
        >
          まずは作りたいことを自然語で入力
        </label>
        <textarea
          id="hero-request"
          rows={3}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="例：アルファードの3列目シート下に、キャンプ道具と子供用品を分けられる着脱式収納ボックスが欲しい..."
          aria-describedby="hero-request-hint"
          className="w-full resize-none rounded-xl border border-input bg-background px-4 py-3 text-base outline-none ring-ring placeholder:text-muted-foreground focus-visible:ring-1 md:text-sm"
        />
        <p id="hero-request-hint" className="sr-only">
          入力内容は次の依頼作成画面に引き継がれます。
        </p>
        <div className="mt-4 flex items-center justify-end">
          <Button className="gap-2" onClick={handleSubmit}>
            <Sparkles className="h-4 w-4" />
            AIで仕様化する
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
