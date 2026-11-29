import { readdirSync, readFileSync, statSync } from "node:fs";
import { posix, resolve, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * D-23 / D-08 / JRN-04: the operator journal stays inside its own boundary. Only the API journal module touches the
 * PaperTrade table, only the app module imports that module, and the public part of the web app neither imports the
 * journal pages nor links to them, except for the release navigation entry that goes through the operator gateway. Every rule is a pure function over a map of sources and is first proven on synthetic cases.
 */

type Files = ReadonlyMap<string, string>;

const API_JOURNAL = "apps/api/src/modules/journal";
const APP_MODULE = "apps/api/src/app.module.ts";
const WEB_JOURNAL_DIRECTORIES = ["apps/web/app/internal/journal", "apps/web/app/internal-api/journal"] as const;
/**
 * The only places outside the journal that may name its address: the operations centre (D-08), plus the release
 * navigation and the gateway entry route it points at (the menu entry requested by the owner on 2026-11-29).
 */
const WEB_LINK_SOURCE = "apps/web/app/internal/operations/page.tsx";
const WEB_LINK_SOURCES: ReadonlySet<string> = new Set([
  WEB_LINK_SOURCE,
  "apps/web/components/release-navigation.tsx",
  "apps/web/app/internal/operations/gateway/route.ts",
]);

/** The Prisma delegate (as a property or a quoted name), the relation field and the table name in SQL or mapped types. */
const PAPER_TRADE_ACCESS: readonly RegExp[] = [/\.paperTrade\b/, /["'`]paperTrade["'`]/, /\bpaperTrades\b/, /["'`]PaperTrade\\?["'`]/];
const API_JOURNAL_IMPORT = /(?:^|\/)modules\/journal(?:\/|$)/;
const WEB_JOURNAL_IMPORT = /(?:^|\/)internal(?:-api)?\/journal(?:\/|$)/;
/** The leading slash is optional so that a relative href is caught; "/internal/journals" is another path. */
const WEB_JOURNAL_LINK = /internal(?:-api)?\/journal(?![\w-])/;

const inside = (path: string, directory: string): boolean => path === directory || path.startsWith(`${directory}/`);
const insideWebJournal = (path: string): boolean => WEB_JOURNAL_DIRECTORIES.some((directory) => inside(path, directory));

const parse = (path: string, source: string): ts.SourceFile => ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** The parser, not a regular expression, removes comments: a "/*" inside a string must not hide the code after it. */
const printer = ts.createPrinter({ removeComments: true });
const stripComments = (path: string, source: string): string => printer.printFile(parse(path, source));

/** Every module specifier of a file: static, re-export, dynamic, CommonJS and type-level imports. */
function importSpecifiers(path: string, source: string): readonly string[] {
  const specifiers: string[] = [];
  const add = (node: ts.Node | undefined): void => {
    if (node && ts.isStringLiteralLike(node)) specifiers.push(node.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) add(node.arguments[0]);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal);
    else if (ts.isExternalModuleReference(node)) add(node.expression);
    ts.forEachChild(node, visit);
  };
  visit(parse(path, source));
  return specifiers;
}

/** A relative specifier becomes a workspace path; an alias or package specifier stays as written. */
const importTarget = (from: string, specifier: string): string => (specifier.startsWith(".") ? posix.normalize(posix.join(posix.dirname(from), specifier)) : specifier);

function filesAccessingPaperTrade(files: Files): string[] {
  return [...files]
    .filter(([path, source]) => {
      const code = stripComments(path, source);
      return PAPER_TRADE_ACCESS.some((pattern) => pattern.test(code));
    })
    .map(([path]) => path)
    .sort();
}

/** Rule 1: PaperTrade is reached only from the API journal module. */
const paperTradeViolations = (files: Files): string[] => filesAccessingPaperTrade(files).filter((path) => !inside(path, API_JOURNAL));

