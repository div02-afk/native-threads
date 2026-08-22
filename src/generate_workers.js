"use strict";

const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const DEFAULT_INPUT = path.join(ROOT_DIR, "example", "complex", "workers.ts");
const DEFAULT_OUTPUT_JSON = path.join(ROOT_DIR, ".scriptc", "scriptc.workers.json");
const DEFAULT_OUTPUT_CPP = path.join(ROOT_DIR, "src", "worker_registry.generated.cpp");

const ABI_PREFIX = "threaded_workers_";
const INIT_SYMBOL = "threaded_workers_init";
const SINK_REGISTER_SYMBOL = "threaded_workers_set_panic_sink";

function parseArgs(args) {
  let inputPath = null;
  let outProfile = DEFAULT_OUTPUT_JSON;
  let outCpp = DEFAULT_OUTPUT_CPP;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--dir" || arg === "-d") {
      inputPath = args[++i];
    } else if (arg === "--file" || arg === "-f") {
      inputPath = args[++i];
    } else if (arg === "--out-profile" || arg === "-p") {
      outProfile = path.resolve(ROOT_DIR, args[++i]);
    } else if (arg === "--out-cpp" || arg === "-c") {
      outCpp = path.resolve(ROOT_DIR, args[++i]);
    } else if (!arg.startsWith("-") && !inputPath) {
      inputPath = arg;
    }
  }

  if (!inputPath) {
    inputPath = DEFAULT_INPUT;
  }

  inputPath = path.resolve(ROOT_DIR, inputPath);
  return { inputPath, outProfile, outCpp };
}

