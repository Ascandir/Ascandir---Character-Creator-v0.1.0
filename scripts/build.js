/**
 * Baut aus dem Creator-Zustand einen dnd5e-Charakter (Actor + Items).
 */
import { tr, translateDom, notify, confirmDialog, cycleLang, langButton } from "./i18n.js";
import { ID } from "./config.js";
import { renderEntries, stripTags } from "./render.js";
import {
  ABILITIES, SCHOOLS, DAMAGE_TYPES, SIZE, cpToCurrency, toolKey, TOOLS, DND5E_PROGRESSION, resolveAdditionalSpells, SKILL_BY_KEY
} from "./rules.js";

const lc = (s) => String(s ?? "").toLowerCase();
const slug = (s) => lc(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const rid = () => foundry.utils.randomID();

/* -------------------------------------------- */
/*  Kompendium-Abgleich                         */
/* -------------------------------------------- */

let matchIndex = null;
async function packIndex(cfg) {
  if (matchIndex?.key === JSON.stringify(cfg.matchPacks)) return matchIndex.map;
  const ids = cfg.matchPacks?.length ? cfg.matchPacks : game.packs.filter((p) => p.documentName === "Item").map((p) => p.collection);
  const map = new Map();
  for (const id of ids) {
    const pack = game.packs.get(id);
    if (!pack || pack.documentName !== "Item") continue;
    try {
      const idx = await pack.getIndex({ fields: ["system.type.value"] });
      for (const e of idx) {
        const k = `${e.type}|${lc(e.name)}`;
        if (!map.has(k)) map.set(k, e.uuid);
      }
    } catch (err) { /* Kompendium nicht lesbar */ }
  }
  matchIndex = { key: JSON.stringify(cfg.matchPacks), map };
  return map;
}

/**
 * Passende Klasse/Unterklasse aus den dnd5e-Systemkompendien (SRD 2014/2024) für 5e.tools-Klassen:
 * liefert Skalenwerte (z. B. @scale.monk.die) und die fertig automatisierten Merkmale je Stufe.
 */
const sysKitCache = new Map();
async function systemKit(ent, type) {
  const src = String(ent?.source ?? "").toUpperCase();
  const packId = src === "XPHB" ? "dnd5e.classes24" : src === "PHB" ? "dnd5e.classes" : null;
  if (!packId) return null;
  const key = `${packId}|${type}|${lc(ent.name)}`;
  if (sysKitCache.has(key)) return sysKitCache.get(key);
  let kit = null;
  try {
    const pack = game.packs.get(packId);
    if (pack) {
      const idx = await pack.getIndex();
      const hit = idx.find((e) => e.type === type && lc(e.name) === lc(ent.name));
      const doc = hit ? await pack.getDocument(hit._id) : null;
      if (doc) {
        const advs = Array.isArray(doc.system.advancement) ? doc.system.advancement : [...(doc.system.advancement?.values?.() ?? Object.values(doc.system.advancement ?? {}))];
        const plain = advs.map((a) => (a.toObject ? a.toObject() : foundry.utils.deepClone(a)));
        const grants = [];
        for (const a of plain) if (a.type === "ItemGrant") for (const it of a.configuration?.items ?? []) if (it?.uuid && !it.optional) grants.push({ level: Number(a.level ?? 1), uuid: it.uuid });
        kit = { scale: plain.filter((a) => a.type === "ScaleValue"), grants, identifier: doc.system.identifier };
      }
    }
  } catch (e) { console.warn(`${ID} | Systemklasse`, e); }
  sysKitCache.set(key, kit);
  return kit;
}

/** Merkmale einer Klasse: fertige dnd5e-Merkmale, wo vorhanden, sonst unser Text-Merkmal. */
async function kitFeatures(kit, L, origin) {
  const out = [];
  const names = new Set();
  for (const g of kit?.grants ?? []) {
    if (g.level > L) continue;
    const o = await packDoc(g.uuid);
    if (!o) continue;
    names.add(lc(o.name));
    out.push(markOrigin(o, origin, g.level));
  }
  return { items: out, names };
}

async function fromPack(cfg, type, name) {
  if (!cfg.preferPacks) return null;
  const map = await packIndex(cfg);
  const types = Array.isArray(type) ? type : [type];
  for (const t of types) {
    const uuid = map.get(`${t}|${lc(name)}`);
    if (uuid) {
      const doc = await fromUuid(uuid);
      if (doc) { const o = doc.toObject(); delete o._id; foundry.utils.setProperty(o, "_stats.compendiumSource", uuid); return o; }
    }
  }
  return null;
}

async function packDoc(uuid) {
  const doc = await fromUuid(uuid);
  if (!doc) return null;
  const o = doc.toObject();
  delete o._id;
  foundry.utils.setProperty(o, "_stats.compendiumSource", uuid);
  return o;
}

/* -------------------------------------------- */
/*  5e.tools → dnd5e                            */
/* -------------------------------------------- */

function html(catalog, entries) {
  return renderEntries(entries ?? [], { resolve: catalog.resolveRef, img: (h) => catalog.ft?.img(h), forFoundry: true })
    .replace(/<a class="cc-ref"[^>]*>(.*?)<\/a>/g, "<strong>$1</strong>")
    .replace(/<span class="cc-(?:tagref|dice)">(.*?)<\/span>/g, "$1");
}

function sourceField(catalog, ent) {
  const name = ent.sourceName ?? catalog.ft?.sources.info(ent.source)?.name ?? ent.source;
  return { book: name, page: ent.raw?.page ? String(ent.raw.page) : "", custom: "", license: "" };
}

function featureItem(catalog, { name, entries, htmlText, type = "class", subtype = "", requirements = "", source, origin = null, level = null }) {
  return {
    name: stripTags(name), type: "feat", img: "icons/svg/book.svg",
    system: { description: { value: htmlText ?? html(catalog, entries) }, type: { value: type, subtype }, requirements, source: source ?? {} },
    flags: { [ID]: { generated: true, origin: origin ?? (type === "race" || type === "background" ? type : "class"), level } }
  };
}

/** Zauberattribut der (ersten) zaubernden Klasse/Unterklasse – dnd5e markiert damit das Haupt-Zauberwirken. */
function primaryCastingAbility(items) {
  const casters = items.filter((i) => ["class", "subclass"].includes(i.type ?? i?.type))
    .map((i) => (i.system ?? {}).spellcasting ?? {})
    .filter((sc) => sc.ability && sc.progression && sc.progression !== "none");
  return casters[0]?.ability ?? null;
}

const ORIGIN_OF_KEY = { race: "race", bg: "background", cls: "class", sub: "subclass" };
const originOfKey = (key) => ORIGIN_OF_KEY[String(key ?? "").split(":")[0]] ?? null;
const markOrigin = (item, origin, level = null) => {
  if (item && origin && !item.flags?.[ID]?.origin) foundry.utils.setProperty(item, `flags.${ID}.origin`, origin);
  if (item && level != null && item.flags?.[ID]?.level == null) foundry.utils.setProperty(item, `flags.${ID}.level`, level);
  return item;
};

/* -------------------------------------------- */
/*  Symbole & Gruppierung im Charakterbogen     */
/* -------------------------------------------- */

let iconData = null;
async function icons() {
  if (iconData) return iconData;
  try { iconData = await (await fetch(`modules/${ID}/data/icons.json`)).json(); }
  catch (e) { iconData = { class: {}, subclass: {}, feature: {}, race: {}, background: {}, feat: {}, word: {}, fallback: {} }; }
  return iconData;
}

const isGenericImg = (img) => !img || /^icons\/svg\//.test(img) || /mystery-man/.test(img);
const cleanName = (n) => lc(n).replace(/\s*\(.*?\)\s*/g, " ").replace(/^(fighting style|eldritch invocation|metamagic|maneuver|feature):\s*/, "").trim();

/** Passendes Symbol für ein Item suchen: eigene Kompendien → dnd5e-Symbole → Stichwort → Elternteil. */
async function pickIcon(cfg, item, parentImg) {
  const ic = await icons();
  const n = cleanName(item.name);
  const packImg = await packImgFor(cfg, item.type, item.name);
  if (packImg) return packImg;
  const t = item.type;
  if (t === "class") return ic.class[n] ?? ic.fallback[n] ?? ic.fallback.class;
  if (t === "subclass") return ic.subclass[n] ?? parentImg ?? ic.fallback.class;
  if (t === "race") return ic.race[n] ?? ic.race[n.split(" ").pop()] ?? ic.race[n.split(" ")[0]] ?? ic.fallback.race;
  if (t === "background") return ic.background[n] ?? ic.fallback.background;
  if (t === "feat") {
    const direct = ic.feature[n] ?? ic.feat[n] ?? ic.feature[lc(item.name)] ?? ic.feat[lc(item.name)];
    if (direct) return direct;
    for (const w of n.match(/[a-z]+/g) ?? []) if (w.length > 3 && ic.word[w]) return ic.word[w];
    return parentImg ?? ic.fallback.feature;
  }
  if (t === "spell") return ic.spell?.[n] ?? ic.spell?.[lc(item.name)] ?? null;
  const base = n.replace(/\s*\[.*?\]\s*/g, " ").trim();
  return ic.item?.[base] ?? ic.item?.[base.replace(/s$/, "")] ?? ic.item?.[`${base}s`] ?? ic.item?.[base.replace(/\s*\(.*$/, "")] ?? null;
}

let imgIndex = null;
async function packImgFor(cfg, type, name) {
  if (!imgIndex) {
    imgIndex = new Map();
    for (const pack of game.packs.filter((p) => p.documentName === "Item")) {
      try {
        const idx = await pack.getIndex();
        for (const e of idx) if (e.img && !isGenericImg(e.img)) { const k = `${e.type}|${lc(e.name)}`; if (!imgIndex.has(k)) imgIndex.set(k, e.img); }
      } catch (err) { /* nicht lesbar */ }
    }
  }
  return imgIndex.get(`${type}|${lc(name)}`) ?? imgIndex.get(`${type}|${cleanName(name)}`) ?? null;
}

/** RK-Berechnung, die bestimmte Merkmale aktivieren (als Effekt, damit es auch bei Mehrklassen passt). */
const AC_CALC = [
  [/^unarmored defense$/i, /monk|mönch/i, "unarmoredMonk"],
  [/^unarmored defense$/i, /barbarian|barbar/i, "unarmoredBarb"],
  [/^draconic resilience$/i, null, "draconic"]
];
/** Effekt im Format von Foundry v14 / dnd5e 6 (system.changes). */
function ruleEffect(it, changes) {
  return {
    _id: rid(), name: it.name, img: it.img, type: "base", transfer: true, disabled: false,
    system: { changes: changes.map((c) => ({ _id: rid(), key: c.key, value: String(c.value), type: c.type ?? "add", phase: "initial", priority: null })) }
  };
}

function addRuleEffects(it, parent) {
  if (it.effects?.length || it.flags?.[ID]?.generated !== true) return;
  const nat = it.flags?.[ID]?.naturalArmor;
  if (nat) {
    const changes = [];
    if (nat.formula) changes.push({ key: "system.attributes.ac.formulas", value: nat.formula });
    if (nat.bonus) changes.push({ key: "system.attributes.ac.bonus", value: `+${nat.bonus}` });
    if (changes.length) it.effects = [ruleEffect(it, changes)];
    return;
  }
  const ctx = `${parent?.name ?? ""} ${it.system?.requirements ?? ""}`;
  const hit = AC_CALC.find(([n, p]) => n.test(cleanName(it.name)) && (!p || p.test(ctx)));
  if (!hit) return;
  // dnd5e 6 nimmt automatisch die beste aller hinterlegten Berechnungen
  it.effects = [ruleEffect(it, [{ key: "system.attributes.ac.calcs", value: hit[2] }])];
}

/* -------- Natürliche Waffen & Rüstung von Spezies ----------------------- */

const ABIL_WORD = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha" };
const DMG_RE = /\b(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\b/i;
const NAT_NAME_RE = /bite|fang|claw|talon|horn|hoo(f|ves)|tusk|ram\b|tail|sting|natural weapon|maw|beak|gore|slam|pincer|fist/i;

/** Reiner Text aus 5e.tools-Einträgen ({@damage 1d6} → 1d6). */
function plainText(entries) {
  const out = [];
  const walk = (e) => {
    if (typeof e === "string") out.push(e.replace(/\{@\w+ ([^}|]*)[^}]*\}/g, "$1"));
    else if (Array.isArray(e)) e.forEach(walk);
    else if (e && typeof e === "object") { if (e.entries) walk(e.entries); if (e.items) walk(e.items); if (e.entry) walk(e.entry); }
  };
  walk(entries);
  return out.join(" ");
}

/** Erkennt Biss/Klauen/Hörner usw. und baut daraus eine natürliche Waffe. */
const CHOICE_TRAIT_RE = /enhancement|shifting|lineage|legacy|ancestry|heritage|^(variant|option)/i;
function naturalWeapon(trait, race, sourceSys) {
  if (CHOICE_TRAIT_RE.test(trait.name ?? "") || (trait.entries ?? []).some((e) => e?.type === "list" || e?.type === "options")) return null;
  const raw = JSON.stringify(trait.entries ?? []);
  const text = plainText(trait.entries ?? []);
  const nameHit = NAT_NAME_RE.test(trait.name ?? "");
  const textHit = /natural (melee )?weapon|unarmed strike|bite|claws?\b|horns?\b|talons?|hooves|fangs?|tail|stinger/i.test(text);
  if (!(nameHit || textHit)) return null;
  const dm = raw.match(/\{@damage (\d+)d(\d+)\}/);
  if (!dm) return null;
  // Schadensart: zuerst direkt hinter dem Würfel (bis "instead"), sonst im Satz davor
  const dice = `${dm[1]}d${dm[2]}`;
  const at = text.indexOf(dice);
  const sStart = Math.max(text.lastIndexOf(". ", at) + 1, 0);
  const afterPart = text.slice(at).split(/instead|\.\s/i)[0];
  const lastBefore = [...text.slice(sStart, at).matchAll(new RegExp(DMG_RE.source, "gi"))].pop();
  const type = (afterPart.match(DMG_RE)?.[1] ?? lastBefore?.[1] ?? "bludgeoning").toLowerCase();
  const finesse = /strength or dexterity|dexterity or strength/i.test(text);
  const abilM = text.match(/plus your (\w+) modifier|\+ your (\w+) modifier/i);
  const ability = finesse ? "" : (ABIL_WORD[lc(abilM?.[1] ?? abilM?.[2] ?? "")] ?? "");
  const reach = /reach (?:is|of) (\d+) feet|reach of (\d+)/i.exec(text);
  let name = String(trait.name ?? "Natural Weapon").replace(/\{@\w+ ([^}|]*)[^}]*\}/g, "$1");
  if (/^natural weapons?$/i.test(name) || /^animal enhancement|^shifting/i.test(name)) {
    const n = text.match(/\b(bite|claws?|horns?|talons?|hooves|tail|fangs?)\b/i);
    name = n ? n[1][0].toUpperCase() + n[1].slice(1).toLowerCase() : name;
  }
  const actId = rid();
  return {
    name, type: "weapon", img: "icons/svg/claw.svg",
    system: {
      description: { value: `<p>${text}</p>` }, source: sourceSys ?? {}, quantity: 1, weight: { value: 0, units: "lb" },
      type: { value: "natural", baseItem: "" }, equipped: true, proficient: 1, identified: true,
      properties: finesse ? ["fin"] : [],
      range: { value: null, long: null, reach: reach ? Number(reach[1] ?? reach[2]) : null, units: "ft" },
      damage: { base: { number: Number(dm[1]), denomination: Number(dm[2]), bonus: "", types: [type], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } }, versatile: {} },
      activities: { [actId]: { _id: actId, type: "attack", sort: 0, activation: { type: "action", value: null, override: false, condition: "" }, attack: { ability, bonus: "", critical: { threshold: null }, flat: false, type: { value: "melee", classification: "weapon" } }, damage: { includeBase: true, parts: [] } } }
    },
    flags: { [ID]: { generated: true, origin: "race", naturalWeapon: true, from: race.name } }
  };
}

