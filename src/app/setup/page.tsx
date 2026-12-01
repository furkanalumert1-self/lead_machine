export default function Setup() {
  return (
    <main className="mx-auto max-w-2xl p-8 text-sm leading-6">
      <h1 className="mb-4 text-2xl font-semibold">Kurulum gerekli / Setup required</h1>
      <p>Supabase bağlantı bilgileri tanımlı değil. <code>NEXT_PUBLIC_SUPABASE_URL</code> ve <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> ortam değişkenlerini ekleyin (Vercel → Project → Settings → Environment Variables veya yerelde <code>.env.local</code>), ardından uygulamayı yeniden başlatın.</p>
      <p className="mt-3">Adım adım anlatım için repodaki <code>USER_GUIDE_TR.md</code> dosyasına bakın.</p>
    </main>
  );
}
