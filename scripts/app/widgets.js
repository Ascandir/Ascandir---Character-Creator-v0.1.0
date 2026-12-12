/**
 * Kleine HTML-Bausteine für den Creator.
 */
import { esc } from "../render.js";
import { GROUPS } from "../data/sources.js";
import { valueLabel } from "../state.js";
import { ABILITIES, ABILITY_SHORT, ABILITY_LABEL, signed, SCHOOL_LABEL, FEAT_CATEGORY } from "../rules.js";

export { esc };

export const sourceBadge = (ent) => {
  if (!ent) return "";
  const cls = ent.origin === "pack" ? "pack" : ent.legacy ? "legacy" : ent.group === "partnered" ? "partnered" : ent.group === "universesBeyond" ? "ub" : "";
  const mark = ent.legacy ? " ʟ" : ent.group === "partnered" ? " ✦" : "";
  return `<span class="cc-src ${cls}" title="${esc(ent.sourceName ?? ent.source)}">${esc(ent.sourceAbv ?? ent.source)}${mark}</span>`;
};

/** Chip-Auswahl für eine Wahl mit festen Optionen. */
export function chips(ch, { selected = [], taken = null, options = null, labelFn = null, disabledFn = null } = {}) {
  const opts = options ?? ch.from ?? [];
  const max = ch.count ?? 1;
  const full = selected.length >= max;
  const lab = labelFn ?? ((v) => valueLabel(ch.type, v));
  const items = opts.map((v) => {
    const on = selected.includes(v);
    const takenBy = !on && taken?.get?.(v);
    const dupBy = on && taken?.get?.(v);
    const extraDisabled = disabledFn?.(v);
    const dis = takenBy || extraDisabled || (!on && full && max > 1);
    const title = takenBy ? `Bereits durch ${takenBy}` : dupBy ? `Doppelt – bereits durch ${dupBy}` : (extraDisabled || "");
    return `<button type="button" class="cc-chip ${on ? "on" : ""} ${takenBy ? "taken" : ""} ${dupBy ? "dup" : ""}" ${dis ? "disabled" : ""}
      data-action="pick" data-choice="${esc(ch.id)}" data-value="${esc(v)}" data-max="${max}" title="${esc(title)}">
      ${takenBy ? '<i class="fa-solid fa-check"></i>' : on ? '<i class="fa-solid fa-circle-check"></i>' : '<i class="fa-regular fa-circle"></i>'}
      ${esc(lab(v))}${dupBy ? ' <i class="fa-solid fa-triangle-exclamation"></i>' : ""}</button>`;
  }).join("");
  return `<div class="cc-chips">${items || '<em class="cc-muted">Keine Optionen verfügbar.</em>'}</div>`;
}

/** Überschrift einer Wahl mit Zähler. */
export function choiceHead(label, have, need, hint = "") {
  const done = have >= need;
  const counter = need > 0 ? `<span class="cc-counter ${done ? "done" : ""}">${have}/${need}</span>` : "";
  return `<div class="cc-choice-head"><span class="cc-choice-label">${esc(label)}</span>
    ${counter}${hint ? `<span class="cc-hint">${hint}</span>` : ""}</div>`;
}

/** Attributswerterhöhung mit Alternativen. */
export function abilityChoice(ch, value, { label = null } = {}) {
  const v = value ?? { alt: 0, picks: [] };
  const alts = ch.alts ?? [];
  const altIdx = Math.min(v.alt ?? 0, alts.length - 1);
  const alt = alts[altIdx];
  let html = `<div class="cc-choice" data-choice-block="${esc(ch.id)}">`;
  html += `<div class="cc-choice-head"><span class="cc-choice-label">${esc(label ?? ch.label)}</span></div>`;
  if (alts.length > 1) {
    html += `<div class="cc-seg">${alts.map((a, i) => `<button type="button" class="${i === altIdx ? "on" : ""}" data-action="abilityAlt" data-choice="${esc(ch.id)}" data-alt="${i}">${esc(a.label || `Variante ${i + 1}`)}</button>`).join("")}</div>`;
  }
  if (alt) {
    const fixed = Object.entries(alt.fixed ?? {});
    if (fixed.length) html += `<div class="cc-fixed">${fixed.map(([a, n]) => `<span class="cc-pill good">${ABILITY_SHORT[a]} ${signed(n)}</span>`).join("")}</div>`;
    alt.picks.forEach((p, pi) => {
      const chosen = v.alt === altIdx ? (v.picks?.[pi] ?? []) : [];
      html += `<div class="cc-asi-row">`;
      p.amounts.forEach((amt, ai) => {
        const opts = p.from.map((a) => {
          const usedElsewhere = chosen.some((x, j) => j !== ai && x === a);
          return `<option value="${a}" ${chosen[ai] === a ? "selected" : ""} ${usedElsewhere ? "disabled" : ""}>${ABILITY_LABEL[a]}</option>`;
        }).join("");
        html += `<label class="cc-asi"><span class="cc-pill good">${signed(amt)}</span>
          <select data-change="abilityPick" data-choice="${esc(ch.id)}" data-alt="${altIdx}" data-pick="${pi}" data-slot="${ai}">
          <option value="">– Attribut wählen –</option>${opts}</select></label>`;
      });
      html += `</div>`;
    });
  }
  return html + `</div>`;
}

