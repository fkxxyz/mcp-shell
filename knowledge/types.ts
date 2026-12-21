import { Actor, Module, field, isDir, isFile } from "./_meta.ts";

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

export class HttpClientRole extends Actor.with({ adapter: field<string>() }) {
  override check() {
    if (!isFile(this.adapter)) return [`missing request adapter: ${this.adapter}`];
    const owners = this.uses.map(ref => typeof ref === "function" ? ref() : ref);
    return owners.some(owner => owner instanceof SourcePart && owner.owns(this.adapter) > 0)
      ? [] : ["no referenced source module owns the request adapter"];
  }
}
