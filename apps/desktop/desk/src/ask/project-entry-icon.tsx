import type { LucideIcon } from "lucide-react";
import {
  Atom,
  Box,
  Braces,
  Code2,
  Coffee,
  Cog,
  Database,
  File,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderCog,
  FolderGit2,
  FolderKanban,
  FolderOpen,
  FolderTree,
  Gem,
  GitBranch,
  Globe,
  Hash,
  Image as ImageIcon,
  KeyRound,
  LayoutTemplate,
  Leaf,
  Lock,
  Package,
  Pencil,
  ScrollText,
  Server,
  Settings2,
  Sheet,
  Terminal,
  TestTube2,
  Wind,
} from "lucide-react";

type IconSpec = {
  Icon: LucideIcon;
  className: string;
};

/** Cores estáveis por extensão desconhecida (qualquer linguagem). */
const BADGE_PALETTE = [
  "bg-sky-500/20 text-sky-300",
  "bg-emerald-500/20 text-emerald-300",
  "bg-amber-500/20 text-amber-300",
  "bg-violet-500/20 text-violet-300",
  "bg-rose-500/20 text-rose-300",
  "bg-cyan-500/20 text-cyan-300",
  "bg-orange-500/20 text-orange-300",
  "bg-lime-500/20 text-lime-300",
  "bg-fuchsia-500/20 text-fuchsia-300",
  "bg-teal-500/20 text-teal-300",
] as const;

