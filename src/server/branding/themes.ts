// Saved themes, the theme switcher, and theme export and import (H-22, Cas 2026-11-29).
//
// theme/theme.json stays the theme in use (TECH-SPEC 5.3): everything that draws the
// venue's look reads only that file. Saved themes are more theme files in theme/saved/,
// one per theme, named by the theme's label ("Christmas" is saved/christmas.json).
// Using a saved theme copies it over theme.json. While the theme in use has a label, its
// saved copy is kept the same as theme.json, so switching never loses a change.
//
// An export is one JSON file: the theme plus the pictures it names, base64 encoded
// (lockin.theme-export/1). Nothing else from the data folder goes in it: no password,
// display tokens, venue settings, quizzes or nights. An import is checked like an upload:
// every picture by its first bytes and size, the theme by validateTheme, and it is added
// as a saved theme without being used.

import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  THEME_EXPORT_FORMAT, THEME_FORMAT, THEME_SLUG, MEDIA_FILE, defaultTheme, isThemeLabel, themeSlug, validateTheme,
  type Problem, type ThemeExportFile, type ThemeFile,
} from "../../shared/formats.ts";
import { removeFile, writeJsonAtomic } from "../files.ts";
import { checkAsset, type AssetKind } from "./assets.ts";
import type { BrandingStore } from "./store.ts";

/** What the switcher shows for one saved theme. */
export interface ThemeSummary {
  slug: string;
  label: string;
  name: string | null;
  accent: string | null;
  logo: string | null;
  countdown: string | null;
  picture: boolean;
  inUse: boolean;
  /** Set when the saved file cannot be read; such a theme can only be deleted. */
  problem?: string;
}

export interface ThemeList {
  /** The theme in use: its label, or null when it has not been named (saved) yet. */
  inUse: { label: string | null; slug: string | null; isDefault: boolean };
  themes: ThemeSummary[];
}

export type LibraryResult<T> = { ok: true; value: T } | { ok: false; status: number; code: string; message: string; problems?: Problem[] };

/** The biggest import body: a 2 MB logo and a 5 MB picture, base64 encoded, plus the theme. */
export const IMPORT_MAX_BYTES = 12 * 1024 * 1024;
/** At most this many saved themes, so the folder and the switcher stay small. */
export const MAX_SAVED_THEMES = 50;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const fail = (status: number, code: string, message: string, problems?: Problem[]): LibraryResult<never> =>
  ({ ok: false, status, code, message, ...(problems ? { problems } : {}) });

export class ThemeLibrary {
  readonly savedDir: string;

  constructor(dataDir: string, private store: BrandingStore, private version: string, private log: (m: string) => void = () => {}) {
    this.savedDir = join(dataDir, "theme", "saved");
    // Every change to the theme in use (Branding's Save, a switch, a rename) reaches its saved copy.
    store.onThemeChange((theme) => this.keepCopy(theme));
  }

  // --- reading ------------------------------------------------------------

  list(): ThemeList {
    const active = this.store.theme();
    this.keepCopy(active);   // theme.json may have been copied in by hand (S-09)
    const inUseSlug = active.label ? themeSlug(active.label) : null;
    const themes: ThemeSummary[] = [];
    for (const slug of this.slugs()) {
      const read = this.read(slug);
      if (!read.ok) {
        themes.push({ slug, label: slug, name: null, accent: null, logo: null, countdown: null, picture: false, inUse: false, problem: read.message });
        continue;
      }
      const t = read.value;
      themes.push({
        slug, label: t.label ?? slug, name: t.name, accent: t.colours.accent, logo: t.logo, countdown: t.countdown,
        picture: t.displayBackground !== null, inUse: slug === inUseSlug,
      });
    }
    themes.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
    return { inUse: { label: active.label, slug: inUseSlug, isDefault: isDefault(active) }, themes };
  }

