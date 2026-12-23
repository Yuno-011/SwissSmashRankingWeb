/**
 * Layout of the admin area: navigation bar and logout. Pages inside still check the session themselves.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { logoutAction } from "./actions";

/** Keeps every admin page out of search engines. */
export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

/** Never cached: every request is checked against the session cookie. */
export const dynamic = "force-dynamic";

/**
 * Wraps the admin pages with the navigation.
 *
 * @param props.children - the page content
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <>
      <nav className="admin-nav">
        <Link href="/admin">Dashboard</Link>
        <Link href="/admin/import">Import</Link>
        <Link href="/admin/events">Events</Link>
        <Link href="/admin/rankings">Rankings</Link>
        <span className="spacer" />
        <Link href="/">Public site</Link>
        <form action={logoutAction}><button type="submit" className="link-button">Log out</button></form>
      </nav>
      {children}
    </>
  );
}
