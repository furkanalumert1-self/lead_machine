"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
export function CopyButton({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return <Button size="sm" onClick={async () => { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }}>{ok ? "Kopyalandı ✓" : "Copy URL"}</Button>;
}
