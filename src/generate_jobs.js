"use strict";

const path = require("path");
const { buildJobSharedLibrary } = require("./job_compiler");

function parseArgs(args) {
  let inputPath = null;
  let outputDir = ".threaded";
  let force = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--dir" || arg === "-d" || arg === "--file" || arg === "-f") {
      inputPath = args[++i];
    } else if (arg === "--out" || arg === "-o") {
      outputDir = args[++i];
    } else if (arg === "--force") {
      force = true;
    } else if (!arg.startsWith("-") && !inputPath) {
      inputPath = arg;
    }
  }

  if (!inputPath) {
    inputPath = path.join("example", "complex", "jobs.ts");
    if (!require("fs").existsSync(inputPath)) {
      inputPath = path.join("example", "complex", "workers.ts");
    }
  }

  return { inputPath, outputDir, force };
}

function main() {
  const { inputPath, outputDir, force } = parseArgs(process.argv.slice(2));
  console.log(`[generate_jobs] Building dynamic jobs from: ${inputPath} -> ${outputDir}`);
  const result = buildJobSharedLibrary({
    inputPath,
    outputDir,
    force,
    verbose: true,
  });

  console.log(`[generate_jobs] Done. Library: ${result.libraryPath} (Cached: ${result.cached})`);
}

if (require.main === module) {
  main();
}

module.exports = {
  main,
};