function hashHue(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

function baseName(path: string): string {
  const norm = path.replace(/\\/g, "/");
  const parts = norm.split("/").filter(Boolean);
  return (parts[parts.length - 1] || norm).toLowerCase();
}

function extensionOf(name: string): string {
  // .env.example → example; file.test.ts → ts; .gitignore → gitignore
  if (name.startsWith(".") && !name.slice(1).includes(".")) {
    return name.slice(1);
  }
  const parts = name.split(".");
  if (parts.length < 2) return "";
  return parts[parts.length - 1] || "";
}

const SPECIAL_FILES: Record<string, IconSpec> = {
  "package.json": { Icon: Package, className: "text-emerald-400" },
  "package-lock.json": { Icon: Lock, className: "text-emerald-500/80" },
  "pnpm-lock.yaml": { Icon: Lock, className: "text-yellow-400/80" },
  "yarn.lock": { Icon: Lock, className: "text-blue-400/80" },
  "bun.lock": { Icon: Lock, className: "text-stone-300/80" },
  "bun.lockb": { Icon: Lock, className: "text-stone-300/80" },
  "cargo.toml": { Icon: Settings2, className: "text-orange-400" },
  "cargo.lock": { Icon: Lock, className: "text-orange-400/80" },
  "go.mod": { Icon: Settings2, className: "text-cyan-400" },
  "go.sum": { Icon: Lock, className: "text-cyan-400/80" },
  "composer.json": { Icon: Package, className: "text-indigo-400" },
  "composer.lock": { Icon: Lock, className: "text-indigo-400/80" },
  "gemfile": { Icon: Gem, className: "text-red-400" },
  "gemfile.lock": { Icon: Lock, className: "text-red-400/80" },
  "podfile": { Icon: Package, className: "text-red-300" },
  "poetry.lock": { Icon: Lock, className: "text-yellow-300/80" },
  "pyproject.toml": { Icon: Settings2, className: "text-yellow-300" },
  "requirements.txt": { Icon: FileText, className: "text-yellow-300" },
  pipfile: { Icon: Settings2, className: "text-yellow-300" },
  "pipfile.lock": { Icon: Lock, className: "text-yellow-300/80" },
  dockerfile: { Icon: Box, className: "text-sky-400" },
  "docker-compose.yml": { Icon: Box, className: "text-sky-400" },
  "docker-compose.yaml": { Icon: Box, className: "text-sky-400" },
  "readme.md": { Icon: ScrollText, className: "text-blue-300" },
  "changelog.md": { Icon: ScrollText, className: "text-blue-300/80" },
  "license": { Icon: ScrollText, className: "text-fg-muted" },
  "license.md": { Icon: ScrollText, className: "text-fg-muted" },
  "agents.md": { Icon: Atom, className: "text-violet-300" },
  "claude.md": { Icon: Atom, className: "text-violet-300" },
  "skill.md": { Icon: Pencil, className: "text-amber-300" },
  ".gitignore": { Icon: GitBranch, className: "text-orange-300" },
  ".gitattributes": { Icon: GitBranch, className: "text-orange-300/80" },
  ".gitmodules": { Icon: GitBranch, className: "text-orange-300/80" },
  ".env": { Icon: KeyRound, className: "text-lime-300" },
  ".env.local": { Icon: KeyRound, className: "text-lime-300" },
  ".env.example": { Icon: KeyRound, className: "text-lime-300/80" },
  ".env.sample": { Icon: KeyRound, className: "text-lime-300/80" },
  ".editorconfig": { Icon: Settings2, className: "text-fg-muted" },
  ".npmrc": { Icon: Settings2, className: "text-red-300" },
  ".nvmrc": { Icon: Settings2, className: "text-emerald-300" },
  makefile: { Icon: Cog, className: "text-fg-muted" },
  "tsconfig.json": { Icon: Settings2, className: "text-sky-300" },
  "jsconfig.json": { Icon: Settings2, className: "text-yellow-300" },
  "vite.config.ts": { Icon: Cog, className: "text-violet-300" },
  "vite.config.js": { Icon: Cog, className: "text-violet-300" },
  "next.config.js": { Icon: Cog, className: "text-fg/70" },
  "next.config.ts": { Icon: Cog, className: "text-fg/70" },
  "tailwind.config.js": { Icon: Wind, className: "text-cyan-300" },
  "tailwind.config.ts": { Icon: Wind, className: "text-cyan-300" },
  "webpack.config.js": { Icon: Cog, className: "text-sky-300" },
  "schema.prisma": { Icon: Database, className: "text-teal-300" },
  "cmakelists.txt": { Icon: Cog, className: "text-fg-muted" },
};

const SPECIAL_FOLDERS: Record<string, IconSpec> = {
  ".git": { Icon: FolderGit2, className: "text-orange-400" },
  ".github": { Icon: FolderGit2, className: "text-fg-muted" },
  ".agents": { Icon: FolderCog, className: "text-violet-300" },
  node_modules: { Icon: FolderCog, className: "text-emerald-500/70" },
  apps: { Icon: FolderKanban, className: "text-sky-300" },
  packages: { Icon: FolderKanban, className: "text-sky-300" },
  src: { Icon: FolderTree, className: "text-sky-300" },
  lib: { Icon: FolderTree, className: "text-sky-300" },
  app: { Icon: FolderTree, className: "text-sky-300" },
  docs: { Icon: FolderOpen, className: "text-blue-300" },
  doc: { Icon: FolderOpen, className: "text-blue-300" },
  projeto: { Icon: FolderKanban, className: "text-blue-300" },
  test: { Icon: FolderCog, className: "text-emerald-300" },
  tests: { Icon: FolderCog, className: "text-emerald-300" },
  __tests__: { Icon: FolderCog, className: "text-emerald-300" },
  dist: { Icon: FolderCog, className: "text-fg-muted" },
  build: { Icon: FolderCog, className: "text-fg-muted" },
  public: { Icon: Globe, className: "text-cyan-300" },
  assets: { Icon: ImageIcon, className: "text-pink-300" },
  images: { Icon: ImageIcon, className: "text-pink-300" },
  scripts: { Icon: Terminal, className: "text-fg-muted" },
  api: { Icon: Server, className: "text-emerald-300" },
  server: { Icon: Server, className: "text-emerald-300" },
  web: { Icon: Globe, className: "text-cyan-300" },
  desktop: { Icon: LayoutTemplate, className: "text-violet-300" },
  orchestrator: { Icon: Cog, className: "text-amber-300" },
  data: { Icon: Database, className: "text-teal-300" },
  db: { Icon: Database, className: "text-teal-300" },
  migrations: { Icon: Database, className: "text-teal-300" },
  components: { Icon: LayoutTemplate, className: "text-pink-300" },
  hooks: { Icon: Atom, className: "text-cyan-300" },
  skills: { Icon: Pencil, className: "text-amber-300" },
  reports: { Icon: Sheet, className: "text-fg-muted" },
};

/** Extensão → ícone (qualquer linguagem mapeada aqui; o resto vira badge). */
const EXT_ICONS: Record<string, IconSpec> = {
  // JS / TS
  js: { Icon: FileCode2, className: "text-yellow-300" },
  mjs: { Icon: FileCode2, className: "text-yellow-300" },
  cjs: { Icon: FileCode2, className: "text-yellow-300" },
  jsx: { Icon: Atom, className: "text-cyan-300" },
  ts: { Icon: FileCode2, className: "text-sky-400" },
  tsx: { Icon: Atom, className: "text-sky-300" },
  cts: { Icon: FileCode2, className: "text-sky-400" },
  mts: { Icon: FileCode2, className: "text-sky-400" },
  // Web
  html: { Icon: Globe, className: "text-orange-400" },
  htm: { Icon: Globe, className: "text-orange-400" },
  css: { Icon: Wind, className: "text-sky-300" },
  scss: { Icon: Wind, className: "text-pink-300" },
  sass: { Icon: Wind, className: "text-pink-300" },
  less: { Icon: Wind, className: "text-indigo-300" },
  vue: { Icon: Leaf, className: "text-emerald-400" },
  svelte: { Icon: Leaf, className: "text-orange-400" },
  astro: { Icon: Atom, className: "text-orange-300" },
  // Python / data
  py: { Icon: FileCode2, className: "text-yellow-300" },
  pyw: { Icon: FileCode2, className: "text-yellow-300" },
  pyi: { Icon: FileCode2, className: "text-yellow-300/80" },
  ipynb: { Icon: Sheet, className: "text-orange-300" },
  r: { Icon: FileCode2, className: "text-sky-300" },
  jl: { Icon: FileCode2, className: "text-purple-300" },
  // Systems
  go: { Icon: FileCode2, className: "text-cyan-400" },
  rs: { Icon: FileCode2, className: "text-orange-400" },
  c: { Icon: Hash, className: "text-blue-300" },
  h: { Icon: Hash, className: "text-blue-300/80" },
  cpp: { Icon: Hash, className: "text-blue-400" },
  cc: { Icon: Hash, className: "text-blue-400" },
  cxx: { Icon: Hash, className: "text-blue-400" },
  hpp: { Icon: Hash, className: "text-blue-400/80" },
  hh: { Icon: Hash, className: "text-blue-400/80" },
  m: { Icon: FileCode2, className: "text-sky-300" },
  mm: { Icon: FileCode2, className: "text-sky-300" },
  swift: { Icon: FileCode2, className: "text-orange-300" },
  // JVM
  java: { Icon: Coffee, className: "text-orange-400" },
  kt: { Icon: FileCode2, className: "text-purple-300" },
  kts: { Icon: FileCode2, className: "text-purple-300" },
  scala: { Icon: FileCode2, className: "text-red-300" },
  groovy: { Icon: FileCode2, className: "text-cyan-300" },
  gradle: { Icon: Cog, className: "text-emerald-300" },
  // .NET
  cs: { Icon: Hash, className: "text-violet-300" },
  fs: { Icon: FileCode2, className: "text-sky-300" },
  fsx: { Icon: FileCode2, className: "text-sky-300" },
  vb: { Icon: FileCode2, className: "text-indigo-300" },
  // Scripting
  rb: { Icon: Gem, className: "text-red-400" },
  php: { Icon: FileCode2, className: "text-indigo-300" },
  pl: { Icon: FileCode2, className: "text-sky-300" },
  pm: { Icon: FileCode2, className: "text-sky-300" },
  lua: { Icon: FileCode2, className: "text-indigo-300" },
  dart: { Icon: FileCode2, className: "text-cyan-300" },
  elm: { Icon: FileCode2, className: "text-blue-300" },
  ex: { Icon: FileCode2, className: "text-purple-300" },
  exs: { Icon: FileCode2, className: "text-purple-300" },
  erl: { Icon: FileCode2, className: "text-red-300" },
  hrl: { Icon: FileCode2, className: "text-red-300/80" },
  clj: { Icon: FileCode2, className: "text-emerald-300" },
  cljs: { Icon: FileCode2, className: "text-emerald-300" },
  hs: { Icon: FileCode2, className: "text-violet-300" },
  lhs: { Icon: FileCode2, className: "text-violet-300" },
  ml: { Icon: FileCode2, className: "text-orange-300" },
  mli: { Icon: FileCode2, className: "text-orange-300/80" },
  zig: { Icon: FileCode2, className: "text-yellow-300" },
  nim: { Icon: FileCode2, className: "text-yellow-300" },
  v: { Icon: FileCode2, className: "text-sky-300" },
  // Shell
  sh: { Icon: Terminal, className: "text-emerald-300" },
  bash: { Icon: Terminal, className: "text-emerald-300" },
  zsh: { Icon: Terminal, className: "text-emerald-300" },
  fish: { Icon: Terminal, className: "text-emerald-300" },
  ps1: { Icon: Terminal, className: "text-sky-300" },
  psm1: { Icon: Terminal, className: "text-sky-300" },
  bat: { Icon: Terminal, className: "text-fg-muted" },
  cmd: { Icon: Terminal, className: "text-fg-muted" },
  // Data / config
  json: { Icon: FileJson, className: "text-amber-300" },
  jsonc: { Icon: FileJson, className: "text-amber-300" },
  json5: { Icon: FileJson, className: "text-amber-300" },
  yaml: { Icon: Settings2, className: "text-rose-300" },
  yml: { Icon: Settings2, className: "text-rose-300" },
  toml: { Icon: Settings2, className: "text-fg-muted" },
  ini: { Icon: Settings2, className: "text-fg-muted" },
  cfg: { Icon: Settings2, className: "text-fg-muted" },
  conf: { Icon: Settings2, className: "text-fg-muted" },
  env: { Icon: KeyRound, className: "text-lime-300" },
  properties: { Icon: Settings2, className: "text-fg-muted" },
  xml: { Icon: Code2, className: "text-orange-300" },
  xsd: { Icon: Code2, className: "text-orange-300/80" },
  svg: { Icon: ImageIcon, className: "text-amber-300" },
  // Docs
  md: { Icon: FileText, className: "text-blue-300" },
  mdx: { Icon: FileText, className: "text-blue-300" },
  rst: { Icon: FileText, className: "text-fg-muted" },
  txt: { Icon: FileText, className: "text-fg-muted" },
  pdf: { Icon: FileText, className: "text-red-300" },
  // DB / query
  sql: { Icon: Database, className: "text-teal-300" },
  prisma: { Icon: Database, className: "text-teal-300" },
  graphql: { Icon: Braces, className: "text-pink-300" },
  gql: { Icon: Braces, className: "text-pink-300" },
  // Tests
  spec: { Icon: TestTube2, className: "text-emerald-300" },
  // Media / binary-ish labels
  png: { Icon: ImageIcon, className: "text-pink-300" },
  jpg: { Icon: ImageIcon, className: "text-pink-300" },
  jpeg: { Icon: ImageIcon, className: "text-pink-300" },
  gif: { Icon: ImageIcon, className: "text-pink-300" },
  webp: { Icon: ImageIcon, className: "text-pink-300" },
  ico: { Icon: ImageIcon, className: "text-pink-300" },
  // Misc
  lock: { Icon: Lock, className: "text-fg-muted" },
  log: { Icon: ScrollText, className: "text-fg-muted" },
  csv: { Icon: Sheet, className: "text-emerald-300" },
  tsv: { Icon: Sheet, className: "text-emerald-300" },
  wasm: { Icon: Box, className: "text-violet-300" },
  proto: { Icon: Braces, className: "text-teal-300" },
  tf: { Icon: Box, className: "text-violet-300" },
  hcl: { Icon: Box, className: "text-violet-300" },
};

function folderLeafName(path: string, label: string): string {
  // label comprimido "docs / projeto" → usa último segmento do path
  const fromPath = baseName(path);
  if (fromPath) return fromPath;
  const bits = label.split("/").map((s) => s.trim().toLowerCase());
  return bits[bits.length - 1] || label.toLowerCase();
}

function resolveFileIcon(path: string): IconSpec | { badge: string; className: string } {
  const name = baseName(path);
  const special = SPECIAL_FILES[name];
  if (special) return special;

  // compound: file.test.ts / component.spec.tsx
  if (/\.(test|spec)\.[cm]?[jt]sx?$/i.test(name)) {
    return { Icon: TestTube2, className: "text-emerald-300" };
  }
  if (/\.d\.ts$/i.test(name)) {
    return { Icon: FileCode2, className: "text-sky-400/80" };
  }
  if (name.startsWith(".env")) {
    return { Icon: KeyRound, className: "text-lime-300" };
  }
  if (name.startsWith("dockerfile")) {
    return { Icon: Box, className: "text-sky-400" };
  }

  const ext = extensionOf(name);
  if (ext && EXT_ICONS[ext]) return EXT_ICONS[ext]!;

  // Qualquer linguagem/extensão desconhecida → badge estável
  if (ext) {
    const label = ext.slice(0, 3).toUpperCase();
    const className = BADGE_PALETTE[hashHue(ext) % BADGE_PALETTE.length]!;
    return { badge: label, className };
  }

  return { Icon: File, className: "text-fg/45" };
}

function resolveFolderIcon(
  path: string,
  label: string,
  open: boolean,
): IconSpec {
  const leaf = folderLeafName(path, label);
  const special = SPECIAL_FOLDERS[leaf];
  if (special) return special;
  return {
    Icon: open ? FolderOpen : Folder,
    className: "text-amber-300/90",
  };
}

export function ProjectEntryIcon({
  path,
  label,
  kind,
  open = false,
}: {
  path: string;
  label: string;
  kind: "dir" | "file";
  open?: boolean;
}) {
  if (kind === "dir") {
    const { Icon, className } = resolveFolderIcon(path, label, open);
    return <Icon size={14} strokeWidth={1.75} className={className} aria-hidden />;
  }

  const resolved = resolveFileIcon(path);
  if ("badge" in resolved) {
    return (
      <span
        className={`flex h-3.5 min-w-3.5 items-center justify-center rounded-[3px] px-0.5 font-mono text-[7px] font-bold leading-none ${resolved.className}`}
        aria-hidden
      >
        {resolved.badge}
      </span>
    );
  }
  const { Icon, className } = resolved;
  return <Icon size={14} strokeWidth={1.75} className={className} aria-hidden />;
}
