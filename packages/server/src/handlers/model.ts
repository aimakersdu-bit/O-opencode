import { Catalog } from "@opencode-ai/core/catalog"
import { Flag } from "@opencode-ai/core/flag/flag"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/unstable/httpapi"
import { Api } from "../api"
import { response } from "../location"

export const ModelHandler = HttpApiBuilder.group(Api, "server.model", (handlers) =>
  Effect.gen(function* () {
    return handlers.handle(
      "model.list",
      Effect.fn(function* () {
        const catalog = yield* Catalog.Service
        if (Flag.OPENCODE_CLIENT === "desktop") {
          yield* catalog.reload().pipe(
            Effect.catch((error) => Effect.logWarning("failed to refresh catalog before model list", { error })),
          )
        }
        return yield* response(catalog.model.available())
      }),
    )
  }),
)