/** Natürliche Rüstung: "AC ist 13 + Geschicklichkeitsmodifikator" oder "+N auf die RK". */
function naturalArmor(trait) {
  if (CHOICE_TRAIT_RE.test(trait.name ?? "") || (trait.entries ?? []).some((e) => e?.type === "list" || e?.type === "options")) return null;
  const text = plainText(trait.entries ?? []);
  const f = text.match(/(?:AC|Armor Class)[^.]*?(?:is|equals|equal to|of)\s*(\d+)\s*\+\s*your (\w+) modifier(?:[^.]*?\+\s*your (\w+) modifier)?/i);
  if (f && /armou?r|scales|hide|carapace|shell|skin|ac\b/i.test(text)) {
    const a = ABIL_WORD[lc(f[2])]; const b = ABIL_WORD[lc(f[3] ?? "")];
    if (a) return { formula: `${f[1]} + @abilities.${a}.mod${b ? ` + @abilities.${b}.mod` : ""}` };
  }
  const flat = text.match(/(?:AC|Armor Class)[^.]*?(?:is|equals|equal to|of)\s*(\d+)(?!\s*\+)/i);
  if (flat && Number(flat[1]) >= 10 && /natural armou?r|scales|carapace|shell|hide/i.test(`${trait.name} ${text}`)) return { formula: flat[1] };
  const bon = text.match(/\+(\d+) bonus to (?:your )?(?:AC|Armor Class)/i);
  if (bon && !/\b(action|reaction|while you|until|when you)\b/i.test(text) && /natural armou?r|scales|carapace|shell|hide|plating/i.test(`${trait.name} ${text}`)) return { bonus: Number(bon[1]) };
  return null;
}

/** Mönch: Kampfkunst erlaubt einen waffenlosen Angriff als Bonusaktion. */
function addMartialArtsBonus(items, hasMartialArts) {
  if (!hasMartialArts) return;
  for (const it of items) {
    if (it.type !== "weapon" || !/^unarmed strike/i.test(it.name ?? "")) continue;
    const acts = it.system?.activities ?? {};
    const list = Object.values(acts);
    if (list.some((a) => a.activation?.type === "bonus" && a.type === "attack")) continue;
    const base = list.find((a) => a.type === "attack");
    if (!base) continue;
    const copy = foundry.utils.deepClone(base);
    copy._id = rid(); copy.name = "Martial Arts (Bonus Action)"; copy.sort = (base.sort ?? 0) + 1;
    copy.activation = { ...(copy.activation ?? {}), type: "bonus", value: null, override: false };
    acts[copy._id] = copy;
    it.system.activities = acts;
  }
}

