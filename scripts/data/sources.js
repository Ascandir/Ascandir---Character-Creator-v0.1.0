/**
 * Quellen-Metadaten wie im Quellenfilter von 5e.tools.
 *
 * Die Gruppen (Offiziell, Partnered, Universes Beyond, Sonstige, Prerelease, Legacy) werden
 * zur Laufzeit aus der parser.js von 5e.tools gelesen – ohne den Code auszuführen: die
 * Zuweisungen werden per Regex ausgelesen. So kommen neue Bücher automatisch dazu.
 */

/** Liest Parser-Konstanten, Quellnamen, Datumsangaben und Quellen-Sets aus dem Text von parser.js. */
export function parseParserJs(text) {
  // Kommentare entfernen (Block- und Zeilenkommentare), damit auskommentierte Quellen nicht zählen.
  const src = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const consts = {};
  const resolve = (expr) => {
    expr = expr.trim();
    let m;
    if ((m = expr.match(/^"((?:[^"\\]|\\.)*)"$/))) return m[1].replace(/\\"/g, '"');
    if ((m = expr.match(/^'((?:[^'\\]|\\.)*)'$/))) return m[1];
    if ((m = expr.match(/^`([^`]*)`$/))) return m[1].replace(/\$\{Parser\.(\w+)\}/g, (_, k) => consts[k] ?? "");
    if ((m = expr.match(/^Parser\.(\w+)$/))) return consts[m[1]];
    return undefined;
  };
  for (const m of src.matchAll(/^Parser\.([A-Za-z0-9_]+)\s*=\s*("(?:[^"\\]|\\.)*"|`[^`]*`|Parser\.\w+)\s*;/gm)) {
    const v = resolve(m[2]);
    if (typeof v === "string") consts[m[1]] = v;
  }
  const mapOf = (name) => {
    const out = {};
    const re = new RegExp(`^Parser\\.${name}\\[Parser\\.(\\w+)\\]\\s*=\\s*("(?:[^"\\\\]|\\\\.)*"|\`[^\`]*\`|Parser\\.\\w+)\\s*;`, "gm");
    for (const m of src.matchAll(re)) {
      const key = consts[m[1]];
      const v = resolve(m[2]);
      if (key && typeof v === "string") out[key] = v;
    }
    return out;
  };
  const setOf = (name) => {
    const m = src.match(new RegExp(`^Parser\\.${name}\\s*=\\s*new Set\\(\\[([\\s\\S]*?)\\]\\)`, "m"));
    if (!m) return [];
    return [...m[1].matchAll(/Parser\.(\w+)/g)].map((x) => consts[x[1]]).filter(Boolean);
  };
  return {
    full: mapOf("SOURCE_JSON_TO_FULL"),
    abv: mapOf("SOURCE_JSON_TO_ABV"),
    date: mapOf("SOURCE_JSON_TO_DATE"),
    adventures: setOf("SOURCES_ADVENTURES"),
    nonStandard: setOf("SOURCES_NON_STANDARD_WOTC"),
    partnered: setOf("SOURCES_PARTNERED_WOTC"),
    legacy: setOf("SOURCES_LEGACY_WOTC"),
    vanilla: setOf("SOURCES_VANILLA"),
    universesBeyond: setOf("SOURCES_UNIVERSES_BEYOND"),
    prefixes: {
      ua: consts.SRC_UA_PREFIX ?? "UA",
      uaOne: consts.SRC_UA_ONE_PREFIX ?? "XUA",
      ps: consts.SRC_PS_PREFIX ?? "PS",
      mcv: consts.SRC_MCVX_PREFIX ?? "MCV"
    }
  };
}

/** Filtergruppen in der Reihenfolge von 5e.tools. */
export const GROUPS = {
  core: { order: 0, label: "Offiziell – Regeln & Erweiterungen" },
  adventure: { order: 1, label: "Offiziell – Abenteuer" },
  partnered: { order: 2, label: "Partnered" },
  universesBeyond: { order: 3, label: "Universes Beyond" },
  other: { order: 4, label: "Sonstige (Other)" },
  prerelease: { order: 5, label: "Prerelease / Unearthed Arcana" },
  homebrew: { order: 6, label: "Homebrew" }
};

/**
 * Verwaltet alle bekannten Quellen. `info(id)` liefert { id, name, abv, date, group, legacy, vanilla }.
 */
export class SourceRegistry {
  constructor() {
    this.meta = null;          // Ergebnis von parseParserJs
    this.extra = new Map();    // Quellen aus books.json/adventures.json/Brew-_meta
    this.partneredBrew = new Set();
  }

  load(meta, books = [], adventures = []) {
    this.meta = meta;
    this._sets = {
      adventures: new Set(meta?.adventures ?? []),
      nonStandard: new Set(meta?.nonStandard ?? []),
      partnered: new Set(meta?.partnered ?? []),
      legacy: new Set(meta?.legacy ?? []),
      vanilla: new Set(meta?.vanilla ?? []),
      ub: new Set(meta?.universesBeyond ?? [])
    };
    for (const b of books) this.addExtra(b.source ?? b.id, { name: b.name, date: b.published, kind: "book" });
    for (const a of adventures) this.addExtra(a.source ?? a.id, { name: a.name, date: a.published, kind: "adventure" });
  }

  addExtra(id, data) {
    if (!id) return;
    const prev = this.extra.get(id) ?? {};
    this.extra.set(id, { ...prev, ...Object.fromEntries(Object.entries(data).filter(([, v]) => v != null)) });
  }

  /** Quelle aus dem Partnered-Bereich des 5e.tools-Homebrew-Repos. */
  addPartneredBrew(id, name) {
    this.partneredBrew.add(id);
    this.addExtra(id, { name, kind: "brew" });
  }

  isLegacy(id) { return this._sets?.legacy.has(id) ?? false; }

  group(id) {
    const s = this._sets ?? {};
    const p = this.meta?.prefixes ?? { ua: "UA", uaOne: "XUA", ps: "PS", mcv: "MCV" };
    if (s.ub?.has(id)) return "universesBeyond";
    if (s.partnered?.has(id) || this.partneredBrew.has(id)) return "partnered";
    if (id.startsWith(p.ua) || id.startsWith(p.uaOne)) return "prerelease";
    if (this.extra.get(id)?.kind === "homebrew") return "homebrew";
    if (id.startsWith(p.ps) || id.startsWith(p.mcv) || s.nonStandard?.has(id)) return "other";
    if (s.adventures?.has(id) || this.extra.get(id)?.kind === "adventure") return "adventure";
    return "core";
  }

  info(id) {
    const ex = this.extra.get(id) ?? {};
    const name = this.meta?.full?.[id] ?? ex.name ?? id;
    return {
      id,
      name,
      abv: this.meta?.abv?.[id] ?? id,
      date: this.meta?.date?.[id] ?? ex.date ?? "",
      group: this.group(id),
      legacy: this.isLegacy(id),
      vanilla: this._sets?.vanilla.has(id) ?? false,
      partnered: this.group(id) === "partnered"
    };
  }

  /** Gruppiert eine Liste von Quell-IDs für die Anzeige. */
  grouped(ids) {
    const out = new Map();
    for (const id of ids) {
      const inf = this.info(id);
      if (!out.has(inf.group)) out.set(inf.group, []);
      out.get(inf.group).push(inf);
    }
    for (const list of out.values()) list.sort((a, b) => a.name.localeCompare(b.name));
    return [...out.entries()].sort((a, b) => (GROUPS[a[0]]?.order ?? 9) - (GROUPS[b[0]]?.order ?? 9));
  }
}
