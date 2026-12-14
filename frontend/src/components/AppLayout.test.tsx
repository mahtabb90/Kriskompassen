// @vitest-environment jsdom
import { StrictMode } from "react"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { AddressProvider } from "../context/AddressProvider"
import { ModeProvider } from "../context/ModeProvider"
import { useMode } from "../context/modeContext"
import { alert, feed, info, multipleAlerts, now } from "../services/__fixtures__/vma"
import AppLayout from "./AppLayout"
import { installDialogTestMethods } from "./__fixtures__/dialog"

// This file exercises VMA/layout behavior, not addresses; stub the storage boundary so
// AddressProvider (rendered by the real Header/AddressIndicator) never touches IndexedDB,
// which jsdom does not implement.
vi.mock("../services/addressStorageService", () => ({
  getSavedAddresses: vi.fn().mockResolvedValue([]),
  saveAddress: vi.fn(),
  setActiveAddress: vi.fn(),
  removeAddress: vi.fn(),
}))

let fetchMock = vi.fn<typeof fetch>()
const measureCallbacks: Array<() => void> = []
let restoreDialog: () => void

function Page({ title }: { title: string }) {
  const { mode } = useMode()
  const { pathname } = useLocation()
  return (
    <h1 id="page-heading" tabIndex={-1} data-pathname={pathname}>
      {mode === "offline" ? `${title} – offline` : title}
    </h1>
  )
}

/** Simulates computed styles from 48rem: a sticky desktop navigation and a hidden mobile footer. */
function mockDesktopStyles() {
  const originalStyle = window.getComputedStyle.bind(window)
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const style = originalStyle(element)
    const label = element.getAttribute("aria-label")
    if (label === "Huvudnavigation") style.setProperty("position", "sticky")
    if (label === "Huvudmeny") style.setProperty("display", "none")
    return style
  })
}

function mountLayout() {
  return render(
    <StrictMode>
      <ModeProvider>
        <AddressProvider>
          <MemoryRouter>
            <Routes>
              <Route element={<AppLayout />}>
                <Route index element={<Page title="Hem" />} />
                <Route path="krisinformation" element={<Page title="Krisinformation" />} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AddressProvider>
      </ModeProvider>
    </StrictMode>
  )
}

beforeEach(() => {
  restoreDialog = installDialogTestMethods()
  vi.spyOn(Date, "now").mockReturnValue(now)
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)
  fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal(
    "ResizeObserver",
    class {
      callback: () => void
      constructor(callback: () => void) {
        this.callback = callback
        measureCallbacks.push(callback)
      }
      observe() {}
      disconnect() {
        const index = measureCallbacks.indexOf(this.callback)
        if (index >= 0) measureCallbacks.splice(index, 1)
      }
    }
  )
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(0), 0)
  )
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id))
  vi.spyOn(window, "scrollBy").mockImplementation(() => {})
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  restoreDialog()
  measureCallbacks.length = 0
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("AppLayout install instructions", () => {
  it("shows them in main, between the app-update slot and the page, on an iPhone", async () => {
    vi.stubGlobal("navigator", {
      onLine: true,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 " +
        "(KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      maxTouchPoints: 5,
    })
    vi.stubGlobal("matchMedia", () => ({ matches: false }))
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
    fetchMock.mockResolvedValue(Response.json(feed([])))

    const { container } = mountLayout()

    const instructions = await screen.findByRole("region", { name: "Installera appen" })
    const slot = container.querySelector(".pwa-update-slot")
    const heading = screen.getByRole("heading", { name: "Hem" })
    expect(screen.getByRole("main").contains(instructions)).toBe(true)
    expect(slot?.nextElementSibling).toBe(instructions)
    expect(instructions.nextElementSibling).toBe(heading)
  })

  it("does not show them in the default test browser", async () => {
    fetchMock.mockResolvedValue(Response.json(feed([])))

    mountLayout()

    await screen.findByRole("heading", { name: "Hem" })
    expect(screen.queryByRole("region", { name: "Installera appen" })).toBe(null)
  })
})

