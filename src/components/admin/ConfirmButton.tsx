"use client";

/**
 * A submit button that asks "are you sure?" before the form is sent.
 */

/**
 * Renders a button that cancels the form submission unless the admin confirms.
 *
 * @param props.message - the question shown in the confirmation dialog
 * @param props.children - the button label
 * @param props.className - optional CSS classes
 */
export function ConfirmButton({ message, children, className }: { message: string; children: React.ReactNode; className?: string }) {
  return (
    <button type="submit" className={className ?? "btn danger"} onClick={(e) => { if (!window.confirm(message)) e.preventDefault(); }}>
      {children}
    </button>
  );
}
