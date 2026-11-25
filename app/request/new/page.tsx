"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  Box,
  Briefcase,
  Check,
  FileText,
  Lightbulb,
  List,
  Package,
  PenTool,
  Sparkles,
  Upload,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { structureRequest, generateSpecification } from "@/lib/ai"
import { saveDraftRequest, getMyDraftRequest, submitRequest } from "@/lib/requests"
import { cn } from "@/lib/utils"
import { useSession } from "@/components/session-provider"
import { HERO_REQUEST_DRAFT_KEY } from "@/components/hero-request-input"
import type { VehicleRequestDraft } from "@/lib/types"

interface RequestTemplate {
  id: string
  icon: React.ReactNode
  title: string
  description: string
  category: string
  skills: string[]
}

const TEMPLATES: RequestTemplate[] = [
  {
    id: "car-rack",
    icon: <Package className="h-6 w-6" />,
    title: "車載ラック製作",
    description:
      "車内に釣り竿・工具・キャンプ道具を収納できるラックを製作したい。車種：□□。希望：軽量で工具不要で取り外し可能。",
    category: "車両内装カスタム（収納）",
    skills: ["木工", "CAD設計"],
  },
  {
    id: "bike-parts",
    icon: <Bike className="h-6 w-6" />,
    title: "バイクパーツ加工",
    description:
      "バイク用のカスタムパーツ（例：サイドカバー・ステー）を製作したい。素材や取り付け方法の相談も希望。",
    category: "金属加工・カスタムパーツ",
    skills: ["金属加工", "溶接", "樹脂成型"],
  },
  {
    id: "interior",
    icon: <Briefcase className="h-6 w-6" />,
    title: "内装張り替え",
    description:
      "シートやドア内張りの張り替えを検討中。素材は本革または合皮で、色の相談もしたい。車種：□□。",
    category: "車両内装カスタム（張替）",
    skills: ["内装張り替え", "縫製", "レザー"],
  },
  {
    id: "storage-box",
    icon: <Box className="h-6 w-6" />,
    title: "着脱式収納ボックス",
    description:
      "車内のデッドスペースに合わせた、着脱式の収納ボックスが欲しい。軽量・防水・工具不要で取り外せる仕様。",
    category: "車両内装カスタム（収納）",
    skills: ["木工", "樹脂成型", "CAD設計"],
  },
  {
    id: "electrical",
    icon: <Lightbulb className="h-6 w-6" />,
    title: "電装・LED増設",
    description:
      "フットランプ・リアスピーカー・USBポートなどの電装増設を依頼したい。配線処理をきれいに仕上げてほしい。",
    category: "車両電装カスタム",
    skills: ["電装配線", "LED加工"],
  },
  {
    id: "free",
    icon: <PenTool className="h-6 w-6" />,
    title: "自由に入力",
    description: "テンプレートに当てはまらないオリジナルの依頼を入力します。",
    category: "その他",
    skills: [],
  },
]

const STEPS = ["テンプレート選択", "依頼内容", "車両情報・条件", "確認・作成"]

const PREFECTURES = [
  "北海道", "青森県", "岩手県", "宮城県", "秋田県", "山形県", "福島県",
  "茨城県", "栃木県", "群馬県", "埼玉県", "千葉県", "東京都", "神奈川県",
  "新潟県", "富山県", "石川県", "福井県", "山梨県", "長野県", "岐阜県",
  "静岡県", "愛知県", "三重県", "滋賀県", "京都府", "大阪府", "兵庫県",
  "奈良県", "和歌山県", "鳥取県", "島根県", "岡山県", "広島県", "山口県",
  "徳島県", "香川県", "愛媛県", "高知県", "福岡県", "佐賀県", "長崎県",
  "熊本県", "大分県", "宮崎県", "鹿児島県", "沖縄県",
]

function buildFullDescription(
  description: string,
  requirements: string,
  materials: string
) {
  const parts = [description]
  if (requirements.trim()) {
    parts.push(`\n\n【必須条件】\n${requirements}`)
  }
  if (materials.trim()) {
    parts.push(`\n\n【希望素材】\n${materials}`)
  }
  return parts.join("")
}

const LOCAL_DRAFT_KEY = "skillmatch-request-draft"

type SubmitMessage = { kind: "info" | "error"; text: string } | null

