#!/usr/bin/env bun

// Codegen script: reads all src/*.sql.ts files and generates MySQL equivalents.
//
// Run: bun run script/generate-mysql-schema.ts
// When: after pulling upstream changes that modify any .sql.ts file

import path from "path"
import { Glob } from "bun"

const ROOT = path.resolve(import.meta.dirname, "..")
const SRC = path.join(ROOT, "src")
const OUTPUT_DIR = path.join(SRC, "ha", "db", "generated")

// --- Types ---

interface ColumnDef {
  name: string
  type: "text" | "integer" | "real"
  mode?: string
  isPrimaryKey: boolean
  isNotNull: boolean
  typeAnnotation?: string
  references?: { table: string; column: string; onDelete?: string }
  defaultExpr?: string
  onUpdateExpr?: string
  defaultValue?: string
}

interface IndexDef {
  name: string
  columns: string[]
}

interface CompositePK {
  columns: string[]
}

interface TableDef {
  exportName: string
  tableName: string
  columns: ColumnDef[]
  indexes: IndexDef[]
  compositePK?: CompositePK
}

interface TypeImportInfo {
  names: string[] // type names imported
  from: string // import path
  isNamespace: boolean // e.g. `import type { Snapshot } from ...` used as Snapshot.X
  isAbsoluteResolved: boolean // if true, `from` is already relative to OUTPUT_DIR
}

interface SourceFile {
  filePath: string
  baseName: string
  tables: TableDef[]
  typeImports: TypeImportInfo[]
  tableImports: { name: string; from: string }[]
  localTypeNames?: string[]
}

// --- Utilities ---

function findMatchingDelimiter(content: string, startIdx: number, open: string, close: string): number {
  let depth = 1
  let i = startIdx
  while (i < content.length && depth > 0) {
    if (content[i] === open) depth++
    else if (content[i] === close) depth--
    i++
  }
  return depth === 0 ? i - 1 : -1
}

function extractBalanced(content: string, startIdx: number, open: string, close: string): string | null {
  const end = findMatchingDelimiter(content, startIdx, open, close)
  if (end === -1) return null
  return content.slice(startIdx, end)
}

// --- Glob source files ---

async function findSourceFiles(): Promise<string[]> {
  const glob = new Glob("src/**/*.sql.ts")
  const files: string[] = []
  for await (const file of glob.scan({ cwd: ROOT, absolute: true })) {
    if (file.includes("node_modules")) continue
    if (file.includes("src/ha/db/generated/")) continue
    if (file.endsWith(".mysql.sql.ts")) continue
    files.push(file)
  }
  return files.sort()
}

// --- Parsing ---

function parseSourceFile(filePath: string, content: string): SourceFile {
  const baseName = path.basename(filePath, ".sql.ts")
  const typeImports = extractTypeImports(content)
  const tableImports = extractTableImports(content)
  const tables = extractTables(content)
  const localTypes = extractLocalTypes(content)

  const sourceFile: SourceFile = { filePath, baseName, tables, typeImports, tableImports }

  // If there are local type aliases used in $type annotations, add them as an import from the source file
  // But only if they're actually exported. Since we can't easily check, we'll declare them as `any` in the generated file.
  if (localTypes.length > 0) {
    const usedLocalTypes = localTypes.filter((typeName) =>
      tables.some((t) => t.columns.some((c) => c.typeAnnotation && c.typeAnnotation.includes(typeName)))
    )
    if (usedLocalTypes.length > 0) {
      // Store local types for declaration in generated file
      sourceFile.localTypeNames = usedLocalTypes
    }
  }

  return sourceFile
}