/**
 * Feste IDs vergeben, Symbole setzen und Merkmale ihrer Klasse/Spezies/Hintergrund zuordnen
 * (dnd5e gruppiert Merkmale über flags.dnd5e.advancementOrigin = "<Eltern-ID>.<Advancement-ID>").
 * parents: vorhandene Eltern-Items auf dem Akteur (für den Stufenaufstieg).
 * Rückgabe: { items, parentUpdates } – parentUpdates sind Advancement-Ergänzungen für bereits vorhandene Items.
 */
async function finalizeItems(cfg, items, parents = {}) {
  for (const it of items) if (!it._id) it._id = rid();
  const byType = (t) => items.find((i) => i.type === t);
  const P = {
    race: byType("race") ?? parents.race ?? null,
    background: byType("background") ?? parents.background ?? null,
    class: byType("class") ?? parents.class ?? null,
    subclass: byType("subclass") ?? parents.subclass ?? null
  };
  // Symbole der Eltern zuerst
  for (const t of ["class", "subclass", "race", "background"]) {
    const it = byType(t);
    if (it && isGenericImg(it.img)) it.img = (await pickIcon(cfg, it, t === "subclass" ? P.class?.img : null)) ?? it.img;
  }
  addMartialArtsBonus(items, items.some((i) => i.type === "feat" && /^martial arts$/i.test(i.name ?? "")) || !!parents.martialArts);
  const grants = new Map(); // parentId -> Map(level -> advancement)
  const newAdv = new Map();
  for (const it of items) {
    if (["class", "subclass", "race", "background"].includes(it.type)) continue;
    const origin = it.flags?.[ID]?.origin;
    const parent = origin ? P[origin] ?? (origin === "subclass" ? P.class : null) : null;
    if (isGenericImg(it.img)) it.img = (await pickIcon(cfg, it, parent?.img)) ?? it.img;
    if (it.type === "feat") addRuleEffects(it, parent);
    if (!parent || it.type !== "feat" || it.flags?.dnd5e?.advancementOrigin) continue;
    const pid = parent._id ?? parent.id;
    const level = Math.max(origin === "race" || origin === "background" ? 0 : 1, Number(it.flags?.[ID]?.level ?? (origin === "race" || origin === "background" ? 0 : 1)));
    if (!grants.has(pid)) grants.set(pid, new Map());
    const lv = grants.get(pid);
    if (!lv.has(level)) {
      const adv = { _id: rid(), type: "ItemGrant", level, title: "Merkmale", configuration: { items: [], optional: false, spell: null }, value: { added: {} } };
      lv.set(level, adv);
      if (!newAdv.has(pid)) newAdv.set(pid, []);
      newAdv.get(pid).push(adv);
    }
    const adv = lv.get(level);
    adv.value.added[it._id] = it._stats?.compendiumSource ?? "";
    foundry.utils.setProperty(it, "flags.dnd5e.advancementOrigin", `${pid}.${adv._id}`);
  }
  const parentUpdates = [];
  for (const [pid, advs] of newAdv) {
    const inList = items.find((i) => i._id === pid);
    if (inList) {
      const cur = Array.isArray(inList.system?.advancement) ? inList.system.advancement : Object.values(inList.system?.advancement ?? {});
      inList.system ??= {};
      inList.system.advancement = [...cur, ...advs];
    } else {
      const doc = Object.values(parents).find((p) => p && (p.id ?? p._id) === pid);
      const cur = doc?.toObject ? doc.toObject().system.advancement ?? [] : [];
      parentUpdates.push({ _id: pid, "system.advancement": [...(Array.isArray(cur) ? cur : Object.values(cur)), ...advs] });
    }
  }
  return { items, parentUpdates };
}

const FEAT_SUBTYPE = { O: "origin", G: "general", FS: "fightingStyle", "FS:P": "fightingStyle", "FS:R": "fightingStyle", EB: "epicBoon" };
const OPT_SUBTYPE = { EI: "eldritchInvocation", "FS:F": "fightingStyle", "FS:P": "fightingStyle", "FS:R": "fightingStyle", "FS:B": "fightingStyle", "MV:B": "maneuver", MV: "maneuver", MM: "metamagic", PB: "pact", AI: "artificerInfusion", AS: "arcaneShot", RN: "rune" };

async function featData(app, ent) {
  const { catalog, cfg } = app;
  if (ent.origin === "pack") return packDoc(ent.uuid);
  const fromP = await fromPack(cfg, "feat", ent.name);
  if (fromP) return fromP;
  const r = ent.raw;
  return {
    name: ent.name, type: "feat", img: "icons/svg/upgrade.svg",
    system: {
      description: { value: html(catalog, r.entries) },
      type: { value: "feat", subtype: FEAT_SUBTYPE[r.category] ?? "" },
      requirements: prereqText(r),
      prerequisites: { repeatable: !!r.repeatable },
      source: sourceField(catalog, ent)
    }
  };
}

function prereqText(r) {
  return (r.prerequisite ?? []).map((p) => [p.level ? `Level ${p.level.level ?? p.level}` : "", ...(p.ability ?? []).map((a) => Object.entries(a).map(([k, v]) => `${k.toUpperCase()} ${v}+`).join(" or ")), p.feature ? p.feature.join(", ") : "", p.spellcasting ? "Spellcasting" : ""].filter(Boolean).join(", ")).join(" or ");
}

/* ---------------- Zauber ---------------- */

const ACT = { action: "action", bonus: "bonus", reaction: "reaction", minute: "minute", hour: "hour", round: "round" };
const DUR = { round: "round", minute: "minute", hour: "hour", day: "day", turn: "turn", week: "week", year: "year" };
const TEMPLATE = { radius: "radius", sphere: "sphere", cone: "cone", line: "line", cube: "cube", cylinder: "cylinder", emanation: "radius", hemisphere: "sphere" };

function firstDice(entries, tag = "damage") {
  const txt = JSON.stringify(entries ?? []);
  const m = txt.match(new RegExp(`\\{@${tag} (\\d+)d(\\d+)(?:\\s*\\+\\s*(\\d+))?`));
  return m ? { number: Number(m[1]), denomination: Number(m[2]), bonus: m[3] ?? "" } : null;
}

