/**
 * Knowledge objects and the briefing runner (meta-code, version 1).
 *
 * Copied from the cclover-project-standards skill into a project's `knowledge/` folder and never edited there; a change
 * is made in the skill with a fixture and copied by `meta/update`. Node 22.6+ / 24+ built-ins only, erasable TypeScript
 * syntax only, zero `@types/node` or external package dependencies.
 */

export const VERSION = 1;
export type ProblemMessage = string;
export type Ref<T> = T | (() => T);
export type OneOrMany<T> = T | readonly T[];

interface MiniDirent {
  readonly name: string;
  isDirectory(): boolean;
  isFile(): boolean;
}
interface MiniStats {
  isDirectory(): boolean;
  isFile(): boolean;
}
interface MiniFs {
  existsSync(p: string): boolean;
  statSync(p: string): MiniStats;
  readdirSync(p: string, opts: { withFileTypes: true }): MiniDirent[];
  readFileSync(p: string, enc: "utf-8"): string;
  writeFileSync(p: string, data: string, enc: "utf-8"): void;
  mkdirSync(p: string, opts: { recursive: true }): void;
  realpathSync(p: string): string;
}
interface MiniPath {
  readonly sep: string;
  dirname(p: string): string;
  basename(p: string, ext?: string): string;
  extname(p: string): string;
  join(...paths: string[]): string;
  relative(from: string, to: string): string;
  resolve(...paths: string[]): string;
}
interface MiniUrl {
  fileURLToPath(u: string): string;
  pathToFileURL(p: string): { readonly href: string };
}
interface MiniSpawnResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}
interface MiniChildProcess {
  spawnSync(
    cmd: string,
    args: readonly string[],
    opts: { cwd: string; encoding: "utf-8" },
  ): MiniSpawnResult;
}
interface MiniOs {
  homedir(): string;
}
interface MiniUtil {
  TextEncoder: new () => { encode(s: string): { readonly length: number } };
}
interface MiniCallSite {
  getFileName(): string | undefined;
  isConstructor(): boolean;
}
interface MiniProcess {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdout: { write(s: string): boolean };
  readonly stderr: { write(s: string): boolean };
  exit(code?: number): never;
  getBuiltinModule(id: "node:fs"): MiniFs;
  getBuiltinModule(id: "node:path"): MiniPath;
  getBuiltinModule(id: "node:url"): MiniUrl;
  getBuiltinModule(id: "node:child_process"): MiniChildProcess;
  getBuiltinModule(id: "node:util"): MiniUtil;
  getBuiltinModule(id: "node:os"): MiniOs;
}

const proc = (globalThis as unknown as { process: MiniProcess }).process;
const fs = proc.getBuiltinModule("node:fs");
const pathMod = proc.getBuiltinModule("node:path");
const urlMod = proc.getBuiltinModule("node:url");
const cpMod = proc.getBuiltinModule("node:child_process");
const utilMod = proc.getBuiltinModule("node:util");
const osMod = proc.getBuiltinModule("node:os");
const utf8Encoder = new utilMod.TextEncoder();

const META_FILE = fs.realpathSync(urlMod.fileURLToPath(import.meta.url));
export const ROOT: string = pathMod.resolve(pathMod.dirname(META_FILE), "..");
const NAMELESS = "(whole system)";
export const LIMIT = 240;
/** The one sentence every project's AGENTS.md carries beside the briefing command. */
export const BRIEFING_RULE =
  "Never cut its output, or a subcommand's, with `head`, `tail`, `grep`, `sed`, `awk`, `cut`, `less` or any partial read: " +
  "a cut leaves no mark, and work from an incomplete map is where a project's loss of control starts.";
const BREAK_RE = /[.!?]["')\]`*]*\s+[A-Z"'(`*]/;

let bornCounter = 0;

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function utf8Bytes(s: string): number {
  return utf8Encoder.encode(s).length;
}

function toPosix(p: string): string {
  return p.split(pathMod.sep).join("/").replace(/^\.\//, "");
}

function normRel(p: string): string {
  const parts: string[] = [];
  for (const seg of p.replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

function pyRepr(s: string): string {
  if (s.includes("'") && !s.includes('"')) {
    return `"${s.replace(/\\/g, "\\\\")}"`;
  }
  return `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Checks whether `relPath` under `ROOT` exists. */
export function pathExists(relPath: string): boolean {
  return fs.existsSync(pathMod.join(ROOT, relPath));
}

/** Checks whether `relPath` under `ROOT` is an existing directory. */
export function isDir(relPath: string): boolean {
  const target = pathMod.join(ROOT, relPath);
  try {
    return fs.existsSync(target) && fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/** Checks whether `relPath` under `ROOT` is an existing regular file. */
export function isFile(relPath: string): boolean {
  const target = pathMod.join(ROOT, relPath);
  try {
    return fs.existsSync(target) && fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

/** Reads `relPath` under `ROOT` as UTF-8 text. */
export function readText(relPath: string): string {
  return fs.readFileSync(pathMod.join(ROOT, relPath), "utf-8");
}

// --- Relations ---------------------------------------------------------------------------------------------------

export interface RelationItem {
  readonly name: string;
  readonly value: string;
}

export const Relation = Object.freeze({
  COMPOSITION: Object.freeze({ name: "COMPOSITION", value: "composition" }),
  USE: Object.freeze({ name: "USE", value: "use" }),
  SATISFY: Object.freeze({ name: "SATISFY", value: "satisfy" }),
  VERIFY: Object.freeze({ name: "VERIFY", value: "verify" }),
  APPLIES_TO: Object.freeze({ name: "APPLIES_TO", value: "applies to" }),
  RESTS_ON: Object.freeze({ name: "RESTS_ON", value: "rests on" }),
  TRACE: Object.freeze({ name: "TRACE", value: "trace" }),
} as const);
export type Relation = (typeof Relation)[keyof typeof Relation];

export const { COMPOSITION, USE, SATISFY, VERIFY, APPLIES_TO, RESTS_ON, TRACE } = Relation;

// --- Field schema helpers (100% erasable syntax) -----------------------------------------------------------------

export interface FieldSpec<T, Optional extends boolean> {
  readonly __field: true;
  readonly optional: Optional;
  readonly defaultValue: T | (() => T) | undefined;
  readonly isFactory: boolean;
}

export function field<T>(): FieldSpec<T, false>;
export function field<T>(defaultValue: T): FieldSpec<T, true>;
export function field<T>(...args: [] | [T]): FieldSpec<T, boolean> {
  return {
    __field: true,
    optional: args.length > 0,
    defaultValue: args[0],
    isFactory: false,
  };
}

function fieldFactory<T>(factory: () => T): FieldSpec<T, true> {
  return {
    __field: true,
    optional: true,
    defaultValue: factory,
    isFactory: true,
  };
}

export type SchemaRecord = Record<string, FieldSpec<any, boolean>>;

type RequiredKeys<S extends SchemaRecord> = {
  [K in keyof S]: S[K] extends FieldSpec<any, false> ? K : never;
}[keyof S];

type OptionalKeys<S extends SchemaRecord> = {
  [K in keyof S]: S[K] extends FieldSpec<any, true> ? K : never;
}[keyof S];

type FieldType<F> = F extends FieldSpec<infer T, any> ? T : never;
type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type InferInit<S extends SchemaRecord> = Simplify<
  { [K in RequiredKeys<S>]: FieldType<S[K]> } &
    { [K in OptionalKeys<S>]?: FieldType<S[K]> }
>;

export type InferProps<S extends SchemaRecord> = Simplify<{
  readonly [K in keyof S]: FieldType<S[K]>;
}>;

function collectSchema(cls: Function): SchemaRecord {
  const chain: Function[] = [];
  let cur: unknown = cls;
  while (cur && cur !== Function.prototype) {
    if (Object.prototype.hasOwnProperty.call(cur, "ownSchema")) {
      chain.unshift(cur as Function);
    }
    cur = Object.getPrototypeOf(cur);
  }
  const merged: SchemaRecord = {};
  for (const c of chain) {
    Object.assign(merged, (c as unknown as { ownSchema: SchemaRecord }).ownSchema);
  }
  return merged;
}

function collectRelations(cls: Function): Record<string, Relation> {
  const chain: Function[] = [];
  let cur: unknown = cls;
  while (cur && cur !== Function.prototype) {
    if (Object.prototype.hasOwnProperty.call(cur, "relations")) {
      chain.unshift(cur as Function);
    }
    cur = Object.getPrototypeOf(cur);
  }
  const merged: Record<string, Relation> = {};
  for (const c of chain) {
    const rels = (c as unknown as { relations?: Record<string, Relation> }).relations;
    if (rels) Object.assign(merged, rels);
  }
  return merged;
}

// --- Abstract registry & creation tracking -----------------------------------------------------------------------

const ABSTRACT_SENTINEL = Symbol("abstract");
const ABSTRACT_REGISTRY = new WeakMap<Function, readonly string[]>();
const KNOWN_CLASSES = new Set<typeof KnowledgeObject>();
let createdObjects: KnowledgeObject[] = [];

function markAbstract(cls: Function, methods: readonly string[]): void {
  ABSTRACT_REGISTRY.set(cls, methods);
}

function getAbstractMethods(cls: Function): string[] {
  const needed = new Set<string>();
  const chain: Function[] = [];
  let cur: unknown = cls;
  while (cur && cur !== Function.prototype) {
    chain.unshift(cur as Function);
    cur = Object.getPrototypeOf(cur);
  }
  for (const c of chain) {
    for (const m of ABSTRACT_REGISTRY.get(c) ?? []) {
      needed.add(m);
    }
    for (const m of [...needed]) {
      const proto = (c as { prototype?: Record<string, unknown> }).prototype;
      if (proto && Object.prototype.hasOwnProperty.call(proto, m) && proto[m] !== ABSTRACT_SENTINEL) {
        needed.delete(m);
      }
    }
  }
  return [...needed];
}

function safeRealpath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return pathMod.resolve(p);
  }
}

function captureCallerFile(): string {
  const errCtor = Error as unknown as {
    prepareStackTrace?: (err: Error, stack: MiniCallSite[]) => unknown;
  };
  const prev = errCtor.prepareStackTrace;
  let frames: MiniCallSite[] = [];
  try {
    errCtor.prepareStackTrace = (_err: Error, stack: MiniCallSite[]) => stack;
    const err = new Error();
    frames = err.stack as unknown as MiniCallSite[];
  } finally {
    errCtor.prepareStackTrace = prev;
  }
  let lastCtorIdx = -1;
  for (let i = 0; i < frames.length; i++) {
    const fn = frames[i]?.getFileName();
    if (!fn) continue;
    const raw = fn.startsWith("file://") ? urlMod.fileURLToPath(fn) : fn;
    const resolved = safeRealpath(raw);
    if (resolved === META_FILE || frames[i]!.isConstructor()) {
      lastCtorIdx = i;
    } else if (lastCtorIdx !== -1) {
      return resolved;
    }
  }
  return "";
}

// --- Objects -----------------------------------------------------------------------------------------------------

export interface BaseInit {
  summary: string;
  text?: string | readonly string[];
}

export abstract class KnowledgeObject {
  static question = "";
  static chapter: readonly number[] = [];
  static full = false;
  static collect = false;
  static acyclic = false;
  static reasoned = "";
  static anywhere = false;
  static cascades = true;
  static class_reason = "";
  static relations: Record<string, Relation> = {};
  static ownSchema: SchemaRecord = {
    summary: field<string>(),
    text: field<string | readonly string[]>([]),
  };

  readonly summary!: string;
  readonly text!: string | readonly string[];
  readonly _homeFile: string;
  readonly _order: number;

  constructor(init: BaseInit) {
    const cls = new.target;
    registerClassChain(cls);
    const missingAbstract = getAbstractMethods(cls);
    if (missingAbstract.length > 0) {
      throw new TypeError(
        `Can't instantiate abstract class ${cls.name} without an implementation for abstract method '${missingAbstract[0]}'`,
      );
    }
    if (!init || typeof init !== "object") {
      throw new TypeError(`${cls.name} expects an initialization object`);
    }
    const schema = collectSchema(cls);
    const rawInit = init as unknown as Record<string, unknown>;
    const selfRec = this as unknown as Record<string, unknown>;
    for (const [key, spec] of Object.entries(schema)) {
      const val = rawInit[key];
      if (val === undefined) {
        if (!spec.optional) {
          throw new TypeError(`${cls.name} missing 1 required property: '${key}'`);
        }
        selfRec[key] = spec.isFactory ? (spec.defaultValue as () => unknown)() : spec.defaultValue;
      } else {
        selfRec[key] = val;
      }
    }
    this._homeFile = captureCallerFile();
    this._order = bornCounter++;
    createdObjects.push(this);
  }

  check(): readonly ProblemMessage[] | Promise<readonly ProblemMessage[]> {
    return [];
  }

  warn(): readonly ProblemMessage[] | Promise<readonly ProblemMessage[]> {
    return [];
  }

  tag(): string {
    return "";
  }

  binding(): readonly string[] {
    return [];
  }

  prose(): string[] {
    return typeof this.text === "string" ? [this.text] : [...this.text];
  }

  static with<
    TBase extends abstract new (init: any) => KnowledgeObject,
    S extends SchemaRecord,
  >(
    this: TBase,
    ownSchema: S,
    options?: {
      relations?: Partial<Record<keyof S & string, Relation>>;
      class_reason?: string;
    },
  ): (abstract new (
    init: Simplify<ConstructorParameters<TBase>[0] & InferInit<S>>,
  ) => InstanceType<TBase> & InferProps<S>) &
    Omit<TBase, "prototype"> {
    const Base = this as unknown as typeof KnowledgeObject;
    abstract class Extended extends (Base as any) {
      static _synthetic = true;
      static ownSchema = ownSchema;
      static relations = options?.relations ? { ...options.relations } : {};
    }
    if (options?.class_reason !== undefined) {
      (Extended as unknown as { class_reason: string }).class_reason = options.class_reason;
    }
    return Extended as any;
  }
}

function registerClassChain(cls: Function): void {
  let cur: unknown = cls;
  while (typeof cur === "function" && (cur === KnowledgeObject || cur.prototype instanceof KnowledgeObject)) {
    if (cur !== KnowledgeObject && !Object.prototype.hasOwnProperty.call(cur, "_synthetic")) {
      KNOWN_CLASSES.add(cur as unknown as typeof KnowledgeObject);
    }
    cur = Object.getPrototypeOf(cur);
  }
}

// --- Elements ----------------------------------------------------------------------------------------------------

abstract class ElementValue {
  static readonly doc: string = "";
  static readonly ownSchema: SchemaRecord = {};
  static readonly relations: Record<string, Relation> = {};
}

export interface PointOptions {
  why?: string | Ref<KnowledgeObject>;
  more?: readonly string[];
  see?: OneOrMany<Ref<KnowledgeObject>> | null;
}

export class Point extends ElementValue {
  static override readonly doc = "A claim a reader acts on, with the reason that lets them check it.";
  static override readonly relations: Record<string, Relation> = { why: RESTS_ON, see: TRACE };
  static override readonly ownSchema: SchemaRecord = {
    claim: field<string>(),
    why: field<string | Ref<KnowledgeObject>>(""),
    more: field<readonly string[]>([]),
    see: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
  };

  readonly claim: string;
  readonly why: string | Ref<KnowledgeObject>;
  readonly more: readonly string[];
  readonly see: OneOrMany<Ref<KnowledgeObject>> | null;

  constructor(claimOrInit: string | ({ claim: string } & PointOptions), opts?: PointOptions) {
    super();
    if (typeof claimOrInit === "string") {
      this.claim = claimOrInit;
      this.why = opts?.why ?? "";
      this.more = opts?.more ?? [];
      this.see = opts?.see ?? null;
    } else {
      this.claim = claimOrInit.claim;
      this.why = claimOrInit.why ?? "";
      this.more = claimOrInit.more ?? [];
      this.see = claimOrInit.see ?? null;
    }
  }
}

export interface StepOptions {
  how?: string | Ref<KnowledgeObject>;
  more?: readonly string[];
  see?: OneOrMany<Ref<KnowledgeObject>> | null;
}

export class Step extends ElementValue {
  static override readonly doc = "One action in an order that matters, with how to do it.";
  static override readonly relations: Record<string, Relation> = { how: RESTS_ON, see: TRACE };
  static override readonly ownSchema: SchemaRecord = {
    do: field<string>(),
    how: field<string | Ref<KnowledgeObject>>(""),
    more: field<readonly string[]>([]),
    see: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
  };

  readonly do: string;
  readonly how: string | Ref<KnowledgeObject>;
  readonly more: readonly string[];
  readonly see: OneOrMany<Ref<KnowledgeObject>> | null;

  constructor(
    doOrInit: string | ({ do: string } & StepOptions),
    howOrOpts?: string | Ref<KnowledgeObject> | StepOptions,
    opts?: StepOptions,
  ) {
    super();
    if (typeof doOrInit === "string") {
      this.do = doOrInit;
      if (
        typeof howOrOpts === "string" ||
        typeof howOrOpts === "function" ||
        howOrOpts instanceof KnowledgeObject
      ) {
        this.how = howOrOpts;
        this.more = opts?.more ?? [];
        this.see = opts?.see ?? null;
      } else {
        this.how = howOrOpts?.how ?? "";
        this.more = howOrOpts?.more ?? [];
        this.see = howOrOpts?.see ?? null;
      }
    } else {
      this.do = doOrInit.do;
      this.how = doOrInit.how ?? "";
      this.more = doOrInit.more ?? [];
      this.see = doOrInit.see ?? null;
    }
  }
}

export class Case extends ElementValue {
  static override readonly doc = "What to do in one situation: a row of a when-then table.";
  static override readonly relations: Record<string, Relation> = { see: TRACE };
  static override readonly ownSchema: SchemaRecord = {
    when: field<string>(),
    do: field<string>(),
    see: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
  };

  readonly when: string;
  readonly do: string;
  readonly see: OneOrMany<Ref<KnowledgeObject>> | null;

  constructor(
    whenOrInit: string | { when: string; do: string; see?: OneOrMany<Ref<KnowledgeObject>> | null },
    doText?: string,
    opts?: { see?: OneOrMany<Ref<KnowledgeObject>> | null },
  ) {
    super();
    if (typeof whenOrInit === "string") {
      if (doText === undefined) throw new TypeError("Case missing required argument: 'do'");
      this.when = whenOrInit;
      this.do = doText;
      this.see = opts?.see ?? null;
    } else {
      this.when = whenOrInit.when;
      this.do = whenOrInit.do;
      this.see = whenOrInit.see ?? null;
    }
  }
}

export interface QuestionOptions {
  more?: readonly string[];
  see?: OneOrMany<Ref<KnowledgeObject>> | null;
}

export class Question extends ElementValue {
  static override readonly doc = "A question the reader answers about their own work.";
  static override readonly relations: Record<string, Relation> = { see: TRACE };
  static override readonly ownSchema: SchemaRecord = {
    ask: field<string>(),
    more: field<readonly string[]>([]),
    see: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
  };

  readonly ask: string;
  readonly more: readonly string[];
  readonly see: OneOrMany<Ref<KnowledgeObject>> | null;

  constructor(askOrInit: string | ({ ask: string } & QuestionOptions), opts?: QuestionOptions) {
    super();
    if (typeof askOrInit === "string") {
      this.ask = askOrInit;
      this.more = opts?.more ?? [];
      this.see = opts?.see ?? null;
    } else {
      this.ask = askOrInit.ask;
      this.more = askOrInit.more ?? [];
      this.see = askOrInit.see ?? null;
    }
  }
}

export class Rejected extends ElementValue {
  static override readonly doc = "An option weighed and not taken, with why: a row of a rejected-options table.";
  static override readonly relations: Record<string, Relation> = { see: TRACE };
  static override readonly ownSchema: SchemaRecord = {
    option: field<string>(),
    why: field<string>(),
    see: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
  };

  readonly option: string;
  readonly why: string;
  readonly see: OneOrMany<Ref<KnowledgeObject>> | null;

  constructor(
    optionOrInit: string | { option: string; why: string; see?: OneOrMany<Ref<KnowledgeObject>> | null },
    whyOrOpts?: string | { why: string; see?: OneOrMany<Ref<KnowledgeObject>> | null },
    opts?: { see?: OneOrMany<Ref<KnowledgeObject>> | null },
  ) {
    super();
    if (typeof optionOrInit === "string") {
      if (typeof whyOrOpts === "string") {
        this.option = optionOrInit;
        this.why = whyOrOpts;
        this.see = opts?.see ?? null;
      } else if (whyOrOpts && typeof whyOrOpts === "object") {
        this.option = optionOrInit;
        this.why = whyOrOpts.why;
        this.see = whyOrOpts.see ?? null;
      } else {
        throw new TypeError("Rejected missing required argument: 'why'");
      }
    } else {
      this.option = optionOrInit.option;
      this.why = optionOrInit.why;
      this.see = optionOrInit.see ?? null;
    }
  }
}

export interface MeasureOptions {
  unit?: string;
  method?: string;
  see?: OneOrMany<Ref<KnowledgeObject>> | null;
}

export class Measure extends ElementValue {
  static override readonly doc =
    "One measured value, with its unit and how it was measured: a row of a measurements table.";
  static override readonly relations: Record<string, Relation> = { see: TRACE };
  static override readonly ownSchema: SchemaRecord = {
    what: field<string>(),
    value: field<unknown>(),
    unit: field<string>(""),
    method: field<string>(""),
    see: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
  };

  readonly what: string;
  readonly value: unknown;
  readonly unit: string;
  readonly method: string;
  readonly see: OneOrMany<Ref<KnowledgeObject>> | null;

  constructor(
    whatOrInit: string | ({ what: string; value: unknown } & MeasureOptions),
    value?: unknown,
    opts?: MeasureOptions,
  ) {
    super();
    if (typeof whatOrInit === "string") {
      this.what = whatOrInit;
      this.value = value;
      this.unit = opts?.unit ?? "";
      this.method = opts?.method ?? "";
      this.see = opts?.see ?? null;
    } else {
      this.what = whatOrInit.what;
      this.value = whatOrInit.value;
      this.unit = whatOrInit.unit ?? "";
      this.method = whatOrInit.method ?? "";
      this.see = whatOrInit.see ?? null;
    }
  }
}

export interface PrincipleOptions {
  because?: readonly (string | Ref<KnowledgeObject>)[];
  so?: readonly string[];
  see?: OneOrMany<Ref<KnowledgeObject>> | null;
}

export class Principle extends ElementValue {
  static override readonly doc =
    "A claim argued, not listed: `because` is the chain of premises that makes it hold, each following from the ones before, and `so` is what follows from it for the reader's action.";
  static override readonly relations: Record<string, Relation> = { because: RESTS_ON, see: TRACE };
  static override readonly ownSchema: SchemaRecord = {
    claim: field<string>(),
    because: field<readonly (string | Ref<KnowledgeObject>)[]>([]),
    so: field<readonly string[]>([]),
    see: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
  };

  readonly claim: string;
  readonly because: readonly (string | Ref<KnowledgeObject>)[];
  readonly so: readonly string[];
  readonly see: OneOrMany<Ref<KnowledgeObject>> | null;

  constructor(claimOrInit: string | ({ claim: string } & PrincipleOptions), opts?: PrincipleOptions) {
    super();
    if (typeof claimOrInit === "string") {
      this.claim = claimOrInit;
      this.because = opts?.because ?? [];
      this.so = opts?.so ?? [];
      this.see = opts?.see ?? null;
    } else {
      this.claim = claimOrInit.claim;
      this.because = claimOrInit.because ?? [];
      this.so = claimOrInit.so ?? [];
      this.see = claimOrInit.see ?? null;
    }
  }
}

export class Command extends ElementValue {
  static override readonly doc = "A shell command, written as it is run: a run of them is one code block.";
  static override readonly ownSchema: SchemaRecord = {
    line: field<string>(),
  };

  readonly line: string;

  constructor(lineOrInit: string | { line: string }) {
    super();
    this.line = typeof lineOrInit === "string" ? lineOrInit : lineOrInit.line;
  }
}

export class Code extends ElementValue {
  static override readonly doc =
    "A block of code in its own language, written as the reader would write it: each element is one fenced block.";
  static override readonly ownSchema: SchemaRecord = {
    language: field<string>(),
    lines: field<readonly string[]>(),
  };

  readonly language: string;
  readonly lines: readonly string[];

  constructor(languageOrInit: string | { language: string; lines: readonly string[] }, lines?: readonly string[]) {
    super();
    if (typeof languageOrInit === "string") {
      if (!lines) throw new TypeError("Code missing required argument: 'lines'");
      this.language = languageOrInit;
      this.lines = lines;
    } else {
      this.language = languageOrInit.language;
      this.lines = languageOrInit.lines;
    }
  }
}

export class Unknown extends ElementValue {
  static override readonly doc =
    "A reason not yet known: satisfies `because` while warning in every briefing until replaced or removed.";
  static override readonly ownSchema: SchemaRecord = {
    note: field<string>(""),
  };

  readonly note: string;

  constructor(noteOrInit: string | { note?: string } = "") {
    super();
    this.note = typeof noteOrInit === "string" ? noteOrInit : (noteOrInit.note ?? "");
  }
}

interface ElementMeta extends Function {
  readonly doc: string;
  readonly ownSchema: SchemaRecord;
  readonly relations: Record<string, Relation>;
}

const ELEMENTS: readonly ElementMeta[] = [
  Point,
  Step,
  Case,
  Question,
  Rejected,
  Measure,
  Principle,
  Command,
  Code,
  Unknown,
];

function* walkSentences(value: unknown, fieldPath: string): Generator<[string, string]> {
  if (typeof value === "string") {
    yield [fieldPath, value];
  } else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      yield* walkSentences(value[i], `${fieldPath}[${i}]`);
    }
  } else if (value instanceof ElementValue) {
    const schema = (value.constructor as typeof ElementValue).ownSchema;
    for (const key of Object.keys(schema)) {
      yield* walkSentences((value as unknown as Record<string, unknown>)[key], `${fieldPath}.${key}`);
    }
  }
}

