/**
 * Regel-Konstanten und Parser für 5e.tools-Datenstrukturen.
 * Alles hier ist unabhängig von Foundry und lässt sich in Node testen.
 */

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
export const ABILITY_LABEL = { str: "Stärke", dex: "Geschicklichkeit", con: "Konstitution", int: "Intelligenz", wis: "Weisheit", cha: "Charisma" };
export const ABILITY_SHORT = { str: "STÄ", dex: "GES", con: "KON", int: "INT", wis: "WEI", cha: "CHA" };
const ABILITY_FROM_LONG = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha" };
export const abilityKey = (s) => ABILITY_FROM_LONG[String(s).toLowerCase()] ?? String(s).toLowerCase().slice(0, 3);

export const mod = (score) => Math.floor((Number(score) - 10) / 2);
export const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
export const profBonus = (level) => Math.ceil(level / 4) + 1;

/* ---------------- Fertigkeiten ---------------- */

export const SKILLS = {
  acrobatics: { key: "acr", ability: "dex", label: "Akrobatik" },
  "animal handling": { key: "ani", ability: "wis", label: "Mit Tieren umgehen" },
  arcana: { key: "arc", ability: "int", label: "Arkane Kunde" },
  athletics: { key: "ath", ability: "str", label: "Athletik" },
  deception: { key: "dec", ability: "cha", label: "Täuschen" },
  history: { key: "his", ability: "int", label: "Geschichte" },
  insight: { key: "ins", ability: "wis", label: "Motiv erkennen" },
  intimidation: { key: "itm", ability: "cha", label: "Einschüchtern" },
  investigation: { key: "inv", ability: "int", label: "Nachforschungen" },
  medicine: { key: "med", ability: "wis", label: "Heilkunde" },
  nature: { key: "nat", ability: "int", label: "Naturkunde" },
  perception: { key: "prc", ability: "wis", label: "Wahrnehmung" },
  performance: { key: "prf", ability: "cha", label: "Auftreten" },
  persuasion: { key: "per", ability: "cha", label: "Überzeugen" },
  religion: { key: "rel", ability: "int", label: "Religion" },
  "sleight of hand": { key: "slt", ability: "dex", label: "Fingerfertigkeit" },
  stealth: { key: "ste", ability: "dex", label: "Heimlichkeit" },
  survival: { key: "sur", ability: "wis", label: "Überlebenskunst" }
};
export const SKILL_BY_KEY = Object.fromEntries(Object.entries(SKILLS).map(([n, s]) => [s.key, { ...s, name: n }]));
export const skillKey = (name) => SKILLS[String(name).toLowerCase()]?.key ?? null;

/* ---------------- Werkzeuge ---------------- */

