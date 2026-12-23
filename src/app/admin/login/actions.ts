"use server";

/**
 * Server action of the login form.
 */

import { redirect } from "next/navigation";
import { startAdminSession } from "@/lib/admin/auth";
import { getAdminSecret, secretsMatch } from "@/lib/admin/session";

/** State returned to the login form: an error message, or nothing. */
export type LoginState = { error?: string } | null;

/**
 * Checks the submitted secret and, if correct, starts an admin session and opens the dashboard.
 * A wrong secret is answered after a delay, which makes guessing impractical.
 *
 * @param _prev - previous form state (unused)
 * @param formData - contains the `secret` field
 * @returns an error message when the login fails
 */
export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const expected = getAdminSecret();
  if (!expected) return { error: "The admin area is disabled: set ADMIN_SECRET (at least 16 characters) on the server." };
  if (!secretsMatch(String(formData.get("secret") ?? ""), expected)) {
    await new Promise((r) => setTimeout(r, 1500));
    return { error: "Wrong secret." };
  }
  await startAdminSession();
  redirect("/admin");
}