function spellData(catalog, ent, { method = "spell", prepared = 1, ability = null, sourceItem = "" } = {}) {
  const r = ent.raw;
  const props = [];
  if (r.components?.v) props.push("vocal");
  if (r.components?.s) props.push("somatic");
  if (r.components?.m) props.push("material");
  if (r.duration?.some((d) => d.concentration)) props.push("concentration");
  if (r.meta?.ritual) props.push("ritual");
  const m = r.components?.m;
  const materials = typeof m === "object" ? { value: m.text ?? "", consumed: !!m.consume, cost: Math.round((m.cost ?? 0) / 100), supply: 0 } : { value: m && m !== true ? String(m) : "", consumed: false, cost: 0, supply: 0 };
  const t = r.time?.[0] ?? { number: 1, unit: "action" };
  const activation = { type: ACT[t.unit] ?? "special", value: t.number ?? 1, condition: t.condition ?? "" };
  const dur = r.duration?.[0] ?? { type: "instant" };
  const duration = dur.type === "timed" ? { value: String(dur.duration?.amount ?? 1), units: DUR[dur.duration?.type] ?? "spec" } : { value: "", units: { instant: "inst", permanent: "perm", special: "spec" }[dur.type] ?? "spec" };
  const rg = r.range ?? {};
  let range = { value: "", units: "self" };
  const target = { template: { type: "", size: "", units: "ft" }, affects: { type: "", count: "" } };
  if (rg.type === "point") {
    const dt = rg.distance?.type;
    if (dt === "feet") range = { value: String(rg.distance.amount), units: "ft" };
    else if (dt === "miles") range = { value: String(rg.distance.amount), units: "mi" };
    else if (dt === "touch") range = { value: "", units: "touch" };
    else if (dt === "self") range = { value: "", units: "self" };
    else if (dt === "sight" || dt === "unlimited") range = { value: "", units: "spec" };
  } else if (TEMPLATE[rg.type]) {
    range = { value: "", units: "self" };
    target.template = { type: TEMPLATE[rg.type], size: String(rg.distance?.amount ?? ""), units: "ft" };
  }
  // Aktivität
  const dmgType = (r.damageInflict ?? [])[0];
  let dice = firstDice(r.entries, "damage");
  if (!dice && r.scalingLevelDice) {
    const first = Object.values(r.scalingLevelDice.scaling ?? r.scalingLevelDice[0]?.scaling ?? {})[0];
    const mm = String(first ?? "").match(/(\d+)d(\d+)/);
    if (mm) dice = { number: Number(mm[1]), denomination: Number(mm[2]), bonus: "" };
  }
  const higher = JSON.stringify(r.entriesHigherLevel ?? []).match(/\{@scaledamage [^|]+\|[^|]+\|(\d+)d(\d+)/);
  const part = dice ? [{ number: dice.number, denomination: dice.denomination, bonus: dice.bonus, types: dmgType ? [dmgType] : [], scaling: higher ? { mode: "whole", number: Number(higher[1]) } : { mode: r.level === 0 ? "" : "", number: 1 } }] : [];
  const activities = {};
  const id = rid();
  if (r.spellAttack?.length) {
    activities[id] = { _id: id, type: "attack", activation: { type: activation.type, value: activation.value, override: false }, attack: { type: { value: r.spellAttack[0] === "M" ? "melee" : "ranged", classification: "spell" } }, damage: { parts: part } };
  } else if (r.savingThrow?.length) {
    activities[id] = { _id: id, type: "save", activation: { type: activation.type, value: activation.value, override: false }, save: { ability: r.savingThrow.map((s) => s.slice(0, 3)), dc: { calculation: "spellcasting", formula: "" } }, damage: { onSave: r.level === 0 ? "none" : "half", parts: part } };
  } else if ((r.miscTags ?? []).includes("HL")) {
    const heal = firstDice(r.entries, "dice") ?? dice;
    activities[id] = { _id: id, type: "heal", activation: { type: activation.type, value: activation.value, override: false }, healing: { number: heal?.number ?? null, denomination: heal?.denomination ?? null, bonus: "@mod", types: ["healing"], scaling: higher ? { mode: "whole", number: Number(higher[1]) } : { mode: "", number: 1 } } };
  } else if (part.length) {
    activities[id] = { _id: id, type: "damage", activation: { type: activation.type, value: activation.value, override: false }, damage: { parts: part } };
  } else {
    activities[id] = { _id: id, type: "utility", activation: { type: activation.type, value: activation.value, override: false } };
  }
  return {
    name: ent.name, type: "spell", img: "icons/svg/daze.svg",
    system: {
      description: { value: html(catalog, r.entries) + (r.entriesHigherLevel ? html(catalog, r.entriesHigherLevel) : "") },
      source: sourceField(catalog, ent),
      level: r.level ?? 0, school: SCHOOLS[r.school] ?? "", properties: props, materials, activation, duration, range, target,
      method, prepared, ability: ability ?? "", sourceItem, activities
    }
  };
}

async function spellItem(app, ent, opts) {
  if (!ent) return null;
  let data = ent.origin === "pack" ? await packDoc(ent.uuid) : await fromPack(app.cfg, "spell", ent.name);
  if (!data) data = spellData(app.catalog, ent, opts);
  data.system ??= {};
  data.system.method = opts.method;
  data.system.prepared = opts.prepared;
  if (opts.ability) data.system.ability = opts.ability;
  if (opts.sourceItem) data.system.sourceItem = opts.sourceItem;
  if (opts.uses) data.system.uses = opts.uses;
  return data;
}

/* ---------------- Gegenstände ---------------- */

const WEAPON_PROPS = { V: "ver", "2H": "two", F: "fin", L: "lgt", H: "hvy", R: "rch", T: "thr", A: "amm", LD: "lod", S: "spc", RLD: "rel", BF: "fir" };
const AMMO = { arrow: "arrow", bolt: "crossbowBolt", "crossbow bolt": "crossbowBolt", "sling bullet": "slingBullet", needle: "blowgunNeedle", "blowgun needle": "blowgunNeedle", bullet: "firearmBullet" };

function priceOf(cp) {
  cp = Number(cp) || 0;
  if (cp % 100 === 0) return { value: cp / 100, denomination: "gp" };
  if (cp % 10 === 0) return { value: cp / 10, denomination: "sp" };
  return { value: cp, denomination: "cp" };
}

function itemData(catalog, raw, qty = 1) {
  const t = String(raw.type ?? "").split("|")[0];
  const base = {
    name: raw.name, img: "icons/svg/item-bag.svg",
    system: {
      description: { value: html(catalog, raw.entries ?? []) },
      source: { book: catalog.ft?.sources.info(raw.source)?.name ?? raw.source, page: raw.page ? String(raw.page) : "", custom: "" },
      quantity: qty, weight: { value: Number(raw.weight) || 0, units: "lb" }, price: priceOf(raw.value)
    }
  };
  const key = lc(raw.name).replace(/[^a-z]/g, "");
  if (raw.weapon || t === "M" || t === "R") {
    const dm = String(raw.dmg1 ?? "").match(/(\d+)d(\d+)/);
    const dv = String(raw.dmg2 ?? "").match(/(\d+)d(\d+)/);
    const [rn, rl] = String(raw.range ?? "").split("/").map(Number);
    return foundry.utils.mergeObject(base, {
      type: "weapon", img: "icons/svg/sword.svg",
      system: {
        type: { value: `${raw.weaponCategory === "martial" ? "martial" : "simple"}${t === "R" ? "R" : "M"}`, baseItem: CONFIG.DND5E.weaponIds?.[key] ? key : "" },
        damage: { base: { number: dm ? Number(dm[1]) : null, denomination: dm ? Number(dm[2]) : null, types: raw.dmgType ? [DAMAGE_TYPES[raw.dmgType]] : [] }, versatile: dv ? { number: Number(dv[1]), denomination: Number(dv[2]), types: raw.dmgType ? [DAMAGE_TYPES[raw.dmgType]] : [] } : {} },
        range: rn ? { value: rn, long: rl || null, units: "ft" } : { value: null, long: null, units: "ft", reach: null },
        properties: (raw.property ?? []).map((p) => WEAPON_PROPS[String(p?.uid ?? p).split("|")[0]]).filter(Boolean),
        mastery: raw.mastery?.[0] ? lc(String(raw.mastery[0]).split("|")[0]) : "",
        equipped: true, proficient: null
      }
    });
  }
  if (["LA", "MA", "HA", "S"].includes(t)) {
    return foundry.utils.mergeObject(base, {
      type: "equipment", img: t === "S" ? "icons/svg/shield.svg" : "icons/svg/statue.svg",
      system: {
        type: { value: { LA: "light", MA: "medium", HA: "heavy", S: "shield" }[t], baseItem: CONFIG.DND5E.armorIds?.[key] ? key : (CONFIG.DND5E.shieldIds?.[key] ? key : "") },
        armor: { value: Number(raw.ac) || 0, dex: t === "MA" ? 2 : t === "HA" ? 0 : null },
        strength: Number(raw.strength) || null,
        properties: raw.stealth ? ["stealthDisadvantage"] : [],
        equipped: true
      }
    });
  }
  if (["T", "AT", "GS", "INS"].includes(t)) {
    return foundry.utils.mergeObject(base, { type: "tool", img: "icons/svg/padlock.svg", system: { type: { value: { AT: "art", INS: "music", GS: "game" }[t] ?? "", baseItem: toolKey(raw.name) ?? "" }, ability: CONFIG.DND5E.tools?.[toolKey(raw.name)]?.ability ?? "int" } });
  }
  if (t === "A" || t === "AF") {
    const sub = Object.entries(AMMO).find(([n]) => lc(raw.name).includes(n))?.[1] ?? "";
    return foundry.utils.mergeObject(base, { type: "consumable", img: "icons/svg/target.svg", system: { type: { value: "ammo", subtype: sub }, quantity: qty } });
  }
  if (t === "P") return foundry.utils.mergeObject(base, { type: "consumable", img: "icons/svg/tankard.svg", system: { type: { value: "potion" } } });
  if (t === "SC") return foundry.utils.mergeObject(base, { type: "consumable", img: "icons/svg/book.svg", system: { type: { value: "scroll" } } });
  if (t === "FD") return foundry.utils.mergeObject(base, { type: "consumable", img: "icons/svg/pawprint.svg", system: { type: { value: "food" } } });
  if (t === "SCF") return foundry.utils.mergeObject(base, { type: "equipment", img: "icons/svg/wand.svg", system: { type: { value: "trinket" }, properties: ["foc"] } });
  if (raw.containerCapacity) return foundry.utils.mergeObject(base, { type: "container", img: "icons/svg/chest.svg", system: { capacity: {} } });
  return foundry.utils.mergeObject(base, { type: "loot", system: { type: { value: "gear" } } });
}

/** 5e.tools-Gegenstand (inkl. Pack-Inhalt) als Liste von Items. */
async function itemsFor(app, uid, qty = 1, depth = 0, displayName = null) {
  const raw = app.catalog.ft?.find("item", uid, "PHB");
  if (!raw) {
    // Unbekannt (z. B. Gegenstandsgruppen wie „Holy Symbol“): als einfacher Gegenstand anlegen
    const name = displayName ?? String(uid).split("|")[0].replace(/(^|\s)\S/g, (m) => m.toUpperCase());
    return [{ name, type: "loot", img: "icons/svg/item-bag.svg", system: { quantity: qty, type: { value: "gear" } } }];
  }
  if (raw.packContents && depth < 2) {
    const out = [];
    for (const pc of raw.packContents) {
      const ref = typeof pc === "string" ? pc : pc.item;
      const q = (typeof pc === "object" ? pc.quantity ?? 1 : 1) * qty;
      if (ref) out.push(...await itemsFor(app, ref, q, depth + 1));
      else if (pc.special) out.push({ name: pc.special, type: "loot", system: { quantity: q, type: { value: "gear" } } });
    }
    // Munitionsbündel (Arrows (20)) → einzelne Pfeile zusammenfassen
    if (raw.type?.startsWith?.("A")) {
      const single = out[0];
      if (single) { single.system.quantity = raw.packContents.reduce((a, pc) => a + (pc.quantity ?? 1), 0) * qty; return [single]; }
    }
    return out;
  }
  const fromP = await fromPack(app.cfg, ["weapon", "equipment", "consumable", "tool", "loot", "container"], raw.name);
  if (fromP) { fromP.system ??= {}; fromP.system.quantity = qty; return [fromP]; }
  return [itemData(app.catalog, raw, qty)];
}

/** Gleichnamige Gegenstände zusammenführen. */
function stackItems(items) {
  const out = [];
  for (const it of items) {
    const same = out.find((o) => o.name === it.name && o.type === it.type && !["weapon", "equipment"].includes(it.type));
    if (same) same.system.quantity = (Number(same.system.quantity) || 1) + (Number(it.system?.quantity) || 1);
    else out.push(it);
  }
  return out;
}

/* -------------------------------------------- */
/*  Zusammenbau                                 */
/* -------------------------------------------- */

const SKIP_TRAITS = new Set(["age", "size", "speed", "languages", "alignment", "creature type", "ability score increase", "ability score increases"]);

export async function assemble(app, d) {
  const { catalog, cfg, cstate: s } = app;
  const L = s.startLevel;
  const items = [];
  const race = catalog.get(s.race.uid), sub = catalog.get(s.race.sub), bg = catalog.get(s.background.uid);
  const cls = catalog.get(s.cls.uid), sc = catalog.get(s.cls.sub);
  const raceC = d.contribs.find((c) => c.key === "race");
  const clsRules = d.clsRules;
  const clsIdent = cls?.origin === "pack" ? (cls.identifier) : slug(cls?.name ?? "");

  // --- Rasse
  if (race) {
    const rr = raceC?.rules ?? catalog.rulesSync(race);
    if (race.origin === "pack") {
      const o = await packDoc(race.uuid);
      if (o) items.push(o);
      for (const f of rr.features ?? []) if (f.level <= L) { const fo = await packDoc(f.uuid); if (fo) items.push(markOrigin(fo, "race")); }
    } else {
      const name = sub ? `${race.name} (${sub.displayName})` : race.name;
      items.push({
        name, type: "race", img: race.img ?? "icons/svg/mystery-man.svg",
        system: {
          description: { value: (rr.fluffHtml ? `${rr.fluffHtml}<hr>` : "") + html(catalog, (sub ? sub.raw.entries : race.raw.entries) ?? []) },
          source: sourceField(catalog, race), identifier: slug(name),
          movement: { speeds: Object.fromEntries(Object.entries(rr.speed ?? { walk: 30 }).map(([k, v]) => [k, String(v)])), units: "ft" },
          senses: { ranges: rr.darkvision ? { darkvision: rr.darkvision } : {}, units: "ft" },
          type: { value: rr.creatureType ?? "humanoid" }
        }
      });
      for (const t of rr.traits ?? []) {
        if (SKIP_TRAITS.has(lc(t.name))) continue;
        const feat = featureItem(catalog, { name: t.name, entries: t.entries, type: "race", requirements: race.name, source: sourceField(catalog, race), origin: "race" });
        const nat = naturalArmor(t);
        if (nat) feat.flags[ID].naturalArmor = nat;
        items.push(feat);
        const wpn = naturalWeapon(t, race, sourceField(catalog, race));
        if (wpn) items.push(wpn);
      }
    }
  }

  // --- Hintergrund
  if (bg) {
    const br = catalog.rulesSync(bg);
    if (bg.origin === "pack") { const o = await packDoc(bg.uuid); if (o) items.push(o); }
    else {
      items.push({ name: bg.name, type: "background", img: bg.img ?? "icons/svg/book.svg", system: { description: { value: (br.fluffHtml ? `${br.fluffHtml}<hr>` : "") + html(catalog, bg.raw.entries) }, source: sourceField(catalog, bg), identifier: slug(bg.name) } });
      for (const t of br.traits ?? []) if (/^feature/i.test(t.name)) items.push(featureItem(catalog, { name: t.name.replace(/^Feature:\s*/i, ""), entries: t.entries, type: "background", requirements: bg.name, source: sourceField(catalog, bg), origin: "background" }));
    }
  }

  // --- Klasse
  if (cls) {
    const hpValue = { 1: "max" };
    for (let i = 2; i <= L; i++) hpValue[i] = cfg.hpMode === "max" ? (clsRules?.hd ?? 8) : "avg";
    if (cls.origin === "pack") {
      const o = await packDoc(cls.uuid);
      if (o) {
        o.system.levels = L;
        const adv = Array.isArray(o.system.advancement) ? o.system.advancement : Object.values(o.system.advancement ?? {});
        const hpA = adv.find((a) => a.type === "HitPoints");
        if (hpA) hpA.value = hpValue; else adv.push({ _id: rid(), type: "HitPoints", configuration: {}, value: hpValue });
        o.system.advancement = adv;
        items.push(o);
      }
      for (const f of clsRules.features ?? []) if (f.level <= L) { const fo = await packDoc(f.uuid); if (fo) items.push(markOrigin(fo, "class", f.level)); }
    } else {
      const r = cls.raw;
      const sc0 = clsRules.spellcasting;
      items.push({
        name: cls.name, type: "class", img: "icons/svg/shield.svg",
        system: {
          description: { value: html(catalog, app.fluffCache.get(cls.uid)?.entries ?? []) },
          source: sourceField(catalog, cls), identifier: clsIdent, levels: L,
          hd: { denomination: `d${clsRules.hd}`, spent: 0, additional: "" },
          primaryAbility: { value: [...new Set((r.primaryAbility ?? []).flatMap((o) => Object.keys(o)))], all: false },
          spellcasting: sc0?.progression ? { progression: DND5E_PROGRESSION[sc0.progression] ?? "none", ability: sc0.ability ?? "" } : { progression: "none", ability: "" },
          advancement: [{ _id: rid(), type: "HitPoints", configuration: {}, value: hpValue }]
        }
      });
      // Gleiche Klasse im dnd5e-System: Skalenwerte + fertig automatisierte Merkmale übernehmen
      const kit = await systemKit(cls, "class");
      if (kit) items[items.length - 1].system.advancement.push(...kit.scale);
      const sys = await kitFeatures(kit, L, "class");
      items.push(...sys.items);
      for (const f of clsRules.features ?? []) {
        if (f.level > L || f.gainSubclass) continue;
        if (/^ability score improvement$/i.test(f.name)) continue;
        if (sys.names.has(lc(f.name))) continue;
        items.push(featureItem(catalog, { name: f.name, entries: f.entries, type: "class", requirements: `${cls.name} ${f.level}`, source: sourceField(catalog, cls), origin: "class", level: f.level }));
      }
    }
  }
  if (sc) {
    const sr = catalog.rulesSync(sc);
    if (sc.origin === "pack") {
      const o = await packDoc(sc.uuid); if (o) items.push(o);
      for (const f of sr.features ?? []) if (f.level <= L) { const fo = await packDoc(f.uuid); if (fo) items.push(markOrigin(fo, "subclass", f.level)); }
    } else {
      const ss = sr.spellcasting;
      const skit = await systemKit(sc, "subclass");
      items.push({ name: sc.name, type: "subclass", img: "icons/svg/aura.svg", system: { description: { value: sr.html }, source: sourceField(catalog, sc), identifier: skit?.identifier ?? slug(sc.name), classIdentifier: clsIdent, advancement: [...(skit?.scale ?? [])], spellcasting: ss?.progression ? { progression: DND5E_PROGRESSION[ss.progression] ?? "none", ability: ss.ability ?? "" } : { progression: "none", ability: "" } } });
      const ssys = await kitFeatures(skit, L, "subclass");
      items.push(...ssys.items);
      for (const f of sr.features ?? []) if (f.level <= L && !ssys.names.has(lc(f.name))) items.push(featureItem(catalog, { name: f.name, entries: f.entries, type: "class", requirements: `${sc.name} ${f.level}`, source: sourceField(catalog, sc), origin: "subclass", level: f.level }));
    }
  }

  // --- Wahlen der Klasse und Talente
  items.push(...await choiceItems(app, d));

  // --- Zauber
  items.push(...await spellItems(app, d, clsIdent));

  // --- Ausrüstung
  const gear = [];
  for (const scope of ["bg", "cls"]) {
    const rules = scope === "cls" ? clsRules : catalog.rulesSync(bg);
    for (const it of app.chosenEquipment(scope, rules)) {
      if (it.kind === "item") {
        const got = await itemsFor(app, it.uid, it.qty, 0, it.name && it.name.length <= 40 ? it.name : null);
        if (it.name && it.name.length <= 40 && got.length === 1) got[0].name = it.name.replace(/^\w/, (x) => x.toUpperCase());
        gear.push(...got);
      }
      else if (it.kind === "pack") { const o = await packDoc(it.uuid); if (o) { o.system.quantity = it.qty || 1; gear.push(o); } }
      else if (it.kind === "special") gear.push({ name: it.name.replace(/\b\w/, (x) => x.toUpperCase()), type: "loot", img: "icons/svg/item-bag.svg", system: { quantity: it.qty, type: { value: "gear" } } });
      else if (it.kind === "equipmentType") for (const p of it.picks) {
        if (p.startsWith("uuid:")) { const o = await packDoc(p.slice(5)); if (o) gear.push(o); }
        else gear.push(...await itemsFor(app, p, 1));
      }
    }
  }
  for (const c of s.cart) {
    const i = app.shopItem(c.uid);
    if (!i) continue;
    if (i.origin === "pack") { const o = await packDoc(i.uuid); if (o) { o.system.quantity = (Number(o.system.quantity) || 1) * c.qty; gear.push(o); } }
    else gear.push(...await itemsFor(app, `${i.name}|${i.source}`, c.qty));
  }
  // Nur eine Rüstung und ein Schild ausrüsten
  let armorOn = false, shieldOn = false;
  for (const g of gear) {
    if (g.type !== "equipment") continue;
    const tv = g.system?.type?.value;
    if (["light", "medium", "heavy"].includes(tv)) { g.system.equipped = !armorOn; armorOn = true; }
    if (tv === "shield") { g.system.equipped = !shieldOn; shieldOn = true; }
  }
  items.push(...stackItems(gear));

  // --- Actor-Daten
  const abilities = {};
  for (const a of ABILITIES) abilities[a] = { value: d.final[a] || 10, proficient: d.grants.save.has(a) ? 1 : 0 };
  const skills = {};
  for (const [k, cfgSkill] of Object.entries(CONFIG.DND5E.skills)) skills[k] = { value: d.grants.expertise.has(k) ? 2 : d.grants.skill.has(k) ? 1 : 0, ability: cfgSkill.ability ?? SKILL_BY_KEY[k]?.ability ?? "int" };
  const tools = {};
  for (const k of d.grants.tool.keys()) {
    if (String(k).startsWith("custom:")) continue;
    if (CONFIG.DND5E.tools?.[k] || Object.values(TOOLS).some((t) => t.key === k)) tools[k] = { value: d.grants.expertise.has(k) ? 2 : 1, ability: CONFIG.DND5E.tools?.[k]?.ability ?? "int" };
  }
  const langs = [], customLangs = [];
  for (const k of d.grants.language.keys()) (String(k).startsWith("custom:") ? customLangs.push(k.slice(7)) : langs.push(k));
  const weaponProf = [...d.grants.weapon.keys()];
  const armorProf = [...d.grants.armor.keys()];
  const sizeKey = s.choices["race:size"]?.[0] ?? (raceC?.rules?.size ?? ["M"])[0];
  const rr = raceC?.rules;
  const img = s.img || race?.img || "icons/svg/mystery-man.svg";
  await finalizeItems(cfg, items);
  const castAbility = primaryCastingAbility(items);
  const actor = {
    name: s.name.trim(), type: "character", img,
    system: {
      abilities, skills, tools,
      attributes: {
        hp: { value: d.hp || 1, temp: 0, tempmax: 0 },
        ...(castAbility ? { spellcasting: castAbility } : {}),
        movement: { speeds: Object.fromEntries(Object.entries(rr?.speed ?? { walk: 30 }).map(([k, v]) => [k, String(v)])), units: "ft" },
        senses: { ranges: rr?.darkvision ? { darkvision: rr.darkvision } : {}, units: "ft" }
      },
      traits: {
        size: SIZE[sizeKey] ?? "med",
        languages: { value: langs, custom: customLangs.join("; ") },
        weaponProf: { value: weaponProf, mastery: { value: [...d.grants.mastery.keys()], bonus: [] } },
        armorProf: { value: armorProf },
        dr: { value: [...d.grants.resist.keys()] }
      },
      currency: cpToCurrency(d.money.remaining),
      details: { originalClass: "" }
    },
    prototypeToken: { name: s.name.trim(), actorLink: true, disposition: 1, sight: { enabled: true }, texture: { src: img } },
    items,
    flags: { [ID]: { created: Date.now(), version: game.modules.get(ID)?.version } }
  };
  if (cfg.folder && game.folders.get(cfg.folder)) actor.folder = cfg.folder;
  return actor;
}

/** Items für gewählte Optionen, optionale Features, Kompendium-Wahlen und Talente. */
async function choiceItems(app, d) {
  const { catalog, cstate: s } = app;
  const items = [];
  for (const c of d.contribs) for (const ch of c.choices) {
    const vals = Array.isArray(s.choices[ch.id]) ? s.choices[ch.id] : [];
    if (ch.type === "option") {
      for (const v of vals) {
        const [kind, ref] = v.split("::");
        const o = ch.options.find((x) => `${x.kind}::${x.ref}` === v);
        if (!o) continue;
        if (kind === "optfeature") {
          const raw = catalog.ft?.find("optionalfeature", ref, "PHB");
          const ent = raw ? { name: raw.name, raw, featureType: raw.featureType ?? [], source: raw.source, sourceName: catalog.ft.sources.info(raw.source).name } : null;
          items.push(markOrigin(await optFeatureItem(app, ent, o), originOfKey(c.key)));
        }
        else items.push(featureItem(catalog, { name: o.name, entries: o.entries, type: "class", subtype: "", requirements: ch.label, source: {}, origin: originOfKey(c.key) }));
      }
    } else if (ch.type === "optfeature") {
      for (const uid of vals) { const ent = catalog.get(uid); if (ent) items.push(markOrigin(await optFeatureItem(app, ent), originOfKey(c.key))); }
    } else if (ch.type === "itemChoice") {
      for (const uuid of vals) { const o = await packDoc(uuid); if (o) items.push(o.type === "feat" ? markOrigin(o, originOfKey(c.key)) : o); }
    }
  }

  // --- Talente
  for (const f of d.feats) {
    const data = await featData(app, f.ent);
    if (!data) continue;
    if (f.option) data.name = `${data.name} (${f.option.replace(/\b\w/g, (x) => x.toUpperCase())})`;
    else {
      const blk = s.choices[`${f.key}:spellblock`]?.[0];
      if (blk) data.name = `${data.name} (${blk.replace(/ Spells$/, "")})`;
    }
    items.push(markOrigin(data, originOfKey(f.key)));
  }

  return items;
}

async function optFeatureItem(app, ent, o = null) {
  const name = ent?.name ?? o?.name;
  const fromP = await fromPack(app.cfg, "feat", name);
  if (fromP) return fromP;
  const ft = ent?.featureType?.[0] ?? o?.featureType?.[0];
  return featureItem(app.catalog, { name, entries: ent?.raw?.entries ?? o?.entries ?? [], type: "class", subtype: OPT_SUBTYPE[ft] ?? "", requirements: prereqText(ent?.raw ?? {}), source: ent ? sourceField(app.catalog, ent) : {} });
}

async function spellItems(app, d, clsIdent) {
  const { catalog, cstate: s } = app;
  const out = [];
  const seen = new Set();
  const push = async (ent, opts) => {
    if (!ent) return;
    const k = `${lc(ent.name)}|${opts.method}`;
    if (seen.has(k)) return;
    seen.add(k);
    const data = await spellItem(app, ent, opts);
    if (data) out.push(data);
  };
  for (const b of d.blocks) {
    if (b.kind === "class") {
      const st = s.spells.cls ?? { cantrips: [], spells: [], prepared: [] };
      const method = b.casting.progression === "pact" ? "pact" : "spell";
      const srcItem = `class:${clsIdent}`;
      for (const uid of st.cantrips) await push(catalog.get(uid), { method, prepared: 1, sourceItem: srcItem });
      for (const uid of st.spells) await push(catalog.get(uid), { method, prepared: b.casting.mode === "spellbook" ? (st.prepared.includes(uid) ? 1 : 0) : 1, sourceItem: srcItem });
      for (const f of b.always ?? []) await push(catalog.spellByRef(f.uid), { method, prepared: 2, sourceItem: srcItem });
    } else {
      const abil = typeof b.ability === "string" ? b.ability : (s.choices[`${b.id}:ability`]?.[0] ?? null);
      const opt = (how) => (how === "innate" ? { method: "innate", prepared: 2, ability: abil } : how === "prepared" ? { method: "spell", prepared: 2, ability: abil } : { method: "innate", prepared: 2, ability: abil });
      for (const f of b.fixed) await push(catalog.spellByRef(f.uid), opt(f.how));
      for (let ci = 0; ci < b.choices.length; ci++) for (const uid of s.spells[`${b.id}:${ci}`] ?? []) await push(catalog.get(uid), opt(b.choices[ci].how));
    }
  }
  void resolveAdditionalSpells;
  return out;
}

/* -------------------------------------------- */
/*  Erstellen (lokal oder über den SL)          */
/* -------------------------------------------- */

export async function buildCharacter(app, d) {
  const data = await assemble(app, d);
  if (game.user.isGM || game.user.can("ACTOR_CREATE")) return createLocal(data, game.user.id, app.cfg.assignCharacter);
  const gm = game.users.activeGM;
  if (!gm) throw new Error("Es ist kein Spielleiter online. Der Charakter kann erst erstellt werden, wenn ein SL eingeloggt ist (oder dir das Recht „Neue Akteure erstellen“ gibt).");
  const requestId = rid();
  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(requestId); reject(new Error("Der Spielleiter hat nicht geantwortet.")); }, 60000);
    pending.set(requestId, { resolve: (r) => { clearTimeout(timer); resolve(r); }, reject });
    game.socket.emit(`module.${ID}`, { action: "create", requestId, userId: game.user.id, data, gmId: gm.id });
  });
  if (result.error) throw new Error(result.error);
  // kurz warten, bis der Actor beim Spieler angekommen ist
  for (let i = 0; i < 20 && !game.actors.get(result.actorId); i++) await new Promise((r) => setTimeout(r, 150));
  return game.actors.get(result.actorId);
}