export const TOOLS = {
  "alchemist's supplies": { key: "alchemist", cat: "art", label: "Alchemistenausrüstung" },
  "brewer's supplies": { key: "brewer", cat: "art", label: "Brauerausrüstung" },
  "calligrapher's supplies": { key: "calligrapher", cat: "art", label: "Kalligrafenausrüstung" },
  "carpenter's tools": { key: "carpenter", cat: "art", label: "Zimmermannswerkzeug" },
  "cartographer's tools": { key: "cartographer", cat: "art", label: "Kartografenwerkzeug" },
  "cobbler's tools": { key: "cobbler", cat: "art", label: "Schusterwerkzeug" },
  "cook's utensils": { key: "cook", cat: "art", label: "Kochutensilien" },
  "glassblower's tools": { key: "glassblower", cat: "art", label: "Glasbläserwerkzeug" },
  "jeweler's tools": { key: "jeweler", cat: "art", label: "Juwelierwerkzeug" },
  "leatherworker's tools": { key: "leatherworker", cat: "art", label: "Lederverarbeitungswerkzeug" },
  "mason's tools": { key: "mason", cat: "art", label: "Maurerwerkzeug" },
  "painter's supplies": { key: "painter", cat: "art", label: "Malerausrüstung" },
  "potter's tools": { key: "potter", cat: "art", label: "Töpferwerkzeug" },
  "smith's tools": { key: "smith", cat: "art", label: "Schmiedewerkzeug" },
  "tinker's tools": { key: "tinker", cat: "art", label: "Tüftlerwerkzeug" },
  "weaver's tools": { key: "weaver", cat: "art", label: "Weberwerkzeug" },
  "woodcarver's tools": { key: "woodcarver", cat: "art", label: "Holzschnitzwerkzeug" },
  "disguise kit": { key: "disg", cat: "other", label: "Verkleidungsset" },
  "forgery kit": { key: "forg", cat: "other", label: "Fälscherwerkzeug" },
  "herbalism kit": { key: "herb", cat: "other", label: "Kräuterkundeset" },
  "navigator's tools": { key: "navg", cat: "other", label: "Navigationswerkzeug" },
  "poisoner's kit": { key: "pois", cat: "other", label: "Giftmischerset" },
  "thieves' tools": { key: "thief", cat: "other", label: "Diebeswerkzeug" },
  "dice set": { key: "dice", cat: "game", label: "Würfelspiel" },
  "dragonchess set": { key: "chess", cat: "game", label: "Drachenschach" },
  "playing card set": { key: "card", cat: "game", label: "Kartenspiel" },
  "three-dragon ante set": { key: "card", cat: "game", label: "Drei-Drachen-Ante" },
  bagpipes: { key: "bagpipes", cat: "music", label: "Dudelsack" },
  drum: { key: "drum", cat: "music", label: "Trommel" },
  dulcimer: { key: "dulcimer", cat: "music", label: "Hackbrett" },
  flute: { key: "flute", cat: "music", label: "Flöte" },
  horn: { key: "horn", cat: "music", label: "Horn" },
  lute: { key: "lute", cat: "music", label: "Laute" },
  lyre: { key: "lyre", cat: "music", label: "Leier" },
  "pan flute": { key: "panflute", cat: "music", label: "Panflöte" },
  shawm: { key: "shawm", cat: "music", label: "Schalmei" },
  viol: { key: "viol", cat: "music", label: "Fiedel" }
};
export const TOOL_BY_KEY = {};
for (const [n, t] of Object.entries(TOOLS)) TOOL_BY_KEY[t.key] ??= { ...t, name: n };
export const toolKey = (name) => TOOLS[String(name).toLowerCase()]?.key ?? null;
const TOOL_ANY = { anyArtisansTool: "art", anyMusicalInstrument: "music", anyGamingSet: "game", anyTool: null, any: null };
const TOOL_CAT_NAMES = { "musical instrument": "music", "musical instruments": "music", "gaming set": "game", "gaming sets": "game", "artisan's tools": "art", "artisan tools": "art", "tool": null, "tools": null };
export const toolsOfCat = (cat) => [...new Set(Object.values(TOOLS).filter((t) => !cat || t.cat === cat).map((t) => t.key))];

/* ---------------- Sprachen ---------------- */

export const LANGUAGES = {
  common: { key: "common", std: true, label: "Gemeinsprache" },
  "common sign language": { key: "sign", std: true, label: "Gemeinsprache (Zeichen)" },
  sign: { key: "sign", std: true, label: "Gemeinsprache (Zeichen)" },
  draconic: { key: "draconic", std: true, label: "Drakonisch" },
  dwarvish: { key: "dwarvish", std: true, label: "Zwergisch" },
  elvish: { key: "elvish", std: true, label: "Elfisch" },
  giant: { key: "giant", std: true, label: "Riesisch" },
  gnomish: { key: "gnomish", std: true, label: "Gnomisch" },
  goblin: { key: "goblin", std: true, label: "Goblinisch" },
  halfling: { key: "halfling", std: true, label: "Halblingisch" },
  orc: { key: "orc", std: true, label: "Orkisch" },
  abyssal: { key: "abyssal", label: "Abyssisch" },
  celestial: { key: "celestial", label: "Celestisch" },
  "deep speech": { key: "deep", label: "Tiefensprache" },
  infernal: { key: "infernal", label: "Infernalisch" },
  primordial: { key: "primordial", label: "Urtümlich" },
  sylvan: { key: "sylvan", label: "Sylvanisch" },
  undercommon: { key: "undercommon", label: "Gemeinsprache der Unterreiche" },
  "thieves' cant": { key: "cant", label: "Diebessprache" },
  druidic: { key: "druidic", label: "Druidisch" },
  aquan: { key: "aquan", label: "Aqual" },
  auran: { key: "auran", label: "Aural" },
  ignan: { key: "ignan", label: "Ignal" },
  terran: { key: "terran", label: "Terral" },
  gith: { key: "gith", label: "Gith" },
  gnoll: { key: "gnoll", label: "Gnollisch" },
  aarakocra: { key: "aarakocra", label: "Aarakocra" }
};
export const LANG_BY_KEY = {};
for (const [n, l] of Object.entries(LANGUAGES)) LANG_BY_KEY[l.key] ??= { ...l, name: n };
export const langKey = (name) => LANGUAGES[String(name).toLowerCase()]?.key ?? null;
export const standardLanguages = () => [...new Set(Object.values(LANGUAGES).filter((l) => l.std && l.key !== "common").map((l) => l.key))];
export const allLanguages = () => [...new Set(Object.values(LANGUAGES).map((l) => l.key))];