function importViolations(files: Files, forbidden: RegExp, isAllowed: (path: string) => boolean): string[] {
  return [...files]
    .filter(([path]) => !isAllowed(path))
    .flatMap(([path, source]) => importSpecifiers(path, source).filter((specifier) => forbidden.test(importTarget(path, specifier))).map((specifier) => `${path} -> ${specifier}`))
    .sort();
}

/** Rule 2: outside its own directory the API journal module is imported only by the app module. */
const apiModuleImportViolations = (files: Files): string[] => importViolations(files, API_JOURNAL_IMPORT, (path) => inside(path, API_JOURNAL) || path === APP_MODULE);

/** Rule 3: nobody outside the two web journal directories imports from them. */
const webImportViolations = (files: Files): string[] => importViolations(files, WEB_JOURNAL_IMPORT, insideWebJournal);

/** Rule 4: journal addresses appear in the web app only in the journal itself and in the listed entry points. */
function webLinkViolations(files: Files): string[] {
  return [...files]
    .filter(([path, source]) => inside(path, "apps/web") && !insideWebJournal(path) && !WEB_LINK_SOURCES.has(path) && WEB_JOURNAL_LINK.test(stripComments(path, source)))
    .map(([path]) => path)
    .sort();
}

const workspaceRoot = resolve(import.meta.dirname, "../..");
const SOURCE_EXTENSIONS = /\.(?:ts|tsx|mts)$/;
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "generated"]);

function walk(directory: string, into: Map<string, string>): void {
  for (const entry of readdirSync(directory)) {
    if (SKIPPED_DIRECTORIES.has(entry) || entry.startsWith(".next")) continue;
    const absolute = resolve(directory, entry);
    if (statSync(absolute).isDirectory()) walk(absolute, into);
    else if (SOURCE_EXTENSIONS.test(entry)) into.set(absolute.slice(workspaceRoot.length + 1).split(sep).join("/"), readFileSync(absolute, "utf8"));
  }
}

function loadWorkspaceSources(): Map<string, string> {
  const files = new Map<string, string>();
  for (const group of ["packages", "apps", "workers"]) {
    for (const project of readdirSync(resolve(workspaceRoot, group))) {
      for (const directory of ["src", "app", "lib", "components"]) {
        const root = resolve(workspaceRoot, group, project, directory);
        if (statSync(root, { throwIfNoEntry: false })?.isDirectory()) walk(root, files);
      }
    }
  }
  return files;
}

const one = (path: string, source: string): Files => new Map([[path, source]]);
const VALUE_MODULE = "apps/api/src/modules/value/value.service.ts";
const NAVIGATION = "apps/web/components/release-navigation.tsx";

describe("journal isolation: PaperTrade access (synthetic cases)", () => {
  it.each([
    ["a value module reading the delegate", VALUE_MODULE, "export const rows = (client: Client) => client.paperTrade.findMany();"],
    ["a value module including the relation", VALUE_MODULE, "export const query = { include: { paperTrades: true } };"],
    ["raw SQL over the table", "apps/api/src/modules/value/scanner.service.ts", 'export const sql = Prisma.sql`SELECT * FROM "PaperTrade"`;'],
    ["raw SQL with escaped quotes", "workers/data-sync/src/jobs/results.ts", 'export const sql = "SELECT * FROM \\"PaperTrade\\"";'],
    ["a quoted delegate name", "packages/database/src/privacy/export.ts", 'export const rows = (client: Client) => client["paperTrade"].findMany();'],
    ["a worker writing through the delegate", "workers/data-sync/src/jobs/results.ts", "export const write = (tx: Tx) => tx.paperTrade.create({ data: {} });"],
    ["a sibling directory with a similar name", "apps/api/src/modules/journal-export/export.service.ts", "export const rows = (client: Client) => client.paperTrade.findMany();"],
    ["access after a string that looks like a comment", VALUE_MODULE, 'const glob = "src/**";\nexport const rows = (client: Client) => client.paperTrade.findMany();\n/* end */'],
  ])("flags %s", (_label, path, source) => {
    expect(paperTradeViolations(one(path, source))).toEqual([path]);
  });

  it.each([
    ["the journal repository", `${API_JOURNAL}/journal.repository.ts`, 'export const rows = (client: Pick<Client, "paperTrade">) => client.paperTrade.findMany();'],
    ["the correction field in a web file", NAVIGATION, "export const previous = (row: Row) => row.supersedesPaperTradeId;"],
    ["a longer property name", VALUE_MODULE, "export const id = (row: Row) => row.paperTradeId;"],
    ["comments only", VALUE_MODULE, '// client.paperTrade and "PaperTrade"\n/* include: { paperTrades: true } */\nexport const ok = 1;'],
    ["a JSX comment only", "apps/web/app/page.tsx", "export const Page = () => <main>{/* client.paperTrade */}</main>;"],
  ])("accepts %s", (_label, path, source) => {
    expect(paperTradeViolations(one(path, source))).toEqual([]);
  });
});

