import { Context, Effect, FileSystem, Layer, PlatformError, Ref } from "effect"
import * as path from "node:path"
import { secretFindings, SecretFindingSchema, type SecretFinding } from "./redaction"
import { decodeCassette, encodeCassette, type Cassette, type CassetteMetadata, type Interaction } from "./schema"

const DEFAULT_RECORDINGS_DIR = path.resolve(process.cwd(), "test", "fixtures", "recordings")

export class CassetteNotFoundError extends Schema.TaggedErrorClass<CassetteNotFoundError>()("CassetteNotFoundError", {
  cassetteName: Schema.String,
}) {
  override get message() {
    return `Cassette "${this.cassetteName}" not found`
  }
}

export class UnsafeCassetteError extends Schema.TaggedErrorClass<UnsafeCassetteError>()("UnsafeCassetteError", {
  cassetteName: Schema.String,
  findings: Schema.Array(SecretFindingSchema),
}) {
  override get message() {
    return `Refusing to write cassette "${this.cassetteName}" because it contains possible secrets: ${this.findings
      .map((finding) => `${finding.path} (${finding.reason})`)
      .join(", ")}`
  }
}

export interface Interface {
  readonly read: (name: string) => Effect.Effect<ReadonlyArray<Interaction>, CassetteNotFoundError>
  readonly append: (
    name: string,
    interaction: Interaction,
    metadata?: CassetteMetadata,
  ) => Effect.Effect<void, UnsafeCassetteError>
  readonly exists: (name: string) => Effect.Effect<boolean>
  readonly list: () => Effect.Effect<ReadonlyArray<Entry>, PlatformError.PlatformError>
  readonly scan: (cassette: Cassette) => ReadonlyArray<SecretFinding>
}

export class Service extends Context.Service<Service, Interface>()("@opencode-ai/http-recorder/Cassette") {}

export const hasCassetteSync = (name: string, options: { readonly directory?: string } = {}) =>
  fs.existsSync(path.join(options.directory ?? DEFAULT_RECORDINGS_DIR, `${name}.json`))

const buildCassette = (
  name: string,
  interactions: ReadonlyArray<Interaction>,
  metadata: CassetteMetadata | undefined,
): Cassette => ({
  version: 1,
  metadata: { name, recordedAt: new Date().toISOString(), ...(metadata ?? {}) },
  interactions,
})

const formatCassette = (cassette: Cassette) => `${JSON.stringify(encodeCassette(cassette), null, 2)}\n`

const parseCassette = (raw: string) => decodeCassette(JSON.parse(raw))

const failIfUnsafe = (name: string, findings: ReadonlyArray<SecretFinding>) =>
  findings.length === 0 ? Effect.void : Effect.fail(new UnsafeCassetteError({ cassetteName: name, findings }))

export const fileSystem = (
  options: { readonly directory?: string } = {},
): Layer.Layer<Service, never, FileSystem.FileSystem> =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem
      const directory = options.directory ?? DEFAULT_RECORDINGS_DIR
      const recorded = yield* Ref.make(new Map<string, ReadonlyArray<Interaction>>())

      const pathFor = (name: string) => cassettePath(name, directory)

      const walk = (directory: string): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError> =>
        Effect.gen(function* () {
          const entries = yield* fileSystem
            .readDirectory(directory)
            .pipe(Effect.catch(() => Effect.succeed([] as string[])))
          const nested = yield* Effect.forEach(entries, (entry) => {
            const full = path.join(directory, entry)
            return fileSystem.stat(full).pipe(
              Effect.flatMap((stat) => (stat.type === "Directory" ? walk(full) : Effect.succeed([full]))),
              Effect.catch(() => Effect.succeed([] as string[])),
            )
          })
          return nested.flat()
        })

      return Service.of({
        read: (name) =>
          fs.readFileString(cassettePath(name)).pipe(
            Effect.map((raw) => parseCassette(raw).interactions),
            Effect.catch(() => Effect.fail(new CassetteNotFoundError({ cassetteName: name }))),
          ),
        append: (name, interaction, metadata) =>
          Effect.gen(function* () {
            const entry = recorded.get(name) ?? { interactions: [], findings: [] }
            if (!recorded.has(name)) recorded.set(name, entry)
            entry.interactions.push(interaction)
            entry.findings.push(...secretFindings(interaction))
            const cassette = buildCassette(name, entry.interactions, metadata)
            const findings = [...entry.findings, ...secretFindings(cassette.metadata ?? {})]
            yield* failIfUnsafe(name, findings)
            yield* ensureDirectory(name)
            yield* fs.writeFileString(cassettePath(name), formatCassette(cassette)).pipe(Effect.orDie)
          }),
        exists: (name) =>
          fs.access(cassettePath(name)).pipe(
            Effect.as(true),
            Effect.catch(() => Effect.succeed(false)),
          ),
        list: () =>
          walk(directory).pipe(
            Effect.map((files) =>
              files
                .filter((file) => file.endsWith(".json"))
                .map((file) =>
                  path
                    .relative(directory, file)
                    .replace(/\\/g, "/")
                    .replace(/\.json$/, ""),
                )
                .toSorted((a, b) => a.localeCompare(b)),
            ),
          ),
      })

      const write = Effect.fn("Cassette.write")(function* (name: string, cassette: Cassette) {
        yield* fileSystem.makeDirectory(path.dirname(pathFor(name)), { recursive: true })
        yield* fileSystem.writeFileString(pathFor(name), formatCassette(cassette))
      })

      const append = Effect.fn("Cassette.append")(function* (
        name: string,
        interaction: Interaction,
        metadata: CassetteMetadata | undefined,
      ) {
        const interactions = yield* Ref.updateAndGet(recorded, (previous) =>
          new Map(previous).set(name, [...(previous.get(name) ?? []), interaction]),
        )
        const cassette = cassetteFor(name, interactions.get(name) ?? [], metadata)
        const findings = cassetteSecretFindings(cassette)
        if (findings.length === 0) yield* write(name, cassette)
        return { cassette, findings }
      })

      const exists = Effect.fn("Cassette.exists")(function* (name: string) {
        return yield* fileSystem.access(pathFor(name)).pipe(
          Effect.as(true),
          Effect.catch(() => Effect.succeed(false)),
        )
      })

      const list = Effect.fn("Cassette.list")(function* () {
        return (yield* walk(directory))
          .filter((file) => file.endsWith(".json"))
          .map((file) => ({
            name: path
              .relative(directory, file)
              .replace(/\\/g, "/")
              .replace(/\.json$/, ""),
            path: file,
          }))
          .toSorted((a, b) => a.name.localeCompare(b.name))
      })

      return Service.of({ path: pathFor, read, write, append, exists, list, scan: cassetteSecretFindings })
    }),
  )

export const defaultLayer = layer()

    return Service.of({
      read: (name) =>
        stored.has(name)
          ? Effect.succeed(stored.get(name) ?? [])
          : Effect.fail(new CassetteNotFoundError({ cassetteName: name })),
      append: (name, interaction, metadata) => {
        const existing = stored.get(name)
        if (existing) existing.push(interaction)
        else stored.set(name, [interaction])
        const existingFindings = accumulatedFindings.get(name)
        const findings = existingFindings ?? []
        if (!existingFindings) accumulatedFindings.set(name, findings)
        findings.push(...secretFindings(interaction))
        if (metadata) findings.push(...secretFindings({ name, ...metadata }))
        return failIfUnsafe(name, findings)
      },
      exists: (name) => Effect.sync(() => stored.has(name)),
      list: () => Effect.sync(() => Array.from(stored.keys()).toSorted()),
    })
  })
