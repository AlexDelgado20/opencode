import { beforeEach, describe, expect, test } from "bun:test"

import { createIntegratedBrowserAgentTools, getIntegratedBrowserAgentTools, integratedBrowserAgentToolNames, shouldExposeIntegratedBrowserAgentTools } from "./agent-tools"
import { createBrowserAutomationAdapter } from "./automation-adapter"
import type { BrowserAutomationAdapter, BrowserAutomationResult, BrowserScreenshotResult } from "./automation-adapter"

type ScreenshotImage = BrowserScreenshotResult

const calls = {
  navigate: [] as Array<{ url: string; browserId?: string }>,
  getSnapshot: [] as Array<string | undefined>,
  getAnnotationData: [] as Array<{ selector: string; browserId?: string }>,
  click: [] as Array<{ selector: string; browserId?: string }>,
  typeText: [] as Array<{ selector: string; text: string; browserId?: string }>,
  screenshot: [] as Array<string | undefined>,
  consoleMessages: [] as Array<{ browserId: string; levels?: string[]; limit?: number }>,
  consoleClear: [] as Array<string | undefined>,
  goBack: [] as Array<string | undefined>,
  goForward: [] as Array<string | undefined>,
  reload: [] as Array<string | undefined>,
}

function createTools(input: { screenshotImage?: ScreenshotImage } = {}) {
  return Object.fromEntries(
    createIntegratedBrowserAgentTools({
      automation: createBrowserAutomationAdapter({
        navigate(url, browserId) {
          calls.navigate.push({ url, browserId })
          return Promise.resolve(true)
        },
        getSnapshot(browserId) {
          calls.getSnapshot.push(browserId)
          return Promise.resolve({ url: "https://snapshot.example", title: "Snapshot", elements: [] })
        },
        getAnnotationData(selector, browserId) {
          calls.getAnnotationData.push({ selector, browserId })
          return Promise.resolve({ selector, tagName: "button", attributes: {}, boundingBox: { x: 1, y: 2, width: 3, height: 4 }, nearbyDomSanitized: "Checkout" })
        },
        click(selector, browserId) {
          calls.click.push({ selector, browserId })
          return Promise.resolve(true)
        },
        typeText(selector, text, browserId) {
          calls.typeText.push({ selector, text, browserId })
          return Promise.resolve(true)
        },
        screenshot(browserId) {
          calls.screenshot.push(browserId)
          if ("screenshotImage" in input) return Promise.resolve(input.screenshotImage)
          return Promise.resolve({ imageBase64: Buffer.from(`screenshot:${browserId ?? "active"}`).toString("base64") })
        },
        queryConsole(query) {
          calls.consoleMessages.push(query)
          return { browserId: query.browserId, entries: [{ browserId: query.browserId, level: "error", message: "boom", source: "app.js", line: 7, timestamp: 1 }] }
        },
        clearConsole(browserId) {
          calls.consoleClear.push(browserId)
          return Promise.resolve(3)
        },
        getActiveBrowserId() {
          return "browser-active"
        },
        goBack(browserId) {
          calls.goBack.push(browserId)
          return true
        },
        goForward(browserId) {
          calls.goForward.push(browserId)
          return true
        },
        reload(browserId) {
          calls.reload.push(browserId)
          return true
        },
      }),
    }).map((tool) => [tool.name, tool]),
  )
}

function createTestAdapter(navigate: BrowserAutomationAdapter["navigate"]): BrowserAutomationAdapter {
  const ok = (browserId?: string): BrowserAutomationResult => ({ ok: true, ...(browserId ? { browserId } : {}) })
  return {
    navigate,
    inspect() {
      return Promise.resolve({ ok: false, error: { message: "unused", reason: "BROWSER_AUTOMATION_ERROR" } })
    },
    click(input) {
      return Promise.resolve(ok(input.browserId))
    },
    type(input) {
      return Promise.resolve(ok(input.browserId))
    },
    screenshot() {
      return Promise.resolve({ ok: false, error: { message: "unused", reason: "BROWSER_AUTOMATION_ERROR" } })
    },
    consoleMessages() {
      return Promise.reject(new Error("unused"))
    },
    consoleClear() {
      return Promise.reject(new Error("unused"))
    },
    back(input) {
      return Promise.resolve(ok(input.browserId))
    },
    forward(input) {
      return Promise.resolve(ok(input.browserId))
    },
    reload(input) {
      return Promise.resolve(ok(input.browserId))
    },
  }
}