const pending = new Map();

/**
 * dnd5e merkt sich Spezies, Hintergrund und Startklasse über die Item-ID in system.details.
 * Beim Anlegen zusammen mit dem Akteur wird das nicht automatisch gesetzt – daher hier nachtragen.
 */
async function linkDetails(actor) {
  const upd = {};
  const list = Array.from(actor.items ?? []);
  const race = list.find((i) => i.type === "race");
  const bg = list.find((i) => i.type === "background");
  const cls = list.find((i) => i.type === "class");
  const det = actor.system?.details ?? {};
  const idOf = (v) => (typeof v === "string" ? v : v?.id ?? null);
  if (race && idOf(det.race) !== race.id) upd["system.details.race"] = race.id;
  if (bg && idOf(det.background) !== bg.id) upd["system.details.background"] = bg.id;
  if (cls && !det.originalClass) upd["system.details.originalClass"] = cls.id;
  if (Object.keys(upd).length) await actor.update(upd).catch((e) => console.warn("Ascandir CC | details", e));
}

async function createLocal(data, userId, assign = true) {
  if (userId !== game.user.id) data.ownership = { default: 0, [userId]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER };
  const actor = await Actor.implementation.create(data);
  if (actor) await linkDetails(actor);
  if (assign && actor) {
    const user = game.users.get(userId);
    if (user && !user.isGM && !user.character) await user.update({ character: actor.id }).catch(() => null);
  }
  return actor;
}

