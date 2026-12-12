"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "../actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, { error: null });
  return (
    <form action={action} className="mt-6 space-y-3">
      <label htmlFor="password" className="block text-xs font-semibold text-ink">Password</label>
      <input id="password" name="password" type="password" required autoComplete="current-password" maxLength={200}
        className="h-10 w-full rounded-full border border-line bg-white px-4 text-sm" />
      {state.error && <p role="alert" className="text-xs text-danger">{state.error}</p>}
      <button type="submit" disabled={pending} className="h-10 w-full rounded-full bg-brand text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