describe("journal isolation: imports of the API journal module (synthetic cases)", () => {
  it.each([
    ["a relative import from a sibling module", VALUE_MODULE, 'import { JournalService } from "../journal/journal.service.js";'],
    ["a type import", VALUE_MODULE, 'import type { JournalService } from "../journal/journal.service.js";'],
    ["a re-export", "apps/api/src/main.ts", 'export { JournalModule } from "./modules/journal/journal.module.js";'],
    ["a dynamic import", "apps/api/src/main.ts", 'export const load = () => import("./modules/journal/journal.module.js");'],
    ["a require call", "apps/api/src/main.ts", 'export const load = () => require("./modules/journal/journal.module.js");'],
    ["a type-level import", VALUE_MODULE, 'export type Service = import("../journal/journal.service.js").JournalService;'],
    ["a directory import", VALUE_MODULE, 'import * as journal from "../journal";'],
    ["a worker reaching into the API", "workers/data-sync/src/jobs/results.ts", 'import { createPrismaJournalRepository } from "../../../../apps/api/src/modules/journal/journal.repository.js";'],
  ])("flags %s", (_label, path, source) => {
    expect(apiModuleImportViolations(one(path, source))).toHaveLength(1);
  });

  it.each([
    ["the app module", APP_MODULE, 'import { JournalModule } from "./modules/journal/journal.module.js";'],
    ["an import inside the module", `${API_JOURNAL}/journal.module.ts`, 'import { JournalService } from "./journal.service.js";'],
    ["the domain journal directory", "packages/domain/src/index.ts", 'export * from "./journal/policy.js";'],
    ["a commented-out import", VALUE_MODULE, '// import { JournalService } from "../journal/journal.service.js";\nexport const ok = 1;'],
  ])("accepts %s", (_label, path, source) => {
    expect(apiModuleImportViolations(one(path, source))).toEqual([]);
  });
});

