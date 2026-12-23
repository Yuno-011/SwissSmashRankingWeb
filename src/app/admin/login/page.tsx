/**
 * Admin login page. Not linked from the public site.
 */

import type { Metadata } from "next";
import { LoginForm } from "@/components/admin/LoginForm";
import { redirectIfAdmin } from "@/lib/admin/auth";

/** Keeps the page out of search engines. */
export const metadata: Metadata = { title: "Admin login", robots: { index: false, follow: false } };

/** Never cached: the content depends on the visitor's cookie. */
export const dynamic = "force-dynamic";

/**
 * Shows the login form (or redirects to the dashboard when already logged in).
 */
export default async function LoginPage() {
  await redirectIfAdmin();
  return (
    <div className="narrow">
      <h1>Admin</h1>
      <LoginForm />
    </div>
  );
}
