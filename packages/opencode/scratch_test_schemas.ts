import { Effect, Schema } from "effect"
import { ToolJsonSchema } from "./src/tool/json-schema"
import { Parameters as InvalidParams } from "./src/tool/invalid"
import { Parameters as TaskParams } from "./src/tool/task"
import { Parameters as ReadParams } from "./src/tool/read"
import { Parameters as QuestionParams } from "./src/tool/question"
import { Parameters as TodoParams } from "./src/tool/todo"
import { Parameters as LspParams } from "./src/tool/lsp"
import { Parameters as PlanParams } from "./src/tool/plan"
import { Parameters as WebFetchParams } from "./src/tool/webfetch"
import { Parameters as WebSearchParams } from "./src/tool/websearch"
import { Parameters as RepoCloneParams } from "./src/tool/repo_clone"
import { Parameters as RepoOverviewParams } from "./src/tool/repo_overview"
import { Parameters as ShellParams } from "./src/tool/shell"
import { Parameters as GlobParams } from "./src/tool/glob"
import { Parameters as WriteParams } from "./src/tool/write"
import { Parameters as EditParams } from "./src/tool/edit"
import { Parameters as GrepParams } from "./src/tool/grep"
import { Parameters as ApplyPatchParams } from "./src/tool/apply_patch"
import { Parameters as SkillParams } from "./src/tool/skill"

const schemas = {
  InvalidParams,
  TaskParams,
  ReadParams,
  QuestionParams,
  TodoParams,
  LspParams,
  PlanParams,
  WebFetchParams,
  WebSearchParams,
  RepoCloneParams,
  RepoOverviewParams,
  ShellParams,
  GlobParams,
  WriteParams,
  EditParams,
  GrepParams,
  ApplyPatchParams,
  SkillParams,
}

async function main() {
  console.log("Checking tool parameter schemas...")
  for (const [name, schema] of Object.entries(schemas)) {
    try {
      console.log(`Checking ${name}...`)
      if (!schema) {
        console.error(`Schema ${name} is UNDEFINED!`)
        continue
      }
      const jsonSchema = ToolJsonSchema.fromSchema(schema as Schema.Top)
      console.log(`  Passed. Keys:`, Object.keys(jsonSchema.properties || {}))
    } catch (err) {
      console.error(`Error with ${name}:`, err)
    }
  }
}

main().catch(console.error)
