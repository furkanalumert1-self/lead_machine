import { LoginForm } from "./form";
export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-lg font-semibold">Callypso Lead Intelligence</h1>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">E-posta ve şifrenizle giriş yapın.</p>
        <LoginForm />
      </div>
    </main>
  );
}