/* -------------------------------------------- */
/*  Vorhandenen Akteur neu aufbauen             */
/* -------------------------------------------- */

/** Item-Arten, die beim Neuaufbau ersetzt werden (Inventar bleibt). */
const REBUILD_TYPES = new Set(["class", "subclass", "race", "background", "feat", "spell"]);

/**
 * Einen vorhandenen Akteur (z. B. Platzhalter des SL) mit den Daten aus dem Creator neu aufbauen.
 * Klasse, Unterklasse, Spezies, Hintergrund, Talente/Merkmale und Zauber werden ersetzt, Attribute/Übungen/Sprachen neu gesetzt.
 * Inventar (Waffen, Rüstung, Ausrüstung, Behälter, Beute …) bleibt erhalten; neue Startausrüstung kommt dazu.
 */
export async function rebuildCharacter(app, d, actor) {
  const data = await assemble(app, d);
  if (actor.isOwner) return rebuildLocal(actor, data);
  const gm = game.users.activeGM;
  if (!gm) throw new Error("Es ist kein Spielleiter online. Der Charakter kann erst angepasst werden, wenn ein SL eingeloggt ist.");
  const requestId = rid();
  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(requestId); reject(new Error("Der Spielleiter hat nicht geantwortet.")); }, 60000);
    pending.set(requestId, { resolve: (r) => { clearTimeout(timer); resolve(r); }, reject });
    game.socket.emit(`module.${ID}`, { action: "rebuild", requestId, userId: game.user.id, actorId: actor.id, data, gmId: gm.id });
  });
  if (result.error) throw new Error(result.error);
  return game.actors.get(actor.id);
}

