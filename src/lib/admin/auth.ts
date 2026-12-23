/**
 * Admin access control (cookie handling and redirects). The token logic itself lives in session.ts.
 *
 * Every admin page and every admin server action must call requireAdmin(): hiding the URL is not protection, because
 * server actions are public endpoints that anyone could call directly.
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSessionToken, getAdminSecret, SESSION_COOKIE, SESSION_SECONDS, verifySessionToken } from "./session";

/**
 * Tells whether the current request carries a valid admin session.
 *
 * @returns true for an authenticated admin
 */
export async function isAdmin(): Promise<boolean> {
  const secret = getAdminSecret();
  if (!secret) return false;
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value, secret);
}

/**
 * Blocks anyone who is not logged in as admin: sends them to the login page.
 * Call it first in every admin page and server action.
 */
export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login");
}

/**
 * Starts an admin session by setting the signed cookie. Only call after the secret was verified.
 *
 * @throws if ADMIN_SECRET is not configured
 */
export async function startAdminSession(): Promise<void> {
  const secret = getAdminSecret();
  if (!secret) throw new Error("ADMIN_SECRET is not configured");
  (await cookies()).set(SESSION_COOKIE, createSessionToken(secret), {
    httpOnly: true,                                  // not readable by page scripts
    sameSite: "strict",                              // never sent on cross-site requests
    secure: process.env.NODE_ENV === "production",   // HTTPS only once deployed
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

/** Ends the admin session by deleting the cookie. */
export async function endAdminSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * Sends an admin who is already logged in straight to the dashboard (used by the login page).
 * Lives here rather than in a server-actions file so it is not exposed as a public endpoint.
 */
export async function redirectIfAdmin(): Promise<void> {
  if (await isAdmin()) redirect("/admin");
}
