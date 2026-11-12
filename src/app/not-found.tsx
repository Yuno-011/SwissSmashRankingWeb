/**
 * Page shown for unknown URLs and for rankings that do not exist.
 */

import Link from "next/link";

/**
 * Renders a short "not found" message with a link back to the rankings.
 */
export default function NotFound() {
  return (
    <>
      <h1>Page not found</h1>
      <p><Link href="/">Back to the rankings</Link></p>
    </>
  );
}
