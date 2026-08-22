"use strict";

const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const WORKERS_TS = path.join(ROOT_DIR, "ts", "workers.ts");
const WORKERS_JSON = path.join(ROOT_DIR, "scriptc.workers.json");
const GENERATED_CPP = path.join(ROOT_DIR, "src", "worker_registry.generated.cpp");

const ABI_PREFIX = "threaded_workers_";
const INIT_SYMBOL = "threaded_workers_init";
const SINK_REGISTER_SYMBOL = "threaded_workers_set_panic_sink";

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
  // Split parameters while being careful with commas inside parens/braces if any
  const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    // e.g. "from: number" or "from: number = 0"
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

    // Clean up identifiers (e.g. remove leading rest '...' or optional '?')
    pName = pName.replace(/^[.]{3}/, "").replace(/\?$/, "").trim();

    if (!pName) continue;

    params.push({
      name: pName,
      type: mapTsTypeToScriptc(pType, functionName, pName),
    });
  }

  return params;
}

function parseWorkerExports(filePath) {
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
    });
  }

  return workers;
}

function generateScriptcJson(workers) {
  const profile = {
    profile_format: 1,
    name: "threaded-workers",
    entry: "ts/workers.ts",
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

  return `// Generated by scripts/generate_workers.js. DO NOT EDIT DIRECTLY.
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

function main() {
  console.log(`[generate_workers] Parsing ${path.relative(ROOT_DIR, WORKERS_TS)}...`);
  const workers = parseWorkerExports(WORKERS_TS);
  console.log(`[generate_workers] Discovered ${workers.length} exported worker(s):`);
  for (const w of workers) {
    const paramList = w.params.map((p) => `${p.name}: ${p.type}`).join(", ");
    console.log(`  - ${w.name}(${paramList}): ${w.returns} [arity: ${w.arity}]`);
  }

  const jsonContent = generateScriptcJson(workers);
  fs.writeFileSync(WORKERS_JSON, jsonContent, "utf-8");
  console.log(`[generate_workers] Written ${path.relative(ROOT_DIR, WORKERS_JSON)}`);

  const cppContent = generateCppRegistry(workers);
  fs.writeFileSync(GENERATED_CPP, cppContent, "utf-8");
  console.log(`[generate_workers] Written ${path.relative(ROOT_DIR, GENERATED_CPP)}`);
}

if (require.main === module) {
  main();
}

module.exports = {
  parseWorkerExports,
  generateScriptcJson,
  generateCppRegistry,
};
