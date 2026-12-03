import Link from "next/link"

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-card py-10">
      <div className="container mx-auto px-4">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row">
          <div>
            <Link href="/" className="font-serif text-xl font-bold">SkillMatch</Link>
            <p className="mt-2 text-sm text-muted-foreground">
              「作りたい」と「できる」を、AIでつなぐ。
            </p>
          </div>
          <div className="flex flex-wrap gap-8 text-sm text-muted-foreground">
            <Link href="/request/new" className="hover:text-foreground">依頼する</Link>
            <Link href="/craftsman/jobs" className="hover:text-foreground">案件を探す（職人の方）</Link>
            <Link href="/craftsman/profile" className="hover:text-foreground">職人として登録</Link>
            <Link href="/mypage" className="hover:text-foreground">マイページ</Link>
          </div>
        </div>
        <p className="mt-8 text-xs text-muted-foreground">
          © 2026 SkillMatch. All rights reserved.
        </p>
      </div>
    </footer>
  )
}