  /** True when a saved theme is kept under this slug. */
  has(slug: string): boolean {
    return THEME_SLUG.test(slug) && existsSync(this.pathOf(slug));
  }

  // --- changing -----------------------------------------------------------

  /** Gives the theme in use a name, which saves it as a theme. Renames it when it has one. */
  nameInUse(label: unknown): LibraryResult<ThemeList> {
    if (!isThemeLabel(label)) return fail(400, "invalid", "A theme's name must be 1 to 40 characters.");
    const active = this.store.theme();
    const oldSlug = active.label ? themeSlug(active.label) : null;
    const slug = themeSlug(label);
    if (slug !== oldSlug && existsSync(this.pathOf(slug))) return this.taken(slug);
    if (oldSlug === null && this.slugs().length >= MAX_SAVED_THEMES) return this.full();
    const saved = this.store.saveTheme({ ...active, label: label.trim() });
    if (!saved.ok) return fail(400, "invalid", saved.problems[0]?.message ?? "The theme in use could not be saved.", saved.problems);
    if (oldSlug && oldSlug !== slug) removeFile(this.pathOf(oldSlug));
    return { ok: true, value: this.list() };
  }

  /** Saves a copy of the theme in use under a new name. The theme in use does not change. */
  copyInUse(label: unknown): LibraryResult<ThemeSummary> {
    if (!isThemeLabel(label)) return fail(400, "invalid", "A theme's name must be 1 to 40 characters.");
    const slug = themeSlug(label);
    if (existsSync(this.pathOf(slug))) return this.taken(slug);
    if (this.slugs().length >= MAX_SAVED_THEMES) return this.full();
    this.write(slug, { ...this.store.theme(), label: label.trim() });
    return { ok: true, value: this.summary(slug) };
  }

  /** Renames a saved theme. When it is the theme in use, theme.json gets the new name too. */
  rename(slug: string, label: unknown): LibraryResult<ThemeList> {
    const read = this.read(slug);
    if (!read.ok) return read;
    if (!isThemeLabel(label)) return fail(400, "invalid", "A theme's name must be 1 to 40 characters.");
    const newSlug = themeSlug(label);
    if (newSlug !== slug && existsSync(this.pathOf(newSlug))) return this.taken(newSlug);
    if (this.isInUse(slug)) return this.nameInUse(label);
    this.write(newSlug, { ...read.value, label: label.trim() });
    if (newSlug !== slug) removeFile(this.pathOf(slug));
    return { ok: true, value: this.list() };
  }

  /** Makes a saved theme the theme in use. The theme in use must have a name first, so it is kept. */
  use(slug: string): LibraryResult<ThemeList> {
    const read = this.read(slug);
    if (!read.ok) return read;
    return this.switchTo(read.value);
  }

  /**
   * Goes back to Lock-In's own look (Cas, 2026-11-29): the built-in theme, always listed, never
   * edited or deleted. theme.json becomes the default theme (no label), so Branding then starts
   * from Lock-In's look; switching away from it needs no name while nothing has been changed.
   */
  useDefault(): LibraryResult<ThemeList> {
    return this.switchTo(defaultTheme());
  }

  private switchTo(theme: ThemeFile): LibraryResult<ThemeList> {
    const active = this.store.theme();
    if (!active.label && !isDefault(active)) {
      return fail(409, "unsaved_theme", "Give the theme in use a name first, so it is kept when you switch.");
    }
    this.keepCopy(active);
    const saved = this.store.saveTheme(theme);
    if (!saved.ok) return fail(400, "invalid", saved.problems[0]?.message ?? "That theme could not be used.", saved.problems);
    return { ok: true, value: this.list() };
  }

  /** Deletes a saved theme. The theme in use cannot be deleted. Its pictures stay (uploads are never deleted). */
  remove(slug: string): LibraryResult<ThemeList> {
    if (!THEME_SLUG.test(slug) || !existsSync(this.pathOf(slug))) return this.missing();
    if (this.isInUse(slug)) return fail(409, "in_use", "This is the theme in use. Switch to another theme before you delete it.");
    removeFile(this.pathOf(slug));
    return { ok: true, value: this.list() };
  }