function sentenceProblems(obj: KnowledgeObject): ProblemMessage[] {
  const found: ProblemMessage[] = [];
  const cls = obj.constructor as typeof KnowledgeObject;
  const schema = collectSchema(cls);
  const values: Array<[string, unknown]> = Object.keys(schema).map((name) => [
    name,
    (obj as unknown as Record<string, unknown>)[name],
  ]);
  values.push(["class_reason", cls.class_reason]);
  for (const [name, val] of values) {
    for (const [fieldPath, text] of walkSentences(val, name)) {
      const codePoints = [...text].length;
      if (text.includes("\n")) {
        found.push(`${fieldPath}: holds a line break; make it a tuple of sentences`);
      } else if (codePoints > LIMIT) {
        found.push(`${fieldPath}: ${codePoints} characters, over ${LIMIT}; say less, or make it a tuple of sentences`);
      } else if (BREAK_RE.test(text)) {
        found.push(`${fieldPath}: holds more than one sentence; make it a tuple of sentences`);
      }
    }
  }
  return found;
}

// --- Built-in classes --------------------------------------------------------------------------------------------

export abstract class CodeObject extends KnowledgeObject {
  abstract override check(): readonly ProblemMessage[] | Promise<readonly ProblemMessage[]>;
}
markAbstract(CodeObject, ["check"]);
KNOWN_CLASSES.add(CodeObject);

export class Premise extends KnowledgeObject.with({
  provisional: field<boolean>(false),
}) {
  override warn(): ProblemMessage[] {
    return this.provisional ? ["provisional: inferred by an agent, not yet confirmed by the user"] : [];
  }
}
KNOWN_CLASSES.add(Premise);

export class Need extends Premise {
  static override chapter = [1];
}
KNOWN_CLASSES.add(Need);

export class Problem extends Need {
  static override question = "What goes wrong without the product?";
}
KNOWN_CLASSES.add(Problem);

export class Goal extends Need.with(
  {
    solves: field<readonly Ref<KnowledgeObject>[]>([]),
    metrics: field<readonly string[]>([]),
  },
  { relations: { solves: RESTS_ON } },
) {
  static override question = "What must the product achieve, and for whom?";
  static override full = true;

  override prose(): string[] {
    return [...super.prose(), ...this.metrics.map((m) => `Achieved when: ${m}`)];
  }
}
KNOWN_CLASSES.add(Goal);

export class User extends Need {
  static override question = "Who uses the product from outside it, never someone who builds or maintains it?";
  static override collect = true;
}
KNOWN_CLASSES.add(User);

export class Agent extends Need.with(
  {
    acts_for: field<OneOrMany<Ref<KnowledgeObject>>>(),
    excludes: field<readonly string[]>([]),
  },
  { relations: { acts_for: APPLIES_TO } },
) {
  static override question =
    "Which agent role operates the product on a user's behalf, never one that builds or maintains it?";
  static override collect = true;

  override check(): ProblemMessage[] {
    const acts = many(this.acts_for)
      .map(resolveVal)
      .filter((u) => u !== null && u !== undefined);
    return acts.length ? [] : ["acts_for is empty: an agent acts for at least one user"];
  }

  override binding(): string[] {
    return this.excludes.map((e) => `excludes: ${e}`);
  }
}
KNOWN_CLASSES.add(Agent);

export class Situation extends Need {
  static override question = "In which situation does a user come to the product?";
  static override collect = true;
}
KNOWN_CLASSES.add(Situation);

export class Circumstance extends Need.with(
  {
    user: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
    agent: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
  },
  { relations: { user: APPLIES_TO, agent: APPLIES_TO } },
) {
  static override question = "What holds of a user's or agent's situation that the product must work within?";

  override check(): ProblemMessage[] {
    const users = many(this.user)
      .map(resolveVal)
      .filter((u): u is KnowledgeObject => u instanceof KnowledgeObject);
    const agents = many(this.agent)
      .map(resolveVal)
      .filter((a): a is KnowledgeObject => a instanceof KnowledgeObject);
    const found: ProblemMessage[] = [];
    if (!users.length && !agents.length) {
      found.push("user and agent are both empty: name who this circumstance applies to");
    }
    for (const u of users) {
      if (u instanceof Situation || u instanceof Agent) {
        found.push(`user holds ${u.constructor.name}, not User`);
      }
    }
    for (const a of agents) {
      if (a instanceof Situation || a instanceof User) {
        found.push(`agent holds ${a.constructor.name}, not Agent`);
      }
    }
    return found;
  }
}
KNOWN_CLASSES.add(Circumstance);

export const QualityKind = Object.freeze({
  PERF: Object.freeze({ name: "PERF", value: "performance" }),
  SEC: Object.freeze({ name: "SEC", value: "security" }),
  REL: Object.freeze({ name: "REL", value: "reliability" }),
  SCALE: Object.freeze({ name: "SCALE", value: "scalability" }),
  UX: Object.freeze({ name: "UX", value: "usability" }),
  MAINT: Object.freeze({ name: "MAINT", value: "maintainability" }),
  PORT: Object.freeze({ name: "PORT", value: "portability" }),
  OPS: Object.freeze({ name: "OPS", value: "operability" }),
} as const);
export type QualityKind = (typeof QualityKind)[keyof typeof QualityKind];

export class Quality extends Need.with(
  {
    kind: field<QualityKind | null>(null),
    target: field<string>(""),
    tests: field<readonly string[]>([]),
    refines: field<Ref<KnowledgeObject> | null>(null),
  },
  { relations: { refines: RESTS_ON } },
) {
  static override question = "Which quality is required, and by what measurable target?";
  static override chapter = [1, 10];
  static override acyclic = true;

  override tag(): string {
    return this.kind ? this.kind.name : "";
  }

  override warn(): ProblemMessage[] {
    return [...super.warn(), ...(this.target ? [] : ["has no measurable target"])];
  }
}
KNOWN_CLASSES.add(Quality);

export class Feature extends Need.with(
  {
    parent: field<Ref<Feature> | null>(null),
    serves: field<readonly Ref<KnowledgeObject>[]>([]),
    qualities: field<readonly Ref<KnowledgeObject>[]>([]),
    excludes: field<readonly string[]>([]),
  },
  { relations: { parent: COMPOSITION, serves: RESTS_ON, qualities: RESTS_ON } },
) {
  static override question = "Which capability does the product offer, and where does it stop?";
  static override acyclic = true;

  override binding(): string[] {
    return this.excludes.map((e) => `excludes: ${e}`);
  }
}
KNOWN_CLASSES.add(Feature);

export class Story extends Need.with(
  {
    of: field<Ref<Feature>>(),
    want: field<string>(),
    so_that: field<string>(),
    user: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
    agent: field<OneOrMany<Ref<KnowledgeObject>> | null>(null),
    situation: field<Ref<KnowledgeObject> | null>(null),
  },
  {
    relations: {
      of: COMPOSITION,
      user: APPLIES_TO,
      agent: APPLIES_TO,
      situation: APPLIES_TO,
    },
  },
) {
  static override question = "Which user or agent, in which situation, wants to do what, and why?";

  override check(): ProblemMessage[] {
    const users = many(this.user)
      .map(resolveVal)
      .filter((u): u is KnowledgeObject => u instanceof KnowledgeObject);
    const agents = many(this.agent)
      .map(resolveVal)
      .filter((a): a is KnowledgeObject => a instanceof KnowledgeObject);
    const found: ProblemMessage[] = [];
    if (!users.length && !agents.length) {
      found.push("user and agent are both empty: name who operates this story");
    }
    for (const u of users) {
      if (u instanceof Situation || u instanceof Agent) {
        found.push(`user holds ${u.constructor.name}, not User`);
      }
    }
    for (const a of agents) {
      if (a instanceof Situation || a instanceof User) {
        found.push(`agent holds ${a.constructor.name}, not Agent`);
      }
    }
    if (users.length && agents.length) {
      const userSet = new Set(users.filter((u): u is User => u instanceof User));
      if (userSet.size > 0) {
        for (const a of agents) {
          if (a instanceof Agent) {
            const acts = many(a.acts_for).map(resolveVal);
            if (!acts.some((u) => u instanceof User && userSet.has(u))) {
              found.push(`agent ${pyRepr(a.summary)} acts for none of the story's users`);
            }
          }
        }
      }
    }
    return found;
  }

  override binding(): string[] {
    return [`wants: ${this.want}`, `so that: ${this.so_that}`];
  }
}
KNOWN_CLASSES.add(Story);

function checkTests(tests: readonly string[], requireName = false): ProblemMessage[] {
  const found: ProblemMessage[] = [];
  for (const test of tests) {
    const idx = test.indexOf("::");
    if (idx !== -1) {
      const rel = test.slice(0, idx);
      const name = test.slice(idx + 2);
      if (!name) {
        found.push(`test ${test} is not written path::name`);
      } else if (!isFile(rel)) {
        found.push(`test ${test}: no file ${rel}`);
      } else if (!readText(rel).includes(name)) {
        found.push(`test ${test}: ${rel} does not contain ${name}`);
      }
    } else if (requireName) {
      found.push(`test ${test} is not written path::name`);
    } else if (!isFile(test)) {
      found.push(`test ${test}: no file ${test}`);
    }
  }
  return found;
}

