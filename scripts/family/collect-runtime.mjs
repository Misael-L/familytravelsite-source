// Local-only fixture build. Its module map is a private sidecar, never an asset.
import { build } from "vite";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
if (!process.argv[2]) throw Error("Provide a fresh local output directory");
if (process.argv[3] && process.argv[3] !== '--maplibre-only') throw Error('Unknown fixture build option');
const mapDistribution = process.argv[3] === '--maplibre-only' ? 'maplibre-only-v1' : 'dual-v1';
const out = resolve(process.argv[2]);
if (existsSync(out))
  throw Error("Refusing to replace an existing output directory");
mkdirSync(out, { mode: 0o700 });
process.chdir(resolve(root, "client"));
for (const key of Object.keys(process.env))
  if (key.startsWith("VITE_")) delete process.env[key];
const source = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim();
Object.assign(process.env, {
  VITE_DATA_PLANE: "supabase",
  VITE_SUPABASE_URL: ["https://family-core-fixture.", "supabase", ".co"].join(
    "",
  ),
  VITE_SUPABASE_ANON_KEY: [
    "sb_",
    "publishable_",
    "fixture_supported_core",
  ].join(""),
  VITE_FAMILY_CORE_WRITER_PROFILE: "isolated-task-planner-packing-v1",
  FAMILY_SOURCE_COMMIT: source,
  FAMILY_RELEASE_BUILD: "0",
  FAMILY_MAP_DISTRIBUTION: mapDistribution,
});
await build({
  root: resolve(root, "client"),
  configFile: resolve(root, "client/vite.config.js"),
  envDir: resolve(out, "no-environment-files"),
  build: { outDir: resolve(out, "dist"), emptyOutDir: false },
  plugins: [
    {
      name: "private-local-runtime-inventory",
      // Public configuration finalizes chunk bytes in generateBundle. Collect
      // after writing, when Rolldown has resolved their final content hashes.
      writeBundle: {
        order: "post",
        handler(_options, bundle) {
          const modules = Object.values(bundle)
            .filter((x) => x.type === "chunk")
            .map((x) => ({
              file: x.fileName,
              entry: x.isEntry,
              imports: x.imports,
              dynamicImports: x.dynamicImports,
              modules: Object.keys(x.modules),
            }));
          writeFileSync(
            resolve(out, "modules.json"),
            JSON.stringify(modules, null, 2),
          );
        },
      },
    },
  ],
});
writeFileSync(
  resolve(out, "context.json"),
  JSON.stringify(
    {
      source_commit: source,
      profile: "isolated-task-planner-packing-v1",
      representative_family_fixture: true,
      production_release_build: false,
      map_distribution: mapDistribution,
      metadata_shipped_as_browser_asset: false,
      external_runtime_services_invoked: false,
    },
    null,
    2,
  ) + "\n",
);
