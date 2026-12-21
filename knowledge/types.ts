import { Module, field, isDir, isFile } from "./_meta.ts";

export class SourcePart extends Module.with({
  directories: field<readonly string[]>([]),
  files: field<readonly string[]>([]),
}) {
  override check() {
    if (!this.directories.length && !this.files.length) return ["no owned code path"];
    return [
      ...this.directories.filter((path) => !isDir(path)).map((path) => `missing directory: ${path}`),
      ...this.files.filter((path) => !isFile(path)).map((path) => `missing file: ${path}`),
    ];
  }

  override owns(path: string) {
    return Math.max(
      0,
      ...this.directories.map((dir) => path === dir || path.startsWith(dir + "/") ? dir.length : 0),
      ...this.files.map((file) => path === file ? file.length : 0),
    );
  }

  override tag() {
    return [...this.directories, ...this.files].join(", ");
  }
}