describe("journal isolation: public web part (synthetic cases)", () => {
  it.each([
    ["the release navigation importing a journal component", NAVIGATION, 'import { JournalClient } from "../app/internal/journal/journal-client";'],
    ["a scanner page importing the journal proxy", "apps/web/app/scanner/page.tsx", 'import { GET } from "../internal-api/journal/[[...path]]/route";'],
    ["the operations page importing a journal component", WEB_LINK_SOURCE, 'import { JournalClient } from "../journal/journal-client";'],
    ["an aliased import", "apps/web/app/fixtures/page.tsx", 'import { labels } from "@/app/internal/journal/journal-labels";'],
  ])("flags %s", (_label, path, source) => {
    expect(webImportViolations(one(path, source))).toHaveLength(1);
  });

  it("accepts imports between the journal directories and unrelated imports", () => {
    const files = new Map([
      ["apps/web/app/internal/journal/page.tsx", 'import { JournalClient } from "./journal-client";'],
      ["apps/web/app/internal-api/journal/[[...path]]/route.test.ts", 'import { GET } from "./route.js";'],
      [NAVIGATION, 'import { JOURNAL_POLICY_V1 } from "@bet-stats/domain";'],
    ]);
    expect(webImportViolations(files)).toEqual([]);
  });

  it.each([
    ["a home page link", "apps/web/app/page.tsx", 'export const Page = () => <a href="/internal/journal">Журнал</a>;'],
    ["a scanner link with a receipt", "apps/web/app/scanner/scanner-rows.tsx", "export const href = (id: string) => `/internal/journal?receipt=${id}`;"],
    ["a fixture page reading the journal", "apps/web/app/fixtures/[fixtureId]/page.tsx", 'export const load = () => fetch("/internal-api/journal");'],
    ["a methodology link", "apps/web/app/methodology/page.tsx", 'export const Page = () => <a href="/internal/journal#series">Журнал</a>;'],
    ["a relative link", "apps/web/app/page.tsx", 'export const href = "internal/journal";'],
    ["a link in shared web source", "apps/web/src/security/links.ts", 'export const href = "/internal/journal/";'],
  ])("flags %s", (_label, path, source) => {
    expect(webLinkViolations(one(path, source))).toEqual([path]);
  });

  it.each([
    ["the operations centre link", WEB_LINK_SOURCE, 'export const Link = () => <a href="/internal/journal">Журнал симуляции</a>;'],
    ["the release navigation entry", NAVIGATION, 'export const current = (pathname: string) => pathname.startsWith("/internal/journal");'],
    ["the gateway entry route", "apps/web/app/internal/operations/gateway/route.ts", 'export const target = "/internal/journal";'],
    ["the journal page itself", "apps/web/app/internal/journal/journal-client.tsx", 'export const load = () => fetch("/internal-api/journal");'],
    ["similar addresses", NAVIGATION, 'export const hrefs = ["/internal/journals", "/internal-api/journal-export"];'],
    ["comments only", NAVIGATION, "// the journal lives at /internal/journal\nexport const ok = 1;"],
  ])("accepts %s", (_label, path, source) => {
    expect(webLinkViolations(one(path, source))).toEqual([]);
  });
});

describe("journal isolation: the real workspace", () => {
  const files = loadWorkspaceSources();

  it("covers the real journal and the public pages, so no rule can pass vacuously", () => {
    expect(filesAccessingPaperTrade(files)).toContain(`${API_JOURNAL}/journal.repository.ts`);
    expect(importSpecifiers(APP_MODULE, files.get(APP_MODULE) ?? "").filter((specifier) => API_JOURNAL_IMPORT.test(importTarget(APP_MODULE, specifier)))).not.toEqual([]);
    for (const directory of WEB_JOURNAL_DIRECTORIES) expect([...files.keys()].filter((path) => inside(path, directory)), directory).not.toEqual([]);
    for (const path of [WEB_LINK_SOURCE, NAVIGATION, "apps/web/app/page.tsx", "apps/web/app/scanner/page.tsx", "apps/web/app/fixtures/[fixtureId]/page.tsx", "apps/web/app/methodology/page.tsx"]) expect([...files.keys()]).toContain(path);
    expect([...files.keys()].some((path) => path.startsWith("workers/"))).toBe(true);
    expect([...files.keys()].filter((path) => /(?:^|\/)(?:generated|node_modules|dist|\.next[^/]*)\//.test(path))).toEqual([]);
  });

  it("only the API journal module touches PaperTrade", () => {
    expect(paperTradeViolations(files)).toEqual([]);
  });

  it("only the app module imports the API journal module", () => {
    expect(apiModuleImportViolations(files)).toEqual([]);
  });

  it("nothing outside the web journal imports from it", () => {
    expect(webImportViolations(files)).toEqual([]);
  });

  it("no public page, scanner or fixture page links to the journal", () => {
    expect(webLinkViolations(files)).toEqual([]);
  });
});