function extractTypeImports(content: string): TypeImportInfo[] {
  const imports: TypeImportInfo[] = []
  // Match: import type { X, Y } from "path" OR import { type X, type Y } from "path"
  const importRe = /import\s+(?:type\s+)?{([^}]+)}\s+from\s+["']([^"']+)["']/g
  for (const match of content.matchAll(importRe)) {
    const items = match[1]!.split(",").map((s) => s.trim()).filter(Boolean)
    const from = match[2]!
    // Skip drizzle imports and Timestamps
    if (from.includes("drizzle-orm")) continue
    if (from.includes("schema.sql")) continue

    const typeNames: string[] = []
    for (const item of items) {
      const cleaned = item.replace(/^type\s+/, "")
      // Skip Table imports (handled separately)
      if (cleaned.endsWith("Table")) continue
      if (cleaned === "Timestamps") continue
      if (/^[A-Z]/.test(cleaned)) {
        typeNames.push(cleaned)
      }
    }
    if (typeNames.length > 0) {
      imports.push({ names: typeNames, from, isNamespace: false, isAbsoluteResolved: false })
    }
  }
  return imports
}

// Also extract local type aliases that are used in $type annotations
function extractLocalTypes(content: string): string[] {
  const types: string[] = []
  const typeRe = /^type\s+(\w+)\b/gm
  for (const match of content.matchAll(typeRe)) {
    types.push(match[1]!)
  }
  return types
}

function extractTableImports(content: string): { name: string; from: string }[] {
  const imports: { name: string; from: string }[] = []
  const importRe = /import\s+{([^}]+)}\s+from\s+["']([^"']+)["']/g
  for (const match of content.matchAll(importRe)) {
    const items = match[1]!.split(",").map((s) => s.trim()).filter(Boolean)
    const from = match[2]!
    for (const item of items) {
      if (item.startsWith("type ")) continue
      const cleaned = item.replace(/^type\s+/, "")
      if (cleaned.endsWith("Table")) {
        imports.push({ name: cleaned, from })
      }
    }
  }
  return imports
}

