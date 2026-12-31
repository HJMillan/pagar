import { execFileSync } from "node:child_process";
import path from "node:path";

const input = process.env.OPENAPI_INPUT || path.resolve(process.cwd(), "../openapi.json");
const output = path.resolve(process.cwd(), "src/services/api/schema.d.ts");
const cli = path.resolve(process.cwd(), "node_modules/openapi-typescript/bin/cli.js");

execFileSync(process.execPath, [cli, input, "-o", output], {
  stdio: "inherit",
});
