import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ProcessSupervisor } from "../src/host/process-supervisor.js";
import { runBash } from "../src/tools/basic/bash.js";
import { redundantCdTarget } from "../src/tools/basic/redundant-cd.js";

test("redundantCdTarget only matches a leading cd into the cwd or below", async () => {
  await withTempDir(async (dir) => {
    const below = join(dir, "nested");
    await mkdir(below);

    assert.equal(redundantCdTarget(`cd ${dir} && ls`, dir), dir);
    assert.equal(redundantCdTarget(`  cd "${dir}"`, dir), dir);
    assert.equal(redundantCdTarget(`cd '${dir}/'`, dir), `${dir}/`);
    assert.equal(redundantCdTarget(`cd ${below} && ls`, dir), below);
    assert.equal(redundantCdTarget(`( cd ${dir}; ls )`, dir), dir);

    assert.equal(redundantCdTarget("ls && cd other", dir), null);
    assert.equal(redundantCdTarget("cd ../elsewhere", dir), null);
    assert.equal(redundantCdTarget("cd /", dir), null);
    assert.equal(redundantCdTarget("cdx /tmp", dir), null);
    assert.equal(redundantCdTarget("echo cd /tmp", dir), null);
  });
});

test("redundantCdTarget compares symlinked aliases by real path", async () => {
  await withTempDir(async (dir) => {
    const alias = `${dir}-alias`;
    await mkdir(join(dir, "deep"));
    await symlink(dir, alias);
    try {
      assert.equal(redundantCdTarget(`cd ${alias}/deep`, dir), `${alias}/deep`);
    } finally {
      await rm(alias, { force: true });
    }
  });
});

test("bash rejects a redundant cd without running the command", async () => {
  await withTempDir(async (dir) => {
    const processes = new ProcessSupervisor();
    const commandPath = { userBinDir: join(dir, "user-bin"), repoBinDir: join(dir, "repo-bin") };

    await assert.rejects(
      () => runBash(dir, { command: `cd ${dir} && printf ran` }, commandPath, processes),
      /nothing ran[\s\S]*relative paths/,
    );

    const allowed = await runBash(dir, { command: "cd . && printf ran" }, commandPath, processes);
    assert.equal(allowed.content[0].text, "ran");
  });
});

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "mcp-shell-redundant-cd-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