function createToolsWithAdapter(adapter: BrowserAutomationAdapter) {
  return Object.fromEntries(createIntegratedBrowserAgentTools({ automation: adapter }).map((tool) => [tool.name, tool]))
}

describe("integrated browser agent tools", () => {
  beforeEach(() => {
    calls.navigate = []
    calls.getSnapshot = []
    calls.getAnnotationData = []
    calls.click = []
    calls.typeText = []
    calls.screenshot = []
    calls.consoleMessages = []
    calls.consoleClear = []
    calls.goBack = []
    calls.goForward = []
    calls.reload = []
  })

  test("defines stable model-callable tools for the OpenCode integrated browser", () => {
    const tools = createIntegratedBrowserAgentTools()

    expect(tools.map((tool) => tool.name)).toEqual(integratedBrowserAgentToolNames)
    expect(tools.every((tool) => /^[a-zA-Z0-9_-]+$/.test(tool.name))).toBe(true)
    expect(tools.map((tool) => tool.name)).toEqual([
      "browser_navigate",
      "browser_inspect",
      "browser_click",
      "browser_type",
      "browser_screenshot",
      "browser_console_messages",
      "browser_console_clear",
      "browser_back",
      "browser_forward",
      "browser_reload",
    ])
    expect(tools.every((tool) => tool.description.includes("OpenCode integrated browser"))).toBe(true)
    expect(tools.map((tool) => Object.keys(tool.inputSchema.properties ?? {}))).toEqual([
      ["url", "browserId"],
      ["selector", "browserId"],
      ["selector", "browserId"],
      ["selector", "text", "browserId"],
      ["browserId"],
      ["browserId", "levels", "limit"],
      ["browserId"],
      ["browserId"],
      ["browserId"],
      ["browserId"],
    ])
  })

  test("prepares the desktop client and enabled setting registration hook", () => {
    expect(shouldExposeIntegratedBrowserAgentTools({ client: "desktop", enabled: true })).toBe(true)
    expect(shouldExposeIntegratedBrowserAgentTools({ client: "desktop", enabled: undefined })).toBe(false)
    expect(shouldExposeIntegratedBrowserAgentTools({ client: "desktop", enabled: false })).toBe(false)
    expect(shouldExposeIntegratedBrowserAgentTools({ client: "cli", enabled: true })).toBe(false)
  })

  test("returns no integrated browser tools from the registration catalog when disabled", () => {
    expect(getIntegratedBrowserAgentTools({ client: "desktop", enabled: false })).toEqual([])
    expect(getIntegratedBrowserAgentTools({ client: "cli", enabled: true })).toEqual([])
  })

  test("returns integrated browser tools from the registration catalog only for desktop with enabled setting", () => {
    expect(getIntegratedBrowserAgentTools({ client: "desktop", enabled: true }).map((tool) => tool.name)).toEqual(integratedBrowserAgentToolNames)
    expect(getIntegratedBrowserAgentTools({ client: "desktop", enabled: undefined })).toEqual([])
  })

  test("delegates navigation, inspection, page interaction, and screenshot to BrowserManager dependencies", async () => {
    const tools = createTools()

    await tools["browser_navigate"]?.handler({ url: "opencode.ai", browserId: "browser-1" })
    await expect(tools["browser_inspect"]?.handler({ browserId: "browser-1" })).resolves.toEqual({ url: "https://snapshot.example", title: "Snapshot", elements: [] })
    await expect(tools["browser_inspect"]?.handler({ selector: "button.checkout", browserId: "browser-2" })).resolves.toMatchObject({ selector: "button.checkout" })
    await tools["browser_click"]?.handler({ selector: "button.checkout", browserId: "browser-3" })
    await tools["browser_type"]?.handler({ selector: "input.email", text: "hello@example.com", browserId: "browser-4" })
    await expect(tools["browser_screenshot"]?.handler({ browserId: "browser-5" })).resolves.toEqual({ imageBase64: Buffer.from("screenshot:browser-5").toString("base64") })

    expect(calls.navigate).toEqual([{ url: "opencode.ai", browserId: "browser-1" }])
    expect(calls.getSnapshot).toEqual(["browser-1"])
    expect(calls.getAnnotationData).toEqual([{ selector: "button.checkout", browserId: "browser-2" }])
    expect(calls.click).toEqual([{ selector: "button.checkout", browserId: "browser-3" }])
    expect(calls.typeText).toEqual([{ selector: "input.email", text: "hello@example.com", browserId: "browser-4" }])
    expect(calls.screenshot).toEqual(["browser-5"])
  })

  test("throws a structured error when the integrated browser screenshot returns no image", async () => {
    const tools = createTools({ screenshotImage: undefined })

    await expect(tools["browser_screenshot"]?.handler({ browserId: "browser-empty" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
    await expect(createTools({ screenshotImage: null })["browser_screenshot"]?.handler({ browserId: "browser-empty" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("throws a clear error when the integrated browser screenshot returns an empty PNG", async () => {
    const tools = createTools({
      screenshotImage: {
        toPNG() {
          return Buffer.alloc(0)
        },
      },
    })

    await expect(tools["browser_screenshot"]?.handler({ browserId: "browser-empty" })).rejects.toThrow("Integrated browser screenshot did not return an image")
  })

  test("delegates console and history tools to integrated browser dependencies", async () => {
    const tools = createTools()

    await expect(tools["browser_console_messages"]?.handler({ levels: ["error"], limit: 10 })).resolves.toMatchObject({ browserId: "browser-active" })
    await expect(tools["browser_console_clear"]?.handler({ browserId: "browser-console" })).resolves.toEqual({ browserId: "browser-console", count: 3 })
    await tools["browser_back"]?.handler({ browserId: "browser-back" })
    await tools["browser_forward"]?.handler({ browserId: "browser-forward" })
    await tools["browser_reload"]?.handler({ browserId: "browser-reload" })

    expect(calls.consoleMessages).toEqual([{ browserId: "browser-active", levels: ["error"], limit: 10 }])
    expect(calls.consoleClear).toEqual(["browser-console"])
    expect(calls.goBack).toEqual(["browser-back"])
    expect(calls.goForward).toEqual(["browser-forward"])
    expect(calls.reload).toEqual(["browser-reload"])
  })

  test("uses the active browser id dependency when navigation omits browserId", async () => {
    const tools = createTools()

    await tools["browser_navigate"]?.handler({ url: "opencode.ai" })

    expect(calls.navigate).toEqual([{ url: "opencode.ai", browserId: "browser-active" }])
  })

  test("uses the active browser id dependency when console tools omit browserId", async () => {
    const tools = createTools()

    await expect(tools["browser_console_messages"]?.handler({ levels: ["error"], limit: 10 })).resolves.toMatchObject({ browserId: "browser-active" })
    await expect(tools["browser_console_clear"]?.handler({})).resolves.toEqual({ browserId: "browser-active", count: 3 })

    expect(calls.consoleMessages).toEqual([{ browserId: "browser-active", levels: ["error"], limit: 10 }])
    expect(calls.consoleClear).toEqual(["browser-active"])
  })

  test("browser_navigate uses the automation adapter boundary", async () => {
    const calls: Array<{ url: string; browserId?: string }> = []
    const tools = createToolsWithAdapter(
      createTestAdapter((input) => {
        calls.push(input)
        return Promise.resolve({ ok: true, browserId: input.browserId })
      }),
    )

    await expect(tools["browser_navigate"]?.handler({ url: "https://opencode.ai", browserId: "browser-adapter" })).resolves.toEqual({ ok: true })

    expect(calls).toEqual([{ url: "https://opencode.ai", browserId: "browser-adapter" }])
  })

  test("browser_navigate throws structured adapter failures so the tool call fails", async () => {
    const tools = createToolsWithAdapter(
      createTestAdapter(() => {
        return Promise.resolve({
          ok: false,
          error: {
            code: -102,
            message: "ERR_CONNECTION_REFUSED (-102) loading 'http://localhost:5027/'",
            reason: "ERR_CONNECTION_REFUSED",
            url: "http://localhost:5027/",
          },
        })
      }),
    )

    await expect(tools["browser_navigate"]?.handler({ url: "http://localhost:5027/" })).rejects.toThrow(
      "Browser automation failed: ERR_CONNECTION_REFUSED (-102) loading 'http://localhost:5027/' (ERR_CONNECTION_REFUSED, code -102, http://localhost:5027/)",
    )
  })

  test("browser_navigate throws when an explicit browser id is missing", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      navigate() {
        return Promise.resolve(undefined)
      },
    }))

    await expect(tools["browser_navigate"]?.handler({ url: "https://opencode.ai", browserId: "missing-browser" })).rejects.toThrow(
      "Browser automation failed: Browser not found (BROWSER_NOT_FOUND)",
    )
  })

  test("browser_click throws structured adapter failures instead of reporting ok", async () => {
    const tools = createToolsWithAdapter({
      ...createTestAdapter((input) => Promise.resolve({ ok: true, browserId: input.browserId })),
      click() {
        return Promise.resolve({
          ok: false,
          error: {
            message: "Browser click target not found for selector: button.missing",
            reason: "TARGET_NOT_FOUND",
          },
        })
      },
    })

    await expect(tools["browser_click"]?.handler({ selector: "button.missing", browserId: "browser-click" })).rejects.toThrow(
      "Browser automation failed: Browser click target not found for selector: button.missing",
    )
  })

  test("browser_click throws when the automation dependency reports an unavailable action", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      click() {
        return false
      },
      getActiveBrowserId() {
        return "browser-active"
      },
    }))

    await expect(tools["browser_click"]?.handler({ selector: "button.missing" })).rejects.toThrow(
      "Browser automation failed: Browser click target was not found or actionable (TARGET_NOT_FOUND, code TARGET_NOT_FOUND)",
    )
  })

  test("browser_type throws when the automation dependency reports an unavailable action", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      typeText() {
        return false
      },
      getActiveBrowserId() {
        return "browser-active"
      },
    }))

    await expect(tools["browser_type"]?.handler({ selector: "input.missing", text: "hello" })).rejects.toThrow(
      "Browser automation failed: Browser type target was not found or actionable (TARGET_NOT_FOUND, code TARGET_NOT_FOUND)",
    )
  })

  test("browser_inspect throws when adapter returns an undefined explicit-browser payload", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      getSnapshot() {
        return Promise.resolve(undefined)
      },
    }))

    await expect(tools["browser_inspect"]?.handler({ browserId: "missing-browser" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("browser_inspect throws structured adapter failures", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      getSnapshot() {
        return Promise.reject(new Error("No active browser"))
      },
    }))

    await expect(tools["browser_inspect"]?.handler({})).rejects.toThrow("Browser automation failed: No active browser (NO_ACTIVE_BROWSER)")
  })

  test("browser_inspect throws no-active-browser when no active browser id can be resolved", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      getSnapshot() {
        return Promise.resolve({})
      },
      getActiveBrowserId() {
        return undefined
      },
    }))

    await expect(tools["browser_inspect"]?.handler({})).rejects.toThrow("Browser automation failed: No active browser (NO_ACTIVE_BROWSER)")
  })

  test("browser_screenshot throws structured adapter failures", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      screenshot() {
        return Promise.reject(new Error("No active browser"))
      },
    }))

    await expect(tools["browser_screenshot"]?.handler({})).rejects.toThrow("Browser automation failed: No active browser (NO_ACTIVE_BROWSER)")
  })

  test("browser_screenshot throws no-active-browser when no active browser id can be resolved", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      screenshot() {
        return Promise.resolve({ imageBase64: "image" })
      },
      getActiveBrowserId() {
        return undefined
      },
    }))

    await expect(tools["browser_screenshot"]?.handler({})).rejects.toThrow("Browser automation failed: No active browser (NO_ACTIVE_BROWSER)")
  })

  test("browser_reload throws structured no-active-browser failures instead of reporting ok", async () => {
    const tools = createToolsWithAdapter({
      ...createTestAdapter((input) => Promise.resolve({ ok: true, browserId: input.browserId })),
      reload() {
        return Promise.resolve({
          ok: false,
          error: {
            message: "No active browser",
            reason: "NO_ACTIVE_BROWSER",
          },
        })
      },
    })

    await expect(tools["browser_reload"]?.handler({})).rejects.toThrow("Browser automation failed: No active browser (NO_ACTIVE_BROWSER)")
  })

  test("browser_screenshot throws browser-not-found for missing explicit browser ids", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      screenshot() {
        return Promise.resolve(undefined)
      },
    }))

    await expect(tools["browser_screenshot"]?.handler({ browserId: "missing-browser" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("browser_back throws browser-not-found for missing explicit browser ids", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      goBack() {
        return undefined
      },
    }))

    await expect(tools["browser_back"]?.handler({ browserId: "missing-browser" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("browser_forward throws browser-not-found for missing explicit browser ids", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      goForward() {
        return undefined
      },
    }))

    await expect(tools["browser_forward"]?.handler({ browserId: "missing-browser" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("browser_reload throws browser-not-found for missing explicit browser ids", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      reload() {
        return undefined
      },
    }))

    await expect(tools["browser_reload"]?.handler({ browserId: "missing-browser" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("browser_reload throws browser-not-found when explicit browser validation fails", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      hasBrowser() {
        return false
      },
      reload() {
        return false
      },
    }))

    await expect(tools["browser_reload"]?.handler({ browserId: "missing-browser" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("browser_console_messages throws browser-not-found for missing explicit browser ids", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      hasBrowser() {
        return false
      },
      queryConsole() {
        return { browserId: "missing-browser", entries: [] }
      },
    }))

    await expect(tools["browser_console_messages"]?.handler({ browserId: "missing-browser" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("browser_console_clear throws browser-not-found for missing explicit browser ids", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      hasBrowser() {
        return false
      },
      clearConsole() {
        return 1
      },
    }))

    await expect(tools["browser_console_clear"]?.handler({ browserId: "missing-browser" })).rejects.toThrow("Browser automation failed: Browser not found (BROWSER_NOT_FOUND)")
  })

  test("browser_console_messages throws normalized no-active-browser failures", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      queryConsole() {
        return { browserId: "never-called", entries: [] }
      },
      getActiveBrowserId() {
        return undefined
      },
    }))

    await expect(tools["browser_console_messages"]?.handler({ levels: ["error"] })).rejects.toThrow("Browser automation failed: No active browser (NO_ACTIVE_BROWSER)")
  })

  test("browser_console_clear throws normalized no-active-browser failures", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      clearConsole() {
        return 1
      },
      getActiveBrowserId() {
        return undefined
      },
    }))

    await expect(tools["browser_console_clear"]?.handler({})).rejects.toThrow("Browser automation failed: No active browser (NO_ACTIVE_BROWSER)")
  })

  test("browser_back throws when adapter reports unavailable history action", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      goBack() {
        return false
      },
      getActiveBrowserId() {
        return "browser-active"
      },
    }))

    await expect(tools["browser_back"]?.handler({})).rejects.toThrow("Browser automation failed: Browser back action is not available (ACTION_NOT_AVAILABLE, code ACTION_NOT_AVAILABLE)")
  })

  test("browser_forward throws when adapter reports unavailable history action", async () => {
    const tools = createToolsWithAdapter(createBrowserAutomationAdapter({
      goForward() {
        return false
      },
      getActiveBrowserId() {
        return "browser-active"
      },
    }))

    await expect(tools["browser_forward"]?.handler({})).rejects.toThrow("Browser automation failed: Browser forward action is not available (ACTION_NOT_AVAILABLE, code ACTION_NOT_AVAILABLE)")
  })
})
