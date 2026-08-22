"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync, execSync } = require("child_process");

const ABI_PREFIX = "threaded_jobs_";
const INIT_SYMBOL = "threaded_jobs_init";
const SINK_REGISTER_SYMBOL = "threaded_jobs_set_panic_sink";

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
    `Unsupported TypeScript type '${typeStr}' for ${context}. Currently only 'number' (f64) is supported for job exports.`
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

function parseJobExportsFromFile(filePath) {
  const rawCode = fs.readFileSync(filePath, "utf-8");
  const cleanCode = stripComments(rawCode);

  const jobs = [];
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

    jobs.push({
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

    jobs.push({
      name,
      symbol: `${ABI_PREFIX}${name}`,
      params,
      returns,
      arity: params.length,
      file: filePath,
    });
  }

  return jobs;
}

function resolveJobFiles(inputPath) {
  const resolved = path.resolve(process.cwd(), inputPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Job source path does not exist: ${resolved}`);
  }

  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    const jobTs = path.join(resolved, "jobs.ts");
    if (fs.existsSync(jobTs)) {
      return { mainEntry: jobTs, files: [jobTs] };
    }
    const workerTs = path.join(resolved, "workers.ts");
    if (fs.existsSync(workerTs)) {
      return { mainEntry: workerTs, files: [workerTs] };
    }
    const tsFiles = fs
      .readdirSync(resolved)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"))
      .map((f) => path.join(resolved, f));
    if (tsFiles.length === 0) {
      throw new Error(`No .ts job files found in directory: ${resolved}`);
    }
    return { mainEntry: tsFiles[0], files: tsFiles };
  }

  return { mainEntry: resolved, files: [resolved] };
}

function computeSourceHash(files) {
  const hash = crypto.createHash("sha256");
  for (const f of files) {
    hash.update(path.relative(process.cwd(), f));
    hash.update(fs.readFileSync(f));
  }
  return hash.digest("hex");
}

function generateScriptcJson(jobs, entryRelativePath) {
  const profile = {
    profile_format: 1,
    name: "threaded-jobs",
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
    exports: jobs.map((j) => ({
      export: j.name,
      symbol: j.symbol,
      params: j.params.map((p) => p.type),
      returns: j.returns,
    })),
  };

  return JSON.stringify(profile, null, 2) + "\n";
}

function findScriptcExecutable() {
  const rootDir = path.resolve(__dirname, "..");
  const candidates = [
    path.join(rootDir, "node_modules", ".bin", process.platform === "win32" ? "scriptc.cmd" : "scriptc"),
    path.join(process.cwd(), "node_modules", ".bin", process.platform === "win32" ? "scriptc.cmd" : "scriptc"),
    process.platform === "win32" ? "scriptc.cmd" : "scriptc",
  ];

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  return process.platform === "win32" ? "scriptc.cmd" : "scriptc";
}

function getSharedLibExtension() {
  if (process.platform === "win32") return ".dll";
  if (process.platform === "darwin") return ".dylib";
  return ".so";
}

function buildJobSharedLibrary(options = {}) {
  const {
    inputPath = path.join(process.cwd(), "jobs.ts"),
    outputDir = path.join(process.cwd(), ".threaded"),
    force = false,
    verbose = false,
  } = options;

  const resolvedOutputDir = path.resolve(process.cwd(), outputDir);
  const { mainEntry, files } = resolveJobFiles(inputPath);
  const currentHash = computeSourceHash(files);

  const libExt = getSharedLibExtension();
  const libraryPath = path.join(resolvedOutputDir, `jobs${libExt}`);
  const manifestPath = path.join(resolvedOutputDir, "jobs.manifest.json");
  const hashFilePath = path.join(resolvedOutputDir, ".cache_hash");
  const profilePath = path.join(resolvedOutputDir, "scriptc.jobs.json");
  const archivePath = path.join(resolvedOutputDir, "jobs.lib.a");

  // Check cache
  if (!force && fs.existsSync(hashFilePath) && fs.existsSync(libraryPath) && fs.existsSync(manifestPath)) {
    const cachedHash = fs.readFileSync(hashFilePath, "utf-8").trim();
    if (cachedHash === currentHash) {
      if (verbose) {
        console.log(`[threaded] Using cached job library: ${libraryPath}`);
      }
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
      return { libraryPath, manifest, cached: true };
    }
  }

  if (verbose) {
    console.log(`[threaded] Building job shared library from ${mainEntry}...`);
  }

  // Ensure output dir exists
  fs.mkdirSync(resolvedOutputDir, { recursive: true });

  // Parse exports
  const allJobs = [];
  const seen = new Set();
  for (const f of files) {
    const fileJobs = parseJobExportsFromFile(f);
    for (const j of fileJobs) {
      if (!seen.has(j.name)) {
        seen.add(j.name);
        allJobs.push(j);
      }
    }
  }

  if (allJobs.length === 0) {
    throw new Error(`No exported job functions found in ${files.join(", ")}`);
  }

  // Generate scriptc profile
  const entryRel = path.relative(resolvedOutputDir, mainEntry);
  const profileJson = generateScriptcJson(allJobs, entryRel);
  fs.writeFileSync(profilePath, profileJson, "utf-8");

  // Compile static archive with scriptc
  const scriptcExe = findScriptcExecutable();
  const rootDir = path.resolve(__dirname, "..");
  const scriptsBin = path.join(rootDir, "scripts", "bin");
  const envPathSep = process.platform === "win32" ? ";" : ":";
  const env = {
    ...process.env,
    PATH: `${scriptsBin}${envPathSep}${process.env.PATH || ""}`,
  };

  try {
    execFileSync(
      scriptcExe,
      ["build", "--lib", "--profile", profilePath, "-o", archivePath],
      { env, stdio: verbose ? "inherit" : "pipe", shell: process.platform === "win32" }
    );
  } catch (err) {
    throw new Error(`scriptc job compilation failed: ${err.message}`);
  }

  // Link static archive into shared library
  let linkCmd = "";
  if (process.platform === "win32") {
    linkCmd = `clang -shared -o "${libraryPath}" -Wl,--whole-archive "${archivePath}" -Wl,--no-whole-archive`;
  } else if (process.platform === "darwin") {
    linkCmd = `clang -dynamiclib -o "${libraryPath}" -Wl,-all_load "${archivePath}" -lm`;
  } else {
    linkCmd = `clang -shared -fPIC -o "${libraryPath}" -Wl,--whole-archive "${archivePath}" -Wl,--no-whole-archive -lm`;
  }

  try {
    execSync(linkCmd, { env, stdio: verbose ? "inherit" : "pipe" });
  } catch (err) {
    throw new Error(`Failed to link job shared library (${libraryPath}): ${err.message}`);
  }

  // Generate manifest
  const manifest = {
    library: `./jobs${libExt}`,
    init_symbol: INIT_SYMBOL,
    hash: currentHash,
    exports: allJobs.map((j) => ({
      name: j.name,
      symbol: j.symbol,
      arity: j.arity,
      params: j.params.map((p) => p.type),
      returns: j.returns,
    })),
  };

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf-8");
  fs.writeFileSync(hashFilePath, currentHash, "utf-8");

  if (verbose) {
    console.log(`[threaded] Successfully built ${libraryPath} (${allJobs.length} jobs registered)`);
  }

  return { libraryPath, manifest, cached: false };
}

module.exports = {
  resolveJobFiles,
  computeSourceHash,
  parseJobExportsFromFile,
  buildJobSharedLibrary,
  getSharedLibExtension,
};