describe("AppLayout AI-content disclosure", () => {
  const inset = "pt-[env(safe-area-inset-top)]"

  it("sits between the VMA slot and the header and owns the top inset without a notice", async () => {
    fetchMock.mockResolvedValue(Response.json(feed([])))
    mountLayout()
    await screen.findByRole("heading", { name: "Hem" })
    await waitFor(() => expect(screen.queryByRole("complementary")).toBe(null))

    const note = screen.getByRole("note")
    const header = screen.getByRole("banner")
    expect(note.textContent).toContain("AI-genererade")
    expect(note.previousElementSibling!.getAttribute("class")).toContain("sticky top-0 z-30")
    expect(note.nextElementSibling).toBe(header)
    expect(screen.getByRole("main").contains(note)).toBe(false)
    expect(note.getAttribute("class")).toContain(inset)
    expect(header.getAttribute("class")).not.toContain("safe-area-inset-top")
  })

  it("leaves the top inset to an active VMA notice and stays on every route", async () => {
    fetchMock.mockResolvedValue(Response.json(feed()))
    mountLayout()
    await screen.findByRole("heading", { name: info.event })

    const note = screen.getByRole("note")
    expect(note.getAttribute("class")).not.toContain("safe-area-inset-top")
    expect(screen.getByRole("banner").getAttribute("class")).not.toContain("safe-area-inset-top")

    fireEvent.click(screen.getByRole("link", { name: "Krisinformation" }))
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Krisinformation" }))
    expect(screen.getByRole("note")).toBe(note)
  })
})

