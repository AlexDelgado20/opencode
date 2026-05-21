import type { BrowserConsoleLevel, BrowserId } from "./types"
import { createBrowserAutomationAdapter } from "./automation-adapter"
import type { BrowserAutomationAdapter, BrowserAutomationError, BrowserAutomationPayloadResult, BrowserAutomationResult, BrowserScreenshotResult } from "./automation-adapter"

type JsonSchema = {
  type: "object"
  properties: Record<string, unknown>
  required?: string[]
  additionalProperties: false
}

type BrowserToolInput = Record<string, unknown>
export type IntegratedBrowserAgentTool = {
  name: string
  description: string
  inputSchema: JsonSchema
  handler: (input: BrowserToolInput) => Promise<unknown>
}

type IntegratedBrowserAgentToolDeps = {
  automation: BrowserAutomationAdapter
}

export const integratedBrowserAgentToolNames = [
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
] as const

export function shouldExposeIntegratedBrowserAgentTools(input: { client: string; enabled?: boolean }) {
  return input.client === "desktop" && input.enabled === true
}

export function getIntegratedBrowserAgentTools(input: { client: string; enabled?: boolean }) {
  if (!shouldExposeIntegratedBrowserAgentTools(input)) return []
  return createIntegratedBrowserAgentTools()
}

const browserIdProperty = { type: "string", description: "Optional OpenCode integrated browser id. Defaults to the active integrated browser." }
const selectorProperty = { type: "string", description: "CSS selector in the OpenCode integrated browser page." }

function browserId(input: BrowserToolInput) {
  if (typeof input.browserId === "string") return input.browserId
  return undefined
}

function requiredString(input: BrowserToolInput, key: string) {
  const value = input[key]
  if (typeof value === "string") return value
  throw new Error(`${key} must be a string`)
}

function schema(properties: JsonSchema["properties"], required: string[] = []): JsonSchema {
  return {
    type: "object",
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  }
}

function description(action: string) {
  return `${action} using the OpenCode integrated browser. This does not use Playwright, Chrome, or an external browser.`
}

function consoleLevels(input: BrowserToolInput) {
  if (input.levels === undefined) return undefined
  if (!Array.isArray(input.levels) || !input.levels.every((level) => ["log", "info", "warn", "error", "debug"].includes(String(level)))) {
    throw new Error("levels must be an array of browser console levels")
  }
  return input.levels as BrowserConsoleLevel[]
}

function consoleLimit(input: BrowserToolInput) {
  if (input.limit === undefined) return undefined
  if (typeof input.limit !== "number" || !Number.isFinite(input.limit) || input.limit <= 0) throw new Error("limit must be a positive number")
  return input.limit
}

function normalizeScreenshotResult(image: BrowserScreenshotResult) {
  if (!image) throw new Error("Integrated browser screenshot did not return an image")
  if ("imageBase64" in image) return image
  const imageBase64 = image.toPNG().toString("base64")
  if (!imageBase64) throw new Error("Integrated browser screenshot did not return an image")
  return { imageBase64 }
}

function browserAutomationErrorMessage(error: BrowserAutomationError) {
  const details = [error.reason, error.code === undefined ? undefined : `code ${error.code}`, error.url]
    .filter((detail) => detail !== undefined && detail !== error.message)
    .join(", ")
  if (!details) return `Browser automation failed: ${error.message}`
  return `Browser automation failed: ${error.message} (${details})`
}

function unwrapAutomationResult(result: BrowserAutomationResult) {
  if (!result.ok) throw new Error(browserAutomationErrorMessage(result.error))
  return { ok: true }
}

function unwrapAutomationPayloadResult<T>(result: BrowserAutomationPayloadResult<T>) {
  if (!result.ok) throw new Error(browserAutomationErrorMessage(result.error))
  return result.result
}

export function createIntegratedBrowserAgentTools(deps: IntegratedBrowserAgentToolDeps = { automation: createBrowserAutomationAdapter() }): IntegratedBrowserAgentTool[] {
  return [
    {
      name: "browser_navigate",
      description: description("Navigate"),
      inputSchema: schema({ url: { type: "string", description: "URL to open." }, browserId: browserIdProperty }, ["url"]),
      async handler(input) {
        return unwrapAutomationResult(await deps.automation.navigate({ url: requiredString(input, "url"), browserId: browserId(input) }))
      },
    },
    {
      name: "browser_inspect",
      description: description("Read a page snapshot or inspect one selector"),
      inputSchema: schema({ selector: selectorProperty, browserId: browserIdProperty }),
      handler(input) {
        return deps.automation.inspect({ selector: typeof input.selector === "string" ? input.selector : undefined, browserId: browserId(input) }).then(unwrapAutomationPayloadResult)
      },
    },
    {
      name: "browser_click",
      description: description("Click an element"),
      inputSchema: schema({ selector: selectorProperty, browserId: browserIdProperty }, ["selector"]),
      async handler(input) {
        return unwrapAutomationResult(await deps.automation.click({ selector: requiredString(input, "selector"), browserId: browserId(input) }))
      },
    },
    {
      name: "browser_type",
      description: description("Type text into an element"),
      inputSchema: schema({ selector: selectorProperty, text: { type: "string", description: "Text to type." }, browserId: browserIdProperty }, ["selector", "text"]),
      async handler(input) {
        return unwrapAutomationResult(await deps.automation.type({ selector: requiredString(input, "selector"), text: requiredString(input, "text"), browserId: browserId(input) }))
      },
    },
    {
      name: "browser_screenshot",
      description: description("Capture a screenshot"),
      inputSchema: schema({ browserId: browserIdProperty }),
      async handler(input) {
        return normalizeScreenshotResult(unwrapAutomationPayloadResult(await deps.automation.screenshot({ browserId: browserId(input) })))
      },
    },
    {
      name: "browser_console_messages",
      description: description("Read console messages"),
      inputSchema: schema({
        browserId: browserIdProperty,
        levels: { type: "array", items: { enum: ["log", "info", "warn", "error", "debug"] } },
        limit: { type: "number", description: "Maximum console entries to return." },
      }),
      async handler(input) {
        return unwrapAutomationPayloadResult(await deps.automation.consoleMessages({ browserId: browserId(input), levels: consoleLevels(input), limit: consoleLimit(input) }))
      },
    },
    {
      name: "browser_console_clear",
      description: description("Clear console messages"),
      inputSchema: schema({ browserId: browserIdProperty }),
      async handler(input) {
        return unwrapAutomationPayloadResult(await deps.automation.consoleClear({ browserId: browserId(input) }))
      },
    },
    {
      name: "browser_back",
      description: description("Go back in history"),
      inputSchema: schema({ browserId: browserIdProperty }),
      async handler(input) {
        return unwrapAutomationResult(await deps.automation.back({ browserId: browserId(input) }))
      },
    },
    {
      name: "browser_forward",
      description: description("Go forward in history"),
      inputSchema: schema({ browserId: browserIdProperty }),
      async handler(input) {
        return unwrapAutomationResult(await deps.automation.forward({ browserId: browserId(input) }))
      },
    },
    {
      name: "browser_reload",
      description: description("Reload the page"),
      inputSchema: schema({ browserId: browserIdProperty }),
      async handler(input) {
        return unwrapAutomationResult(await deps.automation.reload({ browserId: browserId(input) }))
      },
    },
  ]
}