/* ---------------- Rüstung / Waffen ---------------- */

export const ARMOR_PROF = { light: "lgt", medium: "med", heavy: "hvy", shield: "shl", "light armor": "lgt", "medium armor": "med", "heavy armor": "hvy", shields: "shl" };
export const ARMOR_LABEL = { lgt: "Leichte Rüstung", med: "Mittelschwere Rüstung", hvy: "Schwere Rüstung", shl: "Schilde" };
export const WEAPON_LABEL = { sim: "Einfache Waffen", mar: "Kriegswaffen" };
export const DAMAGE_TYPES = { A: "acid", B: "bludgeoning", C: "cold", F: "fire", O: "force", L: "lightning", N: "necrotic", P: "piercing", I: "poison", Y: "psychic", R: "radiant", S: "slashing", T: "thunder" };
export const DAMAGE_LABEL = { acid: "Säure", bludgeoning: "Wucht", cold: "Kälte", fire: "Feuer", force: "Energie", lightning: "Blitz", necrotic: "Nekrotisch", piercing: "Stich", poison: "Gift", psychic: "Psychisch", radiant: "Gleißend", slashing: "Hieb", thunder: "Schall" };
export const SCHOOLS = { A: "abj", C: "con", D: "div", E: "enc", V: "evo", I: "ill", N: "nec", T: "trs" };
export const SCHOOL_LABEL = { A: "Bannmagie", C: "Beschwörung", D: "Erkenntnis", E: "Verzauberung", V: "Hervorrufung", I: "Illusion", N: "Nekromantie", T: "Verwandlung" };
export const SIZE = { T: "tiny", S: "sm", M: "med", L: "lg", H: "huge", G: "grg" };
export const SIZE_LABEL = { T: "Winzig", S: "Klein", M: "Mittelgroß", L: "Groß", H: "Riesig", G: "Gigantisch" };

/** Waffen-Proficiency-Text aus 5e.tools ("simple", "{@item longsword|phb|longswords}") → dnd5e-Schlüssel. */
export function weaponProfKey(entry) {
  const s = String(entry?.proficiency ?? entry).toLowerCase();
  if (/^simple/.test(s)) return "sim";
  if (/^martial/.test(s)) return "mar";
  const m = s.match(/\{@item ([^|}]+)/);
  const name = (m ? m[1] : s).replace(/s$/, "").replace(/[^a-z]/g, "");
  return name || null;
}

/* ---------------- Werte ---------------- */

export const POINT_BUY_COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

/* ---------------- Proficiency-Spezifikationen ---------------- */

/**
 * Normalisierte Form: { fixed: [key...], choices: [{ count, from: [key...], label }] }
 * kind: "skill" | "tool" | "language"
 */
