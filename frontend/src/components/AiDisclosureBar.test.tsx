// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import AiDisclosureBar from "./AiDisclosureBar"

afterEach(cleanup)

const TEXT =
  "Delar av texten i KrisKompassen är AI-genererade. Appen är inte en officiell källa – följ " +
  "alltid information från myndigheter, till exempel Krisinformation.se."

describe("AiDisclosureBar", () => {
  it("states the AI-generated text and that the app is not an official source", () => {
    render(<AiDisclosureBar />)
    expect(screen.getByRole("note").textContent).toBe(TEXT)
    expect(screen.getByRole("note").textContent).not.toContain("112")
  })

  it("is a static note without a landmark, live region or interactive control", () => {
    render(<AiDisclosureBar />)
    const note = screen.getByRole("note")
    expect(note.tagName.toLowerCase()).toBe("div")
    expect(screen.queryByRole("complementary")).toBe(null)
    expect(screen.queryByRole("region")).toBe(null)
    expect(screen.queryByRole("status")).toBe(null)
    expect(screen.queryByRole("alert")).toBe(null)
    expect(note.querySelector("[aria-live]")).toBe(null)
    expect(note.querySelector("a, button, input, select, textarea, [tabindex]")).toBe(null)
  })

  it("hides its decorative icon from assistive technology", () => {
    render(<AiDisclosureBar />)
    const decorative = screen.getByRole("note").querySelectorAll("[aria-hidden='true']")
    expect(decorative).toHaveLength(1)
    expect(decorative[0].tagName.toLowerCase()).toBe("svg")
    expect(decorative[0].getAttribute("focusable")).toBe("false")
  })

  it("uses a neutral surface rather than warning colours", () => {
    render(<AiDisclosureBar />)
    const className = screen.getByRole("note").getAttribute("class")!
    expect(className).toContain("bg-slate-100")
    expect(className).not.toMatch(/vma-|red-|amber-/)
  })

  it("reserves the top safe-area inset by default and omits it when another region owns it", () => {
    const { rerender } = render(<AiDisclosureBar />)
    expect(screen.getByRole("note").getAttribute("class")).toContain(
      "pt-[env(safe-area-inset-top)]"
    )
    rerender(<AiDisclosureBar reserveTopInset={false} />)
    expect(screen.getByRole("note").getAttribute("class")).not.toContain("safe-area-inset-top")
  })
})