export class Criterion extends Need.with(
  {
    of: field<Ref<Story> | null>(null),
    tests: field<readonly string[]>([]),
    manual: field<string>(""),
  },
  { relations: { of: COMPOSITION } },
) {
  static override question = "How does one observe that a story is met?";

  override check(): ProblemMessage[] {
    return checkTests(this.tests, true);
  }

  override tag(): string {
    const n = this.tests.length;
    return n ? `${n} test${n !== 1 ? "s" : ""}` : this.manual ? "manual" : "gap";
  }

  override warn(): ProblemMessage[] {
    const out = super.warn();
    if (resolveVal(this.of) === null && this.provisional) {
      out.push("belongs to no story yet");
    }
    if (!this.tests.length && !this.manual) {
      out.push("a gap: no test or manual check verifies it");
    }
    return out;
  }
}
KNOWN_CLASSES.add(Criterion);

export class Fact extends Premise.with(
  {
    evidence: field<readonly Ref<KnowledgeObject>[]>([]),
  },
  { relations: { evidence: VERIFY } },
) {
  static override question = "What holds of the world that the method rests on?";
  static override collect = true;
}
KNOWN_CLASSES.add(Fact);

export type ReasonItem = Ref<KnowledgeObject | Unknown>;

export class Constraint extends KnowledgeObject.with(
  {
    because: field<readonly ReasonItem[]>(),
    tests: field<readonly string[]>([]),
  },
  { relations: { because: RESTS_ON } },
) {
  static override question = "What may the design not choose freely, and why?";
  static override chapter = [2];
  static override collect = true;
  static override reasoned = "because";
  static override anywhere = true;
}
KNOWN_CLASSES.add(Constraint);

export abstract class Actor extends CodeObject.with(
  {
    uses: field<readonly Ref<KnowledgeObject>[]>([]),
  },
  { relations: { uses: RESTS_ON } },
) {
  static override question =
    "Who or what outside the system exchanges information with it, never those who build or maintain it?";
  static override chapter = [3];
}
KNOWN_CLASSES.add(Actor);

export class Strategy extends KnowledgeObject.with(
  {
    because: field<readonly ReasonItem[]>(),
  },
  { relations: { because: RESTS_ON } },
) {
  static override question = "Which fundamental approach shapes the system, and what does it rest on?";
  static override chapter = [4];
  static override collect = true;
  static override reasoned = "because";
  static override anywhere = true;
}
KNOWN_CLASSES.add(Strategy);

export abstract class Module extends CodeObject.with(
  {
    parent: field<Ref<Module> | null>(null),
    depends_on: field<readonly Ref<KnowledgeObject>[]>([]),
    because: field<readonly ReasonItem[]>([]),
    satisfies: field<readonly Ref<KnowledgeObject>[]>([]),
  },
  {
    relations: {
      parent: COMPOSITION,
      depends_on: USE,
      because: RESTS_ON,
      satisfies: SATISFY,
    },
  },
) {
  static override question = "What is this part of the system responsible for? (the summary)";
  static override chapter = [5];
  static override acyclic = true;

  owns(_path: string): number {
    return 0;
  }
}
KNOWN_CLASSES.add(Module);

export class Scenario extends KnowledgeObject.with(
  {
    involves: field<readonly Ref<KnowledgeObject>[]>(),
    serves: field<readonly Ref<KnowledgeObject>[]>([]),
    tests: field<readonly string[]>([]),
  },
  { relations: { involves: RESTS_ON, serves: RESTS_ON } },
) {
  static override question = "How do the parts interact at runtime in an important case?";
  static override chapter = [6];
}
KNOWN_CLASSES.add(Scenario);

export class Node extends KnowledgeObject.with(
  {
    runs: field<readonly Ref<KnowledgeObject>[]>([]),
  },
  { relations: { runs: RESTS_ON } },
) {
  static override question = "What role does a machine play when the system is deployed? (bound values stay in Environment)";
  static override chapter = [7];
}
KNOWN_CLASSES.add(Node);

export class Concept extends KnowledgeObject.with(
  {
    rule: field<string>(),
    because: field<readonly ReasonItem[]>(),
    tests: field<readonly string[]>([]),
  },
  { relations: { because: RESTS_ON } },
) {
  static override question = "Which practice do many modules follow, and what does it require?";
  static override chapter = [8];
  static override collect = true;
  static override reasoned = "because";

  override prose(): string[] {
    return [this.rule, ...super.prose()];
  }

  override binding(): string[] {
    return [this.rule];
  }
}
KNOWN_CLASSES.add(Concept);

export class Decision extends KnowledgeObject.with(
  {
    because: field<readonly ReasonItem[]>(),
    options: field<readonly (string | Rejected | Ref<KnowledgeObject>)[]>(),
    tests: field<readonly string[]>([]),
  },
  { relations: { because: RESTS_ON, options: TRACE } },
) {
  static override question = "What was chosen, among which options, and because of which premises?";
  static override chapter = [9];
  static override collect = true;
  static override acyclic = true;
  static override reasoned = "because";

  override binding(): string[] {
    const rejected = this.options.map((raw) => {
      const o = resolveVal(raw);
      if (typeof o === "string") return o;
      if (o instanceof Rejected) return `${o.option} (${o.why})`;
      return (o as KnowledgeObject).summary;
    });
    return rejected.length ? [`rejected: ${rejected.join("; ")}`] : [];
  }
}
KNOWN_CLASSES.add(Decision);

export class Debt extends KnowledgeObject.with(
  {
    concerns: field<readonly Ref<KnowledgeObject>[]>(),
  },
  { relations: { concerns: RESTS_ON } },
) {
  static override question = "What known cost is carried, and when is it worth paying?";
  static override chapter = [11];
  static override cascades = false;
}
KNOWN_CLASSES.add(Debt);

export class Term extends KnowledgeObject {
  static override question = "What does a word mean in this project?";
  static override chapter = [12];
  static override anywhere = true;
}
KNOWN_CLASSES.add(Term);

function checkExists(relPath: string): ProblemMessage[] {
  return pathExists(relPath) ? [] : [`path does not exist: ${relPath}`];
}

export class Evidence extends KnowledgeObject.with({
  material: field<string>(),
}) {
  static override question = "What measurement or finding supports a decision?";
  static override collect = true;
  static override acyclic = true;
  static override cascades = false;

  override check(): ProblemMessage[] {
    return checkExists(this.material);
  }
}
KNOWN_CLASSES.add(Evidence);

export const GovernanceKind = Object.freeze({
  LAYOUT: Object.freeze({ name: "LAYOUT", value: "layout" }),
  WORKFLOW: Object.freeze({ name: "WORKFLOW", value: "workflow" }),
  KNOWLEDGE: Object.freeze({ name: "KNOWLEDGE", value: "knowledge" }),
} as const);
export type GovernanceKind = (typeof GovernanceKind)[keyof typeof GovernanceKind];
const GOVERNANCE_KIND_LIST: readonly GovernanceKind[] = Object.values(GovernanceKind);

export abstract class Rule extends CodeObject.with(
  {
    kind: field<GovernanceKind | null>(null),
    because: field<readonly ReasonItem[]>([]),
    tests: field<readonly string[]>([]),
  },
  { relations: { because: RESTS_ON } },
) {
  static override question = "Which property of the whole project holds, and how is it checked?";
  static override reasoned = "because";
  static override anywhere = true;
  static class_kind: GovernanceKind | null = null;

  override tag(): string {
    const k = this.kind ?? (this.constructor as typeof Rule).class_kind;
    return k ? k.name : "";
  }

  override binding(): string[] {
    const cr = (this.constructor as typeof KnowledgeObject).class_reason;
    return cr ? [`Why: ${cr}`] : [];
  }
}
KNOWN_CLASSES.add(Rule);

export class Standard extends KnowledgeObject.with(
  {
    rule: field<string>(),
    because: field<readonly ReasonItem[]>(),
    kind: field<GovernanceKind | null>(null),
  },
  { relations: { because: RESTS_ON } },
) {
  static override question = "What must every session know or do, whatever its task?";
  static override full = true;
  static override reasoned = "because";
  static override anywhere = true;

  override tag(): string {
    return this.kind ? this.kind.name : "";
  }

  override prose(): string[] {
    return [this.rule, ...super.prose()];
  }
}
KNOWN_CLASSES.add(Standard);

export class Placement extends CodeObject.with(
  {
    path: field<string>(),
    because: field<readonly ReasonItem[]>(),
    rule: field<string>(""),
    optional: field<boolean>(false),
  },
  { relations: { because: RESTS_ON } },
) {
  static override question = "Where does a kind of file or artifact belong in this repository, and why?";
  static override reasoned = "because";
  static override anywhere = true;

  override tag(): string {
    return this.path;
  }

  override prose(): string[] {
    return [...(this.rule ? [this.rule] : []), ...super.prose()];
  }

  override check(): ProblemMessage[] {
    const p = this.path.trim();
    const parts = p.split("/").filter((s) => s.length > 0);
    if (!p || p.startsWith("/") || parts.includes("..")) {
      return [`invalid placement path: ${this.path}`];
    }
    if (this.optional) return [];
    const baseParts: string[] = [];
    for (const part of parts) {
      if (/[*?[]/.test(part)) break;
      baseParts.push(part);
    }
    const base = baseParts.join("/");
    if (base && !fs.existsSync(pathMod.join(ROOT, base))) {
      return [`path does not exist: ${this.path}`];
    }
    return [];
  }
}
KNOWN_CLASSES.add(Placement);

function countMarkdownFiles(absDir: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    const full = pathMod.join(absDir, entry.name);
    if (entry.isDirectory()) {
      total += countMarkdownFiles(full);
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      total++;
    }
  }
  return total;
}

export class Document extends CodeObject.with(
  {
    path: field<string>(),
    when: field<OneOrMany<string | Ref<KnowledgeObject>>>(),
    because: field<OneOrMany<ReasonItem>>([]),
    unmigrated: field<readonly number[]>([]),
  },
  { relations: { when: APPLIES_TO, because: RESTS_ON } },
) {
  static override question = "What prose lives in a file, and when should it be read?";
  static override anywhere = true;

  override check(): ProblemMessage[] {
    const found = checkExists(this.path);
    const reasons = many(this.because).map(resolveVal);
    if (!reasons.some((r) => r instanceof Decision || r instanceof Debt)) {
      found.push(`${this.path}: requires a Decision or Debt in \`because\` explaining why it stays hand-written prose`);
    } else if (this.unmigrated.length > 0 && !reasons.some((r) => r instanceof Debt)) {
      found.push(`${this.path}: unmigrated Document must reference a Debt in \`because\``);
    }
    return found;
  }

  override warn(): ProblemMessage[] {
    const reasons = many(this.because).map(resolveVal);
    const isDebt = reasons.some((r) => r instanceof Debt);
    if (!this.unmigrated.length && !isDebt) {
      return this._sharedReason(reasons);
    }
    if (!pathExists(this.path)) return [];
    const files = isDir(this.path) ? countMarkdownFiles(pathMod.join(ROOT, this.path)) : 1;
    if (this.unmigrated.length) {
      const chapters = this.unmigrated.join(", ");
      return [
        `${files} file${files !== 1 ? "s" : ""} still ${files !== 1 ? "hold" : "holds"} the prose of arc42 chapter ${chapters}, to become objects`,
      ];
    }
    return [`${files} Debt-backed document${files !== 1 ? "s" : ""} at ${this.path}, to become objects or retire`];
  }

  private _sharedReason(reasons: unknown[]): ProblemMessage[] {
    const decisions = reasons.filter((r): r is Decision => r instanceof Decision);
    if (!decisions.length) return [];
    const others = objects()
      .filter((o): o is Document => o instanceof Document && o !== this)
      .map((o) => many(o.because).map(resolveVal));
    const shared = decisions.filter((d) => others.some((rs) => rs.includes(d)));
    if (shared.length < decisions.length) return [];
    const names = currentGraph ? currentGraph.nameOf : new Map<KnowledgeObject, string>();
    const labels = shared.map((d) => names.get(d) ?? "?").join(", ");
    return [
      `${this.path}: hand-written prose whose reason (${labels}) is shared with another document, so it excuses neither: give it a Decision only it rests on, or turn it into objects`,
    ];
  }
}
KNOWN_CLASSES.add(Document);

export abstract class Generated extends CodeObject.with(
  {
    path: field<string>(),
    when: field<OneOrMany<string | Ref<KnowledgeObject>>>(),
  },
  { relations: { when: APPLIES_TO } },
) {
  static override question = "Which tracked file is rendered from objects?";
  static override reasoned = "when";
  static override anywhere = true;

  abstract render(): string;

  override check(): ProblemMessage[] {
    const cmd = runnerCommand();
    if (!pathExists(this.path)) {
      return [`${this.path} is missing: run \`${cmd} render\``];
    }
    if (readText(this.path) !== this.render()) {
      return [`${this.path} differs from its objects: edit the objects, then run \`${cmd} render\``];
    }
    return [];
  }
}
markAbstract(Generated, ["render"]);
KNOWN_CLASSES.add(Generated);

function composeMarkdown(whole: Guide | Page): string {
  const frontPairs = whole instanceof Page ? whole.front : [];
  const frontLines = frontPairs.map(([k, v]) => `${k}: ${v}`);
  const out: string[] = [
    ...(frontLines.length ? ["---", ...frontLines, "---", ""] : []),
    `# ${whole.title}`,
    "",
  ];
  if (whole instanceof Guide) {
    out.push(`Read when: ${many(whole.when).map(sayReason).join(" ")}`, "");
  }
  out.push([whole.summary, ...whole.why].map(sayReason).join(" "));
  for (const section of childSections(whole)) {
    out.push(...section.lines(whole, 2));
  }
  return out.join("\n") + "\n";
}

export class Guide extends KnowledgeObject.with(
  {
    title: field<string>(),
    when: field<OneOrMany<string | Ref<KnowledgeObject>>>(),
    why: field<readonly (string | Ref<KnowledgeObject>)[]>([]),
  },
  { relations: { when: APPLIES_TO, why: RESTS_ON } },
) {
  static override question = "What must an agent do at one moment of a task, and why?";
  static override reasoned = "when";
  static override anywhere = true;

  markdown(): string {
    return composeMarkdown(this);
  }
}
KNOWN_CLASSES.add(Guide);

export class Page extends Generated.with(
  {
    title: field<string>(),
    why: field<readonly (string | Ref<KnowledgeObject>)[]>([]),
    front: field<readonly (readonly [string, string])[]>([]),
  },
  { relations: { why: RESTS_ON } },
) {
  static override question = "Which file does a framework load or a person read, and what does it say?";

  override render(): string {
    return composeMarkdown(this);
  }
}
KNOWN_CLASSES.add(Page);

export type SectionItem = string | ElementValue | Ref<Guide | Document>;

export class Section extends KnowledgeObject.with(
  {
    of: field<Ref<Guide | Page | Section>>(),
    items: field<readonly SectionItem[]>([]),
  },
  { relations: { of: COMPOSITION, items: TRACE } },
) {
  static override question = "Which part of a guide is this, and what does it hold?";

  whole(): Guide | Page {
    const parent = resolveVal(this.of) as Guide | Page | Section;
    return parent instanceof Guide || parent instanceof Page ? parent : parent.whole();
  }

  lines(whole: Guide | Page, level: number): string[] {
    const out: string[] = ["", `${"#".repeat(level)} ${this.summary}`];
    const resolvedItems = this.items.map(resolveVal);
    let i = 0;
    while (i < resolvedItems.length) {
      const kind = itemKind(resolvedItems[i]);
      const run: unknown[] = [resolvedItems[i]];
      i++;
      while (i < resolvedItems.length && itemKind(resolvedItems[i]) === kind) {
        run.push(resolvedItems[i]);
        i++;
      }
      out.push("");
      out.push(...renderRun(kind, run, whole));
    }
    for (const sub of childSections(this)) {
      out.push(...sub.lines(whole, level + 1));
    }
    return out;
  }
}
KNOWN_CLASSES.add(Section);

export class Anchor extends CodeObject.with({
  file: field<string>(),
}) {
  static override question = "Which place in a hand-written file is cited?";
  static override collect = true;
  static override anywhere = true;

  override check(): ProblemMessage[] {
    if (!pathExists(this.file)) {
      return [`path does not exist: ${this.file}`];
    }
    const start = new RegExp(`^(#+ |\\*\\*)(\\d+\\. )?${escapeRegExp(this.summary)}`, "m");
    return start.test(readText(this.file)) ? [] : [`${this.file} has no heading "${this.summary}"`];
  }
}
KNOWN_CLASSES.add(Anchor);

// --- Rendering helpers -------------------------------------------------------------------------------------------

const ROUTE_KIND = Symbol("Route");

function childSections(whole: Guide | Page | Section): Section[] {
  return objects()
    .filter((o): o is Section => o instanceof Section && resolveVal(o.of) === whole)
    .sort((a, b) => a._order - b._order);
}

function resolveVal<T>(value: T | (() => T)): T;
function resolveVal(value: unknown): unknown {
  return typeof value === "function" &&
    value !== KnowledgeObject &&
    !(value.prototype instanceof KnowledgeObject) &&
    !(value.prototype instanceof ElementValue)
    ? (value as () => unknown)()
    : value;
}

function itemKind(item: unknown): unknown {
  if (typeof item === "string") return "str";
  if (item instanceof Guide || item instanceof Document) return ROUTE_KIND;
  return item && typeof item === "object" ? (item as object).constructor : typeof item;
}

/** The installed standards skill, whose guides every project reads at the moments of a task, or null.
 *
 * `CCLOVER_STANDARDS`, when set, names it and nothing else is tried, so a test can pin the answer.
 */
