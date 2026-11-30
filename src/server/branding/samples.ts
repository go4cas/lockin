// Sample themes (Cas, 2026-11-30): two made-up pubs shipped in assets/sample-themes/ (so the
// compiled binary carries them) that a venue can add to its saved themes from Venue settings,
// Themes, and switch to like any other theme. "The Magpie & Lantern" is a traditional old
// English pub; "Glitch & Tonic" is a modern bar for a younger crowd. Their logos and TV
// pictures are made by tools/sample-themes/make.py.
//
// Each folder holds theme.json (lockin.theme/1, pictures named "assets/<file>") and those
// pictures. Adding one goes through the theme import (ThemeLibrary.importFile), so the
// pictures are checked and stored exactly as an uploaded or imported theme's are.

import { THEME_EXPORT_FORMAT, themeSlug, validateTheme, type ThemeExportFile } from "../../shared/formats.ts";
import type { FileSource } from "../static.ts";
import type { LibraryResult, ThemeLibrary, ThemeSummary } from "./themes.ts";

export const SAMPLE_THEME_DIR = "assets/sample-themes";

/** The shipped sample themes' folders. The Themes tab names them (SAMPLE_THEMES in public/host/brand/themes.js). */
export const SAMPLE_THEMES = ["magpie-and-lantern", "glitch-and-tonic"] as const;
export type SampleThemeId = (typeof SAMPLE_THEMES)[number];

export function isSampleThemeId(v: unknown): v is SampleThemeId {
  return (SAMPLE_THEMES as readonly unknown[]).includes(v);
}

const fail = (status: number, code: string, message: string): LibraryResult<never> => ({ ok: false, status, code, message });

/** Reads one sample theme as a theme export file (the theme plus its pictures, base64). */
export async function readSampleTheme(files: FileSource, id: SampleThemeId): Promise<LibraryResult<ThemeExportFile>> {
  const missing = fail(500, "sample_missing", "This copy of Lock-In has no sample themes. Reinstall it to get them back.");
  const bytes = await files.read(`${SAMPLE_THEME_DIR}/${id}/theme.json`);
  if (!bytes) return missing;
  const v = validateTheme(JSON.parse(new TextDecoder().decode(bytes)));
  if (!v.ok) return fail(500, "sample_broken", `The sample theme "${id}" has problems: ${v.problems[0]!.message}`);
  const theme = v.value;
  const assets: Record<string, string> = {};
  for (const ref of [theme.logo, theme.displayBackground?.image ?? null]) {
    if (!ref) continue;
    const file = ref.slice("assets/".length);
    const b = await files.read(`${SAMPLE_THEME_DIR}/${id}/${file}`);
    if (!b) return missing;
    assets[file] = Buffer.from(b).toString("base64");
  }
  return { ok: true, value: { format: THEME_EXPORT_FORMAT, exportedBy: "Lock-In sample theme", theme, assets } };
}

export interface SamplesAdded {
  /** The themes added now. */
  added: ThemeSummary[];
  /** Labels of the picked samples that were in the list already, so were left as they are. */
  skipped: string[];
}

/**
 * Adds the picked sample themes to the saved themes. A sample whose name is taken already
 * (added before, maybe changed since) is left alone rather than added again as "(2)".
 * Nothing is switched: the host presses Use on the one they want.
 */
export async function addSampleThemes(files: FileSource, themes: ThemeLibrary, ids: SampleThemeId[]): Promise<LibraryResult<SamplesAdded>> {
  const out: SamplesAdded = { added: [], skipped: [] };
  for (const id of new Set(ids)) {
    const sample = await readSampleTheme(files, id);
    if (!sample.ok) return sample;
    const label = sample.value.theme.label ?? id;
    if (themes.has(themeSlug(label))) {
      out.skipped.push(label);
      continue;
    }
    const added = themes.importFile(new TextEncoder().encode(JSON.stringify(sample.value)), label);
    if (!added.ok) return added;
    out.added.push(added.value);
  }
  return { ok: true, value: out };
}
