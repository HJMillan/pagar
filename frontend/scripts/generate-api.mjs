import { execFileSync } from "node:child_process";
import path from "node:path";

const input = process.env.OPENAPI_INPUT || path.resolve(process.cwd(), "../openapi.json");
const output = path.resolve(process.cwd(), "src/services/api/schema.d.ts");
const bin = path.resolve(
  process.cwd(),
  "node_modules/.bin",
  process.platform === "win32" ? "openapi-typescript.cmd" : "openapi-typescript",
);

execFileSync(bin, [input, "-o", output], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
