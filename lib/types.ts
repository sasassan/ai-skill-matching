// 実運用モード（Supabase連携）で使用する型定義。
// lib/demo-data.ts の型はデモモード専用として残し、実データ用はこちらに定義する。

export type RequestStatus =
  | "draft"
  | "structured"
  | "matching"
  | "quoted"
  | "contracted"
  | "in_progress"
  | "delivered"
  | "completed"

/** AIが生成した値か、ユーザーが確定入力した値かを区別するフィールド。 */
export interface InferredField {
  value: string
  inferred: boolean
}

export interface VehicleRequestDraft {
  title: string
  description: string
  requirements: string
  materials: string
  budget: string
  deadline: string
  serviceArea: string
  vehicleMake: string
  vehicleModel: string
  vehicleYear: string
  installPosition: string
  dimensionWidth: string
  dimensionDepth: string
  dimensionHeight: string
  usagePurpose: string
  removalCondition: string
}

export interface DbRequest {
  id: string
  requesterId: string
  title: string
  description: string
  status: RequestStatus
  imageUrl: string | null
  serviceArea: string | null
  vehicleMake: string | null
  vehicleModel: string | null
  vehicleYear: string | null
  installPosition: string | null
  dimensionWidth: string | null
  dimensionDepth: string | null
  dimensionHeight: string | null
  usagePurpose: string | null
  removalCondition: string | null
  budgetText: string | null
  deadlineText: string | null
  draftPayload: VehicleRequestDraft | null
  createdAt: string
  updatedAt: string
}

export interface DbSpecification {
  id: string
  requestId: string
  title: string
  summary: string
  category: string
  requiredSkills: string[]
  materials: string[]
  budget: string | null
  deadline: string | null
  notes: string | null
  markdownContent: string | null
  editedByUser: boolean
  visibility: "private" | "matched_craftsmen" | "public"
  createdAt: string
  updatedAt: string
}

export interface DbMatch {
  id: string
  requestId: string
  craftsmanId: string
  score: number
  reason: string | null
  status: "pending" | "accepted" | "declined"
  createdAt: string
}

export interface DbConversation {
  id: string
  requestId: string
  craftsmanId: string
  createdAt: string
}

export interface DbMessageAttachment {
  id: string
  messageId: string
  storagePath: string
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
  signedUrl?: string
}

export interface DbMessage {
  id: string
  conversationId: string
  senderId: string
  text: string
  createdAt: string
  readAt: string | null
  attachments: DbMessageAttachment[]
}

export interface DbEstimateItem {
  id: string
  name: string
  quantity: number
  unitPrice: number
  amount: number
  note: string | null
}

export type EstimateStatus = "pending" | "accepted" | "rejected" | "expired"

export interface DbEstimate {
  id: string
  conversationId: string
  requestId: string
  craftsmanId: string
  subtotal: number
  tax: number
  total: number
  description: string
  notes: string | null
  validUntil: string
  status: EstimateStatus
  createdAt: string
  updatedAt: string
  items: DbEstimateItem[]
}

/**
 * 見積の期限切れを「保存されたstatus」ではなく「valid_until」から算出する。
 * accept_estimate RPCは期限切れ時にstatusを書き換えない（算出表示方式）ため、
 * 一覧・詳細・承認ボタン制御のすべてでこの関数を使い、表示と承認判定の基準を揃える。
 */
export function isEstimateExpired(estimate: Pick<DbEstimate, "status" | "validUntil">): boolean {
  if (estimate.status === "expired") return true
  return estimate.status === "pending" && new Date(estimate.validUntil) < new Date()
}

export type TransactionStatus = "contracted" | "in_progress" | "delivered" | "completed"

/** ログイン中ユーザーが取引において依頼者・職人どちらの立場かを表す。権限がない場合は "none"。 */
export type TransactionViewerRole = "requester" | "craftsman" | "none"

export interface DbTransaction {
  id: string
  requestId: string
  craftsmanId: string
  estimateId: string | null
  amount: number
  status: TransactionStatus
  createdAt: string
  updatedAt: string
}

export interface DbNotification {
  id: string
  userId: string
  title: string
  body: string
  read: boolean
  type: string
  requestId: string | null
  conversationId: string | null
  estimateId: string | null
  createdAt: string
}

/** 通知の遷移先URLを、保存された紐付け情報から動的に構築する。 */
export function buildNotificationLink(notification: DbNotification): string | null {
  if (notification.requestId && notification.conversationId) {
    return `/request/${notification.requestId}/messages/${notification.conversationId}`
  }
  if (notification.requestId && notification.estimateId) {
    return `/request/${notification.requestId}/estimates/${notification.estimateId}`
  }
  if (notification.requestId) {
    return `/request/${notification.requestId}/spec`
  }
  return null
}
