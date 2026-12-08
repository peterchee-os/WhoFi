import { join } from "node:path";
import { importLocalState } from "../lib/retention/import-local-state";

async function main() {
  const confirm = process.argv.includes("--confirm");
  const packageFlag = process.argv.indexOf("--package");
  const directoryFlag = process.argv.indexOf("--whofi-dir");
  const packagePath = packageFlag >= 0 ? process.argv[packageFlag + 1] : undefined;
  const whofiDir = directoryFlag >= 0 ? process.argv[directoryFlag + 1] : join(process.cwd(), ".whofi");
  const summary = await importLocalState({
    confirm,
    packagePath,
    whofiDir
  });
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Import failed";
  console.error(message);
  process.exitCode = 1;
});