function extractTables(content: string): TableDef[] {
  const tables: TableDef[] = []
  const tableStartRe = /export\s+const\s+(\w+)\s*=\s*sqliteTable\s*\(/g
  for (const match of content.matchAll(tableStartRe)) {
    const exportName = match[1]!
    const startIdx = match.index! + match[0].length
    const fullCall = extractBalanced(content, startIdx, "(", ")")
    if (!fullCall) continue
    const table = parseTableCall(exportName, fullCall)
    if (table) tables.push(table)
  }
  return tables
}

function parseTableCall(exportName: string, callContent: string): TableDef | null {
  // First arg is the table name string
  const nameMatch = callContent.match(/^\s*["']([^"']+)["']/)
  if (!nameMatch) return null
  const tableName = nameMatch[1]!

  // Find the columns object
  const colsStart = callContent.indexOf("{")
  if (colsStart === -1) return null
  const colsContent = extractBalanced(callContent, colsStart + 1, "{", "}")
  if (!colsContent) return null

  // Find the third argument (indexes function) if present
  const afterCols = colsStart + 1 + colsContent.length + 1
  const indexes: IndexDef[] = []
  let compositePK: CompositePK | undefined

  // Look for (table) => [...] pattern
  const remaining = callContent.slice(afterCols)
  const indexFnStart = remaining.search(/,\s*\(\w+\)\s*=>\s*\[/)
  if (indexFnStart !== -1) {
    const bracketStart = remaining.indexOf("[", indexFnStart)
    if (bracketStart !== -1) {
      const indexArrayContent = extractBalanced(remaining, bracketStart + 1, "[", "]")
      if (indexArrayContent) {
        const tableParamMatch = remaining.slice(indexFnStart).match(/,\s*\((\w+)\)/)
        const tableParam = tableParamMatch ? tableParamMatch[1]! : "table"
        const parsed = parseIndexes(indexArrayContent, tableParam)
        indexes.push(...parsed.indexes)
        if (parsed.compositePK) compositePK = parsed.compositePK
      }
    }
  }

  const columns = parseColumns(colsContent, indexes)

  return { exportName, tableName, columns, indexes, compositePK }
}

function parseColumns(colsContent: string, indexes: IndexDef[]): ColumnDef[] {
  const columns: ColumnDef[] = []
  const hasTimestamps = colsContent.includes("...Timestamps")

  if (hasTimestamps) {
    columns.push({
      name: "time_created",
      type: "integer",
      isPrimaryKey: false,
      isNotNull: true,
      defaultExpr: "() => Date.now()",
    })
    columns.push({
      name: "time_updated",
      type: "integer",
      isPrimaryKey: false,
      isNotNull: true,
      onUpdateExpr: "() => Date.now()",
    })
  }

  // Parse column definitions by finding `name: type(` patterns
  // We need to handle multi-line chains properly
  const lines = colsContent.split("\n")
  let currentCol: { name: string; fullChain: string } | null = null

  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith("...")) continue
    if (trimmed === "" || trimmed === ",") continue

    // Check if this starts a new column definition
    const colStart = trimmed.match(/^(\w+)\s*:\s*(text|integer|real)\s*\(/)
    if (colStart) {
      // Flush previous column
      if (currentCol) {
        const col = parseColumnFromChain(currentCol.name, currentCol.fullChain, indexes)
        if (col && !columns.some((c) => c.name === col.name)) columns.push(col)
      }
      currentCol = { name: colStart[1]!, fullChain: trimmed }
    } else if (currentCol) {
      // Continuation of previous column chain
      currentCol.fullChain += " " + trimmed
    }
  }

  // Flush last column
  if (currentCol) {
    const col = parseColumnFromChain(currentCol.name, currentCol.fullChain, indexes)
    if (col && !columns.some((c) => c.name === col.name)) columns.push(col)
  }

  return columns
}

function parseColumnFromChain(name: string, fullChain: string, _indexes: IndexDef[]): ColumnDef | null {
  // Extract type and mode
  const typeMatch = fullChain.match(/:\s*(text|integer|real)\s*\(([^)]*)\)/)
  if (!typeMatch) return null

  const type = typeMatch[1] as "text" | "integer" | "real"
  const typeArgs = typeMatch[2]!
  const mode = typeArgs.match(/mode:\s*["'](\w+)["']/)

  const col: ColumnDef = {
    name,
    type,
    mode: mode ? mode[1] : undefined,
    isPrimaryKey: fullChain.includes(".primaryKey()"),
    isNotNull: fullChain.includes(".notNull()"),
  }

  // Extract .$type<...>() - handle nested generics
  const typeAnnoIdx = fullChain.indexOf(".$type<")
  if (typeAnnoIdx !== -1) {
    const start = typeAnnoIdx + 7 // after ".$type<"
    let depth = 1
    let i = start
    while (i < fullChain.length && depth > 0) {
      if (fullChain[i] === "<") depth++
      else if (fullChain[i] === ">") depth--
      i++
    }
    if (depth === 0) {
      let annotation = fullChain.slice(start, i - 1)
      // Normalize multi-line object types: ensure properties are separated by semicolons
      if (annotation.includes("{")) {
        annotation = annotation
          .replace(/\s+/g, " ")
          .replace(/{\s*/g, "{ ")
          .replace(/\s*}/g, " }")
          .replace(/;\s*/g, "; ")
          // Add semicolons between properties if missing (word boundary after type followed by word)
          .replace(/(\w)\s+(readonly\s+)?(\w+[\?]?\s*:)/g, "$1; $2$3")
      }
      col.typeAnnotation = annotation
    }
  }

  // Extract .references(() => Table.col, { onDelete: "..." })
  const refIdx = fullChain.indexOf(".references(")
  if (refIdx !== -1) {
    const refStart = refIdx + 12 // after ".references("
    const refContent = extractBalanced(fullChain, refStart, "(", ")")
    if (refContent) {
      const refMatch = refContent.match(/\(\)\s*=>\s*(\w+)\.(\w+)/)
      if (refMatch) {
        const onDeleteMatch = refContent.match(/onDelete:\s*["']([^"']+)["']/)
        col.references = {
          table: refMatch[1]!,
          column: refMatch[2]!,
          onDelete: onDeleteMatch ? onDeleteMatch[1] : undefined,
        }
      }
    }
  }

  // Extract .$default(...) - handle nested parens
  const defaultIdx = fullChain.indexOf(".$default(")
  if (defaultIdx !== -1) {
    const start = defaultIdx + 10 // after ".$default("
    const arg = extractBalanced(fullChain, start, "(", ")")
    if (arg !== null) {
      col.defaultExpr = arg
    }
  }

  // Extract .$onUpdate(...) - handle nested parens
  const onUpdateIdx = fullChain.indexOf(".$onUpdate(")
  if (onUpdateIdx !== -1) {
    const start = onUpdateIdx + 11 // after ".$onUpdate("
    const arg = extractBalanced(fullChain, start, "(", ")")
    if (arg !== null) {
      col.onUpdateExpr = arg
    }
  }

  // Extract .default(...) (static default, not .$default)
  const staticDefaultRe = /\.default\(([^)]+)\)/
  const staticDefaultMatch = fullChain.match(staticDefaultRe)
  if (staticDefaultMatch && !fullChain.includes(".$default(")) {
    col.defaultValue = staticDefaultMatch[1]!
  } else if (staticDefaultMatch && fullChain.indexOf(".default(") < fullChain.indexOf(".$default(")) {
    col.defaultValue = staticDefaultMatch[1]!
  }

  return col
}

function parseIndexes(
  content: string,
  tableParam: string,
): { indexes: IndexDef[]; compositePK?: CompositePK } {
  const indexes: IndexDef[] = []
  let compositePK: CompositePK | undefined

  // Match index("name").on(table.col1, table.col2, ...)
  const indexRe = /index\(["']([^"']+)["']\)\.on\(([^)]+)\)/g
  for (const match of content.matchAll(indexRe)) {
    const name = match[1]!
    const colsStr = match[2]!
    const columns = colsStr
      .split(",")
      .map((s) => s.trim().replace(new RegExp(`^${tableParam}\\.`), ""))
    indexes.push({ name, columns })
  }

  // Match primaryKey({ columns: [table.col1, table.col2] })
  const pkMatch = content.match(/primaryKey\(\{\s*columns:\s*\[([^\]]+)\]\s*\}\)/)
  if (pkMatch) {
    const columns = pkMatch[1]!
      .split(",")
      .map((s) => s.trim().replace(new RegExp(`^${tableParam}\\.`), ""))
    compositePK = { columns }
  }

  return { indexes, compositePK }
}