/**
 * Akteur komplett zurücksetzen (wie neu angelegt): alle Items und Effekte löschen, Systemdaten auf die
 * dnd5e-Standardwerte. Name, Bild, Token, Ordner, Rechte und Flags anderer Module bleiben.
 */
export async function resetActor(actor) {
  if (!actor?.isOwner) throw new Error("Keine Berechtigung für diesen Charakter.");
  const fresh = new Actor.implementation({ name: actor.name, type: actor.type }).toObject();
  if (actor.items.size) await actor.deleteEmbeddedDocuments("Item", actor.items.map((i) => i.id));
  if (actor.effects.size) await actor.deleteEmbeddedDocuments("ActiveEffect", actor.effects.map((e) => e.id));
  await actor.update({ system: fresh.system }, { recursive: false, diff: false });
  return actor;
}

async function rebuildLocal(actor, data) {
  const remove = actor.items.filter((i) => REBUILD_TYPES.has(i.type)).map((i) => i.id);
  if (remove.length) await actor.deleteEmbeddedDocuments("Item", remove);
  const isDefault = (img) => !img || /mystery-man|icons\/svg\//.test(img);
  const sys = data.system;
  const upd = {
    name: data.name || actor.name,
    "system.abilities": sys.abilities,
    "system.skills": sys.skills,
    "system.tools": sys.tools,
    "system.attributes.hp.value": sys.attributes.hp.value,
    "system.attributes.hp.temp": 0,
    "system.attributes.movement.speeds": sys.attributes.movement.speeds,
    "system.attributes.senses.ranges": sys.attributes.senses.ranges,
    "system.traits.size": sys.traits.size,
    "system.traits.languages": sys.traits.languages,
    "system.traits.weaponProf": sys.traits.weaponProf,
    "system.traits.armorProf": sys.traits.armorProf,
    "system.traits.dr.value": sys.traits.dr.value,
    "system.details.race": null,
    "system.details.background": null,
    "system.details.originalClass": "",
    [`flags.${ID}.rebuilt`]: Date.now(),
    [`flags.${ID}.version`]: game.modules.get(ID)?.version
  };
  if (sys.attributes.spellcasting) upd["system.attributes.spellcasting"] = sys.attributes.spellcasting;
  // Geld nur setzen, wenn der Creator welches vergibt – sonst bleibt das Geld des Platzhalters
  const cp = Object.values(sys.currency ?? {}).some((v) => Number(v) > 0);
  if (cp) upd["system.currency"] = sys.currency;
  if (data.img && (!isDefault(data.img) || isDefault(actor.img))) upd.img = data.img;
  upd["prototypeToken.name"] = upd.name;
  if (isDefault(actor.prototypeToken?.texture?.src) && !isDefault(data.img)) upd["prototypeToken.texture.src"] = data.img;
  await actor.update(upd);
  if (data.items?.length) await actor.createEmbeddedDocuments("Item", data.items, { keepId: true });
  await linkDetails(actor);
  return actor;
}

/** Socket-Handler (in main.js registriert). */
export async function onSocket(msg) {
  if (msg.action === "rebuild" && game.user.isGM && msg.gmId === game.user.id) {
    try {
      const actor = game.actors.get(msg.actorId);
      const user = game.users.get(msg.userId);
      if (!actor || !user || !actor.testUserPermission(user, "OWNER")) throw new Error("Keine Berechtigung für diesen Charakter.");
      await rebuildLocal(actor, msg.data);
      game.socket.emit(`module.${ID}`, { action: "created", requestId: msg.requestId, userId: msg.userId, actorId: actor.id });
    } catch (e) {
      console.error(e);
      game.socket.emit(`module.${ID}`, { action: "created", requestId: msg.requestId, userId: msg.userId, error: e.message });
    }
    return;
  }
  if (msg.action === "create" && game.user.isGM && msg.gmId === game.user.id) {
    try {
      const cfg = (await import("./config.js")).getConfig();
      const actor = await createLocal(msg.data, msg.userId, cfg.assignCharacter);
      game.socket.emit(`module.${ID}`, { action: "created", requestId: msg.requestId, userId: msg.userId, actorId: actor.id });
      notify.info(`${game.users.get(msg.userId)?.name ?? "Ein Spieler"} hat den Charakter „${actor.name}“ erstellt.`);
    } catch (e) {
      console.error(e);
      game.socket.emit(`module.${ID}`, { action: "created", requestId: msg.requestId, userId: msg.userId, error: e.message });
    }
  } else if (msg.action === "created" && msg.userId === game.user.id) {
    pending.get(msg.requestId)?.resolve(msg);
    pending.delete(msg.requestId);
  }
}

/* -------------------------------------------- */
/*  Stufenaufstieg anwenden                     */
/* -------------------------------------------- */

const toArr = (v) => (v instanceof Set ? [...v] : Array.isArray(v) ? [...v] : []);

/**
 * Wendet einen Stufenaufstieg auf den Actor an.
 * @param {CharacterCreator} app  der Creator im Level-Up-Modus
 * @param {object} d              Ergebnis von deriveLevelUp()
 */
