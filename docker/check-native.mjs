#!/usr/bin/env node
// Build-time guard of the Dockerfile's `bundle` stage: the production trees were installed on the
// BUILD platform for another CPU (`pnpm deploy --os --cpu --libc`), so nothing has loaded their
// native bindings yet. This reads every `*.node` file's ELF header instead and fails the build
// when one is for another machine or for musl, or when a tree has none at all (@node-rs/argon2's
// binding is an optional dependency: an install that skipped it still "succeeds").
//
//   node docker/check-native.mjs <x64|arm64> <dir>...
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// e_machine, https://refspecs.linuxfoundation.org/elf/gabi4+/ch4.eheader.html
const MACHINES = { x64: 62, arm64: 183 };
const ELF_MAGIC = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);

/** Every `*.node` file under `dir`; symlinks (pnpm's node_modules links) are not followed. */
export function nativeBindings(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...nativeBindings(path));
    else if (entry.isFile() && entry.name.endsWith(".node")) found.push(path);
  }
  return found;
}

/** Why `bytes` is not a glibc Linux binding for `cpu`, or null when it is one. */
export function wrongBinding(bytes, cpu) {
  if (bytes.length < 20 || !bytes.subarray(0, 4).equals(ELF_MAGIC)) return "not an ELF file";
  const machine = bytes.readUInt16LE(18);
  if (machine !== MACHINES[cpu]) {
    const name = Object.keys(MACHINES).find((key) => MACHINES[key] === machine);
    return `built for ${name ?? `ELF machine ${machine}`}, not ${cpu}`;
  }
  if (bytes.includes("libc.musl-")) return "linked against musl, the image is glibc";
  return null;
}

/** The problems of the production trees `dirs` for `cpu`: one line each, none when all is well. */
export function check(cpu, dirs) {
  const problems = [];
  for (const dir of dirs) {
    const bindings = nativeBindings(dir);
    if (bindings.length === 0) {
      problems.push(`${dir}: no native binding at all (expected @node-rs/argon2's for ${cpu})`);
    }
    for (const path of bindings) {
      const reason = wrongBinding(readFileSync(path), cpu);
      if (reason) problems.push(`${path}: ${reason}`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const [cpu, ...dirs] = process.argv.slice(2);
  if (!(cpu in MACHINES) || dirs.length === 0) {
    console.error("usage: check-native.mjs <x64|arm64> <dir>...");
    process.exit(2);
  }
  const problems = check(cpu, dirs);
  for (const problem of problems) console.error(`check-native: ${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log(`check-native: every native binding in ${dirs.join(", ")} is linux/${cpu} (glibc)`);
}