// --- MySQL Type Mapping ---

function mapColumnToMySQL(col: ColumnDef, allIndexedColumns: Set<string>): string {
  const isIndexed = allIndexedColumns.has(col.name)

  if (col.type === "text") {
    if (col.mode === "json") return "json()"
    if (col.isPrimaryKey) return "varchar({ length: 255 })"
    if (isIndexed || col.references) return "varchar({ length: 255 })"
    return "text()"
  }

  if (col.type === "integer") {
    if (col.mode === "boolean") return "boolean()"
    if (col.name.startsWith("time_")) return 'bigint({ mode: "number" })'
    return "int()"
  }

  if (col.type === "real") {
    return "double()"
  }

  return "text()"
}

// --- Code Generation ---

function getIndexedColumns(table: TableDef): Set<string> {
  const indexed = new Set<string>()
  for (const idx of table.indexes) {
    for (const col of idx.columns) indexed.add(col)
  }
  if (table.compositePK) {
    for (const col of table.compositePK.columns) indexed.add(col)
  }
  for (const col of table.columns) {
    if (col.references) indexed.add(col.name)
  }
  return indexed
}

function generateMySQLColumn(col: ColumnDef, indexedColumns: Set<string>): string {
  const mysqlType = mapColumnToMySQL(col, indexedColumns)
  let line = `    ${col.name}: ${mysqlType}`

  if (col.typeAnnotation) line += `.$type<${col.typeAnnotation}>()`
  if (col.isPrimaryKey) line += ".primaryKey()"
  if (col.isNotNull && !col.isPrimaryKey) line += ".notNull()"
  if (col.defaultValue) line += `.default(${col.defaultValue})`
  if (col.defaultExpr) line += `.$default(${col.defaultExpr})`
  if (col.onUpdateExpr) line += `.$onUpdate(${col.onUpdateExpr})`
  if (col.references) {
    line += `.references(() => ${col.references.table}.${col.references.column}`
    if (col.references.onDelete) {
      line += `, { onDelete: "${col.references.onDelete}" }`
    }
    line += ")"
  }

  return line
}

