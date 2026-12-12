// docker/check-native.mjs, the Dockerfile's guard on a cross-installed production tree, against
// trees made here: fake `*.node` files with a real ELF header. `pnpm test:tools`.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, wrongBinding } from "../check-native.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "check-native.mjs");
const root = mkdtempSync(join(tmpdir(), "check-native-"));
after(() => rmSync(root, { recursive: true, force: true }));

/** A 64-byte ELF64 little-endian shared-object header for `machine`, then `tail`. */
function elf(machine, tail = "") {
  const header = Buffer.alloc(64);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]).copy(header);
  header.writeUInt16LE(3, 16); // e_type: ET_DYN
  header.writeUInt16LE(machine, 18);
  return Buffer.concat([header, Buffer.from(tail)]);
}
const X64 = 62;
const ARM64 = 183;

/** A production tree `name` holding one binding where pnpm puts it, linked from the top. */
function tree(name, bytes) {
  const dir = join(root, name);
  const pkg = join(
    dir,
    "node_modules/.pnpm/@node-rs+argon2-x@2.2.2/node_modules/@node-rs/argon2-x",
  );
  mkdirSync(pkg, { recursive: true });
  if (bytes) writeFileSync(join(pkg, "argon2.node"), bytes);
  mkdirSync(join(dir, "node_modules/@node-rs"), { recursive: true });
  symlinkSync(pkg, join(dir, "node_modules/@node-rs/argon2-x"));
  return dir;
}

test("a binding for the target passes, for either CPU", () => {
  assert.deepEqual(check("arm64", [tree("arm", elf(ARM64, "libc.so.6"))]), []);
  assert.deepEqual(check("x64", [tree("x64", elf(X64, "libc.so.6"))]), []);
});

test("the build machine's binding in an arm64 tree is named", () => {
  const dir = tree("wrong-cpu", elf(X64));
  const problems = check("arm64", [dir]);
  assert.equal(problems.length, 1); // once: the symlink to the package is not followed
  assert.match(problems[0], /argon2\.node: built for x64, not arm64$/);
});

test("a tree without any binding fails: the optional dependency was skipped", () => {
  const dir = tree("none", null);
  assert.deepEqual(check("arm64", [dir]), [
    `${dir}: no native binding at all (expected @node-rs/argon2's for arm64)`,
  ]);
});

test("a musl binding, an unknown machine and a non-ELF file are refused", () => {
  assert.match(wrongBinding(elf(ARM64, "\0libc.musl-aarch64.so.1\0"), "arm64"), /musl/);
  assert.equal(wrongBinding(elf(40), "arm64"), "built for ELF machine 40, not arm64");
  assert.equal(wrongBinding(Buffer.from("MZ not an elf, long enough"), "x64"), "not an ELF file");
  assert.equal(wrongBinding(Buffer.alloc(3), "x64"), "not an ELF file");
});

test("the command exits 1 with one line per problem, 0 when every tree is right, 2 on misuse", () => {
  const good = tree("cli-good", elf(ARM64));
  const bad = tree("cli-bad", elf(X64));
  const ok = execFileSync(process.execPath, [script, "arm64", good], { encoding: "utf8" });
  assert.match(ok, /every native binding in .*cli-good is linux\/arm64 \(glibc\)/);

  const failed = spawnSync(process.execPath, [script, "arm64", good, bad], { encoding: "utf8" });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /^check-native: .*cli-bad.*built for x64, not arm64\n$/);

  assert.equal(spawnSync(process.execPath, [script, "riscv64", good]).status, 2);
  assert.equal(spawnSync(process.execPath, [script, "arm64"]).status, 2);
});
