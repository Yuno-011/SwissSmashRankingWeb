"use client";

/**
 * The admin login form: one field for the shared secret.
 */

import { useActionState } from "react";
import { loginAction } from "@/app/admin/login/actions";

/**
 * Renders the secret field and the error message returned by the login action.
 */
export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <form action={action} className="stack">
      <label className="field">
        <span>Admin secret</span>
        <input type="password" name="secret" autoComplete="current-password" required autoFocus />
      </label>
      {state?.error && <p className="error">{state.error}</p>}
      <button type="submit" className="btn" disabled={pending}>{pending ? "Checking..." : "Log in"}</button>
    </form>
  );
}
