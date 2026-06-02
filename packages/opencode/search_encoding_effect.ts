import fs from "fs"
import path from "path"

const file = path.join(import.meta.dirname, "node_modules/effect/dist/Schema.js")
console.log("Checking:", file)
if (fs.existsSync(file)) {
  const content = fs.readFileSync(file, "utf8")
  const lines = content.split("\n")
  lines.forEach((line, i) => {
    if (line.includes(".encoding")) {
      console.log(`Schema.js Line ${i + 1}: ${line.trim()}`)
    }
  })
}

const astFile = path.join(import.meta.dirname, "node_modules/effect/dist/AST.js")
console.log("Checking:", astFile)
if (fs.existsSync(astFile)) {
  const content = fs.readFileSync(astFile, "utf8")
  const lines = content.split("\n")
  lines.forEach((line, i) => {
    if (line.includes(".encoding")) {
      console.log(`AST.js Line ${i + 1}: ${line.trim()}`)
    }
  })
}