function generateTableDef(table: TableDef): string {
  const indexedColumns = getIndexedColumns(table)
  const lines: string[] = []
  const hasThirdArg = table.indexes.length > 0 || table.compositePK

  lines.push(`export const ${table.exportName} = mysqlTable(`)
  lines.push(`  "${table.tableName}",`)
  lines.push(`  {`)

  for (let i = 0; i < table.columns.length; i++) {
    lines.push(generateMySQLColumn(table.columns[i]!, indexedColumns) + ",")
  }

  lines.push(`  },`)

  if (hasThirdArg) {
    lines.push(`  (table) => [`)
    const entries: string[] = []
    if (table.compositePK) {
      const cols = table.compositePK.columns.map((c) => `table.${c}`).join(", ")
      entries.push(`    primaryKey({ columns: [${cols}] })`)
    }
    for (const idx of table.indexes) {
      const cols = idx.columns.map((c) => `table.${c}`).join(", ")
      entries.push(`    index("${idx.name}").on(${cols})`)
    }
    lines.push(entries.join(",\n") + ",")
    lines.push(`  ],`)
  }

  lines.push(`)`)
  return lines.join("\n")
}

function getMysqlImports(tables: TableDef[]): string[] {
  const imports = new Set<string>(["mysqlTable"])

  for (const table of tables) {
    const indexedColumns = getIndexedColumns(table)
    for (const col of table.columns) {
      const mysqlType = mapColumnToMySQL(col, indexedColumns)
      if (mysqlType.startsWith("varchar")) imports.add("varchar")
      else if (mysqlType.startsWith("bigint")) imports.add("bigint")
      else if (mysqlType.startsWith("json")) imports.add("json")
      else if (mysqlType.startsWith("int")) imports.add("int")
      else if (mysqlType.startsWith("boolean")) imports.add("boolean")
      else if (mysqlType.startsWith("text")) imports.add("text")
      else if (mysqlType.startsWith("double")) imports.add("double")
    }
    if (table.indexes.length > 0) imports.add("index")
    if (table.compositePK) imports.add("primaryKey")
  }

  return [...imports].sort()
}

function resolveTableImportPath(
  importedTable: string,
  allFiles: SourceFile[],
): string | null {
  for (const file of allFiles) {
    for (const table of file.tables) {
      if (table.exportName === importedTable) {
        return `./${file.baseName}.mysql.sql`
      }
    }
  }
  return null
}

