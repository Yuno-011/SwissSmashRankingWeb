/**
 * Root layout: header, footer and global styles shared by every page.
 */

import Link from "next/link";
import "./globals.css";

/** Default page metadata (pages can override the title). */
export const metadata = {
  title: { default: "Swiss Smash Rankings", template: "%s · Swiss Smash Rankings" },
  description: "Season rankings for the Swiss Super Smash Bros. Ultimate scene, computed from start.gg results.",
};

/**
 * Wraps every page with the site header and footer.
 *
 * @param props.children - the page content
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="inner">
            <Link href="/" className="site-title">Swiss Smash <span>Rankings</span></Link>
          </div>
        </header>
        <main>{children}</main>
        <footer className="site-footer">Results from start.gg. Ratings use the Glicko-2 system.</footer>
      </body>
    </html>
  );
}