/** Quellenfilter-Leiste (Spieler). */
export function sourceFilterBar(app, ents) {
  const ids = [...new Set(ents.map((e) => e.source))];
  const off = app.disabledSources;
  const active = ids.filter((s) => !off.has(s)).length;
  return `<div class="cc-filterbar">
    <div class="cc-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" data-search placeholder="Suchen …" value="${esc(app.search ?? "")}"></div>
    <button type="button" class="cc-btn ghost ${app.showSources ? "on" : ""}" data-action="toggleSources"><i class="fa-solid fa-filter"></i> Quellen <span class="cc-badge">${active}/${ids.length}</span></button>
  </div>
  ${app.showSources ? sourcePanel(app, ids) : ""}`;
}

function sourcePanel(app, ids) {
  const ft = app.ft;
  const groups = new Map();
  for (const id of ids) {
    const inf = ft?.sources.info(id) ?? { id, name: id, abv: id, group: "core" };
    const isPack = game.packs.get(id);
    const g = isPack ? "pack" : inf.group;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push({ id, name: isPack ? isPack.title : inf.name, abv: isPack ? isPack.title : inf.abv, legacy: inf.legacy });
  }
  const order = (g) => (g === "pack" ? 99 : GROUPS[g]?.order ?? 50);
  const html = [...groups.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([g, list]) => {
    list.sort((a, b) => a.name.localeCompare(b.name));
    return `<div class="cc-srcgroup"><div class="cc-srcgroup-label">${esc(g === "pack" ? "Kompendien" : GROUPS[g]?.label ?? g)}</div>
      <div class="cc-pills">${list.map((s) => `<button type="button" class="cc-srcpill ${app.disabledSources.has(s.id) ? "" : "on"} ${s.legacy ? "legacy" : ""}" data-action="toggleSource" data-source="${esc(s.id)}" title="${esc(s.name)}">${esc(s.abv)}${s.legacy ? " ʟ" : ""}</button>`).join("")}</div></div>`;
  }).join("");
  return `<div class="cc-srcpanel">
    <div class="cc-srcpanel-actions">
      <button type="button" class="cc-btn small" data-action="sourcesAll">Alle</button>
      <button type="button" class="cc-btn small" data-action="sourcesNone">Keine</button>
      <button type="button" class="cc-btn small" data-action="sourcesModern" title="Nur Inhalte ohne Legacy-Markierung">Ohne Legacy</button>
      <span class="cc-hint">Du siehst nur Quellen, die dein Spielleiter freigegeben hat.</span>
    </div>${html}</div>`;
}

/** Ein Listeneintrag, der sich aufklappen lässt. */
export function entityCard(ent, { open = false, selected = false, body = "", meta = "", thumb = true, actions = "" } = {}) {
  const search = `${ent.name} ${ent.sourceName ?? ""} ${ent.sourceAbv ?? ""}`.toLowerCase();
  return `<article class="cc-card ${open ? "open" : ""} ${selected ? "selected" : ""}" data-uid="${esc(ent.uid)}" data-search="${esc(search)}">
    <header class="cc-card-head" data-action="toggleCard" data-uid="${esc(ent.uid)}">
      ${thumb ? `<div class="cc-thumb">${ent.img ? `<img src="${esc(ent.img)}" loading="lazy" alt="">` : `<i class="fa-solid fa-user"></i>`}</div>` : ""}
      <div class="cc-card-title">
        <div class="cc-card-name">${esc(ent.displayName ?? ent.name)} ${sourceBadge(ent)}</div>
        ${meta ? `<div class="cc-card-meta">${meta}</div>` : ""}
      </div>
      ${selected ? `<span class="cc-selected-badge"><i class="fa-solid fa-check"></i> Gewählt</span>` : ""}
      ${actions}
      <i class="fa-solid fa-chevron-down cc-chev"></i>
    </header>
    ${open ? `<div class="cc-card-body">${body}</div>` : ""}
  </article>`;
}

export function spellMeta(sp) {
  if (sp.origin === "pack") return `${sp.level ? `Grad ${sp.level}` : "Zaubertrick"}`;
  const r = sp.raw;
  const parts = [];
  parts.push(SCHOOL_LABEL[r.school] ?? r.school ?? "");
  const t = r.time?.[0];
  if (t) parts.push(`${t.number} ${{ action: "Aktion", bonus: "Bonusaktion", reaction: "Reaktion", minute: "Min.", hour: "Std." }[t.unit] ?? t.unit}`);
  const rg = r.range?.distance;
  if (rg) parts.push(rg.amount ? `${rg.amount} ${rg.type === "feet" ? "ft" : rg.type}` : ({ self: "Selbst", touch: "Berührung", sight: "Sicht", unlimited: "Unbegrenzt" }[rg.type] ?? rg.type));
  const conc = r.duration?.some((d) => d.concentration);
  const tags = [];
  if (conc) tags.push(`<span class="cc-tag" title="Konzentration">K</span>`);
  if (r.meta?.ritual) tags.push(`<span class="cc-tag" title="Ritual">R</span>`);
  return `${esc(parts.filter(Boolean).join(" · "))} ${tags.join("")}`;
}

export const featCategoryLabel = (ent) => {
  const c = ent.category ?? ent.featCategoryCode;
  return c ? (FEAT_CATEGORY[c] ?? c) : "";
};

export const abilityGrid = (scores, { bonus = null } = {}) => `<div class="cc-abgrid">${ABILITIES.map((a) => {
  const v = scores[a] || 0;
  const m = Math.floor((v - 10) / 2);
  return `<div class="cc-ab"><div class="cc-ab-k">${ABILITY_SHORT[a]}</div><div class="cc-ab-v">${v || "–"}</div><div class="cc-ab-m">${v ? signed(m) : ""}</div>${bonus?.[a] ? `<div class="cc-ab-b">${signed(bonus[a])}</div>` : ""}</div>`;
}).join("")}</div>`;
