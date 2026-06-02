import fs from "fs"
import path from "path"

const searchDir = path.join(import.meta.dirname, "node_modules")

function walk(dir: string, callback: (file: string) => void) {
  const list = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of list) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isSymbolicLink() || entry.isDirectory()) {
      try {
        walk(fullPath, callback)
      } catch (e) {}
    } else if (entry.isFile() && (entry.name.endsWith(".js") || entry.name.endsWith(".mjs") || entry.name.endsWith(".ts"))) {
      callback(fullPath)
    }
  }
}

console.log("Searching for '.encoding' in", searchDir)
let found = 0
walk(searchDir, (file) => {
  try {
    const content = fs.readFileSync(file, "utf8")
    if (content.includes(".encoding")) {
      found++
      console.log(`Found in: ${file}`)
      // print matching lines
      const lines = content.split("\n")
      lines.forEach((line, i) => {
        if (line.includes(".encoding")) {
          console.log(`  Line ${i + 1}: ${line.trim()}`)
        }
      })
    }
  } catch (e) {}
})

console.log(`Finished search. Found in ${found} files.`)