function emptyDraft(): VehicleRequestDraft {
  return {
    title: "",
    description: "",
    requirements: "",
    materials: "",
    budget: "",
    deadline: "",
    serviceArea: "",
    vehicleMake: "",
    vehicleModel: "",
    vehicleYear: "",
    installPosition: "",
    dimensionWidth: "",
    dimensionDepth: "",
    dimensionHeight: "",
    usagePurpose: "",
    removalCondition: "",
  }
}

export default function NewRequestPage() {
  const router = useRouter()
  const { authenticated, demoMode } = useSession()
  const canPersist = authenticated && !demoMode

  const [step, setStep] = useState(0)
  const [selectedTemplate, setSelectedTemplate] = useState<string | null>(null)
  const [draft, setDraft] = useState<VehicleRequestDraft>(emptyDraft())
  const [category, setCategory] = useState("")
  const [loading, setLoading] = useState(false)
  const [submitMessage, setSubmitMessage] = useState<SubmitMessage>(null)
  const [requestId, setRequestId] = useState<string | null>(null)
  const [restored, setRestored] = useState(false)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const update = (patch: Partial<VehicleRequestDraft>) =>
    setDraft((prev) => ({ ...prev, ...patch }))

  // 初回マウント時: hero入力の引継ぎ → ログイン中ならDBの下書き復元 → なければlocalStorage復元
  useEffect(() => {
    let cancelled = false

    async function restore() {
      const heroText = sessionStorage.getItem(HERO_REQUEST_DRAFT_KEY)
      if (heroText) {
        sessionStorage.removeItem(HERO_REQUEST_DRAFT_KEY)
      }

      if (canPersist) {
        try {
          const existing = await getMyDraftRequest()
          if (!cancelled && existing) {
            setRequestId(existing.id)
            setDraft({
              title: existing.title,
              description: existing.description,
              requirements: "",
              materials: "",
              budget: existing.budgetText ?? "",
              deadline: existing.deadlineText ?? "",
              serviceArea: existing.serviceArea ?? "",
              vehicleMake: existing.vehicleMake ?? "",
              vehicleModel: existing.vehicleModel ?? "",
              vehicleYear: existing.vehicleYear ?? "",
              installPosition: existing.installPosition ?? "",
              dimensionWidth: existing.dimensionWidth ?? "",
              dimensionDepth: existing.dimensionDepth ?? "",
              dimensionHeight: existing.dimensionHeight ?? "",
              usagePurpose: existing.usagePurpose ?? "",
              removalCondition: existing.removalCondition ?? "",
              ...(existing.draftPayload ?? {}),
            })
            setRestored(true)
            return
          }
        } catch {
          // 下書き取得に失敗してもフォーム自体は使えるようにする
        }
      }

      const local = localStorage.getItem(LOCAL_DRAFT_KEY)
      if (!cancelled && local) {
        try {
          const parsed = JSON.parse(local) as VehicleRequestDraft
          setDraft((prev) => ({ ...prev, ...parsed, description: heroText || parsed.description }))
          setRestored(true)
          return
        } catch {
          // 壊れたlocalStorageは無視
        }
      }

      if (!cancelled && heroText) {
        setDraft((prev) => ({ ...prev, description: heroText }))
      }
      if (!cancelled) setRestored(true)
    }

    restore()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canPersist])

  // 入力の度にdebounceで下書き保存（ログイン済み=DB、未ログイン=localStorage）
  useEffect(() => {
    if (!restored) return
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)

    saveTimerRef.current = setTimeout(async () => {
      if (!draft.title.trim() && !draft.description.trim()) return

      if (canPersist) {
        try {
          const result = await saveDraftRequest(requestId, draft)
          setRequestId(result.id)
          localStorage.removeItem(LOCAL_DRAFT_KEY)
        } catch {
          // 自動保存失敗時はユーザー操作を妨げない（サイレントに次回リトライ）
        }
      } else {
        localStorage.setItem(LOCAL_DRAFT_KEY, JSON.stringify(draft))
      }
    }, 800)

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, canPersist, restored])

  const selectTemplate = (templateId: string) => {
    setSelectedTemplate(templateId)
    const template = TEMPLATES.find((t) => t.id === templateId)
    if (template) {
      update({ title: template.title, description: template.description, requirements: "", materials: "" })
      setCategory(template.category)
    }
  }

  const canProceed = () => {
    switch (step) {
      case 0:
        return selectedTemplate !== null
      case 1:
        return draft.title.trim() && draft.description.trim()
      case 2:
        return draft.budget.trim() && draft.deadline.trim()
      default:
        return true
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.description.trim()) return
    setLoading(true)
    setSubmitMessage(null)

    const fullDescription = buildFullDescription(
      draft.description,
      draft.requirements,
      draft.materials
    )
    const vehicleSummary = [
      draft.vehicleMake && `車種:${draft.vehicleMake}`,
      draft.vehicleModel && `型式:${draft.vehicleModel}`,
      draft.vehicleYear && `年式:${draft.vehicleYear}`,
      draft.installPosition && `取付位置:${draft.installPosition}`,
    ]
      .filter(Boolean)
      .join(" / ")

    try {
      const structured = await structureRequest(
        [
          draft.title,
          category,
          fullDescription,
          vehicleSummary,
          `予算: ${draft.budget}`,
          `納期: ${draft.deadline}`,
        ]
          .filter(Boolean)
          .join("\n")
      )
      const markdown = await generateSpecification(fullDescription, structured)

      if (!canPersist) {
        setSubmitMessage({
          kind: "info",
          text: "ログインすると、この内容で案件を作成し仕様書ページへ進めます。",
        })
        return
      }

      const saveResult = await saveDraftRequest(requestId, draft)
      const submitResult = await submitRequest({
        requestId: saveResult.id,
        structured,
        markdownContent: markdown,
      })

      localStorage.removeItem(LOCAL_DRAFT_KEY)
      router.push(`/request/${submitResult.id}/spec`)
    } catch {
      // 失敗時は入力内容を保持したまま、再試行できるようにする
      setSubmitMessage({
        kind: "error",
        text: "案件の作成に失敗しました。入力内容は保持されていますので、時間をおいて再度お試しください。",
      })
    } finally {
      setLoading(false)
    }
  }

  const fullDescription = buildFullDescription(
    draft.description,
    draft.requirements,
    draft.materials
  )

  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="font-serif text-2xl">新しい依頼を作成</CardTitle>
          <CardDescription>
            ステップに沿って入力すると、AIが正確な仕様書に整理します。入力内容は自動的に下書き保存されます。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <nav aria-label="依頼作成ステップ" className="mb-8">
            <ol className="flex items-center justify-between gap-2">
              {STEPS.map((label, index) => {
                const status =
                  index < step ? "done" : index === step ? "current" : "upcoming"
                return (
                  <li key={label} className="flex flex-1 flex-col items-center gap-2">
                    <span
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold transition-colors",
                        status === "done" && "bg-primary text-primary-foreground",
                        status === "current" && "border-2 border-primary bg-background text-primary",
                        status === "upcoming" && "border-2 border-border bg-muted text-muted-foreground"
                      )}
                    >
                      {status === "done" ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        index + 1
                      )}
                    </span>
                    <span
                      className={cn(
                        "hidden text-center text-xs sm:block",
                        status === "current"
                          ? "font-medium text-foreground"
                          : "text-muted-foreground"
                      )}
                    >
                      {label}
                    </span>
                  </li>
                )
              })}
            </ol>
          </nav>

          <form onSubmit={handleSubmit} className="space-y-6">
            {step === 0 && (
              <div className="space-y-4">
                <p className="text-sm font-medium">依頼のテンプレートを選んでください</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {TEMPLATES.map((template) => (
                    <button
                      key={template.id}
                      type="button"
                      onClick={() => selectTemplate(template.id)}
                      className={cn(
                        "flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-all",
                        selectedTemplate === template.id
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "border-border bg-card hover:bg-muted"
                      )}
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="rounded-xl bg-secondary p-2 text-primary">
                          {template.icon}
                        </span>
                        {selectedTemplate === template.id && (
                          <Check className="h-5 w-5 text-primary" />
                        )}
                      </div>
                      <span className="font-serif font-semibold">{template.title}</span>
                      <p className="text-xs text-muted-foreground">{template.description}</p>
                      <div className="flex flex-wrap gap-1">
                        {template.skills.map((skill) => (
                          <Badge key={skill} variant="secondary" className="text-xs">
                            {skill}
                          </Badge>
                        ))}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="title">
                    <FileText className="mr-1 inline h-4 w-4" />
                    案件タイトル
                  </Label>
                  <Input
                    id="title"
                    value={draft.title}
                    onChange={(e) => update({ title: e.target.value })}
                    placeholder="例：アルファード 着脱式収納ボックス製作"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="category">
                    <List className="mr-1 inline h-4 w-4" />
                    カテゴリ
                  </Label>
                  <Input
                    id="category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="例：車両内装カスタム（収納）"
                    className="rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="description">作りたいものの詳細</Label>
                  <Textarea
                    id="description"
                    rows={5}
                    value={draft.description}
                    onChange={(e) => update({ description: e.target.value })}
                    placeholder="作りたいものの形状・用途・入れたいものなどを具体的に入力してください。"
                    className="resize-none rounded-xl"
                  />
                  <p className="text-xs text-muted-foreground">
                    ヒント：車種・サイズ・使う場面を書くと、技能者がより正確に見積もれます。
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="requirements">必須条件・こだわり</Label>
                  <Textarea
                    id="requirements"
                    rows={3}
                    value={draft.requirements}
                    onChange={(e) => update({ requirements: e.target.value })}
                    placeholder="例：工具なしで取り外せること、防水加工、軽量であることなど"
                    className="resize-none rounded-xl"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="materials">希望素材・部材（任意）</Label>
                  <Input
                    id="materials"
                    value={draft.materials}
                    onChange={(e) => update({ materials: e.target.value })}
                    placeholder="例：合板、ABS樹脂、本革"
                    className="rounded-xl"
                  />
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-5">
                <p className="text-xs text-muted-foreground">
                  車両情報は分かる範囲でご入力ください。不明な項目は空欄のままで構いません（「不明」として扱われ、AIが推測で確定情報にすることはありません）。
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="vehicleMake">車種・メーカー</Label>
                    <Input
                      id="vehicleMake"
                      value={draft.vehicleMake}
                      onChange={(e) => update({ vehicleMake: e.target.value })}
                      placeholder="例：トヨタ アルファード"
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="vehicleModel">型式</Label>
                    <Input
                      id="vehicleModel"
                      value={draft.vehicleModel}
                      onChange={(e) => update({ vehicleModel: e.target.value })}
                      placeholder="例：AGH30W"
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="vehicleYear">年式</Label>
                    <Input
                      id="vehicleYear"
                      value={draft.vehicleYear}
                      onChange={(e) => update({ vehicleYear: e.target.value })}
                      placeholder="例：2021年"
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="installPosition">取付位置</Label>
                    <Input
                      id="installPosition"
                      value={draft.installPosition}
                      onChange={(e) => update({ installPosition: e.target.value })}
                      placeholder="例：3列目シート下"
                      className="rounded-xl"
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="dimensionWidth">幅</Label>
                    <Input
                      id="dimensionWidth"
                      value={draft.dimensionWidth}
                      onChange={(e) => update({ dimensionWidth: e.target.value })}
                      placeholder="例：90cm"
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="dimensionDepth">奥行</Label>
                    <Input
                      id="dimensionDepth"
                      value={draft.dimensionDepth}
                      onChange={(e) => update({ dimensionDepth: e.target.value })}
                      placeholder="例：40cm"
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="dimensionHeight">高さ</Label>
                    <Input
                      id="dimensionHeight"
                      value={draft.dimensionHeight}
                      onChange={(e) => update({ dimensionHeight: e.target.value })}
                      placeholder="例：30cm"
                      className="rounded-xl"
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="usagePurpose">用途</Label>
                    <Input
                      id="usagePurpose"
                      value={draft.usagePurpose}
                      onChange={(e) => update({ usagePurpose: e.target.value })}
                      placeholder="例：キャンプ道具と子供用品の収納"
                      className="rounded-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="removalCondition">取外し条件</Label>
                    <Input
                      id="removalCondition"
                      value={draft.removalCondition}
                      onChange={(e) => update({ removalCondition: e.target.value })}
                      placeholder="例：工具不要で着脱できること"
                      className="rounded-xl"
                    />
                  </div>
                </div>
                <div className="grid gap-6 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="budget">
                      <Briefcase className="mr-1 inline h-4 w-4" />
                      予算目安
                    </Label>
                    <Input
                      id="budget"
                      placeholder="例：15万円〜25万円"
                      value={draft.budget}
                      onChange={(e) => update({ budget: e.target.value })}
                      className="rounded-xl"
                    />
                    <p className="text-xs text-muted-foreground">
                      目安でもOK。後から見積もりで調整できます。
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="deadline">希望納期</Label>
                    <Input
                      id="deadline"
                      placeholder="例：2026年12月中旬"
                      value={draft.deadline}
                      onChange={(e) => update({ deadline: e.target.value })}
                      className="rounded-xl"
                    />
                    <p className="text-xs text-muted-foreground">
                      ヒント：急ぎの場合は「11月中に完成希望」と書くと対応しやすいです。
                    </p>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="serviceArea">対応エリア（都道府県）</Label>
                  <select
                    id="serviceArea"
                    value={draft.serviceArea}
                    onChange={(e) => update({ serviceArea: e.target.value })}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none ring-ring focus-visible:ring-1"
                  >
                    <option value="">選択してください（任意）</option>
                    {PREFECTURES.map((pref) => (
                      <option key={pref} value={pref}>
                        {pref}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    対応可能な職人を絞り込むために使用します。未選択の場合は全国から候補を提示します。
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="image">参考画像（任意）</Label>
                  <div className="flex items-center gap-4">
                    <label
                      htmlFor="image"
                      className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-input bg-background px-4 py-3 text-sm text-muted-foreground transition-colors hover:bg-muted"
                    >
                      <Upload className="h-4 w-4" />
                      画像をアップロード
                    </label>
                    <Input
                      id="image"
                      type="file"
                      accept="image/*"
                      className="hidden"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    雑なラフ画や似たような写真でも、イメージ共有に役立ちます。
                  </p>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-5">
                <div className="rounded-xl border border-border bg-muted/30 p-4">
                  <h3 className="mb-3 font-serif font-semibold">依頼内容の確認</h3>
                  <dl className="space-y-2 text-sm">
                    <div className="flex justify-between border-b border-border pb-2">
                      <dt className="text-muted-foreground">テンプレート</dt>
                      <dd className="font-medium">
                        {TEMPLATES.find((t) => t.id === selectedTemplate)?.title ?? "自由入力"}
                      </dd>
                    </div>
                    <div className="flex justify-between border-b border-border pb-2">
                      <dt className="text-muted-foreground">タイトル</dt>
                      <dd className="font-medium">{draft.title || "（未入力）"}</dd>
                    </div>
                    <div className="flex justify-between border-b border-border pb-2">
                      <dt className="text-muted-foreground">カテゴリ</dt>
                      <dd className="font-medium">{category || "（未入力）"}</dd>
                    </div>
                    <div className="flex justify-between border-b border-border pb-2">
                      <dt className="text-muted-foreground">車種</dt>
                      <dd className="font-medium">{draft.vehicleMake || "不明"}</dd>
                    </div>
                    <div className="flex justify-between border-b border-border pb-2">
                      <dt className="text-muted-foreground">対応エリア</dt>
                      <dd className="font-medium">{draft.serviceArea || "未選択"}</dd>
                    </div>
                    <div className="flex justify-between border-b border-border pb-2">
                      <dt className="text-muted-foreground">予算目安</dt>
                      <dd className="font-medium">{draft.budget || "（未入力）"}</dd>
                    </div>
                    <div className="flex justify-between border-b border-border pb-2">
                      <dt className="text-muted-foreground">希望納期</dt>
                      <dd className="font-medium">{draft.deadline || "（未入力）"}</dd>
                    </div>
                    <div className="pt-2">
                      <dt className="mb-1 text-muted-foreground">詳細</dt>
                      <dd className="whitespace-pre-wrap text-foreground">{fullDescription}</dd>
                    </div>
                  </dl>
                </div>

                {submitMessage && (
                  <p
                    role={submitMessage.kind === "error" ? "alert" : "status"}
                    className={cn(
                      "text-sm",
                      submitMessage.kind === "error" ? "text-destructive" : "text-primary"
                    )}
                  >
                    {submitMessage.text}
                  </p>
                )}
                <Button
                  type="submit"
                  className="w-full gap-2"
                  size="lg"
                  disabled={loading || !draft.description.trim()}
                >
                  <Sparkles className="h-4 w-4" />
                  {loading ? "AIが仕様を作成中..." : "AIで仕様書を作成"}
                </Button>
              </div>
            )}

            <div className="flex justify-between pt-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                disabled={step === 0}
                className="gap-1"
              >
                <ArrowLeft className="h-4 w-4" />
                戻る
              </Button>
              {step < STEPS.length - 1 && (
                <Button
                  type="button"
                  onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                  disabled={!canProceed()}
                  className="gap-1"
                >
                  次へ
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