export function parseProfs(arr, kind) {
  const out = { fixed: [], choices: [], alternatives: null };
  if (!Array.isArray(arr) || !arr.length) return out;
  // Mehrere Objekte = Alternativen (selten). Wir nehmen das erste, merken uns den Rest.
  const blocks = arr.length > 1 && kind !== "language" ? [arr[0]] : arr;
  if (arr.length > 1 && kind !== "language") out.alternatives = arr.length;
  const keyFn = kind === "skill" ? skillKey : kind === "tool" ? toolKey : langKey;
  const allFn = kind === "skill" ? () => Object.values(SKILLS).map((s) => s.key) : kind === "tool" ? () => toolsOfCat(null) : allLanguages;
  for (const b of blocks) {
    for (const [k, v] of Object.entries(b)) {
      if (k === "choose") {
        const ch = Array.isArray(v) ? v : [v];
        for (const c of ch) {
          const from = [];
          for (const f of c.from ?? []) {
            if (f === "anySkill") from.push(...Object.values(SKILLS).map((s) => s.key));
            else if (f in TOOL_ANY || f === "anyTool") from.push(...toolsOfCat(TOOL_ANY[f]));
            else if (f === "anyStandard" || f === "other") from.push(...standardLanguages());
            else if (TOOL_CAT_NAMES[String(f).toLowerCase()] !== undefined) from.push(...toolsOfCat(TOOL_CAT_NAMES[String(f).toLowerCase()]));
            else { const key = keyFn(f); if (key) from.push(key); }
          }
          out.choices.push({ count: c.count ?? 1, from: [...new Set(from)] });
        }
      } else if (k === "any" || k === "anySkill" || k === "anyTool") {
        out.choices.push({ count: Number(v) || 1, from: allFn() });
      } else if (k === "anyStandard") {
        out.choices.push({ count: Number(v) || 1, from: standardLanguages() });
      } else if (k === "anyExotic") {
        out.choices.push({ count: Number(v) || 1, from: allLanguages().filter((l) => !standardLanguages().includes(l) && l !== "common") });
      } else if (k in TOOL_ANY) {
        out.choices.push({ count: Number(v) || 1, from: toolsOfCat(TOOL_ANY[k]) });
      } else if (v === true) {
        const key = keyFn(k);
        if (key) out.fixed.push(key); else out.fixed.push(`custom:${k}`);
      }
    }
  }
  return out;
}

/** "skillToolLanguageProficiencies" (z. B. Skilled) → Liste gemischter Wahlen. */
export function parseMixedProfs(arr) {
  const out = [];
  for (const b of arr ?? []) for (const c of b.choose ?? []) {
    const from = [];
    for (const f of c.from ?? []) {
      if (f === "anySkill") from.push(...Object.values(SKILLS).map((s) => `skill:${s.key}`));
      else if (f === "anyTool") from.push(...toolsOfCat(null).map((t) => `tool:${t}`));
      else if (f === "anyLanguage" || f === "anyStandardLanguage") from.push(...allLanguages().map((l) => `language:${l}`));
    }
    out.push({ count: c.count ?? 1, from });
  }
  return out;
}

/* ---------------- Attributswerte ---------------- */

/**
 * 5e.tools "ability" → Alternativen [{ fixed:{str:2}, picks:[{ from:[...], amounts:[2,1] }], label }]
 * amounts: Liste der Boni, die auf verschiedene Attribute verteilt werden.
 */
export function parseAbility(arr) {
  if (!Array.isArray(arr) || !arr.length) return [];
  return arr.map((a) => {
    const alt = { fixed: {}, picks: [] };
    for (const [k, v] of Object.entries(a)) {
      if (ABILITIES.includes(k)) alt.fixed[k] = v;
      else if (k === "choose" || k === "choose2") {
        if (v.weighted) alt.picks.push({ from: v.weighted.from ?? ABILITIES, amounts: [...v.weighted.weights] });
        else alt.picks.push({ from: v.from ?? ABILITIES, amounts: Array(v.count ?? 1).fill(v.amount ?? 1) });
      }
    }
    const parts = [];
    for (const [k, v] of Object.entries(alt.fixed)) parts.push(`${ABILITY_SHORT[k]} ${signed(v)}`);
    for (const p of alt.picks) parts.push(`${p.amounts.map(signed).join(" / ")} auf ${p.from.length === 6 ? "beliebige" : p.from.map((x) => ABILITY_SHORT[x]).join(", ")}`);
    alt.label = parts.join(", ");
    return alt;
  });
}

/* ---------------- Talente ---------------- */

/** 5e.tools "feats" → { fixed:[{uid, option}], choices:[{count, categories, any}] } */
export function parseFeatGrants(arr) {
  const out = { fixed: [], choices: [] };
  for (const b of arr ?? []) for (const [k, v] of Object.entries(b)) {
    if (k === "anyFromCategory") out.choices.push({ count: v.count ?? 1, categories: v.category ?? [] });
    else if (k === "any") out.choices.push({ count: Number(v) || 1, categories: null });
    else if (v === true) {
      const [nameOpt, src] = k.split("|");
      const [name, option] = nameOpt.split(";").map((x) => x?.trim());
      out.fixed.push({ uid: `${name}|${src ?? ""}`, name, source: src, option: option ?? null });
    }
  }
  return out;
}