  // --- export and import --------------------------------------------------

  /** The export file for a saved theme, or for the theme in use when slug is null. */
  exportFile(slug: string | null): LibraryResult<{ file: ThemeExportFile; filename: string }> {
    let theme: ThemeFile;
    if (slug === null) theme = this.store.theme();
    else {
      const read = this.read(slug);
      if (!read.ok) return read;
      theme = read.value;
    }
    const assets: Record<string, string> = {};
    for (const ref of refsOf(theme)) {
      const file = ref.slice("assets/".length);
      const path = this.store.assetPath(file);
      if (!path) return fail(409, "missing_file", "A picture this theme uses is missing from the server, so it cannot be exported. Upload it again in Branding.");
      assets[file] = Buffer.from(readFileSync(path)).toString("base64");
    }
    const base = theme.label ? themeSlug(theme.label) : "theme";
    return { ok: true, value: { file: { format: THEME_EXPORT_FORMAT, exportedBy: `Lock-In ${this.version}`, theme, assets }, filename: `${base}.lockin-theme.json` } };
  }

  /**
   * Adds a theme from an export file (or a plain theme.json) as a saved theme. It is not used
   * until the host picks it. A name that is taken gets " (2)", " (3)" and so on.
   */
  importFile(bytes: Uint8Array, fallbackLabel = "Imported theme"): LibraryResult<ThemeSummary> {
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return fail(400, "not_a_theme", "That file is not a Lock-In theme.");
    }
    if (!isObj(json)) return fail(400, "not_a_theme", "That file is not a Lock-In theme.");

    let themeJson: unknown;
    let assets: Record<string, unknown> = {};
    if (json.format === THEME_EXPORT_FORMAT) {
      themeJson = json.theme;
      if (json.assets !== undefined) {
        if (!isObj(json.assets)) return fail(400, "invalid", "The pictures in that theme file are not readable.");
        assets = json.assets;
      }
    } else if (json.format === THEME_FORMAT) {
      themeJson = json;   // a theme.json copied from another server: fine when it has no pictures, or they are here already
    } else {
      return fail(400, "not_a_theme", typeof json.format === "string" && json.format.startsWith("lockin.theme")
        ? "That theme file is from a newer Lock-In. Update this server first."
        : "That file is not a Lock-In theme.");
    }

    const v = validateTheme(themeJson);
    if (!v.ok) return fail(400, "invalid", "That theme file has problems: " + v.problems[0]!.message, v.problems);
    const theme = v.value;
    if (this.slugs().length >= MAX_SAVED_THEMES) return this.full();

    // Each picture the theme names: from the file (checked like an upload), or already on this server.
    const kinds: [AssetKind, string | null][] = [["logo", theme.logo], ["displayBackground", theme.displayBackground?.image ?? null]];
    for (const [kind, ref] of kinds) {
      if (!ref) continue;
      const file = ref.slice("assets/".length);
      const data = assets[file];
      let newRef: string;
      if (data === undefined) {
        if (!this.store.assetPath(file)) return fail(400, "missing_file", `That theme file does not include its ${kind === "logo" ? "logo" : "display background picture"}.`);
        newRef = ref;
      } else {
        if (typeof data !== "string" || !MEDIA_FILE.test(file) || data.length % 4 !== 0 || !BASE64.test(data)) {
          return fail(400, "invalid", "A picture in that theme file is not readable.");
        }
        const bytes = new Uint8Array(Buffer.from(data, "base64"));
        const check = checkAsset(kind, bytes);
        if (!check.ok) return fail(check.status, check.code, check.message);
        const saved = this.store.saveAsset(kind, bytes);
        if (!saved.ok || !saved.file) return fail(400, "invalid", "A picture in that theme file could not be saved.");
        newRef = saved.file;
      }
      if (kind === "logo") theme.logo = newRef;
      else theme.displayBackground = { image: newRef };
    }

