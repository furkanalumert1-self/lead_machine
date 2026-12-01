"use client";
import { useState } from "react";
import { getBrowserClient } from "@/lib/supabase/browser";
import { Button, Input, Label } from "@/components/ui";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const sb = getBrowserClient();
    const r = mode === "signin"
      ? await sb.auth.signInWithPassword({ email, password })
      : await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/auth/callback` } });
    setBusy(false);
    if (r.error) return setMsg(r.error.message);
    if (mode === "signup" && !r.data.session) return setMsg("Doğrulama e-postası gönderildi. Linke tıklayıp giriş yapın.");
    location.href = "/";
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <div><Label>E-posta</Label><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
      <div><Label>Şifre</Label><Input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></div>
      {msg && <p className="text-sm text-red-600">{msg}</p>}
      <Button className="w-full" disabled={busy}>{mode === "signin" ? "Giriş yap" : "Hesap oluştur"}</Button>
      <button type="button" className="w-full text-xs text-muted-foreground underline" onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>
        {mode === "signin" ? "Hesabınız yok mu? Kayıt olun" : "Zaten hesabınız var mı? Giriş yapın"}
      </button>
    </form>
  );
}