function standardsDir(): string | null {
  const named = proc.env["CCLOVER_STANDARDS"];
  const homes =
    named !== undefined
      ? [named]
      : [".agents", ".claude"].map((agent) =>
          pathMod.join(osMod.homedir(), agent, "skills", "cclover-project-standards"),
        );
  for (const home of homes) {
    if (fs.existsSync(pathMod.join(home, "knowledge", "_meta.py")) && fs.realpathSync(home) !== fs.realpathSync(ROOT)) {
      return home;
    }
  }
  return null;
}

function shortGuideName(guide: Guide): string {
  if (!currentGraph) return guide.title;
  const full = currentGraph.nameOf.get(guide) ?? guide.title;
  const dot = full.lastIndexOf(".");
  return dot === -1 ? full : full.slice(dot + 1);
}

function many<T>(value: OneOrMany<T> | null | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value as T];
}

function sayReason(reason: unknown): string {
  const r = resolveVal(reason);
  return typeof r === "string" ? r : (r as KnowledgeObject).summary;
}

function renderCite(see: unknown, whole: Guide | Page): string {
  if (see === null || see === undefined) return "";
  const cites: string[] = [];
  for (const raw of many(resolveVal(see))) {
    const target = resolveVal(raw);
    if (target instanceof Section) {
      const home = target.whole();
      const where = home instanceof Guide ? `\`guide ${shortGuideName(home)}\`` : `\`${home.path}\``;
      cites.push(home === whole ? `"${target.summary}"` : `${where}, "${target.summary}"`);
    } else if (target instanceof Guide) {
      cites.push(`\`guide ${shortGuideName(target)}\``);
    } else if (target instanceof Generated || target instanceof Document) {
      cites.push(`\`${target.path}\``);
    } else if (target instanceof Anchor) {
      cites.push(`\`${target.file}\`, "${target.summary}"`);
    } else if (target instanceof KnowledgeObject) {
      cites.push(currentGraph ? `\`${currentGraph.nameOf.get(target)}\`` : target.summary);
    }
  }
  return cites.length ? ` (${cites.join("; ")})` : "";
}

function renderRun(kind: unknown, run: unknown[], whole: Guide | Page): string[] {
  const moreLines = (items: readonly string[], indent: string): string[] =>
    items.map((m) => `${indent}- ${m}`);

  if (kind === "str") {
    return [(run as string[]).join(" ")];
  }
  if (kind === Command) {
    return ["```bash", ...(run as Command[]).map((c) => c.line), "```"];
  }
  const out: string[] = [];
  if (kind === Code) {
    (run as Code[]).forEach((code, idx) => {
      if (idx > 0) out.push("");
      out.push(`\`\`\`${code.language}`, ...code.lines, "```");
    });
    return out;
  }
  if (kind === Principle) {
    (run as Principle[]).forEach((p, idx) => {
      if (idx > 0) out.push("");
      out.push(`**${p.claim}**${renderCite(p.see, whole)}`);
      const premises = p.because.map(sayReason);
      if (premises.length) {
        out.push("", "Because:", ...premises.map((b, i) => `${i + 1}. ${b}`));
      }
      if (p.so.length) {
        out.push("", "So:", ...p.so.map((c) => `- ${c}`));
      }
    });
    return out;
  }
  if (kind === ROUTE_KIND) {
    const rows = new Map<unknown, string[]>();
    for (const r of run as Array<Guide | Document>) {
      for (const rawW of many(r.when)) {
        const w = resolveVal(rawW);
        const list = rows.get(w) ?? [];
        list.push(r instanceof Guide ? `\`guide ${shortGuideName(r)}\`` : `\`${r.path}\``);
        rows.set(w, list);
      }
    }
    out.push("| When | Read |", "| --- | --- |");
    for (const [w, reads] of rows.entries()) {
      out.push(`| ${sayReason(w)} | ${reads.join(", ")} |`);
    }
    return out;
  }
  if (kind === Case) {
    out.push("| When | Do |", "| --- | --- |");
    for (const c of run as Case[]) {
      out.push(`| ${c.when} | ${c.do}${renderCite(c.see, whole)} |`);
    }
    return out;
  }
  if (kind === Rejected) {
    out.push("| Rejected | Why not |", "| --- | --- |");
    for (const r of run as Rejected[]) {
      out.push(`| ${r.option} | ${r.why}${renderCite(r.see, whole)} |`);
    }
    return out;
  }
  if (kind === Measure) {
    out.push("| Measured | Value | How |", "| --- | --- | --- |");
    for (const m of run as Measure[]) {
      out.push(
        `| ${m.what} | ${String(m.value)}${m.unit ? " " + m.unit : ""} | ${m.method}${renderCite(m.see, whole)} |`,
      );
    }
    return out;
  }
  run.forEach((raw, idx) => {
    const n = idx + 1;
    if (kind === Point) {
      const item = raw as Point;
      out.push(
        `- **${item.claim}**${item.why ? " " + sayReason(item.why) : ""}${renderCite(item.see, whole)}`,
      );
      out.push(...moreLines(item.more, "  "));
    } else if (kind === Step) {
      const item = raw as Step;
      out.push(
        `${n}. **${item.do}**${item.how ? " " + sayReason(item.how) : ""}${renderCite(item.see, whole)}`,
      );
      out.push(...moreLines(item.more, "   "));
    } else if (kind === Question) {
      const item = raw as Question;
      out.push(`- ${item.ask}${renderCite(item.see, whole)}`);
      out.push(...moreLines(item.more, "  "));
    }
  });
  return out;
}

// --- Built-in project rules --------------------------------------------------------------------------------------

const TESTED_CLASSES = [Criterion, Quality, Constraint, Scenario, Concept, Decision, Rule] as const;

function isTestedObject(o: KnowledgeObject): o is KnowledgeObject & { readonly tests: readonly string[] } {
  return TESTED_CLASSES.some((cls) => o instanceof cls);
}

function globMatch(filePath: string, pattern: string): boolean {
  const pat = pattern.replace(/^\/+|\/+$/g, "");
  if (pat.endsWith("/**")) {
    const base = pat.slice(0, -3);
    return filePath === base || filePath.startsWith(base + "/");
  }
  const parts = pat.split("/");
  const rx: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (part === "**") {
      rx.push(i === parts.length - 1 ? ".*" : "(?:.+/)?");
    } else {
      let seg = "";
      for (const c of part) {
        seg += c === "*" ? "[^/]*" : c === "?" ? "[^/]" : escapeRegExp(c);
      }
      rx.push(seg + (i < parts.length - 1 ? "/" : ""));
    }
  }
  return new RegExp(`^(?:${rx.join("")})$`).test(filePath);
}

interface RunCache {
  files?: string[];
  scans: Map<KnowledgeObject, Array<[string, number]>>;
}

let runCache: RunCache | null = null;

function walkFilesystemFiles(absDir: string, includeHiddenOrDeps = false): string[] {
  const out: string[] = [];
  let entries: MiniDirent[];
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true });
  } catch {
    return out;
  }
  entries.sort((a, b) => cmpStr(a.name, b.name));
  for (const entry of entries) {
    if (!includeHiddenOrDeps) {
      if (entry.name.startsWith(".") || entry.name === "__pycache__" || entry.name === "node_modules") {
        continue;
      }
    }
    const full = pathMod.join(absDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFilesystemFiles(full, includeHiddenOrDeps));
    } else if (entry.isFile()) {
      out.push(toPosix(pathMod.relative(ROOT, full)));
    }
  }
  return out;
}

function projectFiles(): string[] {
  if (runCache?.files) return runCache.files;
  let files: string[] | null = null;
  const inGit =
    pathExists(".git") ||
    cpMod.spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: ROOT, encoding: "utf-8" }).status === 0;
  if (inGit) {
    const done = cpMod.spawnSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: ROOT, encoding: "utf-8" },
    );
    if (done.status === 0) {
      files = done.stdout
        .split("\0")
        .filter((p) => p.length > 0 && isFile(p))
        .sort(cmpStr);
    }
  }
  if (files === null) {
    files = walkFilesystemFiles(ROOT, false);
  }
  if (runCache) runCache.files = files;
  return files;
}

function knownDocuments(): [Set<string>, string[]] {
  const exact = new Set<string>();
  const prefixes: string[] = [];
  for (const o of objects()) {
    if (o instanceof Generated) {
      exact.add(normRel(o.path));
    } else if (o instanceof Document) {
      const norm = normRel(o.path).replace(/\/+$/, "");
      exact.add(norm);
      if (norm) prefixes.push(norm + "/");
    } else if (o instanceof Evidence) {
      const mat = normRel(o.material);
      exact.add(mat);
      const base = pathMod.basename(mat);
      const dir = pathMod.dirname(mat);
      const home =
        base === "README.md"
          ? dir === "."
            ? ""
            : dir
          : mat.slice(0, mat.length - pathMod.extname(mat).length);
      prefixes.push((home ? home : ".") + "/");
    }
  }
  return [exact, prefixes];
}

function whitelistHit(filePath: string, target: string): boolean {
  if (target.includes("*") || target.includes("?") || target.includes("[")) {
    return globMatch(filePath, target);
  }
  return filePath === target;
}

function validateWhitelist(
  active: Set<string>,
  whitelist: Record<string, ReasonItem>,
): [ProblemMessage[], Set<string>] {
  const found: ProblemMessage[] = [];
  const validExempt = new Set<string>();
  for (const target of Object.keys(whitelist).sort(cmpStr)) {
    const resolved = resolveVal(whitelist[target]);
    if (!(resolved instanceof Decision) && !(resolved instanceof Debt)) {
      found.push(`whitelist for ${target} must reference a Decision or Debt`);
      continue;
    }
    let hit = false;
    for (const p of active) {
      if (whitelistHit(p, target)) {
        validExempt.add(p);
        hit = true;
      }
    }
    if (!hit) {
      found.push(`whitelist for ${target} is stale`);
    }
  }
  return [found, validExempt];
}

function checkLimit(
  hits: Array<[string, number]>,
  maxLimit: number | null,
  whitelist: Record<string, ReasonItem>,
  overMsg: (target: string, count: number, limit: number) => string,
): ProblemMessage[] {
  const [found, validExempt] = validateWhitelist(new Set(hits.map(([t]) => t)), whitelist);
  if (maxLimit !== null) {
    const over = hits
      .filter(([t, n]) => n > maxLimit && !validExempt.has(t))
      .sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]));
    for (const [target, count] of over) {
      found.push(overMsg(target, count, maxLimit));
    }
  }
  return found;
}

function warnLimit(
  hits: Array<[string, number]>,
  warnThreshold: number,
  maxLimit: number | null,
  whitelist: Record<string, ReasonItem>,
  singular: string,
  plural: string,
  unit: string,
): ProblemMessage[] {
  const soft: Array<[string, number]> = [];
  const debtItems: Array<[string, number]> = [];
  const sorted = [...hits].sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]));
  for (const [target, count] of sorted) {
    if (count <= warnThreshold) continue;
    if (Object.prototype.hasOwnProperty.call(whitelist, target)) {
      const resolved = resolveVal(whitelist[target]);
      if (resolved instanceof Decision) continue;
      if (resolved instanceof Debt) {
        debtItems.push([target, count]);
        continue;
      }
    }
    if (maxLimit !== null && count > maxLimit) continue;
    soft.push([target, count]);
  }
  const out: ProblemMessage[] = [];
  if (soft.length) {
    const noun = soft.length === 1 ? singular : plural;
    const worst = soft
      .slice(0, 3)
      .map(([t, n]) => `${t} (${n})`)
      .join(", ");
    out.push(`${soft.length} ${noun} over ${warnThreshold} ${unit}, worst: ${worst}`);
  }
  if (debtItems.length) {
    const noun = debtItems.length === 1 ? singular : plural;
    const worst = debtItems
      .slice(0, 3)
      .map(([t, n]) => `${t} (${n})`)
      .join(", ");
    out.push(`${debtItems.length} Debt-whitelisted ${noun} over ${warnThreshold} ${unit}, worst: ${worst}`);
  }
  return out;
}

export class EveryFileIsDocument extends Rule.with(
  {
    glob: field<OneOrMany<string>>("**/*.md"),
    whitelist: fieldFactory<Record<string, ReasonItem>>(() => ({})),
  },
  {
    relations: { whitelist: RESTS_ON },
    class_reason:
      "A Markdown file no object names is prose nothing checks, so it drifts from the code while later sessions trust it.",
  },
) {
  private _candidates(): string[] {
    const [exact, prefixes] = knownDocuments();
    const globs = many(this.glob);
    return projectFiles().filter(
      (p) =>
        globs.some((g) => globMatch(p, g)) &&
        !exact.has(p) &&
        !prefixes.some((pre) => p.startsWith(pre)),
    );
  }

  override check(): ProblemMessage[] {
    const candidates = this._candidates();
    const [found, exempt] = validateWhitelist(new Set(candidates), this.whitelist);
    const loose = candidates.filter((p) => !exempt.has(p));
    if (loose.length) {
      const label = many(this.glob).join(", ");
      const noun = loose.length === 1 ? "file matches" : "files match";
      found.push(
        `${loose.length} ${noun} ${label} and no Document or Generated names them, first: ${loose.slice(0, 3).join(", ")}`,
      );
    }
    return found;
  }

  override warn(): ProblemMessage[] {
    const entries = Object.entries(this.whitelist);
    const debtItems = this._candidates().filter((p) =>
      entries.some(([target, reason]) => whitelistHit(p, target) && resolveVal(reason) instanceof Debt),
    );
    if (!debtItems.length) return [];
    const noun = debtItems.length === 1 ? "document" : "documents";
    return [`${debtItems.length} Debt-whitelisted ${noun}, first: ${debtItems.slice(0, 3).join(", ")}`];
  }
}
KNOWN_CLASSES.add(EveryFileIsDocument);

export class EveryTestIsReferenced extends Rule.with(
  {
    glob: field<string>(),
    unmigrated: field<readonly string[]>([]),
  },
  {
    class_reason:
      "A test that proves no stated claim cannot leave with a claim, so tests only accumulate and nothing says what each one guards.",
  },
) {
  static override class_kind: GovernanceKind | null = GovernanceKind.WORKFLOW;
  _matches(): Set<string> {
    const all = walkFilesystemFiles(ROOT, true);
    return new Set(all.filter((p) => globMatch(p, this.glob)));
  }

  private _underUnmigrated(p: string): boolean {
    return this.unmigrated.some((u) => p === u || p.startsWith(u.replace(/\/+$/, "") + "/"));
  }

  override check(): ProblemMessage[] {
    const named = new Set<string>();
    for (const o of objects()) {
      if (isTestedObject(o)) {
        for (const t of o.tests) {
          named.add(normRel(t.split("::")[0]!));
        }
      }
    }
    const loose = [...this._matches()]
      .filter((p) => !named.has(p) && !this._underUnmigrated(p))
      .sort(cmpStr);
    const found: ProblemMessage[] = loose.length
      ? [
          `${loose.length} test files match ${this.glob} and no claim names them, first: ${loose.slice(0, 3).join(", ")}`,
        ]
      : [];
    const rules = objects().filter((o): o is EveryTestIsReferenced => o instanceof EveryTestIsReferenced);
    if (rules.length && rules[0] === this) {
      const allowed = new Set<string>();
      for (const r of rules) {
        for (const m of r._matches()) allowed.add(m);
      }
      for (const o of objects()) {
        if (isTestedObject(o)) {
          for (const t of o.tests) {
            const p = normRel(t.split("::")[0]!);
            if (isFile(p) && !allowed.has(p)) {
              found.push(`test ${t} does not match any EveryTestIsReferenced glob`);
            }
          }
        }
      }
    }
    return found;
  }

  override warn(): ProblemMessage[] {
    if (!this.unmigrated.length) return [];
    const named = new Set<string>();
    for (const o of objects()) {
      if (isTestedObject(o)) {
        for (const t of o.tests) {
          named.add(normRel(t.split("::")[0]!));
        }
      }
    }
    const legacy = [...this._matches()].filter((p) => !named.has(p) && this._underUnmigrated(p));
    if (!legacy.length) return [];
    const n = legacy.length;
    return [`${n} test file${n !== 1 ? "s" : ""} under unmigrated still ${n !== 1 ? "lack" : "lacks"} a claim`];
  }
}
KNOWN_CLASSES.add(EveryTestIsReferenced);

