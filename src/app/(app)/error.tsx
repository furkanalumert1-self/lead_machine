"use client";
import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui";

/** A failed page or action never takes the whole app down: explain, offer retry, keep details folded. */
export default function ErrorState({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="mx-auto max-w-xl rounded-[16px] border border-error/30 bg-card p-6 shadow-card">
      <h2 className="font-display text-lg font-semibold">İşlem tamamlanamadı</h2>
      <p className="mt-1 text-sm text-muted-foreground">Bu ekran yüklenirken veya son işlem sırasında bir sorun oluştu. Verileriniz değişmedi; tekrar deneyebilirsiniz.</p>
      <p className="mt-2 text-sm">{error.message.length < 300 ? error.message : "Ayrıntılar için teknik detaya bakın."}</p>
      <div className="mt-4 flex gap-2"><Button onClick={() => reset()} type="button">Tekrar dene</Button><Link href="/"><Button variant="outline" type="button">Genel Bakış</Button></Link></div>
      <details className="mt-4 text-xs text-muted-foreground"><summary className="cursor-pointer">Teknik detay</summary><pre className="mt-2 whitespace-pre-wrap">{error.message}{error.digest ? `\n(digest ${error.digest})` : ""}</pre></details>
    </div>
  );
}
