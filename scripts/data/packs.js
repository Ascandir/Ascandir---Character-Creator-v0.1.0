/**
 * Kompendien als Inhaltsquelle: Index laden und Regeln aus den dnd5e-Advancements lesen.
 */
import { SKILLS, toolsOfCat, standardLanguages, allLanguages, ABILITIES } from "../rules.js";

const lc = (s) => String(s ?? "").toLowerCase();
const ITEM_TYPES = new Set(["weapon", "equipment", "consumable", "tool", "loot", "container"]);

/** Kompendien, die als Quelle infrage kommen (alle Item-Kompendien). */
export function itemPacks() {
  return game.packs.filter((p) => p.documentName === "Item")
    .map((p) => ({ id: p.collection, title: p.title, package: p.metadata.packageName, packageType: p.metadata.packageType }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

const PRICE_TO_CP = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };

/** Index aller gewählten Kompendien in Katalog-Entitäten umwandeln. */
export async function loadPackEntries(packIds = [], { progress = () => {}, forShop = false } = {}) {
  const out = [];
  let i = 0;
  for (const id of packIds) {
    const pack = game.packs.get(id);
    i++;
    if (!pack || pack.documentName !== "Item") continue;
    progress(`Kompendium „${pack.title}“ …`, i / Math.max(1, packIds.length));
    let index;
    try {
      index = await pack.getIndex({ fields: ["system.identifier", "system.classIdentifier", "system.type", "system.level", "system.school", "system.price", "system.rarity", "system.prerequisites", "system.description.value", "system.weight", "system.quantity", "system.armor.value", "system.armor.dex", "system.strength", "system.properties", "system.damage.base", "system.damage.versatile", "system.range", "system.mastery"] });
    } catch (e) { console.warn(e); continue; }
    for (const e of index) {
      let kind = null;
      const t = e.type;
      if (forShop) { if (ITEM_TYPES.has(t)) kind = "item"; }
      else if (t === "race") kind = "race";
      else if (t === "background") kind = "background";
      else if (t === "class") kind = "class";
      else if (t === "subclass") kind = "subclass";
      else if (t === "spell") kind = "spell";
      else if (t === "feat" && e.system?.type?.value === "feat") kind = "feat";
      else if (ITEM_TYPES.has(t)) kind = "item";
      if (!kind) continue;
      const price = e.system?.price ?? {};
      out.push({
        uid: `pack:${kind}:${e.uuid}`, kind, origin: "pack", name: e.name, source: pack.collection,
        sourceName: pack.title, sourceAbv: pack.title, group: "pack", legacy: false,
        uuid: e.uuid, img: e.img, identifier: e.system?.identifier || lc(e.name).replace(/[^a-z0-9]+/g, "-"),
        classIdentifier: e.system?.classIdentifier ?? null, level: e.system?.level ?? 0, school: e.system?.school ?? null,
        category: kind === "feat" ? e.system?.type?.subtype ?? null : null,
        featCategoryCode: kind === "feat" ? ({ origin: "O", general: "G", fightingStyle: "FS", epicBoon: "EB" }[e.system?.type?.subtype] ?? null) : null,
        levelReq: e.system?.prerequisites?.level ?? 0,
        itemType: t, price: Math.round((Number(price.value) || 0) * (PRICE_TO_CP[price.denomination ?? "gp"] ?? 100)),
        weight: e.system?.weight?.value ?? 0, rarity: e.system?.rarity ?? "",
        summary: String(e.system?.description?.value ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140),
        descHtml: forShop ? String(e.system?.description?.value ?? "") : "",
        sys: forShop ? { typeValue: e.system?.type?.value ?? null, baseItem: e.system?.type?.baseItem ?? null, armor: e.system?.armor ?? null, strength: e.system?.strength ?? null, properties: [...(e.system?.properties ?? [])], damage: e.system?.damage ?? null, range: e.system?.range ?? null, mastery: e.system?.mastery ?? null } : null
      });
    }
  }
  return out;
}

/** dnd5e-Zauberliste einer Klasse (Set von UUIDs) – falls dnd5e eine registriert hat. */
export function packSpellList(identifier) {
  try { return globalThis.dnd5e?.registry?.spellLists?.forType?.("class", identifier)?.uuids ?? null; }
  catch (e) { return null; }
}

/* -------------------------------------------- */
/*  Trait-Schlüssel                             */
/* -------------------------------------------- */

function expandTrait(key) {
  const [type, ...rest] = key.split(":");
  const last = rest[rest.length - 1];
  const wild = last === "*";
  switch (type) {
    case "skills": return { type: "skill", keys: wild ? Object.values(SKILLS).map((s) => s.key) : [last] };
    case "saves": return { type: "save", keys: [last] };
    case "tool": {
      if (!wild) return { type: "tool", keys: [last] };
      const cat = { art: "art", music: "music", game: "game" }[rest[0]] ?? null;
      return { type: "tool", keys: toolsOfCat(rest.length > 1 ? cat : null) };
    }
    case "languages": {
      if (!wild) return { type: "language", keys: [last] };
      if (rest[0] === "standard") return { type: "language", keys: standardLanguages() };
      if (rest[0] === "exotic") return { type: "language", keys: allLanguages().filter((l) => !standardLanguages().includes(l) && l !== "common") };
      return { type: "language", keys: allLanguages() };
    }
    case "weapon": {
      if (rest.length === 1 && !wild) return { type: "weapon", keys: [last] };
      if (!wild) return { type: "weapon", keys: [last] };
      const cat = rest[0];
      const ids = Object.keys(CONFIG.DND5E?.weaponIds ?? {});
      return { type: "weapon", keys: ids, weaponCat: cat };
    }
    case "armor": return { type: "armor", keys: [last] };
    case "dr": return { type: "resist", keys: wild ? Object.keys(CONFIG.DND5E?.damageTypes ?? {}) : [last] };
    case "di": case "dv": case "ci": return { type: "other", keys: [] };
    default: return { type: "other", keys: [] };
  }
}

function emptyProfs() {
  return {
    skill: { fixed: [], choices: [] }, tool: { fixed: [], choices: [] }, language: { fixed: [], choices: [] },
    weapon: { fixed: [], choices: [] }, armor: { fixed: [] }, save: { fixed: [] }, mixed: [],
    expertise: [], mastery: []
  };
}

/* -------------------------------------------- */
/*  Regeln aus einem Kompendium-Dokument        */
/* -------------------------------------------- */

const enrich = async (html) => {
  const TE = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
  try { return await TE.enrichHTML(html ?? "", { async: true }); } catch (e) { return html ?? ""; }
};

const scaleAt = (scale, level) => {
  let v = null;
  for (const [k, s] of Object.entries(scale ?? {})) if (Number(k) <= level) v = s?.value ?? v;
  return v;
};

export async function packRules(ent, catalog) {
  const doc = await fromUuid(ent.uuid);
  if (!doc) return { html: "", traits: [], profs: emptyProfs(), feats: { fixed: [], choices: [] }, ability: [] };
  const src = doc.toObject();
  const sys = src.system ?? {};
  const advs = Array.isArray(sys.advancement) ? sys.advancement : Object.values(sys.advancement ?? {});
  const profs = emptyProfs();
  const rules = {
    doc, html: await enrich(sys.description?.value), img: doc.img,
    profs, traits: [], features: [], ability: [], feats: { fixed: [], choices: [] }, itemChoices: [],
    grantedSpells: [], asiLevels: [], scales: [], resist: { fixed: [], choices: [] }, addSpells: [],
    size: null, edition: "modern", isPack: true, mcProfs: emptyProfs()
  };

  for (const a of advs) {
    const cfg = a.configuration ?? {};
    const level = a.level ?? 0;
    if (a.classRestriction === "secondary" && a.type !== "Trait") continue;
    switch (a.type) {
      case "Trait": {
        // Mehrklassen-Proficiencies (secondary) getrennt sammeln, für die Hauptklasse (primary) nur normal
        if (a.classRestriction !== "primary" && level <= 1 && !["expertise", "mastery"].includes(cfg.mode)) {
          for (const g of cfg.grants ?? []) { const t = expandTrait(g); if (rules.mcProfs[t.type]?.fixed) rules.mcProfs[t.type].fixed.push(...t.keys); }
          for (const c of cfg.choices ?? []) {
            const pool = []; let type = null;
            for (const p of c.pool ?? []) { const t = expandTrait(p); type ??= t.type; pool.push(...t.keys); }
            if (rules.mcProfs[type]?.choices) rules.mcProfs[type].choices.push({ count: c.count ?? 1, from: [...new Set(pool)], level: 1 });
          }
        }
        if (a.classRestriction === "secondary") break;
        const mode = cfg.mode ?? "default";
        for (const g of cfg.grants ?? []) {
          const t = expandTrait(g);
          if (mode === "expertise") { rules.profs.expertise.push({ level, count: 1, from: t.keys, fixedKeys: t.keys }); continue; }
          if (mode === "mastery") { rules.profs.mastery.push({ level, count: 0, from: [], fixed: t.keys }); continue; }
          if (t.type === "resist") rules.resist.fixed.push(...t.keys);
          else if (profs[t.type]) profs[t.type].fixed.push(...t.keys.map((k) => (t.type === "weapon" ? k : k)));
        }
        for (const c of cfg.choices ?? []) {
          const pool = [];
          let type = null;
          for (const p of c.pool ?? []) { const t = expandTrait(p); type ??= t.type; pool.push(...t.keys); }
          const uniq = [...new Set(pool)];
          if (mode === "expertise") rules.profs.expertise.push({ level, count: c.count ?? 1, from: uniq });
          else if (mode === "mastery") rules.profs.mastery.push({ level, count: c.count ?? 1, from: uniq });
          else if (type === "resist") rules.resist.choices.push({ count: c.count ?? 1, from: uniq });
          else if (profs[type]?.choices) profs[type].choices.push({ count: c.count ?? 1, from: uniq, level });
        }
        break;
      }
      case "AbilityScoreImprovement": {
        if (ent.kind === "class" || ent.kind === "subclass") { rules.asiLevels.push(level); break; }
        const from = ABILITIES.filter((x) => !(cfg.locked ?? []).includes(x));
        const fixed = Object.fromEntries(Object.entries(cfg.fixed ?? {}).filter(([, v]) => v));
        const pts = cfg.points ?? 0;
        const cap = cfg.cap ?? 2;
        if (pts === 3 && cap >= 2) {
          rules.ability = [
            { fixed, picks: [{ from, amounts: [2, 1] }], label: "+2 / +1" },
            { fixed, picks: [{ from, amounts: [1, 1, 1] }], label: "+1 / +1 / +1" }
          ];
        } else if (pts) {
          const amounts = cap >= pts ? [pts] : Array(Math.ceil(pts / cap)).fill(cap);
          rules.ability = [{ fixed, picks: [{ from, amounts }], label: amounts.map((x) => `+${x}`).join(" / ") }];
          if (cap >= 2 && pts === 2) rules.ability.push({ fixed, picks: [{ from, amounts: [1, 1] }], label: "+1 / +1" });
        } else if (Object.keys(fixed).length) rules.ability = [{ fixed, picks: [], label: "" }];
        break;
      }
      case "ItemGrant": {
        for (const it of cfg.items ?? []) {
          if (it.optional) continue;
          const entry = { uuid: it.uuid, level, spell: cfg.spell ?? null };
          if (cfg.spell || /\.spells?|spell/i.test(it.uuid) && (await fromUuid(it.uuid))?.type === "spell") rules.grantedSpells.push(entry);
          else rules.features.push(entry);
        }
        break;
      }
      case "ItemChoice": {
        const counts = {};
        for (const [lv, c] of Object.entries(cfg.choices ?? {})) if (c?.count) counts[lv] = c.count;
        rules.itemChoices.push({ id: a._id, title: a.title || "Auswahl", type: cfg.type ?? "feat", pool: (cfg.pool ?? []).map((p) => p.uuid), counts, level: Number(Object.keys(counts)[0] ?? level), restriction: cfg.restriction ?? {} });
        break;
      }
      case "Subclass": rules.subclassLevel = level; break;
      case "Size": rules.size = [...(cfg.sizes ?? [])].map((s) => ({ tiny: "T", sm: "S", med: "M", lg: "L", huge: "H", grg: "G" }[s] ?? "M")); break;
      case "ScaleValue": rules.scales.push({ identifier: cfg.identifier || lc(a.title).replace(/[^a-z0-9]+/g, "-"), title: a.title ?? "", scale: cfg.scale }); break;
      case "HitPoints": break;
      default: break;
    }
  }

  // Features (Namen + Beschreibung) nachladen
  const featDocs = await Promise.all(rules.features.map(async (f) => ({ ...f, doc: await fromUuid(f.uuid) })));
  rules.features = featDocs.filter((f) => f.doc).map((f) => ({ name: f.doc.name, level: f.level, uuid: f.uuid, html: f.doc.system?.description?.value ?? "", doc: f.doc, isFeat: f.doc.type === "feat" && f.doc.system?.type?.value === "feat" }));
  // Hintergrund-Talent (ItemGrant eines Feats) als festes Talent behandeln
  for (const f of rules.features.filter((x) => x.isFeat && ent.kind !== "class")) rules.feats.fixed.push({ uuid: f.uuid, name: f.name });
  rules.features = rules.features.filter((x) => !(x.isFeat && ent.kind !== "class"));
  rules.traits = rules.features.map((f) => ({ name: f.name, html: f.html, level: f.level }));

  if (ent.kind === "race") {
    rules.speed = { walk: 30 };
    for (const [k, v] of Object.entries(sys.movement?.speeds ?? sys.movement ?? {})) if (typeof v === "number" || (typeof v === "string" && v)) rules.speed[k] = Number(v);
    rules.darkvision = Number(sys.senses?.ranges?.darkvision ?? sys.senses?.darkvision ?? 0) || 0;
    rules.creatureType = sys.type?.value ?? "humanoid";
    rules.size ??= ["M"];
    rules.lineages = [];
  }

  if (ent.kind === "background") {
    const wealth = Number(sys.wealth) || 0;
    rules.equipment = { rows: await packEquipment(sys.startingEquipment), gold: null, wealthCp: wealth * 100 };
    rules.originLanguages = false;
  }

  if (ent.kind === "class") {
    rules.hd = Number(String(sys.hd?.denomination ?? "d8").replace(/\D/g, "")) || 8;
    rules.subclassLevel ??= 3;
    rules.subclassTitle = "Unterklasse";
    rules.profs.save.fixed = [...new Set(rules.profs.save.fixed)];
    const wealth = Number(sys.wealth) || 0;
    rules.equipment = { rows: await packEquipment(sys.startingEquipment), gold: null, wealthCp: wealth * 100 };
    const sc = sys.spellcasting ?? {};
    rules.packSpellcasting = sc.progression && sc.progression !== "none" ? { ability: sc.ability, progression: sc.progression, formula: sc.preparation?.formula ?? "" } : null;
    rules.listName = lc(doc.name);
    rules.listKey = `${lc(doc.name)}|pack`;
    rules.optProgressions = [];
    rules.featProgressions = [];
    rules.optionChoices = () => [];
    rules.expertise = [];
    rules.masteries = null;
    rules.features = rules.features.map((f) => ({ ...f, entries: [] }));
  }
  if (ent.kind === "subclass") {
    const sc = sys.spellcasting ?? {};
    rules.packSpellcasting = sc.progression && sc.progression !== "none" ? { ability: sc.ability, progression: sc.progression, formula: sc.preparation?.formula ?? "" } : null;
    rules.optProgressions = []; rules.featProgressions = []; rules.optionChoices = () => [];
  }
  if (ent.kind === "feat") {
    rules.repeatable = !!sys.prerequisites?.repeatable;
  }
  return rules;
}

/** Zauberzahlen einer Kompendium-Klasse aus ihren ScaleValues (Zaubertricks/vorbereitete Zauber). */
export function packCasting(rules, level) {
  const sc = rules.packSpellcasting;
  if (!sc) return null;
  const find = (re) => rules.scales.find((s) => re.test(s.identifier) || re.test(s.title));
  const cantrips = scaleAt(find(/cantrip/i)?.scale, level) ?? 0;
  const prepared = scaleAt(find(/prepared|max-prepared/i)?.scale, level);
  const known = scaleAt(find(/spells-known|known/i)?.scale, level);
  const prog = { full: "full", half: "1/2", third: "1/3", artificer: "artificer", pact: "pact" }[sc.progression] ?? "full";
  const fullMax = (cl) => Math.min(9, Math.ceil(cl / 2));
  const maxLevel = prog === "full" ? fullMax(level) : prog === "artificer" ? fullMax(Math.ceil(level / 2)) : prog === "1/2" ? fullMax(Math.ceil(level / 2)) : prog === "1/3" ? (level < 3 ? 0 : fullMax(Math.ceil(level / 3))) : Math.min(5, Math.ceil(level / 2));
  return { ability: sc.ability, progression: prog, maxLevel, cantrips, known: prepared == null ? known : null, prepared: prepared ?? known ?? null, spellbook: rules.listName === "wizard" ? 4 + level * 2 : null, mode: rules.listName === "wizard" ? "spellbook" : (prepared != null ? "prepared" : "known") };
}

/** dnd5e-startingEquipment in Ausrüstungsreihen umwandeln. */
async function packEquipment(list) {
  if (!Array.isArray(list) || !list.length) return [];
  const byGroup = new Map();
  for (const e of list) {
    const g = e.group ?? "";
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(e);
  }
  for (const arr of byGroup.values()) arr.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const toItems = async (e) => {
    if (e.type === "linked") {
      const d = await fromUuid(e.key).catch(() => null);
      return [{ kind: "pack", uuid: e.key, name: d?.name ?? "Gegenstand", qty: e.count ?? 1 }];
    }
    if (e.type === "currency") return [{ kind: "value", cp: (Number(e.count) || 0) * (PRICE_TO_CP[e.key] ?? 100) }];
    if (["weapon", "armor", "tool", "focus"].includes(e.type)) return [{ kind: "equipmentType", type: `${e.type}:${e.key ?? ""}`, qty: e.count ?? 1 }];
    if (e.type === "AND") { const out = []; for (const c of byGroup.get(e._id) ?? []) out.push(...await toItems(c)); return out; }
    if (e.type === "OR") { const first = (byGroup.get(e._id) ?? [])[0]; return first ? toItems(first) : []; }
    return [];
  };
  const rows = [];
  const roots = byGroup.get("") ?? [];
  for (const root of roots) {
    const children = root.type === "AND" ? (byGroup.get(root._id) ?? []) : [root];
    const row = { fixed: [], options: {} };
    for (const c of children) {
      if (c.type === "OR") {
        const sub = { fixed: [], options: {} };
        let i = 0;
        for (const o of byGroup.get(c._id) ?? []) sub.options[String.fromCharCode(65 + i++)] = await toItems(o);
        rows.push(sub);
      } else row.fixed.push(...await toItems(c));
    }
    if (row.fixed.length) rows.unshift(row);
  }
  return rows;
}