function countPythonSplitlines(text: string): number {
  if (text.length === 0) return 0;
  const lines = text.split(/\r\n|\r|\n/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines.length;
}

export class FileLineLimit extends Rule.with(
  {
    globs: field<readonly string[]>(),
    warn_lines: field<number>(500),
    max_lines: field<number | null>(800),
    exclude: field<readonly string[]>([]),
    whitelist: fieldFactory<Record<string, ReasonItem>>(() => ({})),
  },
  {
    relations: { whitelist: RESTS_ON },
    class_reason:
      "A long file loads unrelated code into every change that touches it, so its size is capped and an exception names its own reason.",
  },
) {
  static override class_kind: GovernanceKind | null = GovernanceKind.WORKFLOW;
  private _scan(): Array<[string, number]> {
    if (runCache?.scans.has(this)) return runCache.scans.get(this)!;
    const generated = new Set(
      objects()
        .filter((o): o is Generated => o instanceof Generated)
        .map((o) => normRel(o.path)),
    );
    const hits: Array<[string, number]> = [];
    for (const p of projectFiles()) {
      if (generated.has(p) || this.exclude.some((pat) => globMatch(p, pat))) continue;
      if (!this.globs.some((pat) => globMatch(p, pat))) continue;
      const lines = countPythonSplitlines(readText(p));
      if (lines > this.warn_lines || (this.max_lines !== null && lines > this.max_lines)) {
        hits.push([p, lines]);
      }
    }
    if (runCache) runCache.scans.set(this, hits);
    return hits;
  }

  override check(): ProblemMessage[] {
    return checkLimit(
      this._scan(),
      this.max_lines,
      this.whitelist,
      (p, n, m) => `${p} has ${n} lines, over ${m}: split it or whitelist with a Decision or Debt`,
    );
  }

  override warn(): ProblemMessage[] {
    return warnLimit(this._scan(), this.warn_lines, this.max_lines, this.whitelist, "file", "files", "lines");
  }
}
KNOWN_CLASSES.add(FileLineLimit);

export class DirectoryFileLimit extends Rule.with(
  {
    warn_files: field<number>(12),
    max_files: field<number | null>(20),
    exclude: field<readonly string[]>([]),
    whitelist: fieldFactory<Record<string, ReasonItem>>(() => ({})),
  },
  {
    relations: { whitelist: RESTS_ON },
    class_reason:
      "A flat directory hides module boundaries and forces broad scans, so its entries are capped and an exception names its own reason.",
  },
) {
  static override class_kind: GovernanceKind | null = GovernanceKind.LAYOUT;
  private _scan(): Array<[string, number]> {
    if (runCache?.scans.has(this)) return runCache.scans.get(this)!;
    const generated = new Set(
      objects()
        .filter((o): o is Generated => o instanceof Generated)
        .map((o) => normRel(o.path)),
    );
    const entries = new Map<string, Set<string>>();
    for (const p of projectFiles()) {
      if (generated.has(p) || this.exclude.some((pat) => globMatch(p, pat))) continue;
      const parts = p.split("/");
      for (let i = 0; i < parts.length; i++) {
        const parent = i === 0 ? "." : parts.slice(0, i).join("/");
        if (parent !== "." && this.exclude.some((pat) => globMatch(parent, pat))) {
          break;
        }
        let set = entries.get(parent);
        if (!set) {
          set = new Set();
          entries.set(parent, set);
        }
        set.add(parts[i]!);
      }
    }
    const hits: Array<[string, number]> = [];
    for (const [d, children] of entries.entries()) {
      if (children.size > this.warn_files || (this.max_files !== null && children.size > this.max_files)) {
        hits.push([d, children.size]);
      }
    }
    if (runCache) runCache.scans.set(this, hits);
    return hits;
  }

  override check(): ProblemMessage[] {
    return checkLimit(
      this._scan(),
      this.max_files,
      this.whitelist,
      (d, n, m) => `${d} has ${n} entries, over ${m}: split into subdirectories or whitelist with a Decision or Debt`,
    );
  }

  override warn(): ProblemMessage[] {
    return warnLimit(
      this._scan(),
      this.warn_files,
      this.max_files,
      this.whitelist,
      "directory",
      "directories",
      "entries",
    );
  }
}
KNOWN_CLASSES.add(DirectoryFileLimit);

export class EveryPathHasPart extends Rule.with(
  {
    exclude: field<readonly string[]>([]),
    whitelist: fieldFactory<Record<string, ReasonItem>>(() => ({})),
  },
  {
    relations: { whitelist: RESTS_ON },
    class_reason:
      "Every tracked top-level path belongs to a declared module or whitelisted exception so files cannot drift outside the map.",
  },
) {
  static override class_kind: GovernanceKind | null = GovernanceKind.LAYOUT;

  private _unowned(): string[] {
    const modules = objects().filter((o): o is Module => o instanceof Module);
    const loose = new Set<string>();
    for (const p of projectFiles()) {
      if (this.exclude.some((pat) => globMatch(p, pat))) continue;
      if (!modules.some((m) => m.owns(p) > 0)) {
        loose.add(p.split("/")[0]!);
      }
    }
    return [...loose].sort(cmpStr);
  }

  override check(): ProblemMessage[] {
    const candidates = this._unowned();
    const [found, exempt] = validateWhitelist(new Set(candidates), this.whitelist);
    for (const top of candidates) {
      if (!exempt.has(top)) {
        found.push(`no module owns ${top}`);
      }
    }
    return found;
  }

  override warn(): ProblemMessage[] {
    const debtItems = this._unowned().filter((top) =>
      Object.entries(this.whitelist).some(
        ([target, reason]) => whitelistHit(top, target) && resolveVal(reason) instanceof Debt,
      ),
    );
    if (!debtItems.length) return [];
    const noun = debtItems.length === 1 ? "path" : "paths";
    return [`${debtItems.length} Debt-whitelisted unowned ${noun}, first: ${debtItems.slice(0, 3).join(", ")}`];
  }
}
KNOWN_CLASSES.add(EveryPathHasPart);

function isGovernanceObject(obj: KnowledgeObject): boolean {
  return (
    obj instanceof Standard ||
    obj instanceof Placement ||
    obj instanceof Rule ||
    obj instanceof Generated ||
    obj instanceof Document
  );
}

function governanceKindOf(obj: KnowledgeObject): GovernanceKind | null {
  if (obj instanceof Placement) return GovernanceKind.LAYOUT;
  if (obj instanceof Standard) return obj.kind;
  if (obj instanceof Rule) return obj.kind ?? (obj.constructor as typeof Rule).class_kind;
  return null;
}

// --- What each relation joins ------------------------------------------------------------------------------------

type ClassCtor = abstract new (init: any) => KnowledgeObject;
type JoinSide = ClassCtor | readonly ClassCtor[];

const GROUNDS: readonly ClassCtor[] = [
  Premise,
  Decision,
  Concept,
  Constraint,
  Strategy,
  Evidence,
  Module,
  Actor,
  Debt,
];

export const JOINS: ReadonlyMap<Relation, ReadonlyArray<readonly [JoinSide, JoinSide]>> = new Map<
  Relation,
  ReadonlyArray<readonly [JoinSide, JoinSide]>
>([
  [
    COMPOSITION,
    [
      [Module, Module],
      [Feature, Feature],
      [Story, Feature],
      [Criterion, Story],
      [Section, [Guide, Page, Section]],
    ],
  ],
  [USE, [[Module, Module]]],
  [SATISFY, [[Module, [Feature, Story, Quality]]]],
  [VERIFY, [[Fact, Evidence]]],
  [
    APPLIES_TO,
    [
      [
        [Story, Circumstance, Actor, Guide, Generated, Document],
        [Situation, User, Agent],
      ],
      [Agent, User],
    ],
  ],
  [
    RESTS_ON,
    [
      [Need, Premise],
      [Fact, Fact],
      [
        [
          Constraint,
          Strategy,
          Concept,
          Decision,
          Module,
          Actor,
          Scenario,
          Node,
          Debt,
          Rule,
          Standard,
          Placement,
          Guide,
          Page,
          Section,
          Document,
        ],
        GROUNDS,
      ],
    ],
  ],
  [TRACE, [[KnowledgeObject, KnowledgeObject]]],
]);

function sideNames(side: JoinSide): string {
  return (Array.isArray(side) ? side : [side]).map((c) => c.name).join(", ");
}

function matchesSide(obj: KnowledgeObject, side: JoinSide): boolean {
  const list = Array.isArray(side) ? side : [side];
  return list.some((cls) => obj instanceof cls);
}

function checkJoins(graph: Graph): Array<[string, ProblemMessage]> {
  const found: Array<[string, ProblemMessage]> = [];
  for (const obj of graph.objs) {
    for (const [fieldName, relation, target] of graph.edges.get(obj) ?? []) {
      if (!relation) continue;
      const pairs = JOINS.get(relation) ?? [];
      if (pairs.some(([s, t]) => matchesSide(obj, s) && matchesSide(target, t))) {
        continue;
      }
      const allowed = pairs.filter(([s]) => matchesSide(obj, s)).map(([, t]) => sideNames(t));
      found.push([
        graph.nameOf.get(obj)!,
        `${fieldName}: holds ${graph.nameOf.get(target)}, a ${target.constructor.name}, which \`${relation.value}\` from a ${obj.constructor.name} ` +
          (allowed.length
            ? `cannot reach; it reaches only ${allowed.join("; ")}`
            : "cannot reach, since it starts from no such class"),
      ]);
    }
  }
  return found;
}

// --- Project & Graph ---------------------------------------------------------------------------------------------

export interface ProjectInit {
  name: string;
  budget: number;
  check_timeout?: number;
  where_budget?: number | null;
  reason_limit?: number | null;
  command?: string;
}

export class Project {
  readonly name: string;
  readonly budget: number;
  readonly check_timeout: number;
  readonly where_budget: number | null;
  readonly reason_limit: number | null;
  readonly command: string;

  constructor(init: ProjectInit) {
    this.name = init.name;
    this.budget = init.budget;
    this.check_timeout = init.check_timeout ?? 3;
    this.where_budget = init.where_budget === undefined ? 8000 : init.where_budget;
    this.reason_limit = init.reason_limit === undefined ? 20 : init.reason_limit;
    this.command = init.command ?? "node knowledge/main.ts";
  }
}

let currentGraph: Graph | null = null;
let currentProject: Project | null = null;

function runnerCommand(): string {
  return currentProject ? currentProject.command : "node knowledge/main.ts";
}

export function objects(): KnowledgeObject[] {
  return currentGraph ? [...currentGraph.objs] : [];
}

function* walkLinks(
  value: unknown,
  relation: Relation | undefined,
): Generator<[Relation | undefined, KnowledgeObject]> {
  const resolved = resolveVal(value);
  if (resolved instanceof KnowledgeObject) {
    yield [relation, resolved];
  } else if (resolved instanceof ElementValue) {
    const cls = resolved.constructor as typeof ElementValue;
    const own = collectRelations(cls);
    for (const fName of Object.keys(cls.ownSchema)) {
      yield* walkLinks((resolved as unknown as Record<string, unknown>)[fName], own[fName]);
    }
  } else if (Array.isArray(resolved) || resolved instanceof Set) {
    for (const item of resolved) {
      yield* walkLinks(item, relation);
    }
  } else if (resolved instanceof Map) {
    for (const item of resolved.values()) {
      yield* walkLinks(item, relation);
    }
  } else if (resolved && typeof resolved === "object") {
    for (const item of Object.values(resolved)) {
      yield* walkLinks(item, relation);
    }
  }
}

function rootModule(mod: Module): Module {
  let cur = mod;
  while (resolveVal(cur.parent) instanceof Module) {
    cur = resolveVal(cur.parent) as Module;
  }
  return cur;
}

function aboveModules(mod: Module): Module[] {
  const out: Module[] = [];
  let cur = mod;
  while (resolveVal(cur.parent) instanceof Module) {
    cur = resolveVal(cur.parent) as Module;
    out.push(cur);
  }
  return out;
}

export class Graph {
  readonly naming: Array<[string, ProblemMessage]> = [];
  readonly nameOf = new Map<KnowledgeObject, string>();
  readonly objs: KnowledgeObject[];
  readonly edges = new Map<KnowledgeObject, Array<[string, Relation | undefined, KnowledgeObject]>>();
  readonly out = new Map<KnowledgeObject, KnowledgeObject[]>();
  readonly inn = new Map<KnowledgeObject, KnowledgeObject[]>();
  readonly near = new Map<KnowledgeObject, Set<KnowledgeObject>>();
  readonly home = new Map<KnowledgeObject, Module>();

  constructor(bound: Map<KnowledgeObject, string[]>, pkgEntryFile: string) {
    for (const obj of createdObjects) {
      const names = [...(bound.get(obj) ?? [])].sort(cmpStr);
      if (names.length === 1) {
        this.nameOf.set(obj, names[0]!);
        continue;
      }
      const fallback =
        names.length === 0 ? `<unnamed ${obj.constructor.name}: ${obj.summary.slice(0, 30)}>` : names[0]!;
      this.nameOf.set(obj, fallback);
      this.naming.push([
        fallback,
        names.length === 0 ? "bound to no name in the package" : `bound to several names: ${names.join(", ")}`,
      ]);
    }
    this.naming.sort((a, b) => cmpStr(a[0], b[0]) || cmpStr(a[1], b[1]));
    this.objs = [...this.nameOf.keys()].sort((a, b) => {
      const aUnbound = bound.has(a) ? 0 : 1;
      const bUnbound = bound.has(b) ? 0 : 1;
      return aUnbound - bUnbound || cmpStr(this.nameOf.get(a)!, this.nameOf.get(b)!);
    });

    for (const o of this.objs) {
      const declared = collectRelations(o.constructor);
      const links: Array<[string, Relation | undefined, KnowledgeObject]> = [];
      for (const [k, v] of Object.entries(o)) {
        if (k.startsWith("_")) continue;
        let found: Array<[string, Relation | undefined, KnowledgeObject]>;
        try {
          found = [];
          for (const [r, t] of walkLinks(v, declared[k])) {
            if (this.nameOf.has(t)) found.push([k, r, t]);
          }
        } catch (err: unknown) {
          const e = err as { constructor?: { name?: string }; message?: string };
          const eName = e?.constructor?.name ?? "Error";
          const eMsg = e?.message ?? String(err);
          this.naming.push([this.nameOf.get(o)!, `${k}: a reference does not resolve: ${eName}: ${eMsg}`]);
          continue;
        }
        if (found.some(([, r]) => r === undefined)) {
          this.naming.push([
            this.nameOf.get(o)!,
            `${k}: holds objects, but ${o.constructor.name} declares no relation for it in \`relations\``,
          ]);
        }
        links.push(...found);
      }
      this.edges.set(o, links);
    }

    for (const o of this.objs) {
      const uniqueTargets: KnowledgeObject[] = [];
      const seen = new Set<KnowledgeObject>();
      for (const [, , t] of this.edges.get(o)!) {
        if (!seen.has(t)) {
          seen.add(t);
          uniqueTargets.push(t);
        }
      }
      this.out.set(o, uniqueTargets);
      this.inn.set(o, []);
      this.near.set(o, new Set());
    }

    for (const o of this.objs) {
      for (const r of this.out.get(o)!) {
        this.inn.get(r)!.push(o);
      }
      for (const [, relation, r] of this.edges.get(o)!) {
        if (relation !== TRACE) {
          this.near.get(o)!.add(r);
          this.near.get(r)!.add(o);
        }
      }
    }

    this._computeHomes(pkgEntryFile);
  }

  private _computeHomes(pkgEntryFile: string): void {
    const modules = this.objs.filter((o): o is Module => o instanceof Module);
    const owner = (absFile: string): Module | null => {
      if (!absFile) return null;
      const rel = toPosix(pathMod.relative(ROOT, safeRealpath(absFile)));
      if (rel.startsWith("..")) return null;
      let bestScore = 0;
      let bestMod: Module | null = null;
      for (const m of modules) {
        const s = m.owns(rel);
        if (s > bestScore) {
          bestScore = s;
          bestMod = m;
        }
      }
      return bestScore > 0 ? bestMod : null;
    };

    const rootOwner = owner(pkgEntryFile);
    for (const o of this.objs) {
      if (!(o instanceof Module)) {
        const mod = owner(o._homeFile);
        if (mod !== null && mod !== rootOwner) {
          this.home.set(o, mod);
        }
      }
    }
  }

  touching(obj: KnowledgeObject): Module[] {
    const nearMods = [...(this.near.get(obj) ?? [])]
      .filter((m): m is Module => m instanceof Module)
      .sort((a, b) => cmpStr(this.nameOf.get(a)!, this.nameOf.get(b)!));
    const h = this.home.get(obj);
    return h ? [...nearMods, h] : nearMods;
  }

  areas(obj: KnowledgeObject): Module[] {
    if (obj instanceof Module) return [rootModule(obj)];
    const roots = new Set<Module>(this.touching(obj).map(rootModule));
    return [...roots].sort((a, b) => cmpStr(this.nameOf.get(a)!, this.nameOf.get(b)!));
  }

  within(area: Module): Set<Module> {
    const out = new Set<Module>();
    for (const o of this.objs) {
      if (o instanceof Module && (o === area || aboveModules(o).includes(area))) {
        out.add(o);
      }
    }
    return out;
  }

  members(area: Module): KnowledgeObject[] {
    const inside = this.within(area);
    return this.objs.filter((o) =>
      o instanceof Module ? inside.has(o) : this.touching(o).some((m) => inside.has(m)),
    );
  }

  find(name: string): KnowledgeObject {
    let hits = this.objs.filter((o) => this.nameOf.get(o) === name);
    if (!hits.length) {
      hits = this.objs.filter((o) => this.nameOf.get(o)!.endsWith("." + name));
    }
    if (hits.length !== 1) {
      failCli(
        `${!hits.length ? "no object" : "ambiguous name"}: ${name}` +
          (hits.length ? ` (${hits.map((o) => this.nameOf.get(o)).join(", ")})` : ""),
      );
    }
    return hits[0]!;
  }
}

// --- Graph & Object evaluation -----------------------------------------------------------------------------------

async function runMethod(
  obj: KnowledgeObject,
  method: "check" | "warn",
  limitSeconds: number | null,
): Promise<[ProblemMessage[], boolean]> {
  const call = async (): Promise<[ProblemMessage[], boolean]> => {
    try {
      const res = await obj[method]();
      return [[...res], false];
    } catch (err: unknown) {
      const e = err as { constructor?: { name?: string }; message?: string };
      const eName = e?.constructor?.name ?? "Error";
      const eMsg = e?.message ?? String(err);
      return [[`${method} raised ${eName}: ${eMsg}`], true];
    }
  };
  if (limitSeconds === null) return call();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<[ProblemMessage[], boolean]>((resolveTimeout) => {
    timer = setTimeout(
      () => resolveTimeout([[`${method} exceeded ${Number(limitSeconds.toPrecision(6))} s`], true]),
      limitSeconds * 1000,
    );
  });
  try {
    return await Promise.race([call(), timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function checkCycles(graph: Graph): Array<[string, ProblemMessage]> {
  const state = new Map<KnowledgeObject, number>();
  const stack: KnowledgeObject[] = [];
  const found = new Map<string, KnowledgeObject[]>();

  const visit = (obj: KnowledgeObject): void => {
    state.set(obj, 1);
    stack.push(obj);
    for (const ref of graph.out.get(obj) ?? []) {
      const refAcyclic = (ref.constructor as typeof KnowledgeObject).acyclic;
      if (refAcyclic && state.get(ref) === 1) {
        const idx = stack.indexOf(ref);
        const loop = stack.slice(idx);
        const key = [...new Set(loop)]
          .map((o) => graph.nameOf.get(o)!)
          .sort(cmpStr)
          .join("\0");
        found.set(key, [...loop, ref]);
      } else if (refAcyclic && !state.has(ref)) {
        visit(ref);
      }
    }
    stack.pop();
    state.set(obj, 2);
  };

  for (const obj of graph.objs) {
    if ((obj.constructor as typeof KnowledgeObject).acyclic && !state.has(obj)) {
      visit(obj);
    }
  }

  const out: Array<[string, ProblemMessage]> = [];
  for (const loop of found.values()) {
    out.push([graph.nameOf.get(loop[0]!)!, `cycle: ${loop.map((o) => graph.nameOf.get(o)).join(" -> ")}`]);
  }
  return out;
}

function checkStructure(graph: Graph): Array<[string, ProblemMessage]> {
  const found: Array<[string, ProblemMessage]> = [];
  for (const mod of graph.objs) {
    if (!(mod instanceof Module)) continue;
    const name = graph.nameOf.get(mod)!;
    const up = aboveModules(mod);
    const deps = mod.depends_on.map(resolveVal);
    for (const dep of deps) {
      if (!(dep instanceof Module)) continue;
      const theirs = [dep, ...aboveModules(dep)];
      if (dep === mod || up.includes(dep) || theirs.includes(mod)) {
        found.push([name, `depends on ${graph.nameOf.get(dep)}, which contains it or is contained by it`]);
        continue;
      }
      const common = up.find((x) => theirs.includes(x));
      if (!common) continue;
      const mineAll: Module[] = [mod, ...up];
      const mine: Module[] = mineAll.slice(0, mineAll.indexOf(common));
      const wide: Module[] = theirs.slice(0, theirs.indexOf(common));
      const lifted: Module = mine[mine.length - 1]!;
      const target: Module = wide[wide.length - 1]!;
      const liftedDeps = lifted.depends_on.map(resolveVal);
      if ((lifted !== mod || target !== dep) && !liftedDeps.includes(target)) {
        found.push([
          name,
          `depends on ${graph.nameOf.get(dep)}, so ${graph.nameOf.get(lifted)} must depend on ${graph.nameOf.get(target)}: a dependency between parts shows one level up`,
        ]);
      }
    }
  }
  return found;
}

function checkRequirements(graph: Graph): Array<[string, ProblemMessage]> {
  const found: Array<[string, ProblemMessage]> = [];
  for (const obj of graph.objs) {
    const name = graph.nameOf.get(obj)!;
    if (
      obj instanceof Story &&
      !(graph.inn.get(obj) ?? []).some((o) => o instanceof Criterion && resolveVal(o.of) === obj)
    ) {
      found.push([name, "has no criterion: say how one observes it is met"]);
    }
    if (obj instanceof Criterion && resolveVal(obj.of) === null && !obj.provisional) {
      found.push([name, "belongs to no story; only a provisional criterion may wait for one"]);
    }
    if (obj instanceof Feature && resolveVal(obj.parent) === null && !obj.serves.length) {
      found.push([name, "is a top-level feature serving no goal"]);
    }
  }
  return found;
}

function checkUnattached(graph: Graph): Array<[string, ProblemMessage]> {
  const placed = (o: KnowledgeObject): boolean =>
    o instanceof Module || (o.constructor as typeof KnowledgeObject).anywhere || graph.home.has(o);

  const found: Array<[string, ProblemMessage]> = [];
  for (const obj of graph.objs) {
    if (obj instanceof Premise || placed(obj)) continue;
    const seen = new Set<KnowledgeObject>([obj]);
    const queue: KnowledgeObject[] = [obj];
    let hit = false;
    while (queue.length && !hit) {
      const cur = queue.pop()!;
      for (const o of graph.near.get(cur) ?? []) {
        if (!seen.has(o) && !(o instanceof Premise)) {
          seen.add(o);
          if (placed(o)) {
            hit = true;
            break;
          }
          queue.push(o);
        }
      }
    }
    if (!hit) {
      found.push([
        graph.nameOf.get(obj)!,
        "belongs to no module: no relation but a trace joins it, even through other objects, to a module or a system-wide object",
      ]);
    }
  }
  return found;
}

function checkSatisfied(graph: Graph): Array<[string, ProblemMessage]> {
  if (!graph.objs.some((o) => o instanceof Feature)) return [];
  const met = new Set<KnowledgeObject>();
  for (const o of graph.objs) {
    for (const [, r, t] of graph.edges.get(o) ?? []) {
      if (r === SATISFY) met.add(t);
    }
  }
  const modules = graph.objs.filter((o): o is Module => o instanceof Module);
  const featureMet = (f: Feature): boolean =>
    met.has(f) ||
    (graph.inn.get(f) ?? []).some(
      (o) =>
        (o instanceof Story && resolveVal(o.of) === f && met.has(o)) ||
        (o instanceof Feature && resolveVal(o.parent) === f && featureMet(o)),
    );

  const found: Array<[string, ProblemMessage]> = [];
  for (const a of modules) {
    if (resolveVal(a.parent) === null && ![...graph.within(a)].some((m) => m.satisfies.length > 0)) {
      found.push([
        graph.nameOf.get(a)!,
        "satisfies nothing: name in `satisfies` the features or qualities it, or a part of it, is responsible for",
      ]);
    }
  }
  for (const f of graph.objs) {
    if (f instanceof Feature && !featureMet(f)) {
      found.push([graph.nameOf.get(f)!, "no module satisfies it, one of its stories, or a sub-feature"]);
    }
  }
  for (const s of graph.objs) {
    if (s instanceof Scenario && !s.serves.length) {
      found.push([
        graph.nameOf.get(s)!,
        "serves nothing: name in `serves` the stories, qualities or features this scenario exists for",
      ]);
    }
  }
  return found;
}

function checkGuideNames(graph: Graph): Array<[string, ProblemMessage]> {
  const names = new Map<string, string[]>();
  for (const o of graph.objs) {
    if (o instanceof Guide) {
      const short = shortGuideName(o);
      const list = names.get(short) ?? [];
      list.push(graph.nameOf.get(o)!);
      names.set(short, list);
    }
  }
  const found: Array<[string, ProblemMessage]> = [];
  for (const [short, full] of names.entries()) {
    if (full.length > 1) {
      found.push([full[0]!, `shares the guide name ${short} with ${full.slice(1).join(", ")}`]);
    }
  }
  return found;
}

function checkReasonStructure(
  graph: Graph,
  project: Project,
): [Array<[string, ProblemMessage]>, Array<[string, ProblemMessage]>] {
  const cited = new Map<KnowledgeObject, Set<KnowledgeObject>>();
  const parts = new Map<KnowledgeObject, KnowledgeObject[]>();

  for (const obj of graph.objs) {
    const cls = obj.constructor as typeof KnowledgeObject;
    const set = new Set<KnowledgeObject>();
    for (const [f, r, t] of graph.edges.get(obj) ?? []) {
      if (r === RESTS_ON && cls.reasoned && f === cls.reasoned) {
        set.add(t);
      }
      if (f === "refines") {
        const list = parts.get(t) ?? [];
        list.push(obj);
        parts.set(t, list);
      }
    }
    cited.set(obj, set);
  }

  const withinNeed = (need: KnowledgeObject): Set<KnowledgeObject> => {
    const out = new Set<KnowledgeObject>();
    for (const part of parts.get(need) ?? []) {
      out.add(part);
      for (const sub of withinNeed(part)) out.add(sub);
    }
    return out;
  };

  const label = (o: KnowledgeObject): string => graph.nameOf.get(o)!;
  const carried = new Map<KnowledgeObject, KnowledgeObject[]>();
  for (const [obj, targets] of cited.entries()) {
    for (const t of targets) {
      const list = carried.get(t) ?? [];
      list.push(obj);
      carried.set(t, list);
    }
  }

  const failed: Array<[string, ProblemMessage]> = [];
  const warned: Array<[string, ProblemMessage]> = [];

  for (const [target, dependents] of carried.entries()) {
    if (parts.has(target)) {
      const subParts = withinNeed(target);
      for (const dep of dependents) {
        const depCited = cited.get(dep)!;
        const named = [...depCited].filter((x) => subParts.has(x)).sort((a, b) => cmpStr(label(a), label(b)));
        failed.push([
          label(dep),
          named.length
            ? `names ${label(target)} and its part ${label(named[0]!)}: drop ${label(target)}`
            : `names ${label(target)}, which is refined into ${parts.get(target)!.map(label).join(", ")}: name the part it rests on`,
        ]);
      }
    }
    if (project.reason_limit !== null && dependents.length > project.reason_limit) {
      const kinds = new Map<string, number>();
      for (const dep of dependents) {
        const k = dep.constructor.name;
        kinds.set(k, (kinds.get(k) ?? 0) + 1);
      }
      const mix = [...kinds.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([k, n]) => `${n} ${k}`)
        .join(", ");
      warned.push([
        label(target),
        `${dependents.length} objects name it as their reason (${mix}), more than the ${project.reason_limit} a reason may carry, so it is probably several dimensions: ` +
          (target instanceof Goal || target instanceof Quality
            ? "refine it into one quality for each, and move each dependent to the one it rests on"
            : "give each dependent the reason it really rests on"),
      ]);
    }
  }

  return [failed, warned];
}

async function evaluate(
  graph: Graph,
  project: Project,
  limitSeconds: number | null,
  size: number,
): Promise<[Array<[string, ProblemMessage]>, Array<[string, ProblemMessage]>]> {
  const prevCache = runCache;
  const prevProj = currentProject;
  const prevGraph = currentGraph;
  runCache = { scans: new Map() };
  currentProject = project;
  currentGraph = graph;
  try {
    const found: Array<[string, ProblemMessage]> = [
      ...graph.naming,
      ...checkStructure(graph),
      ...checkRequirements(graph),
      ...checkGuideNames(graph),
      ...checkJoins(graph),
      ...checkUnattached(graph),
      ...checkSatisfied(graph),
    ];
    const [reasonFailed, warned] = checkReasonStructure(graph, project);
    found.push(...reasonFailed);

    for (const obj of graph.objs) {
      const name = graph.nameOf.get(obj)!;
      const cls = obj.constructor as typeof KnowledgeObject;
      for (const p of sentenceProblems(obj)) found.push([name, p]);
      const [cItems] = await runMethod(obj, "check", limitSeconds);
      for (const p of cItems) found.push([name, p]);
      const [wItems, wErr] = await runMethod(obj, "warn", limitSeconds);
      if (wErr) {
        for (const p of wItems) found.push([name, p]);
      } else {
        for (const w of wItems) warned.push([name, w]);
      }
      const objTests = (obj as unknown as { tests?: readonly string[] }).tests;
      if (!(obj instanceof Criterion) && Array.isArray(objTests) && objTests.length > 0) {
        for (const p of checkTests(objTests, false)) found.push([name, p]);
      }
      if (obj instanceof Scenario) {
        for (const [f, , target] of graph.edges.get(obj) ?? []) {
          if (
            f === "serves" &&
            !(target instanceof Goal) &&
            !(target instanceof Feature) &&
            !(target instanceof Story) &&
            !(target instanceof Quality)
          ) {
            found.push([
              name,
              `serves ${graph.nameOf.get(target)}: a Scenario's \`serves\` names only a Goal, Feature, Story or Quality`,
            ]);
          }
        }
      }
      const reasonedField = cls.reasoned;
      const reasonedValues = reasonedField
        ? many((obj as unknown as Record<string, unknown>)[reasonedField]).map(resolveVal)
        : [];
      const unknowns = reasonedField === "because" ? reasonedValues.filter((v): v is Unknown => v instanceof Unknown) : [];
      for (const u of unknowns) {
        warned.push([name, u.note ? `reason unknown: ${u.note}` : "reason unknown"]);
      }
      if (
        reasonedField &&
        !cls.class_reason &&
        !unknowns.length &&
        !reasonedValues.some((v) => v instanceof KnowledgeObject)
      ) {
        found.push([
          name,
          `gives no reason: \`${reasonedField}\` references no requirement, fact or other object, and its class gives none`,
        ]);
      }
      if (cls.collect && !(graph.inn.get(obj)?.length)) {
        found.push([name, "nothing references it, so it leaves (Git keeps it)"]);
      }
    }

    found.push(...checkCycles(graph));

    const docRules = graph.objs.filter((o): o is EveryFileIsDocument => o instanceof EveryFileIsDocument);
    const [exact, prefixes] = knownDocuments();
    const looseDocs = projectFiles().filter(
      (p) =>
        globMatch(p, "**/*.md") &&
        !exact.has(p) &&
        !prefixes.some((pre) => p.startsWith(pre)) &&
        !docRules.some((r) => many(r.glob).some((g) => globMatch(p, g))),
    );
    if (looseDocs.length) {
      const noun = looseDocs.length === 1 ? "file matches" : "files match";
      found.push([
        "structure",
        `${looseDocs.length} ${noun} **/*.md and no Document or Generated names them, first: ${looseDocs.slice(0, 3).join(", ")}`,
      ]);
    }

    if (isFile("AGENTS.md") && !readText("AGENTS.md").split(/\s+/).filter(Boolean).join(" ").includes(BRIEFING_RULE)) {
      found.push([
        "structure",
        `AGENTS.md lacks the reading rule for the briefing command: import \`BRIEFING_RULE\` from the meta-code and render it beside the command (${BRIEFING_RULE})`,
      ]);
    }

    const answered = new Set<number>();
    const covered = new Set<number>();
    for (const o of graph.objs) {
      for (const c of (o.constructor as typeof KnowledgeObject).chapter) answered.add(c);
      if (o instanceof Document) {
        for (const c of o.unmigrated) covered.add(c);
      }
    }
    for (let n = 1; n <= 12; n++) {
      if (!answered.has(n) && !covered.has(n)) {
        found.push(["structure", `arc42 chapter ${n} has no object`]);
      }
    }
    const govCovered = new Set<GovernanceKind>();
    for (const o of graph.objs) {
      const k = governanceKindOf(o);
      if (k !== null) govCovered.add(k);
    }
    for (const k of GOVERNANCE_KIND_LIST) {
      if (!govCovered.has(k)) {
        found.push(["structure", `governance kind ${k.value} has no object`]);
      }
    }
    if (size > project.budget) {
      found.push(["structure", `first layer is ${size} tokens, over the budget of ${project.budget}`]);
    }
    const legacyDetail = new Set<string>();
    for (const obj of graph.objs) {
      let ctor: any = obj.constructor;
      while (ctor && ctor !== KnowledgeObject && ctor !== Object) {
        if (
          Object.prototype.hasOwnProperty.call(ctor.prototype, "detail") &&
          typeof ctor.prototype.detail === "function"
        ) {
          legacyDetail.add(ctor.name);
        }
        ctor = Object.getPrototypeOf(ctor);
      }
    }
    for (const clsName of [...legacyDetail].sort(cmpStr)) {
      found.push([
        "structure",
        `${clsName} defines \`detail()\`, which is replaced by \`binding()\` for \`where\` and \`show <name>\` for full fields`,
      ]);
    }
    if (project.where_budget !== null) {
      const parents = new Set<KnowledgeObject>();
      for (const m of graph.objs) {
        if (m instanceof Module && m.parent !== null) {
          const p = resolveVal(m.parent);
          if (p instanceof KnowledgeObject) parents.add(p);
        }
      }
      const over: Array<[number, string]> = [];
      for (const m of graph.objs) {
        if (m instanceof Module && !parents.has(m)) {
          const [printed] = renderWhereFor(graph, m);
          const tokens = estimateTokens(printed);
          if (tokens > project.where_budget) {
            over.push([tokens, graph.nameOf.get(m)!]);
          }
        }
      }
      if (over.length) {
        over.sort((a, b) => b[0] - a[0] || cmpStr(a[1], b[1]));
        const [worstTokens, worstName] = over[0]!;
        const noun = over.length === 1 ? "module" : "modules";
        warned.push([
          "structure",
          `${over.length} ${noun} over the where budget of ${project.where_budget.toLocaleString("en-US")}, worst: ${worstName} (${worstTokens.toLocaleString("en-US")})`,
        ]);
      }
    }

    warned.sort((a, b) => cmpStr(a[0], b[0]) || cmpStr(a[1], b[1]));
    return [found, warned];
  } finally {
    runCache = prevCache;
    currentProject = prevProj;
    currentGraph = prevGraph;
  }
}

export async function problems(
  graph: Graph,
  project: Project,
  limitSeconds: number | null,
  size: number,
): Promise<Array<[string, ProblemMessage]>> {
  return (await evaluate(graph, project, limitSeconds, size))[0];
}

// --- Output ------------------------------------------------------------------------------------------------------

function estimateTokens(text: string): number {
  return Math.ceil(utf8Bytes(text) / 4);
}

function objectLine(graph: Graph, obj: KnowledgeObject): string {
  const t = obj.tag();
  const tag = t ? ` [${t}]` : "";
  return `- ${graph.nameOf.get(obj)}${tag}: ${obj.summary}`;
}

export function first_layer(graph: Graph, project: Project): string {
  const out: string[] = [`# ${project.name}: briefing`];
  const full = graph.objs
    .filter((o) => (o.constructor as typeof KnowledgeObject).full)
    .sort(
      (a, b) =>
        (a instanceof Goal ? 0 : 1) - (b instanceof Goal ? 0 : 1) ||
        cmpStr(a.constructor.name, b.constructor.name) ||
        cmpStr(graph.nameOf.get(a)!, graph.nameOf.get(b)!),
    );
  let shown: Function | null = null;
  for (const obj of full) {
    if (obj.constructor !== shown) {
      shown = obj.constructor;
      out.push("", `## ${shown.name}`);
    }
    out.push("", `### ${graph.nameOf.get(obj)}`, obj.summary, ...obj.prose().filter((p) => p.trim().length > 0));
  }

  const kinds = [...KNOWN_CLASSES].filter(
    (c) => c !== KnowledgeObject && Object.prototype.hasOwnProperty.call(c, "question"),
  ).length;

  const members = new Map<Module | null, KnowledgeObject[]>();
  for (const obj of graph.objs) {
    const areas = graph.areas(obj);
    const targets: Array<Module | null> = areas.length
      ? areas
      : obj instanceof Premise || isGovernanceObject(obj)
        ? []
        : [null];
    for (const area of targets) {
      const list = members.get(area) ?? [];
      list.push(obj);
      members.set(area, list);
    }
  }

  out.push("", "## Areas");
  const sortedAreas = [...members.entries()]
    .filter((entry): entry is [Module, KnowledgeObject[]] => entry[0] !== null)
    .sort((a, b) => cmpStr(graph.nameOf.get(a[0])!, graph.nameOf.get(b[0])!));
  for (const [a, m] of sortedAreas) {
    out.push(`- ${graph.nameOf.get(a)} (${m.length}): ${a.summary}`);
  }
  if (members.has(null)) {
    out.push(`- ${NAMELESS} (${members.get(null)!.length}): architectural objects that touch no module`);
  }

  const cmd = project.command;
  out.push(
    "",
    "## Ask further",
    `- a file or a symptom in hand: \`${cmd} where <path>\` names the module that owns the file and what binds a change to it, each rule and rejected option in full`,
    `- a module name: \`${cmd} area <module>\``,
    `- an object name: \`${cmd} show <name>\` prints every field and relation of one object in full`,
    `- every object of a class: \`${cmd} list <Class>\``,
    `- what rests on a premise: \`${cmd} chain <name> [depth]\` (a tree), or \`dependents <name>\` (flat, with distance)`,
    `- \`help\` describes every command; \`check\` runs every check; \`types\` lists the ${kinds} classes of object, each with its question, its object count and its fields`,
  );
  if (graph.objs.some((o) => o instanceof Feature || o instanceof Story || o instanceof Criterion)) {
    out.splice(
      out.length - 1,
      0,
      `- what the product must do: \`${cmd} requirements [situation]\` prints features, stories and criteria, each with how it is verified`,
    );
  }
  if (graph.objs.some((o) => isGovernanceObject(o))) {
    out.splice(
      out.length - 1,
      0,
      `- how this repository and its knowledge are governed: \`${cmd} governance [kind]\` prints standards, placements, rules and managed files`,
    );
  }
  out.splice(
    out.length - 1,
    0,
    `- what to do at one moment of a task: \`${cmd} guide <name>\` reads the standards skill's guides (\`coding\` before you design or change code or recommend a change to an interface, \`defects\` when behaviour differs from what is expected, \`reporting\` before you report) and this project's own, which \`list Guide\` names`,
  );
  return out.join("\n");
}

export async function warnings(
  graph: Graph,
  limitSeconds: number | null = null,
): Promise<Array<[string, ProblemMessage]>> {
  const out: Array<[string, ProblemMessage]> = [];
  for (const obj of graph.objs) {
    const [wItems, wErr] = await runMethod(obj, "warn", limitSeconds);
    if (!wErr) {
      for (const w of wItems) out.push([graph.nameOf.get(obj)!, w]);
    }
  }
  return out.sort((a, b) => cmpStr(a[0], b[0]) || cmpStr(a[1], b[1]));
}

function tally(found: ReadonlyArray<readonly [string, string]>, label: string): string {
  const counts = new Map<string, number>();
  for (const [subject] of found) {
    counts.set(subject, (counts.get(subject) ?? 0) + 1);
  }
  const shown = [...counts.entries()]
    .sort((a, b) => cmpStr(a[0], b[0]))
    .map(([s, n]) => `${s} (${n})`);
  const more = shown.length > 10 ? `, +${shown.length - 10} more` : "";
  return `${found.length} ${label}: ${shown.slice(0, 10).join(", ")}${more}`;
}

export function health(
  found: ReadonlyArray<readonly [string, string]>,
  warned: ReadonlyArray<readonly [string, string]> = [],
): string {
  if (!found.length && !warned.length) return "clean";
  const head = found.length ? `${tally(found, "failing")}. Run \`check\` for the details.` : "no failures";
  return [head, ...warned.map(([subject, note]) => `warning: ${subject}: ${note}`)].join("\n");
}

function requirementTree(graph: Graph, situation: KnowledgeObject | null = null): string[] {
  if (situation !== null && !(situation instanceof Situation)) {
    failCli(`not a situation: ${graph.nameOf.get(situation)}`);
  }

  const kids = <T extends KnowledgeObject>(
    cls: abstract new (init: any) => T,
    attr: string,
    owner: KnowledgeObject,
  ): T[] =>
    graph.objs.filter(
      (o): o is T => o instanceof cls && resolveVal((o as unknown as Record<string, unknown>)[attr]) === owner,
    );

  const renderStory = (s: Story, indent: string): string[] => {
    const users = many(s.user)
      .map(resolveVal)
      .filter((u): u is KnowledgeObject => u instanceof KnowledgeObject);
    const agents = many(s.agent)
      .map(resolveVal)
      .filter((a): a is KnowledgeObject => a instanceof KnowledgeObject);
    let who: string;
    if (users.length && agents.length) {
      who = `${users.map((u) => graph.nameOf.get(u)).join(", ")} or ${agents.map((a) => graph.nameOf.get(a)).join(", ")}`;
    } else if (agents.length) {
      const acts: KnowledgeObject[] = [];
      const seen = new Set<KnowledgeObject>();
      for (const a of agents) {
        if (a instanceof Agent) {
          for (const rawU of many(a.acts_for)) {
            const u = resolveVal(rawU);
            if (u instanceof KnowledgeObject && !seen.has(u)) {
              seen.add(u);
              acts.push(u);
            }
          }
        }
      }
      who = `${agents.map((a) => graph.nameOf.get(a)).join(", ")} for ${acts.map((u) => graph.nameOf.get(u)).join(", ")}`;
    } else {
      who = users.map((u) => graph.nameOf.get(u)).join(", ");
    }
    const sit = resolveVal(s.situation);
    const where = sit instanceof KnowledgeObject ? `; in ${graph.nameOf.get(sit)}` : "";
    const lines = [`${indent}- ${graph.nameOf.get(s)}: ${s.summary} (as ${who}${where})`];
    for (const c of kids(Criterion, "of", s)) {
      lines.push(`${indent}  ${objectLine(graph, c)}`);
    }
    return lines;
  };

  const renderFeature = (f: Feature, indent: string): string[] => {
    const stories = kids(Story, "of", f).filter(
      (x) => situation === null || resolveVal(x.situation) === situation,
    );
    const below = kids(Feature, "parent", f).flatMap((sub) => renderFeature(sub, indent + "  "));
    if (situation !== null && !stories.length && !below.length) return [];
    return [
      `${indent}${objectLine(graph, f)}`,
      ...stories.flatMap((x) => renderStory(x, indent + "  ")),
      ...below,
    ];
  };

  const out: string[] = [`## Requirements${situation ? " in " + graph.nameOf.get(situation) : ""}`];
  for (const f of graph.objs) {
    if (f instanceof Feature && resolveVal(f.parent) === null) {
      out.push(...renderFeature(f, ""));
    }
  }
  const loose = graph.objs.filter((c): c is Criterion => c instanceof Criterion && resolveVal(c.of) === null);
  if (loose.length && situation === null) {
    out.push("", "## Criteria in no story", ...loose.map((c) => objectLine(graph, c)));
  }
  return out;
}

function governanceView(graph: Graph, project: Project, kind: GovernanceKind | null = null): string[] {
  const title = `# ${project.name}: governance${kind ? ` (${kind.value})` : ""}`;
  const out: string[] = [title];
  const standards = graph.objs.filter(
    (o): o is Standard => o instanceof Standard && (kind === null || o.kind === kind),
  );
  const placements = graph.objs.filter(
    (o): o is Placement => o instanceof Placement && (kind === null || kind === GovernanceKind.LAYOUT),
  );
  const rules = graph.objs.filter(
    (o): o is Rule =>
      o instanceof Rule && (kind === null || (o.kind ?? (o.constructor as typeof Rule).class_kind) === kind),
  );
  const managed = graph.objs.filter(
    (o): o is Generated | Document => (o instanceof Generated || o instanceof Document) && kind === null,
  );
  if (standards.length) {
    out.push("", "## Standard");
    for (const o of standards) {
      out.push(objectLine(graph, o), `  ${o.rule}`);
    }
  }
  if (placements.length) {
    out.push("", "## Placement");
    for (const o of placements) {
      out.push(objectLine(graph, o));
      if (o.rule) out.push(`  ${o.rule}`);
    }
  }
  if (rules.length) {
    out.push("", "## Rule");
    for (const o of rules) {
      out.push(objectLine(graph, o));
    }
  }
  if (managed.length) {
    out.push("", "## Managed files");
    for (const o of managed) {
      out.push(`- ${graph.nameOf.get(o)} [${o.path}]: ${o.summary}`);
    }
  }
  if (out.length === 1) {
    out.push("(none)");
  }
  return out;
}

function renderChain(graph: Graph, start: KnowledgeObject, depth: number): string[] {
  const out = [objectLine(graph, start).replace(/^- /, "")];
  const seen = new Set<KnowledgeObject>([start]);

  const walk = (obj: KnowledgeObject, level: number): void => {
    if (level === depth) return;
    const deps = [...(graph.inn.get(obj) ?? [])].sort((a, b) =>
      cmpStr(graph.nameOf.get(a)!, graph.nameOf.get(b)!),
    );
    for (const dep of deps) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      const fieldSet = new Set<string>();
      for (const [k, , t] of graph.edges.get(dep) ?? []) {
        if (t === obj) fieldSet.add(k);
      }
      const fields = [...fieldSet].join(",");
      const codePoints = [...dep.summary];
      const summary = codePoints.length <= 90 ? dep.summary : codePoints.slice(0, 87).join("") + "...";
      out.push(`${"  ".repeat(level + 1)}${fields} <- ${graph.nameOf.get(dep)}: ${summary}`);
      walk(dep, level + 1);
    }
  };

  walk(start, 0);
  return out;
}

function renderArea(graph: Graph, area: Module): [KnowledgeObject[], string] {
  const uses = (graph.inn.get(area) ?? []).filter(
    (m): m is Module => m instanceof Module && m.depends_on.map(resolveVal).includes(area),
  );
  const parts = graph.objs.filter((m): m is Module => m instanceof Module && resolveVal(m.parent) === area);
  const names = (mods: readonly KnowledgeObject[]): string => mods.map((m) => graph.nameOf.get(m)).join(", ");
  const deps = area.depends_on.map(resolveVal).filter((m): m is KnowledgeObject => m instanceof KnowledgeObject);

  const lines: string[] = [`## Area ${graph.nameOf.get(area)}: ${area.summary}`, ...area.binding()];
  if (deps.length) lines.push(`Depends on: ${names(deps)}`);
  if (uses.length) lines.push(`Used by: ${names(uses)}`);
  if (parts.length) {
    lines.push("", `### Parts (${parts.length})`, ...parts.map((m) => objectLine(graph, m)));
  }
  return [graph.members(area), lines.join("\n")];
}

function renderGroup(
  graph: Graph,
  objs: readonly KnowledgeObject[],
  heading: string,
  binding = false,
  weigh: Map<string, [string, number]> | null = null,
): string[] {
  const byClass = new Map<string, KnowledgeObject[]>();
  for (const obj of objs) {
    const k = obj.constructor.name;
    const list = byClass.get(k) ?? [];
    list.push(obj);
    byClass.set(k, list);
  }
  const out: string[] = [heading];
  // Who the module serves comes first, so a reader who stops early has still seen it.
  const actorFirst = (group: readonly KnowledgeObject[]): number => (group[0] instanceof Actor ? 0 : 1);
  for (const [name, group] of [...byClass.entries()].sort(
    (a, b) => actorFirst(a[1]) - actorFirst(b[1]) || cmpStr(a[0], b[0]),
  )) {
    out.push("", `### ${name} (${group.length})`);
    for (const obj of group) {
      const first = out.length;
      out.push(objectLine(graph, obj));
      if (binding && !(obj instanceof Module)) {
        for (const d of obj.binding()) {
          for (const line of d.split(/\r?\n/)) {
            out.push("  " + line);
          }
        }
      }
      if (weigh !== null) {
        let size = 0;
        for (let i = first; i < out.length; i++) {
          size += utf8Bytes(out[i]!) + 1;
        }
        weigh.set(graph.nameOf.get(obj)!, [name, size]);
      }
    }
  }
  return out;
}

function renderWhereFor(graph: Graph, part: Module): [string, Map<string, [string, number]>, string] {
  const [baseMembers, heading] = renderArea(graph, part);
  const up = aboveModules(part);
  const members = [...baseMembers];
  const memberSet = new Set<KnowledgeObject>(members);
  for (const m of up) {
    for (const o of [...(graph.out.get(m) ?? []), ...(graph.inn.get(m) ?? [])]) {
      if (!(o instanceof Module) && (o.constructor as typeof KnowledgeObject).cascades && !memberSet.has(o)) {
        memberSet.add(o);
        members.push(o);
      }
    }
  }
  const within = up.map((m) => graph.nameOf.get(m)).join(" < ");
  const weighed = new Map<string, [string, number]>();
  const printed = renderGroup(graph, members, heading, true, weighed).join("\n");
  return [printed, weighed, within];
}

const QUALITY_KIND_VALUES = new Set<unknown>(Object.values(QualityKind));
const GOVERNANCE_KIND_VALUES = new Set<unknown>(GOVERNANCE_KIND_LIST);

function isElementValue(v: unknown): boolean {
  return (
    v instanceof Point ||
    v instanceof Step ||
    v instanceof Case ||
    v instanceof Question ||
    v instanceof Rejected ||
    v instanceof Measure ||
    v instanceof Principle ||
    v instanceof Command ||
    v instanceof Code ||
    v instanceof Unknown
  );
}

function showItem(graph: Graph, raw: unknown): string {
  const v = resolveVal(raw);
  if (v instanceof KnowledgeObject) {
    const name = graph.nameOf.get(v);
    return name ? `${name}: ${v.summary}` : v.summary;
  }
  if (v instanceof Rejected) return `${v.option} (${v.why})`;
  if (v instanceof Unknown) return v.note ? `unknown: ${v.note}` : "unknown";
  if (v instanceof Measure) {
    const unit = v.unit ? ` ${v.unit}` : "";
    const method = v.method ? ` (${v.method})` : "";
    return `${v.what}: ${v.value}${unit}${method}`;
  }
  if (v instanceof Point) {
    if (v.why !== null && v.why !== undefined) {
      const w = resolveVal(v.why);
      const why = w instanceof KnowledgeObject && graph.nameOf.has(w) ? graph.nameOf.get(w)! : String(w);
      return `${v.claim} — ${why}`;
    }
    return v.claim;
  }
  if (v instanceof Step) {
    if (v.how !== null && v.how !== undefined) {
      const h = resolveVal(v.how);
      const how = h instanceof KnowledgeObject && graph.nameOf.has(h) ? graph.nameOf.get(h)! : String(h);
      return `${v.do} — ${how}`;
    }
    return v.do;
  }
  if (v instanceof Case) return `when ${v.when}: ${v.do}`;
  if (v instanceof Question) return v.ask;
  if (v instanceof Principle) return v.claim;
  if (v instanceof Command) return `\`${v.line}\``;
  if (v instanceof Code) {
    const lines = typeof v.lines === "string" ? [v.lines] : [...v.lines];
    return `[${v.language}] ${lines.length} lines`;
  }
  if (typeof v === "boolean") return v ? "true" : "false";
  if (QUALITY_KIND_VALUES.has(v)) return (v as QualityKind).name;
  if (GOVERNANCE_KIND_VALUES.has(v)) return (v as GovernanceKind).name;
  return String(v);
}

function renderShow(graph: Graph, obj: KnowledgeObject): string[] {
  const cls = obj.constructor as typeof KnowledgeObject;
  const chapter = cls.chapter.length ? `, arc42 ${cls.chapter.join(", ")}` : "";
  const out: string[] = [`## ${graph.nameOf.get(obj)} (${cls.name}${chapter})`, obj.summary];
  if (obj.tag()) out.push(`tag: ${obj.tag()}`);
  const schema = collectSchema(cls);
  const rec = obj as unknown as Record<string, unknown>;
  for (const fieldName of Object.keys(schema)) {
    if (fieldName === "summary") continue;
    const val = rec[fieldName];
    if (Array.isArray(val)) {
      if (!val.length) continue;
      out.push(`${fieldName}:`);
      for (const item of val) out.push(`  - ${showItem(graph, item)}`);
    } else if (
      typeof val === "object" &&
      val !== null &&
      !(val instanceof KnowledgeObject) &&
      !isElementValue(val) &&
      !QUALITY_KIND_VALUES.has(val)
    ) {
      const keys = Object.keys(val as Record<string, unknown>).sort(cmpStr);
      if (!keys.length) continue;
      out.push(`${fieldName}:`);
      for (const k of keys) {
        out.push(`  - ${k}: ${showItem(graph, (val as Record<string, unknown>)[k])}`);
      }
    } else {
      const v = resolveVal(val);
      if (v === null || v === undefined || v === "" || v === false) continue;
      out.push(`${fieldName}: ${showItem(graph, v)}`);
    }
  }
  const deps = [...(graph.inn.get(obj) ?? [])].sort((a, b) =>
    cmpStr(graph.nameOf.get(a)!, graph.nameOf.get(b)!),
  );
  if (deps.length) {
    const more = deps.length > 10 ? `, +${deps.length - 10} more` : "";
    out.push(`referenced by (${deps.length}): ${deps.slice(0, 10).map((d) => graph.nameOf.get(d)).join(", ")}${more}`);
  }
  return out;
}

function overBudgetWarning(
  printed: string,
  weighed: Map<string, [string, number]>,
  budget: number | null,
): string[] {
  const tokens = estimateTokens(printed);
  if (budget === null || tokens <= budget) return [];
  const byClass = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const [, [cls, size]] of weighed.entries()) {
    byClass.set(cls, (byClass.get(cls) ?? 0) + size);
    counts.set(cls, (counts.get(cls) ?? 0) + 1);
  }
  const kb = (n: number): string => `${(n / 1000).toFixed(1)} KB`;
  const classes = [...byClass.keys()].sort((a, b) => byClass.get(b)! - byClass.get(a)!).slice(0, 3);
  const topObjects = [...weighed.keys()].sort((a, b) => weighed.get(b)![1] - weighed.get(a)![1]).slice(0, 3);
  return [
    "",
    `warning: this output is ${kb(utf8Bytes(printed))} (about ${tokens.toLocaleString("en-US")} tokens), over the project's where budget of ${budget.toLocaleString("en-US")}.`,
    "  largest classes: " + classes.map((c) => `${c} ${kb(byClass.get(c)!)} (${counts.get(c)})`).join(", "),
    "  longest objects: " + topObjects.map((n) => `${n} ${kb(weighed.get(n)![1])}`).join(", "),
    "  A reader who cannot take all of this in should not edit here blind: shorten the longest objects your change touches, tell the user which remain, and do not raise the budget to silence this.",
  ];
}

function formatParameters(schema: SchemaRecord): string {
  return Object.entries(schema)
    .map(([name, spec]) => `${name}${spec.optional ? "?" : ""}`)
    .join(", ");
}

function formatRelationLine(cls: Function): string[] {
  const declared = collectRelations(cls);
  const entries = Object.entries(declared);
  return entries.length
    ? [`  relations: ${entries.map(([k, r]) => `${k} (${r.value})`).join(", ")}`]
    : [];
}

export function describe_types(): string {
  const out: string[] = [];
  const sortedClasses = [...KNOWN_CLASSES]
    .filter((c) => c !== KnowledgeObject && !Object.prototype.hasOwnProperty.call(c, "_synthetic"))
    .sort((a, b) => cmpStr(a.name, b.name));

  for (const cls of sortedClasses) {
    const flags: string[] = [];
    if (cls.full) flags.push("full");
    if (cls.collect) flags.push("collect");
    if (cls.acyclic) flags.push("acyclic");
    if (cls.reasoned) flags.push(`reasoned by ${cls.reasoned}`);
    if (cls.anywhere) flags.push("anywhere");
    if (!cls.cascades) flags.push("does not cascade");
    if (getAbstractMethods(cls).length > 0) flags.push("abstract");
    const fields = formatParameters(collectSchema(cls));
    const chapter = cls.chapter.length ? ` [arc42 ${cls.chapter.join(", ")}]` : "";
    out.push(
      `${cls.name}${chapter}${flags.length ? ` (${flags.join(", ")})` : ""}`,
      `  ${cls.question}`,
      `  parameters: ${fields}  (? = optional)`,
      ...formatRelationLine(cls),
    );
  }
  for (const el of ELEMENTS) {
    out.push(
      `${el.name} (element)`,
      `  ${el.doc}`,
      `  parameters: ${formatParameters(el.ownSchema)}  (? = optional)`,
      ...formatRelationLine(el),
    );
  }
  for (const [relation, pairs] of JOINS.entries()) {
    out.push(`${relation.value} (relation)`);
    for (const [s, t] of pairs) {
      out.push(`  ${sideNames(s)} -> ${sideNames(t)}`);
    }
  }
  return out.join("\n");
}

// --- The runner --------------------------------------------------------------------------------------------------

function relativeToRoot(filename: string): string {
  const abs = safeRealpath(filename);
  const rel = toPosix(pathMod.relative(ROOT, abs));
  return rel.startsWith("..") ? filename : rel;
}

function formatImportError(err: unknown): string {
  const e = err as { constructor?: { name?: string }; message?: string; stack?: string };
  const eName = e?.constructor?.name ?? "Error";
  const eMsg = e?.message ?? String(err);
  let where = "";
  const stack = e?.stack ?? "";
  const frameMatches = [...stack.matchAll(/(?:file:\/\/\/[^\s):]+|\/[^\s):]+):(\d+)(?::\d+)?/g)];
  for (let i = 0; i < frameMatches.length; i++) {
    const m = frameMatches[i]!;
    const rawBlock = m[0]!;
    const lineNo = m[1]!;
    const rawFile = rawBlock.slice(0, rawBlock.indexOf(`:${lineNo}`));
    const absFile = rawFile.startsWith("file://") ? urlMod.fileURLToPath(rawFile) : rawFile;
    const base = pathMod.basename(absFile);
    const rel = relativeToRoot(absFile);
    if (base !== "_meta.ts" && base !== "main.ts" && rel !== absFile) {
      where = `${rel}:${lineNo}: `;
      break;
    }
  }
  return `IMPORT ERROR, fix this first\n${where}${eName}: ${eMsg}`;
}

function walkKnowledgeModules(dir: string): string[] {
  const out: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => cmpStr(a.name, b.name));
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = pathMod.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkKnowledgeModules(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
      out.push(safeRealpath(full));
    }
  }
  return out;
}