describe("AppLayout VMA integration", () => {
  it("opens the banner message without fetching and returns focus to its trigger on repeated use", async () => {
    fetchMock.mockResolvedValue(Response.json(feed()))
    mountLayout()
    const trigger = await screen.findByRole("button", { name: info.event })
    const live = screen.getByRole("alert").firstChild
    for (let index = 0; index < 2; index++) {
      trigger.focus()
      fireEvent.click(trigger)
      const dialog = screen.getByRole("dialog", { name: info.event })
      expect(document.activeElement).toBe(within(dialog).getByRole("heading", { level: 2 }))
      expect(dialog.textContent).toContain("Gå inomhus och stäng dörrar och fönster.")
      expect(screen.getByRole("main").contains(dialog)).toBe(false)
      expect(document.title).toBe("Hem | KrisKompassen")
      fireEvent.click(within(dialog).getByRole("button", { name: "Stäng" }))
      expect(screen.queryByRole("dialog")).toBe(null)
      expect(document.activeElement).toBe(trigger)
    }
    expect(screen.getByRole("alert").firstChild).toBe(live)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("keeps the selected message after expiry and returns to the page when the banner disappears", async () => {
    fetchMock.mockResolvedValue(Response.json(feed()))
    mountLayout()
    fireEvent.click(await screen.findByRole("button", { name: info.event }))
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(info.expires) + 1)
    fireEvent(document, new Event("visibilitychange"))
    await waitFor(() => expect(screen.queryByRole("complementary")).toBe(null))
    const dialog = screen.getByRole("dialog", { name: info.event })
    expect(within(dialog).getByRole("status").textContent).toContain("giltighetstid har gått ut")
    expect(dialog.textContent).toContain("Lyssna på lokal P4.")
    fireEvent.click(within(dialog).getByRole("button", { name: "Stäng" }))
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Hem" }))
    // Becoming visible after the polling interval also refreshes the feed once.
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("does not switch the open message when the banner selects a newer CAP ID", async () => {
    const newer = {
      ...alert,
      identifier: "newer-cap-id",
      sent: new Date(now + 60_000).toISOString(),
      info: [{ ...info, event: "Nyare varning", description: "En annan varning." }],
    }
    fetchMock.mockResolvedValue(Response.json(feed([alert, newer])))
    mountLayout()
    fireEvent.click(await screen.findByRole("button", { name: info.event }))
    vi.spyOn(Date, "now").mockReturnValue(now + 60_001)
    fireEvent(document, new Event("visibilitychange"))
    await screen.findByRole("button", { name: "Nyare varning" })
    expect(screen.getByRole("dialog", { name: info.event }).textContent).not.toContain(
      "En annan varning."
    )
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Stäng" }))
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Hem" }))
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("opens each listed message and returns focus to its list entry", async () => {
    fetchMock.mockResolvedValue(Response.json(feed(multipleAlerts)))
    mountLayout()
    await screen.findByText("3 aktiva VMA")
    fireEvent.click(screen.getByRole("button", { name: "Visa 2 fler VMA" }))
    for (const [title, text] of [
      [info.event, "Gå inomhus och stäng dörrar och fönster."],
      ["Gasläcka i Exempelstad", "Håll dig borta från hamnområdet."],
    ]) {
      const trigger = screen.getByRole("button", { name: title })
      trigger.focus()
      fireEvent.click(trigger)
      const dialog = screen.getByRole("dialog", { name: title })
      expect(dialog.textContent).toContain(text)
      fireEvent.click(within(dialog).getByRole("button", { name: "Stäng" }))
      expect(document.activeElement).toBe(trigger)
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("keeps an open listed message when it leaves the banner and returns focus to the page", async () => {
    const [newest, listed, update] = multipleAlerts
    const expiring = {
      ...listed,
      info: [{ ...listed.info[0], expires: new Date(now + 1_000).toISOString() }],
    }
    fetchMock.mockResolvedValue(Response.json(feed([newest, expiring, update])))
    mountLayout()
    fireEvent.click(await screen.findByRole("button", { name: "Visa 2 fler VMA" }))
    const trigger = screen.getByRole("button", { name: "Gasläcka i Exempelstad" })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = screen.getByRole("dialog", { name: "Gasläcka i Exempelstad" })
    const dialogHeading = within(dialog).getByRole("heading", { level: 2 })
    expect(document.activeElement).toBe(dialogHeading)

    vi.spyOn(Date, "now").mockReturnValue(now + 1_001)
    fireEvent(document, new Event("visibilitychange"))
    await screen.findByText("2 aktiva VMA")
    expect(trigger.isConnected).toBe(false)
    expect(screen.getByRole("dialog", { name: "Gasläcka i Exempelstad" })).toBe(dialog)
    expect(dialog.textContent).toContain("Håll dig borta från hamnområdet.")
    expect(within(dialog).getByRole("status").textContent).toContain("giltighetstid har gått ut")
    expect(document.activeElement).toBe(dialogHeading)

    fireEvent.click(within(dialog).getByRole("button", { name: "Stäng" }))
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Hem" }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("takes dialog validity from the copy the banner lists when a CAP ID repeats", async () => {
    const expiredCopy = { ...alert, info: [{ ...info, expires: new Date(now).toISOString() }] }
    const activeCopy = { ...alert, sent: new Date(now).toISOString() }
    fetchMock.mockResolvedValue(Response.json(feed([expiredCopy, activeCopy])))
    mountLayout()
    fireEvent.click(await screen.findByRole("button", { name: info.event }))
    const status = within(screen.getByRole("dialog", { name: info.event })).getByRole("status")
    expect(status.textContent).not.toContain("giltighetstid har gått ut")
    expect(status.textContent).toContain("VMA-informationen kan vara ofullständig.")
  })

  it("shows retained data with request diagnostics in the dialog after retry fails", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(feed([alert, null])))
    mountLayout()
    await screen.findByRole("button", { name: info.event })
    fetchMock.mockRejectedValueOnce(new TypeError("Offline"))
    fireEvent.click(screen.getByRole("button", { name: "Försök igen" }))
    const outdated = "VMA-informationen kan vara inaktuell. Senast kontrollerad kl. 14:00."
    await waitFor(() =>
      expect(within(screen.getByRole("complementary")).getByRole("status").textContent).toContain(
        outdated
      )
    )
    fireEvent.click(screen.getByRole("button", { name: info.event }))
    const dialog = screen.getByRole("dialog")
    expect(dialog.textContent).toContain("Gå inomhus")
    expect(within(dialog).getByRole("status").textContent).toContain(outdated)
    expect(within(dialog).getByRole("status").textContent).toContain(
      "VMA-informationen kan vara ofullständig."
    )
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it("updates an open message when a poll no longer contains it", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(feed()))
    mountLayout()
    fireEvent.click(await screen.findByRole("button", { name: info.event }))
    const dialog = screen.getByRole("dialog", { name: info.event })
    expect(within(dialog).getByRole("status").textContent).toBe("")

    fetchMock.mockResolvedValueOnce(Response.json(feed([])))
    vi.spyOn(Date, "now").mockReturnValue(now + 30_000)
    fireEvent(document, new Event("visibilitychange"))
    await waitFor(() => expect(screen.queryByRole("complementary")).toBe(null))
    expect(screen.getByRole("dialog", { name: info.event })).toBe(dialog)
    expect(within(dialog).getByRole("status").textContent).toBe(
      "Meddelandet är inte längre aktivt."
    )
    expect(dialog.textContent).toContain("Gå inomhus och stäng dörrar och fönster.")
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("states that VMA information is unavailable on an offline start without fetching", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    mountLayout()
    const notice = screen.getByRole("complementary", { name: "VMA-status" })
    expect(within(notice).getByRole("status").textContent).toBe(
      "VMA-information inte tillgänglig.Ingen internetanslutning."
    )
    expect(within(notice).queryByRole("button")).toBe(null)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("preserves the same banner and request across routes while focusing the new page heading", async () => {
    fetchMock.mockResolvedValue(Response.json(feed()))
    mountLayout()
    const heading = await screen.findByRole("heading", { name: info.event })
    const announcement = screen.getByRole("alert").firstChild
    fireEvent.click(screen.getByRole("link", { name: "Krisinformation" }))
    const pageHeading = screen.getByRole("heading", { name: "Krisinformation" })
    expect(document.activeElement).toBe(pageHeading)
    expect(document.title).toBe("Krisinformation | KrisKompassen")
    expect(screen.getByRole("heading", { name: info.event })).toBe(heading)
    expect(screen.getByRole("alert").firstChild).toBe(announcement)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.getAllByRole("main")).toHaveLength(1)
    fireEvent.click(screen.getByRole("link", { name: "Hoppa till huvudinnehållet" }))
    expect(document.activeElement).toBe(screen.getByRole("main"))
  })

  it("retries a failed request and removes the notice after a successful empty response", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Offline"))
    mountLayout()
    const button = await screen.findByRole("button", { name: "Försök igen" })
    expect(within(screen.getByRole("complementary")).getByRole("status").textContent).toBe(
      "VMA-information inte tillgänglig."
    )
    fetchMock.mockResolvedValueOnce(Response.json(feed([])))
    fireEvent.click(button)
    await waitFor(() => expect(screen.queryByRole("complementary")).toBe(null))
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("keeps the warning while focused mode changes update content and title on the same route", async () => {
    fetchMock.mockResolvedValue(Response.json(feed()))
    mountLayout()
    const warningHeading = await screen.findByRole("heading", { name: info.event })
    const announcement = screen.getByRole("alert").firstChild
    const toggle = screen.getByRole("switch", { name: "Sparad information" })

    // jsdom does not turn Space/Enter into a native button click, so the activation is a click
    // on the focused switch; the real key behaviour is verified manually.
    toggle.focus()
    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-checked")).toBe("true")
    expect(document.activeElement).toBe(toggle)
    expect(screen.getByRole("heading", { name: "Hem – offline" }).dataset.pathname).toBe("/")
    await waitFor(() => expect(document.title).toBe("Hem – offline | KrisKompassen"))
    expect(screen.getByRole("heading", { name: info.event })).toBe(warningHeading)
    expect(screen.getByRole("alert").firstChild).toBe(announcement)
    expect(screen.getByText("Ansluten")).toBeTruthy()

    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    expect(document.activeElement).toBe(toggle)
    expect(screen.getByRole("heading", { name: "Hem" }).dataset.pathname).toBe("/")
    await waitFor(() => expect(document.title).toBe("Hem | KrisKompassen"))
    expect(screen.getByRole("heading", { name: info.event })).toBe(warningHeading)
    expect(screen.getByRole("alert").firstChild).toBe(announcement)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("shows connection loss alongside a retained warning, keeps offline mode and refetches on recovery", async () => {
    fetchMock.mockResolvedValue(Response.json(feed()))
    mountLayout()
    const warningHeading = await screen.findByRole("heading", { name: info.event })
    const live = screen.getByRole("alert")
    const announcement = live.firstChild
    const toggle = screen.getByRole("switch", { name: "Sparad information" })

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    fireEvent(window, new Event("offline"))
    expect(screen.getByText("Ingen internetanslutning")).toBeTruthy()
    expect(
      screen.getByText("Internetanslutningen försvann, så Sparad information har slagits på.")
    ).toBeTruthy()
    expect(toggle.getAttribute("aria-checked")).toBe("true")
    expect(toggle.getAttribute("aria-disabled")).toBe("true")
    expect(screen.getByRole("heading", { name: info.event })).toBe(warningHeading)
    expect(live.firstChild).toBe(announcement)

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)
    fireEvent(window, new Event("online"))
    expect(screen.getByText("Ansluten")).toBeTruthy()
    expect(toggle.getAttribute("aria-checked")).toBe("true")
    expect(toggle.hasAttribute("aria-disabled")).toBe(false)
    fireEvent.click(screen.getByRole("button", { name: "Stäng" }))
    expect(screen.getByRole("alert")).toBe(live)
    expect(live.firstChild).toBe(announcement)
    expect(screen.getByRole("heading", { name: info.event })).toBe(warningHeading)
    // Browser connectivity, not the selected offline mode, resumes VMA updates.
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(screen.getByRole("heading", { name: info.event })).toBe(warningHeading)
  })

  it("shows one valid message and an incomplete-data notice when a record is malformed", async () => {
    fetchMock.mockResolvedValue(Response.json(feed([alert, null])))
    mountLayout()
    await screen.findByRole("heading", { name: info.event })
    expect(within(screen.getByRole("complementary")).getByRole("status").textContent).toContain(
      "VMA-informationen kan vara ofullständig"
    )
    expect(screen.getByRole("button", { name: "Försök igen" })).toBeTruthy()
  })

  it("reserves space for the mobile footer and reveals keyboard focus above it", async () => {
    fetchMock.mockResolvedValue(Response.json(feed()))
    const { unmount } = mountLayout()
    const notice = await screen.findByRole("complementary")
    const slot = notice.parentElement!
    const footer = screen.getByRole("navigation", { name: "Huvudmeny" })
    vi.stubGlobal("innerHeight", 844)
    vi.spyOn(slot, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 390, 120))
    vi.spyOn(footer, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 772, 390, 72))
    for (const measure of measureCallbacks) measure()
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--vma-banner-height")).toBe("120px")
    )
    // The measured footer height includes its safe-area padding.
    expect(document.documentElement.style.getPropertyValue("--navigation-height")).toBe("72px")
    const heading = screen.getByRole("heading", { name: "Hem" })
    vi.spyOn(heading, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 50, 100, 40))
    heading.focus()
    await waitFor(() =>
      expect(window.scrollBy).toHaveBeenCalledWith({ top: -78, behavior: "instant" })
    )
    vi.mocked(window.scrollBy).mockClear()
    vi.spyOn(heading, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 740, 100, 40))
    heading.blur()
    heading.focus()
    await waitFor(() =>
      expect(window.scrollBy).toHaveBeenCalledWith({ top: 16, behavior: "instant" })
    )
    vi.useFakeTimers()
    for (const measure of measureCallbacks) measure()
    unmount()
    vi.runAllTimers()
    vi.useRealTimers()
    expect(document.documentElement.style.getPropertyValue("--vma-banner-height")).toBe("")
    expect(document.documentElement.style.getPropertyValue("--navigation-height")).toBe("")
  })

  it("does not re-run the focus-visibility check for a window resize that changes no reserved space", async () => {
    // A mobile browser's address bar hiding/showing while the page is scrolled fires its own
    // "resize" events without the banner/footer/update notice changing size. That must not
    // re-run the correction and fight an in-progress scroll by pulling the page back to
    // whatever still holds focus.
    fetchMock.mockResolvedValue(Response.json(feed([])))
    mountLayout()
    const heading = await screen.findByRole("heading", { name: "Hem" })
    for (const measure of measureCallbacks) measure()
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--navigation-height")).not.toBe("")
    )

    vi.spyOn(heading, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -50, 100, 40))
    heading.focus()
    await waitFor(() => expect(window.scrollBy).toHaveBeenCalledTimes(1))
    vi.mocked(window.scrollBy).mockClear()

    fireEvent(window, new Event("resize"))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(window.scrollBy).not.toHaveBeenCalled()
  })

  it("reserves no bottom space when the mobile footer is hidden at desktop width", async () => {
    const originalStyle = window.getComputedStyle.bind(window)
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
      const style = originalStyle(element)
      if (element.getAttribute("aria-label") === "Huvudmeny") {
        style.setProperty("display", "none")
      }
      return style
    })
    fetchMock.mockResolvedValue(Response.json(feed([])))
    mountLayout()
    await screen.findByRole("heading", { name: "Hem" })
    for (const measure of measureCallbacks) measure()
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--navigation-height")).toBe("0px")
    )
  })

  it("publishes the sticky desktop navigation's measured height and restores it on unmount", async () => {
    const originalStyle = window.getComputedStyle.bind(window)
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
      const style = originalStyle(element)
      if (element.getAttribute("aria-label") === "Huvudnavigation") {
        style.setProperty("position", "sticky")
      }
      return style
    })
    fetchMock.mockResolvedValue(Response.json(feed([])))
    const { unmount } = mountLayout()
    await screen.findByRole("heading", { name: "Hem" })
    const navigation = screen.getByRole("navigation", { name: "Huvudnavigation" })
    vi.spyOn(navigation, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1024, 72.4))
    for (const measure of measureCallbacks) measure()
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--sticky-navigation-height")).toBe(
        "73px"
      )
    )
    unmount()
    expect(document.documentElement.style.getPropertyValue("--sticky-navigation-height")).toBe("")
  })

  it("reveals keyboard focus below the VMA banner and the sticky desktop navigation", async () => {
    mockDesktopStyles()
    fetchMock.mockResolvedValue(Response.json(feed()))
    mountLayout()
    const notice = await screen.findByRole("complementary")
    const slot = notice.parentElement!
    const navigation = screen.getByRole("navigation", { name: "Huvudnavigation" })
    vi.stubGlobal("innerHeight", 768)
    vi.spyOn(slot, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1024, 120))
    vi.spyOn(navigation, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 120, 1024, 72))
    const heading = screen.getByRole("heading", { name: "Hem" })
    vi.spyOn(heading, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 150, 100, 40))
    heading.focus()
    // 150 - (navigation bottom 192 + 8): the heading moves out from under the navigation.
    await waitFor(() =>
      expect(window.scrollBy).toHaveBeenCalledWith({ top: -50, behavior: "instant" })
    )
  })

  it("does not scroll when focus moves within the sticky desktop navigation", async () => {
    mockDesktopStyles()
    fetchMock.mockResolvedValue(Response.json(feed([])))
    mountLayout()
    await screen.findByRole("heading", { name: "Hem" })
    const navigation = screen.getByRole("navigation", { name: "Huvudnavigation" })
    vi.spyOn(navigation, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1024, 72))
    const link = within(navigation).getByRole("link", { name: "Krisinformation" })
    vi.spyOn(link, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 12, 150, 48))
    link.focus()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(window.scrollBy).not.toHaveBeenCalled()
  })

  it("reserves no sticky navigation height while the desktop navigation is not sticky", async () => {
    fetchMock.mockResolvedValue(Response.json(feed([])))
    mountLayout()
    await screen.findByRole("heading", { name: "Hem" })
    const navigation = screen.getByRole("navigation", { name: "Huvudnavigation" })
    vi.spyOn(navigation, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 390, 72))
    for (const measure of measureCallbacks) measure()
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue("--sticky-navigation-height")).toBe(
        "0px"
      )
    )
  })

  it("closes the mobile menu on navigation and leaves focus to the new page heading", async () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    fetchMock.mockResolvedValue(Response.json(feed([])))
    mountLayout()
    await screen.findByRole("heading", { name: "Hem" })
    const trigger = screen.getByRole("button", { name: "Meny" })
    fireEvent.click(trigger)
    const dialog = screen.getByRole("dialog", { name: "Meny" })

    fireEvent.click(within(dialog).getByRole("link", { name: "Krisinformation" }))

    expect(screen.queryByRole("dialog")).toBe(null)
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Krisinformation" }))
    expect(document.title).toBe("Krisinformation | KrisKompassen")
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
  })
})