export async function applyLevelUp(app, d) {
  const { catalog, lu, cstate: s } = app;
  const actor = lu.actor;
  const N = lu.newClassLevel;
  const target = lu.target;
  const cls = catalog.get(s.cls.uid);
  const sc = catalog.get(s.cls.sub);
  const r = d.clsRules;
  const items = [];
  const hpRaw = lu.hp.method === "roll" ? Number(lu.hp.value) : lu.hp.method === "max" ? "max" : "avg";

  // --- Klasse: bestehende steigern oder neue anlegen
  let clsIdent = target.identifier;
  if (target.itemId) {
    const item = actor.items.get(target.itemId);
    const src = item.toObject();
    const isArr = Array.isArray(src.system.advancement);
    const adv = isArr ? src.system.advancement : Object.values(src.system.advancement ?? {});
    let hpA = adv.find((a) => a.type === "HitPoints");
    if (!hpA) { hpA = { _id: rid(), type: "HitPoints", configuration: {}, value: {} }; adv.push(hpA); }
    hpA.value = { ...(hpA.value ?? {}) };
    // Fehlende frühere Stufen auffüllen, damit dnd5e die TP richtig rechnet
    for (let i = 1; i < N; i++) if (hpA.value[i] == null) hpA.value[i] = i === 1 && actor.system.details?.originalClass === item.id ? "max" : "avg";
    hpA.value[N] = hpRaw;
    // Skalenwerte der dnd5e-Systemklasse ergänzen (z. B. Kampfkunst-Würfel), falls sie fehlen
    if (cls?.origin === "5et") {
      const kit = await systemKit(cls, "class");
      for (const sv of kit?.scale ?? []) if (!adv.some((a) => a.type === "ScaleValue" && (a._id === sv._id || (a.configuration?.identifier && a.configuration.identifier === sv.configuration?.identifier)))) adv.push(sv);
    }
    const update = { "system.levels": N };
    update["system.advancement"] = isArr ? adv : Object.fromEntries(adv.map((a) => [a._id, a]));
    await item.update(update, { ascandirLevelUp: true });
  } else {
    clsIdent = cls.origin === "pack" ? cls.identifier : slug(cls.name);
    if (cls.origin === "pack") {
      const o = await packDoc(cls.uuid);
      if (o) {
        o.system.levels = 1;
        const adv = Array.isArray(o.system.advancement) ? o.system.advancement : Object.values(o.system.advancement ?? {});
        const hpA = adv.find((a) => a.type === "HitPoints");
        if (hpA) hpA.value = { 1: hpRaw }; else adv.push({ _id: rid(), type: "HitPoints", configuration: {}, value: { 1: hpRaw } });
        o.system.advancement = adv;
        items.push(o);
      }
    } else {
      const raw = cls.raw;
      const sc0 = r.spellcasting;
      items.push({
        name: cls.name, type: "class", img: "icons/svg/shield.svg",
        system: {
          description: { value: "" }, source: sourceField(catalog, cls), identifier: clsIdent, levels: 1,
          hd: { denomination: `d${r.hd}`, spent: 0, additional: "" },
          primaryAbility: { value: [...new Set((raw.primaryAbility ?? []).flatMap((o) => Object.keys(o)))], all: false },
          spellcasting: sc0?.progression ? { progression: DND5E_PROGRESSION[sc0.progression] ?? "none", ability: sc0.ability ?? "" } : { progression: "none", ability: "" },
          advancement: [{ _id: rid(), type: "HitPoints", configuration: {}, value: { 1: hpRaw } }, ...((await systemKit(cls, "class"))?.scale ?? [])]
        }
      });
    }
  }

  // --- Neue Unterklasse
  if (sc && !target.subEnt) {
    const sr = d.scRules;
    if (sc.origin === "pack") { const o = await packDoc(sc.uuid); if (o) items.push(o); }
    else {
      const ss = sr.spellcasting;
      items.push({ name: sc.name, type: "subclass", img: "icons/svg/aura.svg", system: { description: { value: sr.html }, source: sourceField(catalog, sc), identifier: slug(sc.name), classIdentifier: clsIdent, spellcasting: ss?.progression ? { progression: DND5E_PROGRESSION[ss.progression] ?? "none", ability: ss.ability ?? "" } : { progression: "none", ability: "" } } });
    }
  }

  // --- Neue Fähigkeiten (bei SRD-Klassen die fertig automatisierten dnd5e-Merkmale dieser Stufe)
  const luKit = cls?.origin === "5et" ? await systemKit(cls, "class") : null;
  const luSKit = sc?.origin === "5et" ? await systemKit(sc, "subclass") : null;
  const kitNames = new Set();
  for (const [kit, origin] of [[luKit, "class"], [luSKit, "subclass"]]) {
    for (const g of kit?.grants ?? []) {
      if (g.level !== N) continue;
      const o = await packDoc(g.uuid);
      if (!o || lu.featureNames.has(lc(o.name))) { if (o) kitNames.add(lc(o.name)); continue; }
      kitNames.add(lc(o.name));
      items.push(markOrigin(o, origin, g.level));
    }
  }
  for (const f of d.features) {
    if (kitNames.has(lc(f.name))) continue;
    const fOrigin = f.from === cls.name ? "class" : "subclass";
    if (f.uuid) { const o = await packDoc(f.uuid); if (o) items.push(markOrigin(o, fOrigin, f.level)); continue; }
    if (lu.featureNames.has(lc(f.name)) && /^(ability score improvement|subclass feature|.* feature)$/i.test(f.name)) continue;
    items.push(featureItem(catalog, { name: f.name, entries: f.entries, type: "class", requirements: `${f.from} ${f.level}`, source: sourceField(catalog, f.from === cls.name ? cls : sc ?? cls), origin: fOrigin, level: f.level }));
  }

  // --- Wahlen, Talente, Zauber
  items.push(...await choiceItems(app, d));
  const spells = await spellItems(app, d, clsIdent);
  items.push(...spells.filter((sp) => !lu.spellNames.has(lc(sp.name))));

  // --- Zauber tauschen
  const sw = s.spells.swap ?? {};
  const removeIds = [];
  for (const [outK, inK] of [["cantripOut", "cantripIn"], ["spellOut", "spellIn"]]) {
    if (!sw[outK] || !sw[inK]) continue;
    const old = actor.items.get(sw[outK]);
    const ent = catalog.get(sw[inK]);
    if (!old || !ent) continue;
    const data = await spellItem(app, ent, { method: old.system?.method || "spell", prepared: Number(old.system?.prepared ?? 1), sourceItem: old.system?.sourceItem || `class:${clsIdent}`, ability: old.system?.ability || null });
    if (data) { items.push(data); removeIds.push(old.id); }
  }

  // --- Actor-Werte
  const sys = actor.system;
  const upd = {};
  for (const a of ABILITIES) if (d.final[a] !== lu.scores[a]) upd[`system.abilities.${a}.value`] = d.final[a];
  for (const a of d.grants.save.keys()) if (!lu.grants.save.has(a)) upd[`system.abilities.${a}.proficient`] = 1;
  for (const k of d.grants.skill.keys()) if (!lu.grants.skill.has(k) && CONFIG.DND5E.skills[k]) upd[`system.skills.${k}.value`] = 1;
  for (const k of d.grants.expertise.keys()) if (!lu.grants.expertise.has(k) && CONFIG.DND5E.skills[k]) upd[`system.skills.${k}.value`] = 2;
  for (const k of d.grants.tool.keys()) {
    if (lu.grants.tool.has(k) || String(k).startsWith("custom:")) continue;
    upd[`system.tools.${k}`] = { value: d.grants.expertise.has(k) ? 2 : 1, ability: CONFIG.DND5E.tools?.[k]?.ability ?? "int" };
  }
  const union = (oldV, m) => [...new Set([...toArr(oldV), ...[...m.keys()].filter((k) => !String(k).startsWith("custom:"))])];
  upd["system.traits.languages.value"] = union(sys.traits?.languages?.value, d.grants.language);
  upd["system.traits.weaponProf.value"] = union(sys.traits?.weaponProf?.value, d.grants.weapon);
  upd["system.traits.weaponProf.mastery.value"] = union(sys.traits?.weaponProf?.mastery?.value, d.grants.mastery);
  upd["system.traits.armorProf.value"] = union(sys.traits?.armorProf?.value, d.grants.armor);
  upd["system.traits.dr.value"] = union(sys.traits?.dr?.value, d.grants.resist);
  upd["system.attributes.hp.value"] = (Number(sys.attributes?.hp?.value) || 0) + d.hpGain;
  await actor.update(upd);
  if (removeIds.length) await actor.deleteEmbeddedDocuments("Item", removeIds);
  const clsItem = target.itemId ? actor.items.get(target.itemId) : null;
  const subItem = actor.items.find((i) => i.type === "subclass" && (i.system?.classIdentifier === clsIdent));
  const fin = await finalizeItems(app.cfg, items, { class: clsItem, subclass: subItem, race: actor.items.find((i) => i.type === "race"), background: actor.items.find((i) => i.type === "background") });
  if (fin.parentUpdates.length) await actor.updateEmbeddedDocuments("Item", fin.parentUpdates).catch((e) => console.warn(`${ID} |`, e));
  if (items.length) await actor.createEmbeddedDocuments("Item", items, { keepId: true });
  if (!actor.system?.attributes?.spellcasting) {
    const ab = primaryCastingAbility(Array.from(actor.items ?? []).map((i) => ({ type: i.type, system: i.system })));
    if (ab) await actor.update({ "system.attributes.spellcasting": ab }).catch(() => {});
  }

  // --- Chat
  const classes = actor.items.filter((i) => i.type === "class").map((i) => `${i.name} ${i.system.levels}`).join(" / ");
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker?.({ actor }) ?? { alias: actor.name },
    content: tr(`<div class="ascandir-cc-chat"><header><i class="fa-solid fa-arrow-up-right-dots"></i> Stufenaufstieg!</header>
      <p><strong>${actor.name}</strong> ist jetzt Stufe ${s.startLevel} (${classes}).</p>
      <p>+${d.hpGain} Trefferpunkte${items.length ? ` · ${items.length} neue Einträge` : ""}</p></div>`)
  });
  return actor;
}
export const _t = { naturalWeapon, naturalArmor, addMartialArtsBonus };