export async function load(project: Project): Promise<Graph> {
  if (!(project instanceof Project)) {
    throw new Error("knowledge/main.ts defines no `project = new Project(...)`");
  }
  const pkgDir = pathMod.dirname(META_FILE);
  const mainFile = safeRealpath(pathMod.join(pkgDir, "main.ts"));
  const files = walkKnowledgeModules(pkgDir).filter((f) => f !== META_FILE && f !== mainFile);
  const bound = new Map<KnowledgeObject, string[]>();

  for (const file of files) {
    const rel = toPosix(pathMod.relative(pkgDir, file)).replace(/\.ts$/, "");
    const modPrefix = (rel.endsWith("/index") ? rel.slice(0, -6) : rel).replace(/\//g, ".");
    const ns = (await import(urlMod.pathToFileURL(file).href)) as Record<string, unknown>;
    for (const [key, val] of Object.entries(ns)) {
      if (typeof val === "function" && val.prototype instanceof KnowledgeObject) {
        registerClassChain(val);
      } else if (val instanceof KnowledgeObject && val._homeFile === file) {
        const list = bound.get(val) ?? [];
        list.push(`${modPrefix}.${key}`);
        bound.set(val, list);
      }
    }
  }

  return new Graph(bound, pathMod.join(pkgDir, "main.ts"));
}

function printLine(text: string): void {
  proc.stdout.write(text + "\n");
}

function failCli(message: string): never {
  proc.stderr.write(message + "\n");
  return proc.exit(1);
}

interface CommandEntry {
  readonly usage: string;
  readonly does: string;
  readonly arity: readonly [number, number];
  readonly run: (graph: Graph, project: Project, args: readonly string[]) => Promise<void> | void;
}

const COMMANDS = new Map<string, CommandEntry>();

function registerCommand(
  usage: string,
  does: string,
  arity: readonly [number, number],
  run: (graph: Graph, project: Project, args: readonly string[]) => Promise<void> | void,
): void {
  const name = usage ? usage.split(" ")[0]! : "";
  COMMANDS.set(name, { usage, does, arity, run });
}

function helpText(): string {
  return [...COMMANDS.values()].map(({ usage, does }) => `${usage || "(none)"}: ${does}`).join("\n");
}

registerCommand(
  "",
  "Prints the first layer: goals and standards in full, the areas, how to ask further, the size against the budget, and the health line.",
  [0, 0],
  async (graph, project) => {
    const layer = first_layer(graph, project);
    const size = estimateTokens(layer);
    const [found, warned] = await evaluate(graph, project, project.check_timeout, size);
    printLine(`${layer}\n\n## Size\nfirst layer: ${size} of ${project.budget} tokens\n\n## Health\n${health(found, warned)}`);
  },
);

registerCommand(
  "check",
  "Lists every failure and then every warning, and exits non-zero when anything fails.",
  [0, 0],
  async (graph, project) => {
    const [found, warned] = await evaluate(graph, project, null, estimateTokens(first_layer(graph, project)));
    const lines = [
      ...found.map(([subject, problem]) => `${subject}: ${problem}`),
      ...warned.map(([subject, note]) => `warning: ${subject}: ${note}`),
    ];
    printLine(lines.length ? lines.join("\n") : "clean");
    proc.exit(found.length ? 1 : 0);
  },
);

registerCommand(
  "types",
  "Lists every class in effect with its question, arc42 chapter, flags and parameters.",
  [0, 0],
  () => {
    printLine(describe_types());
  },
);

registerCommand(
  "render",
  "Writes every rendered file whose content differs from its objects, and names them.",
  [0, 0],
  (graph) => {
    const written: string[] = [];
    for (const obj of graph.objs) {
      if (obj instanceof Generated) {
        const text = obj.render();
        const abs = pathMod.join(ROOT, obj.path);
        if (!pathExists(obj.path) || readText(obj.path) !== text) {
          fs.mkdirSync(pathMod.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, text, "utf-8");
          written.push(obj.path);
        }
      }
    }
    printLine(written.length ? written.map((p) => `wrote ${p}`).join("\n") : "every rendered file is current");
  },
);

registerCommand(
  "guide <name>",
  "Prints a guide as Markdown, named by the last part of its object's name.",
  [1, 1],
  (graph, _project, args) => {
    const guides = graph.objs
      .filter((o): o is Guide => o instanceof Guide)
      .sort((a, b) => cmpStr(shortGuideName(a), shortGuideName(b)));
    const hits = guides.filter((g) => shortGuideName(g) === args[0]);
    if (hits.length === 1) {
      proc.stdout.write(hits[0]!.markdown());
      return;
    }
    const own = guides.map(shortGuideName).join(", ") || "none";
    const standards = standardsDir();
    if (standards === null) {
      failCli(
        `no guide ${args[0]}; guides: ${own}; the standards skill's guides were not found: install it under ` +
          "~/.agents/skills or ~/.claude/skills, or set CCLOVER_STANDARDS to its directory",
      );
    }
    const found = cpMod.spawnSync("python3", ["-m", "knowledge", "guide", args[0]!], {
      cwd: standards,
      encoding: "utf-8",
    });
    if (found.status === 0) {
      proc.stdout.write(found.stdout);
      return;
    }
    const message = found.stderr.trim();
    const cut = message.lastIndexOf("guides: ");
    failCli(`no guide ${args[0]}; guides: ${own}; standards skill guides: ${(cut < 0 ? "" : message.slice(cut + 8)) || "none"}`);
  },
);

registerCommand(
  "requirements [situation]",
  "Prints the features, their stories and the stories' criteria, each tagged with how it is verified; given a situation, only the stories in it.",
  [0, 1],
  (graph, _project, args) => {
    printLine(requirementTree(graph, args.length ? graph.find(args[0]!) : null).join("\n"));
  },
);

registerCommand(
  "governance [kind]",
  "Prints repository governance: standards, placements, automated rules and managed files; given a kind (`layout`, `workflow`, `knowledge`), only that pillar.",
  [0, 1],
  (graph, project, args) => {
    let kind: GovernanceKind | null = null;
    if (args.length) {
      const hit = GOVERNANCE_KIND_LIST.find((k) => k.value === args[0]);
      if (!hit) {
        failCli(
          `unknown governance kind ${args[0]}; kinds: ${GOVERNANCE_KIND_LIST.map((k) => k.value).join(", ")}`,
        );
      }
      kind = hit;
    }
    printLine(governanceView(graph, project, kind).join("\n"));
  },
);

registerCommand(
  "area <module|system>",
  "Prints what a module depends on and what uses it, its parts, and every object belonging to it; `system` prints architectural objects that touch no module.",
  [1, 1],
  (graph, _project, args) => {
    let members: KnowledgeObject[];
    let heading: string;
    if (args[0] === "system") {
      members = graph.objs.filter(
        (o) => !graph.areas(o).length && !(o instanceof Premise) && !isGovernanceObject(o),
      );
      heading = `## Area ${NAMELESS}`;
    } else {
      const area = graph.find(args[0]!);
      if (!(area instanceof Module)) {
        failCli(`not a module: ${args[0]}`);
      }
      [members, heading] = renderArea(graph, area);
    }
    printLine(renderGroup(graph, members, heading).join("\n"));
  },
);

registerCommand(
  "where <path>",
  "Names the module that owns a file and prints its area with each object's binding lines, which is what binds a change to the file.",
  [1, 1],
  (graph, project, args) => {
    const cleanPath = relativeToRoot(args[0]!).replace(/^\.\//, "").replace(/\/+$/, "");
    let bestScore = 0;
    let part: Module | null = null;
    for (const m of graph.objs) {
      if (m instanceof Module) {
        const score = m.owns(cleanPath);
        if (score > bestScore) {
          bestScore = score;
          part = m;
        }
      }
    }
    if (!bestScore || part === null) {
      failCli(`no module owns ${cleanPath}`);
    }
    const [body, weighed, within] = renderWhereFor(graph, part);
    const printed = `${cleanPath} belongs to ${graph.nameOf.get(part)}${within ? `, part of ${within}` : ""}\n${body}`;
    printLine([printed, ...overBudgetWarning(printed, weighed, project.where_budget)].join("\n"));
  },
);

registerCommand(
  "show <name>",
  "Prints every field, relation and dependent count of one object in full.",
  [1, 1],
  (graph, _project, args) => {
    printLine(renderShow(graph, graph.find(args[0]!)).join("\n"));
  },
);

registerCommand(
  "list <class>",
  "Prints every object of a class, one line each.",
  [1, 1],
  (graph, _project, args) => {
    const classes = [...KNOWN_CLASSES].filter(
      (c) => c !== KnowledgeObject && !Object.prototype.hasOwnProperty.call(c, "_synthetic"),
    );
    const cls = classes.find((c) => c.name === args[0]);
    if (!cls) {
      failCli(`no class ${args[0]}; classes: ${classes.map((c) => c.name).sort(cmpStr).join(", ")}`);
    }
    printLine(
      [
        `## ${cls.name}`,
        ...graph.objs.filter((o) => o instanceof cls).map((o) => objectLine(graph, o)),
      ].join("\n"),
    );
  },
);

registerCommand(
  "dependents <name>",
  "Prints everything resting on an object, directly or not, each with its distance, for judging a change to a premise.",
  [1, 1],
  (graph, _project, args) => {
    const start = graph.find(args[0]!);
    const seen = new Set<KnowledgeObject>([start]);
    const queue: Array<[KnowledgeObject, number]> = [[start, 0]];
    const out: string[] = [`## Dependents of ${graph.nameOf.get(start)}`];
    while (queue.length) {
      const [obj, distance] = queue.shift()!;
      const deps = [...(graph.inn.get(obj) ?? [])].sort((a, b) =>
        cmpStr(graph.nameOf.get(a)!, graph.nameOf.get(b)!),
      );
      for (const dep of deps) {
        if (!seen.has(dep)) {
          seen.add(dep);
          queue.push([dep, distance + 1]);
          out.push(`${distance + 1} ${objectLine(graph, dep)}`);
        }
      }
    }
    printLine(out.join("\n"));
  },
);

registerCommand(
  "chain <name> [depth]",
  "Prints what rests on an object as a tree, through the fields that link them, three levels deep by default.",
  [1, 2],
  (graph, _project, args) => {
    const depth = args.length === 2 ? Number.parseInt(args[1]!, 10) : 3;
    if (Number.isNaN(depth)) failCli(`invalid depth: ${args[1]}`);
    printLine(renderChain(graph, graph.find(args[0]!), depth).join("\n"));
  },
);

registerCommand("help", "Describes every command.", [0, 0], () => {
  printLine(helpText());
});

export async function main(project: Project, argv?: readonly string[]): Promise<void> {
  const rawArgs = argv ?? proc.argv.slice(2);
  const command = rawArgs[0] ?? "";
  const args = rawArgs.slice(1);
  const entry = COMMANDS.get(command);
  if (!entry || args.length < entry.arity[0] || args.length > entry.arity[1]) {
    failCli(`unknown command or arguments; the commands are:\n${helpText()}`);
  }
  let graph: Graph;
  try {
    createdObjects = [];
    bornCounter = 0;
    graph = await load(project);
  } catch (err: unknown) {
    printLine(formatImportError(err));
    return proc.exit(1);
  }
  currentGraph = graph;
  currentProject = project;
  await entry.run(graph, project, args);
  proc.exit(0);
}
