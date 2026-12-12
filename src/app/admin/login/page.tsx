import { LoginForm } from "./LoginForm";

export default function AdminLoginPage() {
  return (
    <div className="mx-auto mt-20 max-w-sm rounded-card border border-line bg-white p-8 shadow-card">
      <h1 className="text-xl font-semibold">Admin sign in</h1>
      <p className="mt-1 text-xs text-muted">Event monitoring is restricted to administrators.</p>
      <LoginForm />
    </div>
  );
}