function generateFileContent(sourceFile: SourceFile, allFiles: SourceFile[]): string {
  const lines: string[] = []

  lines.push("// AUTO-GENERATED — do not edit manually")
  lines.push(`// Source: ${path.relative(ROOT, sourceFile.filePath)}`)
  lines.push("")

  // MySQL core imports
  const mysqlImports = getMysqlImports(sourceFile.tables)
  lines.push(`import { ${mysqlImports.join(", ")} } from "drizzle-orm/mysql-core"`)

  // Cross-file table imports (for FK references)
  const neededTables = new Set<string>()
  for (const table of sourceFile.tables) {
    for (const col of table.columns) {
      if (col.references) {
        const isLocal = sourceFile.tables.some((t) => t.exportName === col.references!.table)
        if (!isLocal) neededTables.add(col.references.table)
      }
    }
  }

  for (const tableName of [...neededTables].sort()) {
    const importPath = resolveTableImportPath(tableName, allFiles)
    if (importPath) {
      lines.push(`import { ${tableName} } from "${importPath}"`)
    }
  }

  // Type imports - resolve paths relative to the generated output directory
  const sourceDir = path.dirname(sourceFile.filePath)
  for (const typeImport of sourceFile.typeImports) {
    let relPath: string
    if (typeImport.isAbsoluteResolved) {
      // Already relative to OUTPUT_DIR
      relPath = typeImport.from
    } else if (!typeImport.from.startsWith(".")) {
      // Absolute path or module import (like @opencode-ai/core/...)
      relPath = typeImport.from
    } else {
      // Resolve the original import path relative to source file, then compute from OUTPUT_DIR
      const resolvedPath = path.resolve(sourceDir, typeImport.from)
      relPath = path.relative(OUTPUT_DIR, resolvedPath)
      if (!relPath.startsWith(".")) relPath = "./" + relPath
    }
    lines.push(`import type { ${typeImport.names.join(", ")} } from "${relPath}"`)
  }

  // Declare local type aliases that aren't exported from the source
  if (sourceFile.localTypeNames && sourceFile.localTypeNames.length > 0) {
    for (const name of sourceFile.localTypeNames) {
      lines.push(`type ${name} = any`)
    }
  }

  lines.push("")

  for (let i = 0; i < sourceFile.tables.length; i++) {
    if (i > 0) lines.push("")
    lines.push(generateTableDef(sourceFile.tables[i]!))
  }

  lines.push("")
  return lines.join("\n")
}

function generateBarrelIndex(files: SourceFile[]): string {
  const lines: string[] = []
  lines.push("// AUTO-GENERATED — do not edit manually")
  lines.push("")

  for (const file of files.sort((a, b) => a.baseName.localeCompare(b.baseName))) {
    if (file.tables.length === 0) continue
    lines.push(`export * from "./${file.baseName}.mysql.sql"`)
  }

  lines.push("")
  return lines.join("\n")
}

// --- Main ---

async function main() {
  const sourceFiles = await findSourceFiles()

  if (sourceFiles.length === 0) {
    console.error(`No .sql.ts files found in ${SRC}`)
    process.exit(1)
  }

  const parsed: SourceFile[] = []
  let hasErrors = false

  for (const filePath of sourceFiles) {
    const content = await Bun.file(filePath).text()
    try {
      const sourceFile = parseSourceFile(filePath, content)
      if (sourceFile.tables.length > 0) {
        parsed.push(sourceFile)
      }
    } catch (e) {
      console.warn(`Warning: failed to parse ${filePath}: ${e}`)
      hasErrors = true
    }
  }

  // Ensure output directory exists by writing and removing a temp file
  const mkdirPath = path.join(OUTPUT_DIR, ".tmp")
  await Bun.write(mkdirPath, "")
  const { unlinkSync } = await import("fs")
  unlinkSync(mkdirPath)

  // Generate MySQL schema files
  for (const sourceFile of parsed) {
    const outputPath = path.join(OUTPUT_DIR, `${sourceFile.baseName}.mysql.sql.ts`)
    const content = generateFileContent(sourceFile, parsed)
    await Bun.write(outputPath, content)
    console.log(`Generated: ${path.relative(ROOT, outputPath)}`)
  }

  // Generate barrel index
  const indexContent = generateBarrelIndex(parsed)
  const indexPath = path.join(OUTPUT_DIR, "index.ts")
  await Bun.write(indexPath, indexContent)
  console.log(`Generated: ${path.relative(ROOT, indexPath)}`)

  const tableCount = parsed.reduce((n, f) => n + f.tables.length, 0)
  console.log(`\nDone! Generated MySQL schemas for ${parsed.length} files (${tableCount} tables)`)

  if (hasErrors) process.exit(1)
}

main()
