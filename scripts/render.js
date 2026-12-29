/**
 * Wandelt 5e.tools-"entries" und {@tag ...}-Texte in HTML um.
 */

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const LINK_KINDS = { feat: "feat", spell: "spell", item: "item", optfeature: "optionalfeature", classFeature: "classFeature", subclassFeature: "subclassFeature" };
const ATK = { mw: "Nahkampf-Waffenangriff:", rw: "Fernkampf-Waffenangriff:", "mw,rw": "Nah- oder Fernkampf-Waffenangriff:", ms: "Nahkampf-Zauberangriff:", rs: "Fernkampf-Zauberangriff:", m: "Nahkampfangriff:", r: "Fernkampfangriff:" };

/** Findet das Ende eines {@...}-Tags mit Verschachtelung. */
function tagEnd(str, start) {
  let depth = 0;
  for (let i = start; i < str.length; i++) {
    if (str[i] === "{") depth++;
    else if (str[i] === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** Wandelt einen Text mit {@tags} in HTML. */
export function renderText(str) {
  str = String(str ?? "");
  let out = "";
  let i = 0;
  while (i < str.length) {
    const s = str.indexOf("{@", i);
    if (s < 0) { out += esc(str.slice(i)); break; }
    out += esc(str.slice(i, s));
    const e = tagEnd(str, s);
    if (e < 0) { out += esc(str.slice(s)); break; }
    out += renderTag(str.slice(s + 2, e));
    i = e + 1;
  }
  return out;
}

function renderTag(inner) {
  const sp = inner.indexOf(" ");
  const tag = sp < 0 ? inner : inner.slice(0, sp);
  const body = sp < 0 ? "" : inner.slice(sp + 1);
  const parts = body.split("|");
  const display = (idx = 2) => parts[idx] || parts[0];
  switch (tag) {
    case "b": case "bold": return `<strong>${renderText(body)}</strong>`;
    case "i": case "italic": return `<em>${renderText(body)}</em>`;
    case "u": case "underline": return `<u>${renderText(body)}</u>`;
    case "s": case "strike": return `<s>${renderText(body)}</s>`;
    case "sup": return `<sup>${renderText(body)}</sup>`;
    case "sub": return `<sub>${renderText(body)}</sub>`;
    case "code": return `<code>${esc(body)}</code>`;
    case "note": return `<span class="cc-note">${renderText(body)}</span>`;
    case "h": return `<em>Treffer:</em> `;
    case "m": return `<em>Fehlschlag:</em> `;
    case "atk": case "atkr": return `<em>${esc(ATK[body] ?? "Angriff:")}</em>`;
    case "hit": return `<span class="cc-dice">${Number(body) >= 0 ? "+" : ""}${esc(parts[0])}</span>`;
    case "dc": return `<span class="cc-dice">SG ${esc(parts[0])}</span>`;
    case "dice": case "damage": case "d20": case "scaledice": case "scaledamage": case "autodice":
      return `<span class="cc-dice">${esc(tag.startsWith("scale") ? (parts[2] || parts[0]) : (parts[1] || parts[0]))}</span>`;
    case "chance": return `${esc(parts[1] || `${parts[0]} %`)}`;
    case "recharge": return `(Aufladung ${esc(parts[0] || "6")}${parts[0] && parts[0] !== "6" ? "–6" : ""})`;
    case "filter": return `<span class="cc-tagref">${renderText(parts[0])}</span>`;
    case "5etools": case "book": case "adventure": return `<span class="cc-tagref">${renderText(parts[0])}</span>`;
    case "link": return `<span class="cc-tagref">${renderText(parts[0])}</span>`;
    case "classFeature": return `<a class="cc-ref" data-ref-kind="classFeature" data-ref="${esc(body)}">${esc(parts[5] || parts[0])}</a>`;
    case "subclassFeature": return `<a class="cc-ref" data-ref-kind="subclassFeature" data-ref="${esc(body)}">${esc(parts[7] || parts[0])}</a>`;
    default: {
      if (LINK_KINDS[tag]) {
        return `<a class="cc-ref" data-ref-kind="${LINK_KINDS[tag]}" data-ref="${esc(`${parts[0]}|${parts[1] ?? ""}`)}">${esc(display())}</a>`;
      }
      // condition, creature, skill, sense, action, variantrule, language, status, race, class, background …
      return `<span class="cc-tagref">${esc(display())}</span>`;
    }
  }
}

/** Entfernt alle Tags (für Klartext, z. B. Suchindex oder Foundry-Beschreibung ohne Links). */
export function stripTags(str) {
  // Reiner Text: Tags entfernen und HTML-Zeichen zurückwandeln (sonst erscheint z. B. "Sentry&#39;s Rest")
  return renderText(str).replace(/<[^>]+>/g, "")
    .replace(/&#39;|&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/**
 * Rendert 5e.tools-Einträge als HTML.
 * @param {*} entries
 * @param {object} ctx  { depth, resolve(kind, ref) -> entity|null, forFoundry:boolean }
 */
export function renderEntries(entries, ctx = {}) {
  const depth = ctx.depth ?? 0;
  if (entries == null) return "";
  if (!Array.isArray(entries)) entries = [entries];
  return entries.map((e) => renderEntry(e, { ...ctx, depth })).join("");
}

function heading(name, depth) {
  if (!name) return "";
  const lvl = Math.min(6, 4 + depth);
  return `<h${lvl} class="cc-eh">${renderText(name)}</h${lvl}>`;
}

function renderEntry(e, ctx) {
  if (e == null) return "";
  if (typeof e === "string") return `<p>${renderText(e)}</p>`;
  if (typeof e === "number") return `<p>${e}</p>`;
  const d = ctx.depth ?? 0;
  const sub = (x, extra = 1) => renderEntries(x, { ...ctx, depth: d + extra });
  switch (e.type) {
    case undefined:
    case "entries":
    case "section":
    case "variantSub":
      if (e.name && !e.entries?.length) return heading(e.name, d);
      return `<div class="cc-entries">${heading(e.name, d)}${sub(e.entries)}</div>`;
    case "inset": case "variant":
      return `<div class="cc-inset">${heading(e.name, 1)}${sub(e.entries)}</div>`;
    case "insetReadaloud":
      return `<div class="cc-inset cc-readaloud">${sub(e.entries)}</div>`;
    case "quote":
      return `<blockquote class="cc-quote">${sub(e.entries, 0)}${e.by ? `<footer>— ${renderText(e.by)}${e.from ? `, <em>${renderText(e.from)}</em>` : ""}</footer>` : ""}</blockquote>`;
    case "list": {
      const items = (e.items ?? []).map((it) => {
        if (typeof it === "string") return `<li>${renderText(it)}</li>`;
        if (it.type === "item" || it.type === "itemSub" || it.type === "itemSpell") {
          const body = it.entry != null ? renderText(it.entry) : (it.entries ?? []).map((x) => (typeof x === "string" ? renderText(x) : renderEntry(x, ctx))).join(" ");
          return `<li><strong>${renderText(it.name ?? "")}</strong> ${body}</li>`;
        }
        return `<li>${renderEntry(it, ctx)}</li>`;
      }).join("");
      return `<ul class="cc-list">${items}</ul>`;
    }
    case "item": case "itemSub": case "itemSpell": {
      const body = e.entry != null ? renderText(e.entry) : (e.entries ?? []).map((x) => (typeof x === "string" ? renderText(x) : renderEntry(x, ctx))).join(" ");
      return `<p><strong>${renderText(e.name ?? "")}</strong> ${body}</p>`;
    }
    case "table": {
      const cell = (c) => {
        if (c == null) return "";
        if (typeof c === "object" && c.type === "cell") {
          if (c.roll) return c.roll.exact != null ? String(c.roll.exact) : `${c.roll.min}–${c.roll.max}`;
          return renderEntries(c.entry ?? c.entries ?? "", ctx).replace(/^<p>|<\/p>$/g, "");
        }
        if (typeof c === "object") return renderEntry(c, ctx).replace(/^<p>|<\/p>$/g, "");
        return renderText(c);
      };
      const head = (e.colLabels ?? []).map((c) => `<th>${renderText(c)}</th>`).join("");
      const rows = (e.rows ?? []).map((r) => `<tr>${(Array.isArray(r) ? r : r.row ?? []).map((c) => `<td>${cell(c)}</td>`).join("")}</tr>`).join("");
      return `<div class="cc-table-wrap">${e.caption ? `<div class="cc-caption">${renderText(e.caption)}</div>` : ""}<table class="cc-table">${head ? `<thead><tr>${head}</tr></thead>` : ""}<tbody>${rows}</tbody></table></div>`;
    }
    case "inline": case "inlineBlock":
      return `<p>${(e.entries ?? []).map((x) => (typeof x === "string" ? renderText(x) : renderEntry(x, ctx).replace(/^<p>|<\/p>$/g, ""))).join("")}</p>`;
    case "options":
      return `<div class="cc-options">${sub(e.entries, 0)}</div>`;
    case "refClassFeature": case "refSubclassFeature": case "refOptionalfeature": case "refFeat": {
      const kind = { refClassFeature: "classFeature", refSubclassFeature: "subclassFeature", refOptionalfeature: "optionalfeature", refFeat: "feat" }[e.type];
      const ref = e.classFeature ?? e.subclassFeature ?? e.optionalfeature ?? e.feat;
      const ent = ctx.resolve?.(kind, ref);
      if (!ent) return `<p><em>${esc(String(ref).split("|")[0])}</em></p>`;
      if (ctx.forFoundry || d > 3) return `<div class="cc-entries">${heading(ent.name, d)}${sub(ent.entries)}</div>`;
      return `<details class="cc-ref-details"><summary>${renderText(ent.name)}</summary>${sub(ent.entries)}</details>`;
    }
    case "abilityDc":
      return `<p class="cc-center"><strong>${renderText(e.name)}-Rettungswurf-SG</strong> = 8 + Übungsbonus + ${(e.attributes ?? []).join("/")}-Modifikator</p>`;
    case "abilityAttackMod":
      return `<p class="cc-center"><strong>${renderText(e.name)}-Angriffsmodifikator</strong> = Übungsbonus + ${(e.attributes ?? []).join("/")}-Modifikator</p>`;
    case "abilityGeneric":
      return `<p class="cc-center">${renderText(e.text ?? "")}</p>`;
    case "image": {
      const src = ctx.img?.(e.href);
      return src ? `<figure class="cc-figure"><img src="${esc(src)}" loading="lazy" alt="">${e.title ? `<figcaption>${renderText(e.title)}</figcaption>` : ""}</figure>` : "";
    }
    case "gallery":
      return (e.images ?? []).map((im) => renderEntry(im, ctx)).join("");
    case "hr": return "<hr>";
    case "link": return `<p>${renderText(e.text ?? "")}</p>`;
    case "statblock": case "statblockInline": return `<p><em>${renderText(e.name ?? e.tag ?? "Werteblock")}</em></p>`;
    case "spellcasting": return `<p><em>Zauberwirken</em></p>`;
    default:
      if (e.entries) return `<div class="cc-entries">${heading(e.name, d)}${sub(e.entries)}</div>`;
      if (e.entry) return `<p>${renderText(e.entry)}</p>`;
      return "";
  }
}

/** Kurzer Klartext-Auszug (erste Sätze) für Listen. */
export function excerpt(entries, max = 180) {
  const find = (x) => {
    if (typeof x === "string") return x;
    if (Array.isArray(x)) { for (const y of x) { const r = find(y); if (r) return r; } return null; }
    if (x && typeof x === "object") return find(x.entries ?? x.entry ?? x.items ?? null);
    return null;
  };
  const t = stripTags(find(entries) ?? "");
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")} …` : t;
}