function resolveWorkerFiles(inputPath) {
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Worker source path does not exist: ${inputPath}`);
  }

  const stat = fs.statSync(inputPath);
  if (stat.isDirectory()) {
    const workerTs = path.join(inputPath, "workers.ts");
    if (fs.existsSync(workerTs)) {
      return { mainEntry: workerTs, files: [workerTs] };
    }
    const tsFiles = fs
      .readdirSync(inputPath)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
      .map((f) => path.join(inputPath, f));
    if (tsFiles.length === 0) {
      throw new Error(`No .ts worker files found in directory: ${inputPath}`);
    }
    return { mainEntry: tsFiles[0], files: tsFiles };
  }

  return { mainEntry: inputPath, files: [inputPath] };
}

function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
}

function mapTsTypeToScriptc(typeStr, functionName, paramName) {
  const normalized = (typeStr || "").trim().toLowerCase();
  if (normalized === "number" || normalized === "f64" || normalized === "float64") {
    return "f64";
  }
  if (normalized === "void") {
    return "void";
  }
  const context = paramName ? `parameter '${paramName}' of '${functionName}'` : `return type of '${functionName}'`;
  throw new Error(
    `Unsupported TypeScript type '${typeStr}' for ${context}. Currently only 'number' (f64) is supported for worker exports.`
  );
}

function parseParameters(paramsRaw, functionName) {
  const trimmed = paramsRaw.trim();
  if (!trimmed) return [];

  const params = [];
  const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    const [nameAndType] = part.split("=");
    const colonIdx = nameAndType.indexOf(":");
    let pName = "";
    let pType = "number";

    if (colonIdx !== -1) {
      pName = nameAndType.slice(0, colonIdx).trim();
      pType = nameAndType.slice(colonIdx + 1).trim();
    } else {
      pName = nameAndType.trim();
    }

    pName = pName.replace(/^[.]{3}/, "").replace(/\?$/, "").trim();
    if (!pName) continue;

    params.push({
      name: pName,
      type: mapTsTypeToScriptc(pType, functionName, pName),
    });
  }

  return params;
}

function parseWorkerExportsFromFile(filePath) {
  const rawCode = fs.readFileSync(filePath, "utf-8");
  const cleanCode = stripComments(rawCode);

  const workers = [];
  const seen = new Set();

  // Match: export [async] function name(params): returnType {
  const fnRegex = /export\s+(?:async\s+)?function\s+([a-zA-Z0-9_$]+)\s*\(([\s\S]*?)\)\s*(?::\s*([a-zA-Z0-9_$]+))?\s*\{/g;
  let match;
  while ((match = fnRegex.exec(cleanCode)) !== null) {
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);

    const paramsRaw = match[2];
    const returnTypeRaw = match[3] || "number";
    const params = parseParameters(paramsRaw, name);
    const returns = mapTsTypeToScriptc(returnTypeRaw, name, null);

    workers.push({
      name,
      symbol: `${ABI_PREFIX}${name}`,
      params,
      returns,
      arity: params.length,
      file: filePath,
    });
  }

  // Match: export const/let/var name = (params): returnType => {
  const arrowRegex = /export\s+(?:const|let|var)\s+([a-zA-Z0-9_$]+)\s*=\s*(?:async\s*)?\(([\s\S]*?)\)\s*(?::\s*([a-zA-Z0-9_$]+))?\s*=>/g;
  while ((match = arrowRegex.exec(cleanCode)) !== null) {
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);

    const paramsRaw = match[2];
    const returnTypeRaw = match[3] || "number";
    const params = parseParameters(paramsRaw, name);
    const returns = mapTsTypeToScriptc(returnTypeRaw, name, null);

    workers.push({
      name,
      symbol: `${ABI_PREFIX}${name}`,
      params,
      returns,
      arity: params.length,
      file: filePath,
    });
  }

  return workers;
}

function generateScriptcJson(workers, entryRelativePath) {
  const profile = {
    profile_format: 1,
    name: "threaded-workers",
    entry: entryRelativePath.replace(/\\/g, "/"),
    emission: "c",
    abi: {
      prefix: ABI_PREFIX,
      init_symbol: INIT_SYMBOL,
      sink_register_symbol: SINK_REGISTER_SYMBOL,
      collect_symbol: null,
      result_reset_symbol: null,
      localize_runtime: true,
      instance_per_thread: true,
    },
    exports: workers.map((w) => ({
      export: w.name,
      symbol: w.symbol,
      params: w.params.map((p) => p.type),
      returns: w.returns,
    })),
  };

  return JSON.stringify(profile, null, 2) + "\n";
}

function generateCppRegistry(workers) {
  const externDecls = [
    `void ${INIT_SYMBOL}(void);`,
    ...workers.map((w) => {
      const cParams =
        w.params.length === 0
          ? "void"
          : w.params.map(() => "double").join(", ");
      return `double ${w.symbol}(${cParams});`;
    }),
  ];

  const mapEntries = workers.map((w) => {
    const argsUnpack = Array.from(
      { length: w.arity },
      (_, i) => `args[${i}]`
    ).join(", ");

    return `        {
            "${w.name}",
            {
                ${w.arity},
                [](const std::vector<double>& args) {
                    ${INIT_SYMBOL}();
                    return ${w.symbol}(${argsUnpack});
                },
            },
        },`;
  });

  return `// Generated by src/generate_workers.js. DO NOT EDIT DIRECTLY.
#include "worker_registry.h"

extern "C" {
${externDecls.map((d) => `${d}`).join("\n")}
}

const std::unordered_map<std::string, WorkerEntry>& getWorkerRegistry() {
    static const std::unordered_map<std::string, WorkerEntry> registry = {
${mapEntries.join("\n")}
    };

    return registry;
}
`;
}

function ensureDirSync(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function main() {
  const { inputPath, outProfile, outCpp } = parseArgs(process.argv.slice(2));
  const { mainEntry, files } = resolveWorkerFiles(inputPath);

  console.log(`[generate_workers] Scanning workers from: ${path.relative(ROOT_DIR, inputPath)}`);
  const allWorkers = [];
  const globalSeen = new Set();

  for (const f of files) {
    const fileWorkers = parseWorkerExportsFromFile(f);
    for (const w of fileWorkers) {
      if (!globalSeen.has(w.name)) {
        globalSeen.add(w.name);
        allWorkers.push(w);
      }
    }
  }

  console.log(`[generate_workers] Discovered ${allWorkers.length} exported worker(s):`);
  for (const w of allWorkers) {
    const paramList = w.params.map((p) => `${p.name}: ${p.type}`).join(", ");
    console.log(`  - ${w.name}(${paramList}): ${w.returns} [arity: ${w.arity}]`);
  }

  const profileDir = path.dirname(outProfile);
  const entryRel = path.relative(profileDir, mainEntry);
  const jsonContent = generateScriptcJson(allWorkers, entryRel);
  ensureDirSync(profileDir);
  fs.writeFileSync(outProfile, jsonContent, "utf-8");
  console.log(`[generate_workers] Written ${path.relative(ROOT_DIR, outProfile)} (entry: ${entryRel.replace(/\\/g, "/")})`);

  const cppContent = generateCppRegistry(allWorkers);
  ensureDirSync(path.dirname(outCpp));
  fs.writeFileSync(outCpp, cppContent, "utf-8");
  console.log(`[generate_workers] Written ${path.relative(ROOT_DIR, outCpp)}`);
}

if (require.main === module) {
  main();
}

module.exports = {
  parseArgs,
  resolveWorkerFiles,
  parseWorkerExportsFromFile,
  generateScriptcJson,
  generateCppRegistry,
};