    const label = this.freeLabel(theme.label ?? (isThemeLabel(fallbackLabel) ? fallbackLabel.trim() : "Imported theme"));
    const slug = themeSlug(label);
    this.write(slug, { ...theme, label });
    return { ok: true, value: this.summary(slug) };
  }

  // --- helpers ------------------------------------------------------------

  /** Keeps the saved copy of the theme in use the same as theme.json. */
  private keepCopy(theme: ThemeFile): void {
    if (!theme.label) return;
    const slug = themeSlug(theme.label);
    const path = this.pathOf(slug);
    const text = JSON.stringify(theme, null, 2) + "\n";
    try {
      if (existsSync(path) && readFileSync(path, "utf8") === text) return;
    } catch {
      // unreadable: write it again
    }
    this.write(slug, theme);
  }

  private isInUse(slug: string): boolean {
    const label = this.store.theme().label;
    return label !== null && themeSlug(label) === slug;
  }

  private freeLabel(label: string): string {
    if (!existsSync(this.pathOf(themeSlug(label)))) return label;
    for (let n = 2; ; n++) {
      const suffix = ` (${n})`;
      const candidate = [...label].slice(0, 40 - suffix.length).join("").trim() + suffix;
      if (!existsSync(this.pathOf(themeSlug(candidate)))) return candidate;
    }
  }

  private summary(slug: string): ThemeSummary {
    return this.list().themes.find((t) => t.slug === slug)!;
  }

  private slugs(): string[] {
    if (!existsSync(this.savedDir)) return [];
    return readdirSync(this.savedDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -".json".length))
      .filter((s) => THEME_SLUG.test(s));
  }

  private pathOf(slug: string): string { return join(this.savedDir, `${slug}.json`); }

  private read(slug: string): LibraryResult<ThemeFile> {
    if (!THEME_SLUG.test(slug)) return this.missing();
    const path = this.pathOf(slug);
    if (!existsSync(path)) return this.missing();
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(path, "utf8"));
    } catch (e) {
      this.log(`${path} could not be read: ${e instanceof Error ? e.message : String(e)}`);
      return fail(422, "unreadable", "This saved theme's file could not be read.");
    }
    const v = validateTheme(json);
    if (!v.ok) return fail(422, "unreadable", "This saved theme's file has problems: " + v.problems[0]!.message, v.problems);
    // The file name is the theme's key: a hand-made file whose label names another file keeps its file name.
    const label = v.value.label && themeSlug(v.value.label) === slug ? v.value.label : slug;
    return { ok: true, value: { ...v.value, label } };
  }

  private write(slug: string, theme: ThemeFile): void {
    mkdirSync(this.savedDir, { recursive: true });
    writeJsonAtomic(this.pathOf(slug), theme);
  }

  private taken(slug: string): LibraryResult<never> {
    const t = this.read(slug);
    const name = t.ok ? t.value.label : slug;
    return fail(409, "name_taken", `There is already a theme called "${name}". Pick another name.`);
  }

  private missing(): LibraryResult<never> { return fail(404, "not_found", "There is no such theme. It may have been deleted."); }
  private full(): LibraryResult<never> { return fail(409, "too_many", `You can keep up to ${MAX_SAVED_THEMES} themes. Delete one first.`); }
}

function refsOf(t: ThemeFile): string[] {
  return [t.logo, t.displayBackground?.image ?? null].filter((r): r is string => r !== null);
}

/** True when a theme is Lock-In's own look (nothing set), so switching away from it loses nothing. */
function isDefault(t: ThemeFile): boolean {
  const d = defaultTheme();
  return t.name === d.name && t.logo === d.logo && t.colours.accent === d.colours.accent && t.countdown === d.countdown
    && t.displayBackground === d.displayBackground && Object.keys(t.copy).length === 0;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
