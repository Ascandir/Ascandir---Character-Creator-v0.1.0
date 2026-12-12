/**
 * Lädt die Daten von 5e.tools (offizielles Mirror-Repo) und die Partnered-Inhalte aus dem
 * 5e.tools-Homebrew-Repo. Löst _copy/_mod auf und baut Unterrassen zusammen.
 */
import { parseParserJs, SourceRegistry } from "./sources.js";

export const DEFAULT_URLS = {
  data: "https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/main/",
  img: "https://raw.githubusercontent.com/5etools-mirror-3/5etools-img/main/",
  brew: "https://raw.githubusercontent.com/TheGiddyLimit/homebrew/master/"
};

const lc = (s) => String(s ?? "").toLowerCase();
export const keyOf = (name, source) => `${lc(name)}|${lc(source)}`;
const clone = (o) => (globalThis.structuredClone ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

/* -------------------------------------------- */
/*  _copy / _mod                                */
/* -------------------------------------------- */

const DROP_ON_COPY = ["_copy", "srd", "srd52", "basicRules", "basicRules2024", "reprintedAs", "page", "otherSources",
  "hasFluff", "hasFluffImages", "_versions", "referenceSources", "additionalSources"];

function nameMatches(entry, names) {
  const list = Array.isArray(names) ? names : [names];
  return list.some((n) => typeof entry === "object" && entry && lc(entry.name) === lc(n));
}

function replaceTextDeep(obj, re, withStr) {
  if (typeof obj === "string") return obj.replace(re, withStr);
  if (Array.isArray(obj)) return obj.map((x) => replaceTextDeep(x, re, withStr));
  if (obj && typeof obj === "object") {
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = (k === "type" || k === "name") ? v : replaceTextDeep(v, re, withStr);
    return out;
  }
  return obj;
}

function applyModOp(target, prop, op) {
  if (op === "remove" || op?.mode === "remove") { delete target[prop]; return; }
  if (typeof op !== "object") return;
  const items = op.items == null ? [] : (Array.isArray(op.items) ? op.items : [op.items]);
  let arr = target[prop];
  switch (op.mode) {
    case "appendArr": target[prop] = [...(arr ?? []), ...items]; break;
    case "prependArr": target[prop] = [...items, ...(arr ?? [])]; break;
    case "appendIfNotExistsArr": {
      arr = [...(arr ?? [])];
      for (const it of items) if (!arr.some((x) => JSON.stringify(x) === JSON.stringify(it))) arr.push(it);
      target[prop] = arr; break;
    }
    case "insertArr": {
      arr = [...(arr ?? [])];
      arr.splice(op.index ?? arr.length, 0, ...items);
      target[prop] = arr; break;
    }
    case "replaceArr": {
      arr = [...(arr ?? [])];
      const rep = op.replace;
      let idx = -1;
      if (typeof rep === "string") idx = arr.findIndex((e) => (typeof e === "object" ? lc(e?.name) === lc(rep) : lc(e) === lc(rep)));
      else if (rep && typeof rep === "object" && rep.index != null) idx = rep.index;
      else if (rep && typeof rep === "object" && rep.regex) {
        const re = new RegExp(rep.regex, rep.flags ?? "");
        idx = arr.findIndex((e) => typeof e === "string" && re.test(e));
      }
      if (idx >= 0) arr.splice(idx, 1, ...items);
      target[prop] = arr; break;
    }
    case "removeArr": {
      arr = [...(arr ?? [])];
      if (op.names) target[prop] = arr.filter((e) => !nameMatches(e, op.names));
      else if (op.items) target[prop] = arr.filter((e) => !items.some((i) => JSON.stringify(i) === JSON.stringify(e)));
      break;
    }
    case "replaceTxt": {
      if (arr == null) break;
      try {
        const re = new RegExp(op.replace, op.flags ?? "g");
        const props = op.props ?? null;
        target[prop] = replaceTextDeep(arr, re, op.with ?? "");
        void props;
      } catch (e) { /* ungültiger Regex – ignorieren */ }
      break;
    }
    case "scalarAddProp": case "scalarMultProp": break;
    default: break;
  }
}

function applyMods(obj, mod) {
  if (!mod) return obj;
  for (const [prop, ops] of Object.entries(mod)) {
    const list = Array.isArray(ops) ? ops : [ops];
    if (prop === "*") {
      for (const op of list) if (op?.mode === "replaceTxt") {
        for (const k of Object.keys(obj)) if (!["name", "source", "type"].includes(k)) applyModOp(obj, k, op);
      }
      continue;
    }
    if (prop === "_") continue;
    for (const op of list) applyModOp(obj, prop, op);
  }
  return obj;
}

/**
 * Löst _copy in einer Liste auf. lookupKey(entry) und copyKey(copyRef) müssen gleich gebaut sein.
 * extraLookup: weitere Listen, in denen das Original stehen kann.
 */
export function resolveCopies(list, { keyFn = (e) => keyOf(e.name, e.source), copyKeyFn = (c) => keyOf(c.name, c.source), extra = [] } = {}) {
  const index = new Map();
  for (const e of [...extra, ...list]) index.set(keyFn(e), e);
  const done = new Map();
  const resolve = (e, depth = 0) => {
    if (!e._copy) return e;
    if (done.has(e)) return done.get(e);
    const base0 = index.get(copyKeyFn(e._copy));
    if (!base0 || depth > 8) { const o = { ...e }; delete o._copy; done.set(e, o); return o; }
    const base = clone(resolve(base0, depth + 1));
    for (const k of DROP_ON_COPY) delete base[k];
    if (e._copy._preserve) for (const k of Object.keys(e._copy._preserve)) if (base0[k] !== undefined) base[k] = clone(base0[k]);
    const own = { ...e };
    const mod = e._copy._mod;
    delete own._copy;
    const merged = Object.assign(base, own);
    applyMods(merged, mod);
    done.set(e, merged);
    return merged;
  };
  return list.map((e) => resolve(e));
}

/* -------------------------------------------- */
/*  Unterrassen                                 */
/* -------------------------------------------- */

function mergeAbility(baseAb, subAb) {
  if (!baseAb?.length) return subAb ? clone(subAb) : undefined;
  if (!subAb?.length) return clone(baseAb);
  // Jede Kombination: Basiswerte + Unterrassenwerte zusammenführen.
  const out = [];
  for (const b of baseAb) for (const s of subAb) {
    const o = clone(b);
    for (const [k, v] of Object.entries(s)) {
      if (k === "choose" && o.choose) { o.choose2 = v; continue; }
      if (typeof v === "number" && typeof o[k] === "number") o[k] += v; else o[k] = clone(v);
    }
    out.push(o);
  }
  return out;
}

function mergeEntries(baseEntries = [], subEntries = []) {
  const out = clone(baseEntries);
  for (const se of subEntries) {
    const ow = se?.data?.overwrite;
    if (ow) {
      const i = out.findIndex((e) => lc(e?.name) === lc(ow));
      if (i >= 0) { out[i] = se; continue; }
    }
    out.push(se);
  }
  return out;
}

/** Baut aus Rasse + Unterrasse einen vollständigen Eintrag (wie 5e.tools „Elf (High)“). */
export function mergeSubrace(race, sub) {
  const out = clone(race);
  delete out._versions;
  out.name = sub.name ? `${race.name} (${sub.name})` : race.name;
  out.source = sub.source ?? race.source;
  out._baseName = race.name;
  out._baseSource = race.source;
  out._subName = sub.name ?? null;
  out.entries = mergeEntries(race.entries, sub.entries);
  if (sub.ability || race.ability) out.ability = sub.overwrite?.ability ? clone(sub.ability) : mergeAbility(race.ability, sub.ability);
  for (const [k, v] of Object.entries(sub)) {
    if (["name", "source", "raceName", "raceSource", "entries", "ability", "overwrite", "page"].includes(k)) continue;
    if (Array.isArray(v) && Array.isArray(out[k]) && !sub.overwrite?.[k] && ["skillProficiencies", "languageProficiencies", "toolProficiencies", "weaponProficiencies", "armorProficiencies", "resist", "traitTags"].includes(k)) {
      out[k] = [...out[k], ...clone(v)];
    } else out[k] = clone(v);
  }
  out.page = sub.page ?? race.page;
  return out;
}

/* -------------------------------------------- */
/*  Loader                                      */
/* -------------------------------------------- */

const SPELL_FALLBACK_FILES = { PHB: "spells-phb.json", XPHB: "spells-xphb.json" };

export class FiveTools {
  constructor(urls = {}) {
    this.urls = {
      data: urls.data || DEFAULT_URLS.data,
      img: urls.img || DEFAULT_URLS.img,
      brew: urls.brew || DEFAULT_URLS.brew
    };
    for (const k of Object.keys(this.urls)) if (!this.urls[k].endsWith("/")) this.urls[k] += "/";
    this.cache = new Map();
    this.sources = new SourceRegistry();
    this.db = null;
    this.brewIndex = null;
  }

  async fetchJson(url) {
    if (this.cache.has(url)) return this.cache.get(url);
    const p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return r.json();
    });
    this.cache.set(url, p);
    try { return await p; } catch (e) { this.cache.delete(url); throw e; }
  }

  async fetchText(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r.text();
  }

  data(rel) { return this.fetchJson(this.urls.data + rel); }
  brew(rel) { return this.fetchJson(this.urls.brew + rel.split("/").map(encodeURIComponent).join("/")); }

  /** Bild-URL aus einem 5e.tools-href. */
  img(href) {
    if (!href) return null;
    if (href.type === "external") return href.url;
    if (href.type === "internal" && href.path) return this.urls.img + href.path.split("/").map(encodeURIComponent).join("/");
    return null;
  }

  /** Quellen-Metadaten laden (parser.js + books/adventures). fallbackMeta = mitgelieferter Stand. */
  async loadMeta(fallbackMeta = null) {
    let meta = fallbackMeta;
    try { meta = parseParserJs(await this.fetchText(this.urls.data + "js/parser.js")); }
    catch (e) { console.warn("ascandir-dnd5e-character-creator | parser.js nicht lesbar, nutze mitgelieferte Quellenliste", e); }
    const [books, adv] = await Promise.all([
      this.data("data/books.json").catch(() => ({ book: [] })),
      this.data("data/adventures.json").catch(() => ({ adventure: [] }))
    ]);
    this.sources.load(meta ?? {}, books.book ?? [], adv.adventure ?? []);
    return this.sources;
  }

  /** Liste aller Partnered-Inhalte im Homebrew-Repo: [{ file, path, sources:[{id,name}] }]. */
  async partneredIndex() {
    if (this.brewIndex) return this.brewIndex;
    const [meta, props] = await Promise.all([
      this.brew("_generated/index-meta.json"),
      this.brew("_generated/index-props.json")
    ]);
    const RELEVANT = new Set(["race", "subrace", "class", "subclass", "background", "feat", "spell", "optionalfeature", "item", "baseitem"]);
    const paths = new Map();
    for (const [prop, m] of Object.entries(props)) for (const pth of Object.keys(m)) {
      const f = pth.split("/").pop();
      if (!paths.has(f)) paths.set(f, { path: pth, props: new Set() });
      paths.get(f).props.add(prop);
    }
    const out = [];
    for (const [file, m] of Object.entries(meta)) {
      if (!m.p) continue;
      const hit = paths.get(file);
      if (!hit) continue;
      const kinds = [...hit.props].filter((p) => RELEVANT.has(p));
      if (!kinds.length) continue;
      const ids = m.a ?? [];
      out.push({ file, path: hit.path, kinds, sources: ids.map((id, i) => ({ id, name: m.n?.[i] ?? m.n?.[0] ?? id })) });
    }
    out.sort((a, b) => a.sources[0].name.localeCompare(b.sources[0].name));
    for (const f of out) for (const s of f.sources) this.sources.addPartneredBrew(s.id, s.name);
    this.brewIndex = out;
    return out;
  }

  /**
   * Lädt alle für den Creator nötigen Daten.
   * @param {object} opts
   * @param {string[]} opts.partneredFiles  aktivierte Partnered-Dateien (Dateiname aus dem Homebrew-Repo)
   * @param {Function} opts.progress   (text, fraction) => void
   */
  async loadAll({ partneredFiles = [], progress = () => {} } = {}) {
    const step = (t, f) => { try { progress(t, f); } catch (e) { /* egal */ } };
    step("Quellen werden gelesen …", 0.02);
    if (!this.sources.meta) await this.loadMeta();

    const get = (rel, fallback = {}) => this.data(rel).catch((e) => { console.warn(e); return fallback; });

    step("Rassen, Hintergründe & Talente …", 0.08);
    const [races, raceFluff, backgrounds, bgFluff, feats, optfeat, itemsBase, items, classIndex, spellIndex, spellSources, classFluffIndex, itemFluff] = await Promise.all([
      get("data/races.json"), get("data/fluff-races.json"), get("data/backgrounds.json"), get("data/fluff-backgrounds.json"),
      get("data/feats.json"), get("data/optionalfeatures.json"), get("data/items-base.json"), get("data/items.json"),
      get("data/class/index.json"), get("data/spells/index.json"), get("data/spells/sources.json"), get("data/class/fluff-index.json"), get("data/fluff-items.json")
    ]);

    step("Klassen …", 0.35);
    const classFiles = await Promise.all(Object.values(classIndex).map((f) => get(`data/class/${f}`)));
    step("Zauber …", 0.6);
    const spellFileNames = Object.keys(spellIndex).length ? Object.values(spellIndex) : Object.values(SPELL_FALLBACK_FILES);
    const spellFiles = await Promise.all(spellFileNames.map((f) => get(`data/spells/${f}`)));

    const db = {
      race: [...(races.race ?? [])], subrace: [...(races.subrace ?? [])], raceFluff: [...(raceFluff.raceFluff ?? [])],
      background: [...(backgrounds.background ?? [])], backgroundFluff: [...(bgFluff.backgroundFluff ?? [])],
      feat: [...(feats.feat ?? [])], optionalfeature: [...(optfeat.optionalfeature ?? [])],
      class: [], subclass: [], classFeature: [], subclassFeature: [],
      spell: [], baseitem: [...(itemsBase.baseitem ?? [])], item: [...(items.item ?? [])],
      itemProperty: itemsBase.itemProperty ?? [], itemMastery: itemsBase.itemMastery ?? [], itemFluff: [...(itemFluff.itemFluff ?? [])],
      spellSources: spellSources ?? {}, classFluffIndex: classFluffIndex ?? {}
    };
    for (const cf of classFiles) for (const k of ["class", "subclass", "classFeature", "subclassFeature"]) db[k].push(...(cf[k] ?? []));
    for (const sf of spellFiles) db.spell.push(...(sf.spell ?? []));

    // Partnered-Inhalte aus dem Homebrew-Repo
    db.brewSources = new Set();
    if (partneredFiles.length) {
      step("Partnered-Inhalte …", 0.75);
      try {
        const index = await this.partneredIndex();
        const want = new Set(partneredFiles);
        const files = index.filter((f) => want.has(f.file));
        const loaded = await Promise.all(files.map((f) => this.brew(f.path).catch((e) => { console.warn(e); return null; })));
        for (const bj of loaded) {
          if (!bj) continue;
          for (const s of bj._meta?.sources ?? []) { this.sources.addPartneredBrew(s.json, s.full); db.brewSources.add(s.json); }
          for (const k of ["race", "subrace", "raceFluff", "background", "backgroundFluff", "feat", "optionalfeature", "class", "subclass", "classFeature", "subclassFeature", "spell", "baseitem", "item"]) {
            if (Array.isArray(bj[k])) db[k].push(...bj[k].map((e) => ({ ...e, _brew: true })));
          }
        }
      } catch (e) { console.warn("ascandir-dnd5e-character-creator | Partnered-Inhalte nicht ladbar", e); }
    }

    step("Daten werden aufbereitet …", 0.88);
    db.race = resolveCopies(db.race);
    db.raceFluff = resolveCopies(db.raceFluff);
    db.background = resolveCopies(db.background);
    db.backgroundFluff = resolveCopies(db.backgroundFluff);
    db.feat = resolveCopies(db.feat);
    db.optionalfeature = resolveCopies(db.optionalfeature);
    db.class = resolveCopies(db.class);
    db.subclass = resolveCopies(db.subclass, {
      keyFn: (e) => `${keyOf(e.name, e.source)}|${keyOf(e.className, e.classSource)}`,
      copyKeyFn: (c) => `${keyOf(c.name, c.source)}|${keyOf(c.className, c.classSource)}`
    });
    db.spell = resolveCopies(db.spell);
    db.item = resolveCopies(db.item, { extra: db.baseitem });
    db.subrace = resolveCopies(db.subrace, {
      keyFn: (e) => `${keyOf(e.name, e.source)}|${keyOf(e.raceName, e.raceSource)}`,
      copyKeyFn: (c) => `${keyOf(c.name, c.source)}|${keyOf(c.raceName, c.raceSource)}`
    });

    // Indizes
    db.idx = {
      feat: new Map(db.feat.map((e) => [keyOf(e.name, e.source), e])),
      optionalfeature: new Map(db.optionalfeature.map((e) => [keyOf(e.name, e.source), e])),
      spell: new Map(db.spell.map((e) => [keyOf(e.name, e.source), e])),
      item: new Map([...db.baseitem, ...db.item].map((e) => [keyOf(e.name, e.source), e])),
      classFeature: new Map(db.classFeature.map((f) => [[lc(f.name), lc(f.className), lc(f.classSource), f.level, lc(f.source)].join("|"), f])),
      subclassFeature: new Map(db.subclassFeature.map((f) => [[lc(f.name), lc(f.className), lc(f.classSource), lc(f.subclassShortName), lc(f.subclassSource), f.level, lc(f.source)].join("|"), f]))
    };
    // Name-only-Fallbacks (für {@feat Name} ohne Quelle)
    db.byName = {};
    for (const k of ["feat", "optionalfeature", "spell", "item"]) {
      const m = new Map();
      for (const e of [...(k === "item" ? db.baseitem : []), ...db[k]]) {
        const n = lc(e.name);
        if (!m.has(n)) m.set(n, []);
        m.get(n).push(e);
      }
      db.byName[k] = m;
    }
    step("Fertig", 1);
    this.db = db;
    return db;
  }

  /* ---------------- Nachschlagen ---------------- */

  /** "name|source" (5e.tools-UID) auflösen. defaultSource für fehlende Quelle. */
  find(kind, uid, defaultSource = "PHB") {
    if (!this.db || !uid) return null;
    if (typeof uid === "object") uid = uid.item ?? uid.uid ?? "";
    let [name, source] = String(uid).split("#")[0].split("|");
    if (kind === "feat" && name.includes(";")) name = name.split(";")[0].trim();
    source ||= defaultSource;
    const hit = this.db.idx[kind]?.get(keyOf(name, source));
    if (hit) return hit;
    const list = this.db.byName[kind]?.get(lc(name));
    if (!list?.length) return null;
    return list.find((e) => lc(e.source) === "xphb") ?? list[0];
  }

  /** classFeature-Referenz "Name|Class|ClassSource|Level|Source" auflösen. */
  classFeature(ref) {
    const [name, cls, clsSrc, level, src] = String(ref).split("|");
    const cs = clsSrc || "PHB";
    return this.db.idx.classFeature.get([lc(name), lc(cls), lc(cs), Number(level), lc(src || cs)].join("|")) ?? null;
  }

  /** subclassFeature-Referenz "Name|Class|ClassSource|Subclass|SubclassSource|Level|Source" auflösen. */
  subclassFeature(ref) {
    const [name, cls, clsSrc, sc, scSrc, level, src] = String(ref).split("|");
    const cs = clsSrc || "PHB";
    const ss = scSrc || cs;
    return this.db.idx.subclassFeature.get([lc(name), lc(cls), lc(cs), lc(sc), lc(ss), Number(level), lc(src || ss)].join("|")) ?? null;
  }

  fluff(kind, name, source) {
    const list = this.db?.[`${kind}Fluff`] ?? [];
    return list.find((f) => lc(f.name) === lc(name) && lc(f.source) === lc(source)) ?? null;
  }

  /** Klassen-Fluff (Bilder/Beschreibung) nachladen. */
  async classFluff(cls) {
    const file = this.db?.classFluffIndex?.[lc(cls.name).replace(/[^a-z]/g, "")];
    if (!file) return null;
    try {
      const j = await this.data(`data/class/${file}`);
      return (j.classFluff ?? []).find((f) => lc(f.name) === lc(cls.name) && lc(f.source) === lc(cls.source)) ?? null;
    } catch (e) { return null; }
  }
}