export const FEAT_CATEGORY = { O: "Herkunft", G: "Allgemein", FS: "Kampfstil", EB: "Epische Gabe", D: "Drachenmal", DG: "Dunkle Gabe" };

/** Voraussetzung "Stufe" eines Feats (kleinste geforderte Stufe, sonst 0). */
export function featLevelReq(feat) {
  const lv = (feat.prerequisite ?? []).map((p) => p.level).filter((x) => x != null)
    .map((l) => (typeof l === "object" ? l.level ?? 0 : l));
  return lv.length ? Math.min(...lv) : 0;
}

/** Prüft einfache Feat-Voraussetzungen (Stufe, Attribut). Liefert Liste der nicht erfüllten Punkte. */
export function featPrereqProblems(feat, { level = 1, scores = {} } = {}) {
  const pre = feat.prerequisite;
  if (!pre?.length) return [];
  const alternatives = pre.map((p) => {
    const probs = [];
    if (p.level != null) {
      const lv = typeof p.level === "object" ? p.level.level : p.level;
      if (lv > level) probs.push(`Stufe ${lv}`);
    }
    if (p.ability) {
      const ok = p.ability.some((a) => Object.entries(a).every(([k, v]) => (scores[k] ?? 0) >= v));
      if (!ok) probs.push(p.ability.map((a) => Object.entries(a).map(([k, v]) => `${ABILITY_SHORT[k]} ${v}`).join(" & ")).join(" oder "));
    }
    return probs;
  });
  return alternatives.some((p) => !p.length) ? [] : alternatives[0];
}

/* ---------------- Zauber ---------------- */

/** Filterstring "level=0;1|class=Wizard|school=A" */
export function parseSpellFilter(str) {
  const f = { levels: null, classes: null, schools: null, ritual: false, raw: str };
  for (const part of String(str).split("|")) {
    const [k, v] = part.split("=");
    if (!v) continue;
    const vals = v.split(";").map((x) => x.trim().toLowerCase());
    if (k === "level") f.levels = vals.map(Number);
    else if (k === "class") f.classes = vals;
    else if (k === "school") f.schools = vals.map((x) => x.toUpperCase());
    else if (k === "components & miscellaneous" && vals.includes("ritual")) f.ritual = true;
  }
  return f;
}

/**
 * additionalSpells-Eintrag für eine Charakterstufe auflösen.
 * Liefert { fixed:[{uid, how}], choices:[{filter, count, how}], ability, name }
 * how: "known" | "innate" | "prepared" | "expanded"
 */
export function resolveAdditionalSpells(block, charLevel, casterLevel = charLevel) {
  const out = { fixed: [], choices: [], ability: block.ability ?? null, name: block.name ?? null, expanded: [] };
  const take = (val, how, lvl) => {
    if (val == null) return;
    if (Array.isArray(val)) {
      for (const v of val) {
        if (typeof v === "string") (how === "expanded" ? out.expanded : out.fixed).push({ uid: v, how, level: lvl });
        else if (v?.choose) out.choices.push({ filter: parseSpellFilter(v.choose), count: v.count ?? 1, how, level: lvl });
        else if (v?.all) out.expanded.push({ filter: parseSpellFilter(v.all), how });
      }
      return;
    }
    if (typeof val === "object") {
      // { daily: { "1": [...] } } / { will: [...] } / { rest: {...} } / { ritual: [...] } / { "_": [...] }
      for (const [k, v] of Object.entries(val)) {
        if (["daily", "rest", "resource", "restLong"].includes(k)) for (const vv of Object.values(v)) take(vv, how, lvl);
        else take(v, how, lvl);
      }
    }
  };
  for (const how of ["known", "innate", "prepared", "expanded"]) {
    const m = block[how];
    if (!m) continue;
    for (const [lvKey, val] of Object.entries(m)) {
      const lv = lvKey === "_" ? 0 : Number(String(lvKey).replace(/\D/g, ""));
      const isCaster = String(lvKey).startsWith("s");
      if ((isCaster ? casterLevel : charLevel) < lv) continue;
      take(val, how, lv);
    }
  }
  return out;
}

