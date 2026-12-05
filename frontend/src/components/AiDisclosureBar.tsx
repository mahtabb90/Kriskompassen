/**
 * Renders the permanent notice that some text in the app is AI-generated and that KrisKompassen
 * is not an official source, as a transparency disclosure under the EU AI Act.
 *
 * `AppLayout` places it in normal flow between the sticky VMA notice and the header on every
 * route, so it scrolls away with the header and never competes with an active warning. It is a
 * static `note`: no landmark, live region, focusable control or dismissal, and a neutral surface
 * so it cannot be mistaken for a warning. Reserves the top device inset when no VMA notice owns it.
 *
 * @param reserveTopInset Whether the bar is the first visible region in the page.
 */
function AiDisclosureBar({ reserveTopInset = true }: { reserveTopInset?: boolean }) {
  return (
    <div
      role="note"
      className={
        "border-b border-slate-200 bg-slate-100 text-slate-700 " +
        (reserveTopInset ? "pt-[env(safe-area-inset-top)]" : "")
      }
    >
      <div className="mx-auto flex w-full max-w-4xl items-start gap-2 px-4 py-2 wrap-anywhere sm:px-6">
        <svg
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="mt-px size-5 shrink-0 text-blue-900"
        >
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" d="M12 16v-4.5M12 8.5h.01" />
        </svg>
        <p className="text-sm leading-5">
          Delar av texten i KrisKompassen är AI-genererade. Appen är inte en officiell källa – följ
          alltid information från myndigheter, till exempel Krisinformation.se.
        </p>
      </div>
    </div>
  )
}

export default AiDisclosureBar
