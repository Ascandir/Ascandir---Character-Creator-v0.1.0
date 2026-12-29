/**
 * Stufenaufstieg (inkl. Mehrklassen) für bestehende dnd5e-Charaktere.
 * Liest den Actor ein, ordnet seine Klassen den Katalog-Einträgen zu und berechnet,
 * was auf der neuen Klassenstufe dazukommt.
 */
import { takenFromLog, optionGrants } from "./state.js";
import { keyOf } from "./data/fivetools.js";
import { Catalog } from "./data/content.js";
import { packCasting } from "./data/packs.js";
import {
  ABILITIES, ABILITY_LABEL, ABILITY_SHORT, mod, profBonus, featPrereqProblems, FEAT_CATEGORY
} from "./rules.js";
import { makeFeatContributor, pushItemChoice, applyAbility, abilityComplete, sel, blockLabel } from "./state.js";

const lc = (s) => String(s ?? "").toLowerCase();
const slug = (s) => lc(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/* -------------------------------------------- */
/*  Actor einlesen                              */
/* -------------------------------------------- */

function wants2024(item) {
  const src = item.system?.source ?? {};
  if (src.rules === "2024") return true;
  if (src.rules === "2014") return false;
  const book = String(src.book ?? "");
  if (/xphb|2024|'24/i.test(book)) return true;
  if (/^phb$|2014|'14/i.test(book.trim())) return false;
  return true;
}

/** Katalog-Eintrag zu einer Klasse des Actors finden (Kompendium, 5e.tools oder das Item selbst). */
export function matchClass(catalog, item) {
  const srcUuid = item._stats?.compendiumSource ?? item.flags?.core?.sourceId;
  if (srcUuid) { const e = catalog.get(`pack:class:${srcUuid}`); if (e) return e; }
  const ft = catalog.ft;
  if (ft?.db) {
    const cands = ft.db.class.filter((c) => lc(c.name) === lc(item.name));
    if (cands.length) {
      const modern = wants2024(item);
      const raw = cands.find((c) => (c.edition === "one") === modern) ?? cands[0];
      return catalog.ensure5et("class", raw);
    }
  }
  return itemEntity(item, "class");
}

export function matchSubclass(catalog, item, clsEnt) {
  const srcUuid = item._stats?.compendiumSource ?? item.flags?.core?.sourceId;
  if (srcUuid) { const e = catalog.get(`pack:subclass:${srcUuid}`); if (e) return e; }
  const ft = catalog.ft;
  if (ft?.db && clsEnt?.origin === "5et") {
    const n = lc(item.name);
    const cands = ft.db.subclass.filter((s) => lc(s.className) === lc(clsEnt.name) && (lc(s.name) === n || lc(s.shortName) === n || n.includes(lc(s.shortName ?? s.name))));
    if (cands.length) {
      const raw = cands.find((s) => lc(s.classSource) === lc(clsEnt.source)) ?? cands[0];
      return catalog.ensure5et("subclass", raw);
    }
  }
  return itemEntity(item, "subclass");
}

function itemEntity(item, kind) {
  return { uid: `item:${kind}:${item.uuid}`, kind, origin: "pack", name: item.name, source: "actor", sourceName: "Charakter", uuid: item.uuid, identifier: item.system?.identifier || slug(item.name), classIdentifier: item.system?.classIdentifier ?? null, fromActor: true };
}

/** Liest alles, was der Level-Up braucht, aus dem Actor. */
export async function readActor(actor, catalog) {
  const classes = [];
  for (const it of actor.items.filter((i) => i.type === "class")) {
    const ent = matchClass(catalog, it);
    if (!catalog.get(ent.uid)) catalog.byUid.set(ent.uid, ent);
    await catalog.rules(ent);
    const ident = it.system.identifier || slug(it.name);
    const subItem = actor.items.find((i) => i.type === "subclass" && (i.system.classIdentifier === ident || lc(i.system.classIdentifier) === lc(it.name)));
    let subEnt = null;
    if (subItem) {
      subEnt = matchSubclass(catalog, subItem, ent);
      if (!catalog.get(subEnt.uid)) catalog.byUid.set(subEnt.uid, subEnt);
      await catalog.rules(subEnt);
    }
    const hd = Number(String(it.system.hd?.denomination ?? "d8").replace(/\D/g, "")) || 8;
    classes.push({ item: it, itemId: it.id, ent, subItem, subEnt, level: it.system.levels ?? 1, identifier: ident, hd, name: it.name });
  }
  const sys = actor.system;
  const scores = Object.fromEntries(ABILITIES.map((a) => [a, Number(sys.abilities?.[a]?.value) || 10]));
  const toSet = (v) => new Set(v instanceof Set ? [...v] : Array.isArray(v) ? v : []);
  const grants = { skill: new Map(), tool: new Map(), language: new Map(), weapon: new Map(), armor: new Map(), save: new Map(), resist: new Map(), expertise: new Map(), mastery: new Map() };
  const have = "bereits vorhanden";
  for (const [k, s] of Object.entries(sys.skills ?? {})) { if ((s.value ?? 0) >= 1) grants.skill.set(k, have); if ((s.value ?? 0) >= 2) grants.expertise.set(k, have); }
  for (const [k, t] of Object.entries(sys.tools ?? {})) if ((t.value ?? 0) >= 1) grants.tool.set(k, have);
  for (const k of toSet(sys.traits?.languages?.value)) grants.language.set(k, have);
  for (const k of toSet(sys.traits?.weaponProf?.value)) grants.weapon.set(k, have);
  for (const k of toSet(sys.traits?.armorProf?.value)) grants.armor.set(k, have);
  for (const k of toSet(sys.traits?.weaponProf?.mastery?.value)) grants.mastery.set(k, have);
  for (const k of toSet(sys.traits?.dr?.value)) grants.resist.set(k, have);
  for (const a of ABILITIES) if (sys.abilities?.[a]?.proficient) grants.save.set(a, have);
  const featNames = new Set(actor.items.filter((i) => i.type === "feat" && ["feat"].includes(i.system?.type?.value)).map((i) => lc(i.name.replace(/\s*\(.*\)$/, ""))));
  const featureNames = new Set(actor.items.filter((i) => i.type === "feat").map((i) => lc(i.name)));
  const spellNames = new Set(actor.items.filter((i) => i.type === "spell").map((i) => lc(i.name)));
  const ownedSpells = actor.items.filter((i) => i.type === "spell").map((i) => ({
    id: i.id, name: i.name, level: Number(i.system?.level) || 0, sourceItem: i.system?.sourceItem ?? "",
    method: i.system?.method ?? i.system?.preparation?.mode ?? "spell", prepared: Number(i.system?.prepared ?? 1)
  }));
  const total = classes.reduce((a, c) => a + c.level, 0) || Number(sys.details?.level) || 0;
  return { actor, classes, scores, grants, featNames, featureNames, spellNames, ownedSpells, total, conMod: mod(scores.con), hp: { method: null, value: null }, target: null };
}

/* -------------------------------------------- */
/*  Mehrklassen-Voraussetzungen                 */
/* -------------------------------------------- */

/** 5e.tools multiclassing.requirements prüfen. Liefert Text des Problems oder "". */
export function mcRequirementProblem(req, scores) {
  if (!req) return "";
  const check = (obj) => Object.entries(obj).every(([k, v]) => (scores[k] ?? 0) >= v);
  const text = (obj) => Object.entries(obj).map(([k, v]) => `${ABILITY_SHORT[k]} ${v}`).join(" und ");
  if (req.or) {
    const ok = req.or.some((o) => check(o));
    return ok ? "" : req.or.map(text).join(" oder ");
  }
  const plain = Object.fromEntries(Object.entries(req).filter(([k]) => ABILITIES.includes(k)));
  return check(plain) ? "" : text(plain);
}

/* -------------------------------------------- */
/*  Ableitung                                   */
/* -------------------------------------------- */

const diff = (prog, n) => Math.max(0, Catalog.progressionAt(prog, n) - (n > 1 ? Catalog.progressionAt(prog, n - 1) : 0));

function castingAt(rules, level, scores) {
  if (!rules || level < 1) return null;
  return rules.isPack ? packCasting(rules, level) : Catalog.casting(rules.spellcasting, level, scores);
}

export function deriveLevelUp(app) {
  const { catalog, cstate: state, lu, cfg } = app;
  const L = state.startLevel;
  const N = lu.newClassLevel ?? 1;
  const problems = [];
  const clsEnt = catalog.get(state.cls.uid);
  const r = catalog.rulesSync(clsEnt);
  const scEnt = catalog.get(state.cls.sub);
  const sr = catalog.rulesSync(scEnt);
  const subIsNew = !!scEnt && !lu.target?.subEnt;
  const base = { ...lu.scores };
  const bonus = Object.fromEntries(ABILITIES.map((a) => [a, 0]));
  const grants = Object.fromEntries(Object.entries(lu.grants).map(([k, m]) => [k, new Map(m)]));
  const grantLog = [];
  let curCh = null;
  const grant = (type, key, origin) => { grantLog.push({ type, key, origin, ch: curCh }); if (grants[type] && !grants[type].has(key)) grants[type].set(key, origin); };
  const contribs = [];
  const features = [];

  if (r) {
    const c = { key: "cls", step: "lu-features", label: clsEnt.name, ent: clsEnt, rules: r, kind: "class", choices: [] };
    // Neue Klasse: Mehrklassen-Proficiencies
    if (lu.isNew) {
      const mp = r.mcProfs ?? {};
      for (const type of ["skill", "tool", "language", "weapon"]) {
        (mp[type]?.choices ?? []).forEach((ch, i) => c.choices.push({ id: `cls:mc${type}:${i}`, type, label: { skill: "Fertigkeit (Mehrklassen)", tool: "Werkzeug (Mehrklassen)", language: "Sprache (Mehrklassen)", weapon: "Waffe (Mehrklassen)" }[type], count: ch.count, from: ch.from }));
      }
    }
    // Unterklasse
    if (!lu.target?.subEnt && N >= (r.subclassLevel ?? 3)) c.choices.push({ id: "cls:subclass", type: "subclass", label: r.subclassTitle ?? "Unterklasse", count: 1 });
    // Optionen in neuen Features
    for (const oc of (r.optionChoices?.(N) ?? []).filter((o) => o.level === N)) c.choices.push({ id: `cls:opt:${oc.id}`, type: "option", label: oc.feature, count: oc.count, options: oc.options });
    for (const oc of (sr?.optionChoices?.(N) ?? []).filter((o) => subIsNew || o.level === N)) c.choices.push({ id: `cls:sopt:${oc.id}`, type: "option", label: oc.feature, count: oc.count, options: oc.options });
    // Optionale Features (Zuwachs)
    for (const p of r.optProgressions ?? []) { const n = diff(p.progression, N); if (n > 0) c.choices.push({ id: `cls:optprog:${slug(p.name)}`, type: "optfeature", label: `${p.name} (neu)`, count: n, featureTypes: p.featureTypes }); }
    for (const p of sr?.optProgressions ?? []) { const n = subIsNew ? Catalog.progressionAt(p.progression, N) : diff(p.progression, N); if (n > 0) c.choices.push({ id: `cls:optprog:${slug(p.name)}`, type: "optfeature", label: `${p.name} (neu)`, count: n, featureTypes: p.featureTypes }); }
    for (const p of r.featProgressions ?? []) { const n = diff(p.progression, N); if (n > 0) c.choices.push({ id: `cls:featprog:${slug(p.name)}`, type: "feat", label: p.name, count: n, categories: p.categories, classFeat: true }); }
    if (r.masteries) { const n = diff(r.masteries, N); if (n > 0) c.choices.push({ id: "cls:mastery", type: "mastery", label: "Waffenmeisterschaft (neu)", count: n }); }
    for (const m of r.profs?.mastery ?? []) if (m.level === N && m.count) c.choices.push({ id: `cls:mastery:${m.level}`, type: "mastery", label: "Waffenmeisterschaft (neu)", count: m.count, from: m.from?.length ? m.from : null });
    // Kompendium-Wahlen auf genau dieser Stufe
    for (const ic of r.itemChoices ?? []) { const n = ic.counts?.[N]; if (n) pushItemChoice(c, { ...ic, counts: { [N]: n } }, N); }
    for (const ic of sr?.itemChoices ?? []) {
      const counts = subIsNew ? Object.fromEntries(Object.entries(ic.counts ?? {}).filter(([k]) => Number(k) <= N)) : (ic.counts?.[N] ? { [N]: ic.counts[N] } : {});
      if (Object.keys(counts).length) pushItemChoice(c, { ...ic, counts }, N, "cls:sic");
    }
    for (const [type, label] of [["skill", "Fertigkeiten"], ["tool", "Werkzeuge"], ["language", "Sprachen"]]) {
      if (!r.isPack) continue;
      (r.profs?.[type]?.choices ?? []).forEach((ch, i) => { if (ch.level === N && N > 1) c.choices.push({ id: `cls:${type}:${i}`, type, label, count: ch.count, from: ch.from }); });
    }
    // Attributswerterhöhung
    if ([...new Set(r.asiLevels ?? [])].includes(N)) c.choices.push({ id: `cls:asi:${N}`, type: "asi", label: `${clsEnt.name} ${N}: Attributswerterhöhung oder Talent`, level: L });
    // Expertise
    for (const e of r.expertise ?? []) if (e.level === N || (e.extra ?? []).includes(N)) c.choices.push({ id: `cls:expertise:${N}`, type: "expertise", label: `Expertise (${clsEnt.name} ${N})`, count: 2, from: null });
    for (const e of r.profs?.expertise ?? []) if (e.level === N) c.choices.push({ id: `cls:pexp:${N}`, type: "expertise", label: "Expertise", count: e.count, from: e.from });
    if ((sr?.addSpells ?? []).length > 1) c.choices.push({ id: "sub:spellblock", type: "spellblock", label: `${scEnt.name}: Variante`, count: 1, from: sr.addSpells.map(blockLabel) });
    contribs.push(c);
    if (sr) contribs.push({ key: "sub", step: "lu-features", label: scEnt.name, ent: scEnt, rules: sr, kind: "subclass", choices: [] });

    // Talente aus diesen Wahlen
    for (const ch of [...c.choices]) {
      if (ch.type === "feat") sel(state, ch.id).forEach((uid, j) => { const fc = makeFeatContributor(catalog, `${ch.id}:${j}`, "lu-features", catalog.get(uid), { label: `${ch.label}: ${catalog.get(uid)?.name ?? ""}` }, L); if (fc) contribs.push(fc); });
      if (ch.type === "asi") {
        const v = state.choices[ch.id];
        if (v?.mode === "feat" && v.feat) { const fc = makeFeatContributor(catalog, `${ch.id}:feat`, "lu-features", catalog.get(v.feat), { label: `Stufe ${N}: ${catalog.get(v.feat)?.name ?? ""}` }, L); if (fc) contribs.push(fc); }
      }
    }

    // Neue Fähigkeiten
    for (const f of r.features ?? []) if (f.level === N && !f.gainSubclass && !/^ability score improvement$/i.test(f.name)) features.push({ ...f, from: clsEnt.name });
    for (const f of sr?.features ?? []) if (subIsNew ? f.level <= N : f.level === N) features.push({ ...f, from: scEnt.name });

    // Neue Mehrklassen-Proficiencies (fest)
    if (lu.isNew) for (const type of ["skill", "tool", "language", "weapon", "armor"]) for (const k of r.mcProfs?.[type]?.fixed ?? []) grant(type, k, `${clsEnt.name} (Mehrklassen)`);
  }

  // Wahlen auswerten
  const takenBefore = {};
  for (const c of contribs) {
    const p = c.rules.profs ?? {};
    if (c.kind === "feat") for (const type of ["skill", "tool", "language", "weapon", "armor"]) for (const k of p[type]?.fixed ?? []) grant(type, k, c.label);
    for (const ch of c.choices) {
      const v = state.choices[ch.id];
      if (["skill", "tool", "language", "weapon", "resist", "mixed"].includes(ch.type)) {
        takenBefore[ch.id] = null;
        curCh = ch.id;
        for (const x of (Array.isArray(v) ? v : [])) {
          if (ch.type === "mixed") { const [t, k] = x.split(":"); grant(t, k, c.label); } else grant(ch.type, x, c.label);
        }
      }
      curCh = null;
      if (ch.type === "option") for (const g of optionGrants(ch, v)) grant(g.type, g.key, c.label);
      if (ch.type === "ability") applyAbility(bonus, v, ch.alts);
      if (ch.type === "asi" && v?.mode !== "feat") for (const [a, n] of Object.entries(v?.picks ?? {})) bonus[a] += Number(n) || 0;
    }
  }
  Object.assign(takenBefore, takenFromLog(grantLog, Object.keys(takenBefore)));
  for (const c of contribs) for (const ch of c.choices) {
    if (ch.type === "expertise") for (const k of sel(state, ch.id)) grant("expertise", k, c.label);
    if (ch.type === "mastery") for (const k of sel(state, ch.id)) grant("mastery", k, c.label);
  }
  const final = {};
  for (const a of ABILITIES) final[a] = Math.min(cfg.abilityCap ?? 20, (base[a] || 0) + bonus[a]);

  // Offene Wahlen
  for (const c of contribs) for (const ch of c.choices) {
    const v = state.choices[ch.id];
    let missing;
    if (ch.type === "ability") missing = !abilityComplete(v, ch.alts);
    else if (ch.type === "asi") missing = !(v?.mode === "feat" ? !!v.feat : Object.values(v?.picks ?? {}).reduce((x, y) => x + Number(y || 0), 0) === 2);
    else if (ch.type === "subclass") missing = !state.cls.sub;
    else missing = sel(state, ch.id).length < (ch.count ?? 1);
    if (missing) problems.push({ step: "lu-features", severity: "error", text: `${c.label}: ${ch.label} fehlt noch.` });
  }
  if (!lu.target) problems.push({ step: "lu-class", severity: "error", text: "Wähle, in welcher Klasse du aufsteigst." });
  if (lu.target && lu.hp.value == null) problems.push({ step: "lu-hp", severity: "error", text: "Die Trefferpunkte für die neue Stufe fehlen noch." });

  // Talente: doppelt? Voraussetzungen?
  const feats = contribs.filter((c) => c.kind === "feat").map((c) => ({ ent: c.ent, label: c.label, key: c.key, rules: c.rules, option: c.option }));
  for (const f of feats) {
    const dupNew = feats.filter((g) => lc(g.ent.name) === lc(f.ent.name)).length > 1;
    f.duplicate = (lu.featNames.has(lc(f.ent.name)) || dupNew) && !f.rules?.repeatable;
    if (f.ent.origin === "5et") {
      const probs = featPrereqProblems(f.ent.raw, { level: L, scores: final });
      if (probs.length) problems.push({ step: "lu-summary", severity: "warn", text: `${f.ent.name}: Voraussetzung ${probs.join(", ")} nicht erfüllt.` });
    }
  }
  for (const n of [...new Set(feats.filter((f) => f.duplicate).map((f) => f.ent.name))]) problems.push({ step: "lu-summary", severity: "warn", text: `Das Talent „${n}“ hat der Charakter bereits. Erlaubt nur mit Hausregel – der Aufstieg ist trotzdem möglich.` });

  // Zauber: Zuwachs auf dieser Klassenstufe
  let casting = null;
  const own = castingAt(r, N, final);
  const rulesForCasting = own && (own.maxLevel || own.cantrips) ? r : sr;
  if (rulesForCasting) {
    const now = castingAt(rulesForCasting, N, final);
    const before = N > 1 && !(rulesForCasting === sr && subIsNew) ? castingAt(rulesForCasting, N - 1, lu.scores) : null;
    if (now && (now.maxLevel || now.cantrips)) {
      const d0 = (k) => Math.max(0, (now[k] ?? 0) - (before?.[k] ?? 0));
      casting = { ...now, cantrips: d0("cantrips"), known: now.known != null ? d0("known") : null, prepared: now.prepared != null ? d0("prepared") : null, spellbook: now.spellbook != null ? d0("spellbook") : null, levelUp: true };
      if (!casting.cantrips && !(casting.mode === "spellbook" ? casting.spellbook : casting.mode === "known" ? casting.known : casting.prepared)) casting = null;
    }
  }

  // Zauber tauschen (nur beim Steigern einer bestehenden Klasse)
  let swap = null;
  if (r && !lu.isNew && lu.target) {
    const castR = own && (own.maxLevel || own.cantrips) ? r : sr;
    const now = castR ? castingAt(castR, N, final) : null;
    if (now && (now.maxLevel || now.cantrips)) {
      const sc = castR.spellcasting ?? {};
      const modern = clsEnt.edition === "one" || castR.isPack;
      const spellOk = now.mode === "known" || sc.change === "level" || (castR.isPack && now.mode !== "spellbook");
      const cantripOk = modern && (castingAt(castR, N - 1, lu.scores)?.cantrips ?? 0) > 0;
      // Zauber dieser Klasse: über sourceItem, sonst (nur eine Zauberklasse) alle nicht dauerhaft vorbereiteten
      const ident = lu.target.identifier;
      let mine = lu.ownedSpells.filter((x) => x.sourceItem === `class:${ident}`);
      const casterClasses = lu.classes.filter((c) => castingAt(catalog.rulesSync(c.ent), c.level, lu.scores));
      if (!mine.length && casterClasses.length <= 1) mine = lu.ownedSpells.filter((x) => ["spell", "pact", "prepared", "pact"].includes(x.method) && x.prepared !== 2);
      if (spellOk || cantripOk) {
        swap = {
          spell: spellOk, cantrip: cantripOk, maxLevel: now.maxLevel,
          spells: mine.filter((x) => x.level > 0).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)),
          cantrips: mine.filter((x) => x.level === 0).sort((a, b) => a.name.localeCompare(b.name))
        };
        const st = state.spells.swap ?? {};
        if (st.spellOut && !st.spellIn) problems.push({ step: "spells", severity: "error", text: "Zauber tauschen: Wähle einen Ersatz für den vergessenen Zauber." });
        if (st.cantripOut && !st.cantripIn) problems.push({ step: "spells", severity: "error", text: "Zaubertrick tauschen: Wähle einen Ersatz-Zaubertrick." });
      }
    }
  }

  // Trefferpunkte
  const hpGain = lu.hp.value != null ? Math.max(1, lu.hp.value + mod(final.con)) : 0;

  return {
    contribs, base, bonus, final, grants, takenBefore, feats, problems, level: L, prof: profBonus(L), casting,
    clsRules: r, scRules: sr, classLevel: N, features, hpGain, hp: hpGain, swap, money: { start: 0, spent: 0, remaining: 0 }
  };
}

export { ABILITY_LABEL, FEAT_CATEGORY, keyOf };