const FULL_MAX = (cl) => Math.min(9, Math.ceil(cl / 2));
/** Höchster Zaubergrad nach Zauberprogression und Klassenstufe. */
export function maxSpellLevel(progression, level) {
  switch (progression) {
    case "full": return FULL_MAX(level);
    case "artificer": return FULL_MAX(Math.ceil(level / 2));
    case "1/2": return level < 2 ? 0 : FULL_MAX(Math.floor(level / 2));
    case "1/3": return level < 3 ? 0 : FULL_MAX(Math.floor(level / 3));
    case "pact": return Math.min(5, Math.ceil(level / 2));
    default: return 0;
  }
}

/** dnd5e-Zauberprogression aus 5e.tools-casterProgression. */
export const DND5E_PROGRESSION = { full: "full", "1/2": "half", "1/3": "third", artificer: "artificer", pact: "pact" };

/** "<$level$> + <$int_mod$>" auswerten. */
export function evalPreparedFormula(formula, { level, scores }) {
  if (!formula) return null;
  let expr = String(formula).replace(/<\$level\$>/g, String(level));
  expr = expr.replace(/<\$(\w{3})_mod\$>/g, (_, a) => String(mod(scores[a] ?? 10)));
  if (!/^[\d\s+\-*/().]+$/.test(expr)) return null;
  try { return Math.max(1, Math.floor(Function(`"use strict";return (${expr})`)())); } catch (e) { return null; }
}

/* ---------------- Ausrüstung ---------------- */

/**
 * startingEquipment (Klasse: .defaultData, Hintergrund: Array) → { rows:[{ fixed:[...], options:{A:[...],B:[...]} }] }
 * Einträge: { kind:"item", uid, name, qty, contains } | { kind:"value", cp } | { kind:"special", name, qty } | { kind:"equipmentType", type, qty }
 */
export function parseStartingEquipment(rows) {
  const out = [];
  const norm = (e) => {
    if (typeof e === "string") return { kind: "item", uid: e, qty: 1 };
    if (e.value != null) return { kind: "value", cp: e.value };
    if (e.item) return { kind: "item", uid: e.item, name: e.displayName ?? null, qty: e.quantity ?? 1, contains: e.containsValue ?? 0 };
    if (e.special) return { kind: "special", name: e.special, qty: e.quantity ?? 1, contains: e.containsValue ?? 0 };
    if (e.equipmentType) return { kind: "equipmentType", type: e.equipmentType, qty: e.quantity ?? 1 };
    return null;
  };
  for (const r of rows ?? []) {
    const row = { fixed: [], options: {} };
    for (const [k, list] of Object.entries(r)) {
      const items = (list ?? []).map(norm).filter(Boolean);
      if (k === "_") row.fixed.push(...items);
      else row.options[k.toUpperCase()] = items;
    }
    out.push(row);
  }
  return out;
}

/** "{@dice 5d4 × 10|...}" → "5d4*10" (in GM). */
export function goldFormula(str) {
  if (!str) return null;
  const m = String(str).match(/\{@dice ([^|}]+)/);
  const f = (m ? m[1] : String(str)).replace(/×/g, "*").replace(/\s+/g, "");
  return /^[\dd+*\-]+$/i.test(f) ? f : null;
}

export const EQUIPMENT_TYPE_LABEL = {
  weaponSimple: "Einfache Waffe", weaponSimpleMelee: "Einfache Nahkampfwaffe", weaponSimpleRanged: "Einfache Fernkampfwaffe",
  weaponMartial: "Kriegswaffe", weaponMartialMelee: "Kriegs-Nahkampfwaffe", weaponMartialRanged: "Kriegs-Fernkampfwaffe",
  instrumentMusical: "Musikinstrument", toolArtisan: "Handwerkszeug", setGaming: "Spieleset",
  focusSpellcastingArcane: "Arkaner Fokus", focusSpellcastingDruidic: "Druidischer Fokus", focusSpellcastingHoly: "Heiliges Symbol"
};

/** Geldbetrag in Kupfer → Text. */
export function formatCp(cp) {
  cp = Math.round(cp);
  const gp = Math.floor(cp / 100), sp = Math.floor((cp % 100) / 10), c = cp % 10;
  const parts = [];
  if (gp) parts.push(`${gp} GM`);
  if (sp) parts.push(`${sp} SM`);
  if (c) parts.push(`${c} KM`);
  return parts.join(" ") || "0 GM";
}

export function cpToCurrency(cp) {
  cp = Math.max(0, Math.round(cp));
  return { pp: 0, gp: Math.floor(cp / 100), ep: 0, sp: Math.floor((cp % 100) / 10), cp: cp % 10 };
}
