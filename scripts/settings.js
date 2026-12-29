/**
 * Einstellungen des Spielleiters (ein eigenes Fenster mit Reitern).
 */
import { tr, translateDom, notify, confirmDialog, cycleLang, langButton } from "./i18n.js";
import { ID, DEFAULTS, getConfig, setConfig } from "./config.js";
import { getFiveTools, clearCache } from "./data/loader.js";
import { GROUPS } from "./data/sources.js";
import { itemPacks } from "./data/packs.js";
import { esc } from "./render.js";

const { ApplicationV2 } = foundry.applications.api;

/** Hell/Dunkel nach Spielereinstellung (oder automatisch nach Foundry-Design). */
export function applyTheme(el) {
  if (!el) return;
  let t = "auto";
  try { t = game.settings.get(ID, "theme") ?? "auto"; } catch (e) { /* noch nicht registriert */ }
  el.classList.toggle("cc-dark", t === "dark");
  el.classList.toggle("cc-light", t === "light");
}

export function registerSettings() {
  game.settings.register(ID, "config", {
    scope: "world", config: false, type: Object, default: foundry.utils.deepClone(DEFAULTS),
    onChange: () => {
      clearCache();
      // Offene oder schon einmal geöffnete Creator-Fenster bei allen Spielern auf die neuen Quellen umstellen
      import("./app/creator.js").then((m) => m.CharacterCreator.onConfigChanged()).catch((e) => console.warn(`${ID} |`, e));
    }
  });
  game.settings.register(ID, "theme", { scope: "client", config: false, type: String, default: "auto" });
  game.settings.register(ID, "layout", { scope: "client", config: false, type: String, default: "folio" });
  game.settings.register(ID, "uiLang", { scope: "client", config: false, type: String, default: "auto" });
  game.settings.register(ID, "playerSourceFilter", { scope: "client", config: false, type: Array, default: [] });
  const t = (x) => { try { return tr(x); } catch (e) { return x; } };
  game.settings.registerMenu(ID, "configMenu", {
    name: t("Charaktercreator einrichten"),
    label: t("Einrichten"),
    hint: t("Quellen (5e.tools, Partnered, Kompendien), Würfelregeln, Bonustalent und Laden für den Charaktercreator festlegen."),
    icon: "fa-solid fa-hat-wizard",
    type: CreatorSettings,
    restricted: true
  });
}

const PLAYER_KINDS = ["race", "subrace", "background", "feat", "optionalfeature", "class", "subclass", "spell", "baseitem", "item"];
const KIND_LABEL = { race: "Rassen", subrace: "Unterrassen", class: "Klassen", subclass: "Unterklassen", background: "Hintergründe", feat: "Talente", spell: "Zauber", optionalfeature: "Opt. Merkmale", item: "Gegenstände", baseitem: "Gegenstände" };

export class CreatorSettings extends ApplicationV2 {
  /**
   * Robust öffnen: alte Aufrufe mit render(true) (z. B. aus dem Ascandir Manager) werden zu { force: true },
   * und ist das Fenster schon offen, wird das vorhandene nach vorne geholt statt nichts zu tun.
   */
  render(options = {}, _options = {}) {
    if (typeof options === "boolean") options = { ..._options, force: options };
    const existing = foundry.applications?.instances?.get?.(this.id);
    if (existing && existing !== this && existing.rendered) {
      try { existing.bringToFront?.(); } catch (e) { /* egal */ }
      return Promise.resolve(existing);
    }
    return super.render(options);
  }

  static DEFAULT_OPTIONS = {
    id: "ascandir-cc-settings",
    tag: "form",
    classes: ["ascandir-cc", "ascandir-cc-settings"],
    window: { title: "Charaktercreator – Einstellungen (Spielleiter)", icon: "fa-solid fa-hat-wizard", resizable: true },
    position: { width: 960, height: 760 },
    form: { handler: CreatorSettings.#onSubmit, closeOnSubmit: false, submitOnChange: false },
    actions: {
      setTab: CreatorSettings.#onTab,
      src: CreatorSettings.#onSrc,
      srcPreset: CreatorSettings.#onPreset,
      reloadData: CreatorSettings.#onReload,
      checkAll: CreatorSettings.#onCheckAll,
      theme: CreatorSettings.#onTheme,
      lang: CreatorSettings.#onLang
    }
  };

  constructor(o) {
    super(o);
    this.cfg = getConfig();
    this.tab = "sources";
    this.sources = new Set(this.cfg.sources);
    this.loadState = null;
    this.srcCounts = null;
  }

  async #loadData() {
    if (this.loadState) return;
    this.loadState = "loading";
    try {
      const ft = await getFiveTools({ ...this.cfg, partneredFiles: [] }, (t) => { const el = this.element?.querySelector(".cc-set-loading"); if (el) el.textContent = t; });
      const counts = new Map();
      for (const k of PLAYER_KINDS) for (const e of ft.db[k] ?? []) {
        if (!e.source) continue;
        if (!counts.has(e.source)) counts.set(e.source, {});
        const c = counts.get(e.source);
        const lab = KIND_LABEL[k];
        c[lab] = (c[lab] ?? 0) + 1;
      }
      this.ft = ft;
      this.srcCounts = counts;
      this.partnered = await ft.partneredIndex().catch(() => []);
      this.loadState = "done";
    } catch (e) {
      console.error(e);
      this.loadState = `error:${e.message}`;
    }
    this.render();
  }

  async _prepareContext() {
    if (this.cfg.use5et && !this.loadState) this.#loadData();
    return {};
  }

  async _renderHTML() {
    const el = document.createElement("div");
    el.className = "cc-set";
    const tabs = [["sources", "fa-book-open", "Quellen"], ["rules", "fa-dice-d20", "Regeln"], ["shop", "fa-store", "Laden"], ["advanced", "fa-gears", "Erweitert"]];
    el.innerHTML = `<nav class="cc-set-tabs">${tabs.map(([k, i, l]) => `<button type="button" class="${this.tab === k ? "on" : ""}" data-action="setTab" data-tab="${k}"><i class="fa-solid ${i}"></i> ${l}</button>`).join("")}</nav>
      <div class="cc-set-body">
        <section class="${this.tab === "sources" ? "" : "hidden"}">${this.#sourcesTab()}</section>
        <section class="${this.tab === "rules" ? "" : "hidden"}">${this.#rulesTab()}</section>
        <section class="${this.tab === "shop" ? "" : "hidden"}">${this.#shopTab()}</section>
        <section class="${this.tab === "advanced" ? "" : "hidden"}">${this.#advancedTab()}</section>
      </div>
      <footer class="cc-set-foot">${langButton("small")}<button type="button" class="cc-btn small" data-action="theme"><i class="fa-solid fa-circle-half-stroke"></i> Design: ${{ auto: "automatisch", light: "hell", dark: "dunkel" }[game.settings.get(ID, "theme")] ?? "automatisch"}</button><span class="cc-hint">Diese Einstellungen gelten für alle Spieler. Spieler können im Creator nur innerhalb der hier freigegebenen Quellen filtern.</span>
        <button type="submit" class="cc-btn primary"><i class="fa-solid fa-floppy-disk"></i> Speichern</button></footer>`;
    translateDom(el);
    return el;
  }

  get title() { return tr(super.title); }

  _onRender(ctx, opts) {
    super._onRender?.(ctx, opts);
    applyTheme(this.element);
  }

  _replaceHTML(result, content) {
    const top = content.querySelector(".cc-set-body")?.scrollTop ?? 0;
    content.replaceChildren(result);
    const b = content.querySelector(".cc-set-body");
    if (b) b.scrollTop = top;
  }

  #listHead(name) {
    return `<div class="cc-checklist-head"><button type="button" class="cc-btn small" data-action="checkAll" data-name="${name}" data-on="1"><i class="fa-solid fa-check-double"></i> Alle</button>
      <button type="button" class="cc-btn small" data-action="checkAll" data-name="${name}" data-on="0"><i class="fa-regular fa-square"></i> Keine</button></div>`;
  }

  #check(name, label, checked, hint = "") {
    return `<label class="cc-check-row"><input type="checkbox" name="${name}" ${checked ? "checked" : ""}><span><strong>${esc(label)}</strong>${hint ? `<small>${esc(hint)}</small>` : ""}</span></label>`;
  }

  #sourcesTab() {
    const c = this.cfg;
    let html = `<h2 class="cc-h2"><i class="fa-solid fa-book-open"></i> Inhalte von 5e.tools</h2>
      ${this.#check("use5et", "5e.tools als Quelle verwenden", c.use5et, "Rassen, Hintergründe, Klassen, Talente, Zauber und Gegenstände werden direkt von 5e.tools geladen.")}`;
    if (c.use5et) {
      if (!this.loadState || this.loadState === "loading") html += `<p class="cc-muted"><i class="fa-solid fa-spinner fa-spin"></i> <span class="cc-set-loading">Lade Quellenliste …</span></p>`;
      else if (this.loadState.startsWith("error")) html += `<p class="cc-warn-text">Konnte 5e.tools nicht laden: ${esc(this.loadState.slice(6))} <button type="button" class="cc-btn small" data-action="reloadData">Erneut</button></p>`;
      else {
        const ids = [...this.srcCounts.keys()];
        const groups = this.ft.sources.grouped(ids);
        html += `<div class="cc-srcpanel big"><div class="cc-srcpanel-actions">
          <span>Schnellauswahl:</span>
          <button type="button" class="cc-btn small" data-action="srcPreset" data-preset="all">Alle</button>
          <button type="button" class="cc-btn small" data-action="srcPreset" data-preset="none">Keine</button>
          <button type="button" class="cc-btn small" data-action="srcPreset" data-preset="core">Offiziell (ohne Legacy)</button>
          <button type="button" class="cc-btn small" data-action="srcPreset" data-preset="vanilla">Vanilla</button>
          <button type="button" class="cc-btn small" data-action="srcPreset" data-preset="2024">Nur 2024-Regeln</button>
          <button type="button" class="cc-btn small" data-action="srcPreset" data-preset="legacy">+ Legacy (2014)</button>
          <span class="cc-badge">${[...this.sources].filter((s) => this.srcCounts.has(s)).length} gewählt</span></div>
          ${groups.map(([g, list]) => `<div class="cc-srcgroup"><div class="cc-srcgroup-label">${esc(GROUPS[g]?.label ?? g)}
              <button type="button" class="cc-link" data-action="srcPreset" data-preset="group:${g}:on">alle</button> · <button type="button" class="cc-link" data-action="srcPreset" data-preset="group:${g}:off">keine</button></div>
            <div class="cc-pills">${list.map((s) => {
              const cnt = this.srcCounts.get(s.id) ?? {};
              const title = `${s.name}${s.date ? ` (${s.date.slice(0, 4)})` : ""}\n${Object.entries(cnt).map(([k, v]) => `${v} ${k}`).join(", ")}`;
              return `<button type="button" class="cc-srcpill ${this.sources.has(s.id) ? "on" : ""} ${s.legacy ? "legacy" : ""}" data-action="src" data-source="${esc(s.id)}" title="${esc(title)}">${esc(s.abv)}${s.legacy ? " ʟ" : ""}</button>`;
            }).join("")}</div></div>`).join("")}
          <p class="cc-hint">ʟ = Legacy (Regeln von 2014). Fahre mit der Maus über eine Quelle für den vollen Namen.</p></div>`;
        // Partnered
        html += `<h2 class="cc-h2"><i class="fa-solid fa-handshake"></i> Partnered-Inhalte</h2>
          <p class="cc-hint">Offiziell lizenzierte Fremdinhalte, die 5e.tools im Bereich „Partnered“ führt. Sie werden aus dem 5e.tools-Homebrew-Archiv geladen.</p>
          ${this.#listHead("partnered")}<div class="cc-checklist">${(this.partnered ?? []).map((p) => `<label class="cc-check-row small"><input type="checkbox" name="partnered" value="${esc(p.file)}" ${c.partneredFiles.includes(p.file) ? "checked" : ""}>
            <span><strong>${esc(p.sources.map((s) => s.name).join(" / "))}</strong><small>${esc(p.file.split(";")[0])} · ${esc(p.kinds.map((k) => KIND_LABEL[k] ?? k).filter((v, i, a) => a.indexOf(v) === i).join(", "))}</small></span></label>`).join("") || '<em class="cc-muted">Keine gefunden.</em>'}</div>`;
      }
    }
    html += `<h2 class="cc-h2"><i class="fa-solid fa-box-archive"></i> Kompendien als zusätzliche Quelle</h2>
      <p class="cc-hint">Rassen, Hintergründe, Klassen, Unterklassen, Talente und Zauber aus diesen Kompendien erscheinen zusätzlich im Creator (z. B. eure gepflegten Kompendien oder das dnd5e-SRD).</p>
      ${this.#listHead("packs")}<div class="cc-checklist">${itemPacks().map((p) => `<label class="cc-check-row small"><input type="checkbox" name="packs" value="${esc(p.id)}" ${c.packs.includes(p.id) ? "checked" : ""}><span><strong>${esc(p.title)}</strong><small>${esc(p.id)}</small></span></label>`).join("")}</div>`;
    return html;
  }

  #rulesTab() {
    const c = this.cfg;
    const m = c.methods;
    return `<h2 class="cc-h2"><i class="fa-solid fa-dice-d20"></i> Attributswerte</h2>
      <div class="cc-set-grid">
        ${this.#check("m_pointbuy", "Punkte kaufen (Point Buy)", m.pointbuy)}
        ${this.#check("m_array", "Standardwerte (15, 14, 13, 12, 10, 8)", m.array)}
        ${this.#check("m_roll", "Würfeln", m.roll)}
        ${this.#check("m_manual", "Manuell eintragen", m.manual)}
      </div>
      <div class="cc-set-grid">
        <label class="cc-field"><span>Würfelformel pro Attribut</span><input type="text" name="rollFormula" value="${esc(c.rollFormula)}"></label>
        <label class="cc-field"><span>Anzahl der Würfe</span><input type="number" name="rollCount" min="1" max="12" value="${c.rollCount}"></label>
        <label class="cc-field"><span>Würfelversuche (0 = unbegrenzt)</span><input type="number" name="rollAttempts" min="0" max="20" value="${c.rollAttempts}"></label>
        <label class="cc-field"><span>Punkte beim Point Buy</span><input type="number" name="pointBuy" min="10" max="60" value="${c.pointBuy}"></label>
        <label class="cc-field"><span>Höchstwert für Attribute</span><input type="number" name="abilityCap" min="10" max="30" value="${c.abilityCap}"></label>
      </div>
      ${this.#check("rollPlayerEdit", "Spieler dürfen die Würfelformel ändern", c.rollPlayerEdit, "Sonst gilt immer die Formel oben.")}
      <h2 class="cc-h2"><i class="fa-solid fa-stairs"></i> Stufe & Trefferpunkte</h2>
      <div class="cc-set-grid">
        <label class="cc-field"><span>Höchste wählbare Startstufe</span><input type="number" name="maxLevel" min="1" max="20" value="${c.maxLevel}"></label>
        <label class="cc-field"><span>Voreingestellte Startstufe</span><input type="number" name="defaultLevel" min="1" max="20" value="${c.defaultLevel}"></label>
        <label class="cc-field"><span>TP ab Stufe 2</span><select name="hpMode"><option value="avg" ${c.hpMode === "avg" ? "selected" : ""}>Durchschnitt</option><option value="max" ${c.hpMode === "max" ? "selected" : ""}>Maximum</option></select></label>
      </div>
      <h2 class="cc-h2"><i class="fa-solid fa-arrow-up-right-dots"></i> Stufenaufstieg</h2>
      ${this.#check("allowLevelUp", "Spieler dürfen ihre Charaktere selbst aufsteigen lassen", c.allowLevelUp, "Knopf „Stufenaufstieg“ im Charakterbogen (⋮-Menü) und im Rechtsklick-Menü der Akteursliste.")}
      ${this.#check("playerRebuild", "Spieler dürfen ihre Charaktere anpassen / neu aufbauen", c.playerRebuild !== false, "„Charakter anpassen (Grundlagen)“ im ⋮-Menü des Bogens baut Klasse, Spezies, Hintergrund, Attribute usw. neu auf (auch komplett zurücksetzen). Gilt für Charaktere, die dem Spieler gehören. Der SL darf es immer.")}
      ${this.#check("replaceSheetLevelUp", "Stufenaufstieg im dnd5e-Charakterbogen durch diesen Aufstieg ersetzen", c.replaceSheetLevelUp, "Wer im normalen Bogen die Stufe einer Klasse erhöht, bekommt stattdessen dieses Aufstiegsfenster (mit der Klasse schon ausgewählt). Neue Klassen per Drag & Drop und Stufen-Senken bleiben wie gewohnt.")}
      ${this.#check("allowMulticlass", "Mehrklassen erlauben", c.allowMulticlass)}
      ${this.#check("mcPrereq", "Mehrklassen-Voraussetzungen prüfen (z. B. STÄ 13)", c.mcPrereq)}
      <p class="cc-hint">Trefferpunkte beim Aufstieg – Spieler wählen zwischen den erlaubten Varianten:</p>
      <div class="cc-set-grid">
        ${this.#check("lu_max", "Maximum", c.luHp?.max)}
        ${this.#check("lu_avg", "Durchschnitt", c.luHp?.avg)}
        ${this.#check("lu_roll", "Würfeln (im Chat)", c.luHp?.roll)}
      </div>
      <h2 class="cc-h2"><i class="fa-solid fa-star"></i> Talente</h2>
      ${this.#check("bonusFeat", "Bonustalent auf Stufe 1 schenken", c.bonusFeat, "Spieler wählen ein Herkunftstalent oder ein Talent bis Stufe 4. Es gibt keine Attributswerterhöhung, auch wenn sie im Talent steht. Ist das aus, wird der Schritt übersprungen.")}`;
  }

  #shopTab() {
    const c = this.cfg;
    return `<h2 class="cc-h2"><i class="fa-solid fa-store"></i> Ausrüstungsladen</h2>
      <div class="cc-set-grid">
        <label class="cc-field"><span>Waren aus</span><select name="shopMode">
          <option value="5et" ${c.shopMode === "5et" ? "selected" : ""}>5e.tools (wie der Plutonium-Shop)</option>
          <option value="pack" ${c.shopMode === "pack" ? "selected" : ""}>Kompendien</option>
          <option value="both" ${c.shopMode === "both" ? "selected" : ""}>Beides</option>
          <option value="" ${!c.shopMode ? "selected" : ""}>Kein Laden</option></select></label>
        <label class="cc-field"><span>Magische Gegenstände (5e.tools)</span><select name="shopMaxRarity">
          <option value="none" ${c.shopMaxRarity === "none" ? "selected" : ""}>Nur normale Gegenstände</option>
          <option value="common" ${c.shopMaxRarity === "common" ? "selected" : ""}>Bis „gewöhnlich“ (z. B. Heiltrank)</option>
          <option value="uncommon" ${c.shopMaxRarity === "uncommon" ? "selected" : ""}>Bis „ungewöhnlich“</option></select></label>
      </div>
      <p class="cc-hint">Bei 5e.tools gelten dieselben Quellen wie im Reiter „Quellen“.</p>
      <h3 class="cc-h3">Kompendien für den Laden</h3>
      ${this.#listHead("shopPacks")}<div class="cc-checklist">${itemPacks().map((p) => `<label class="cc-check-row small"><input type="checkbox" name="shopPacks" value="${esc(p.id)}" ${c.shopPacks.includes(p.id) ? "checked" : ""}><span><strong>${esc(p.title)}</strong><small>${esc(p.id)}</small></span></label>`).join("")}</div>`;
  }

  #advancedTab() {
    const c = this.cfg;
    const folders = game.folders.filter((f) => f.type === "Actor");
    return `<h2 class="cc-h2"><i class="fa-solid fa-user-plus"></i> Erstellen</h2>
      ${this.#check("allowPlayers", "Spieler dürfen den Creator benutzen", c.allowPlayers)}
      ${this.#check("assignCharacter", "Neuen Charakter dem Spieler als „seinen“ Charakter zuweisen", c.assignCharacter, "Nur wenn der Spieler noch keinen hat.")}
      ${this.#check("autoOpen", "Creator automatisch öffnen, wenn ein Spieler noch keinen Charakter hat", c.autoOpen)}
      <label class="cc-field"><span>Ordner für neue Charaktere</span><select name="folder"><option value="">– kein Ordner –</option>${folders.map((f) => `<option value="${f.id}" ${c.folder === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>
      <p class="cc-hint">Spieler ohne das Recht „Neue Akteure erstellen“ brauchen einen eingeloggten Spielleiter – der Charakter wird dann automatisch über den SL angelegt.</p>
      <h2 class="cc-h2"><i class="fa-solid fa-link"></i> Gegenstände, Zauber und Talente aus Kompendien übernehmen</h2>
      ${this.#check("preferPacks", "Wenn vorhanden, Einträge mit gleichem Namen aus Kompendien verwenden", c.preferPacks, "Dann haben Zauber, Waffen und Talente die fertigen Aktivitäten und Bilder aus euren Kompendien (z. B. von Plutonium importiert).")}
      ${this.#listHead("matchPacks")}<div class="cc-checklist">${itemPacks().map((p) => `<label class="cc-check-row small"><input type="checkbox" name="matchPacks" value="${esc(p.id)}" ${c.matchPacks.includes(p.id) ? "checked" : ""}><span><strong>${esc(p.title)}</strong><small>${esc(p.id)}</small></span></label>`).join("")}</div>
      <p class="cc-hint">Ist keines angehakt, werden alle Kompendien durchsucht.</p>
      <h2 class="cc-h2"><i class="fa-solid fa-globe"></i> Datenquelle</h2>
      <label class="cc-field"><span>5e.tools-Daten (leer = Standard)</span><input type="text" name="dataUrl" value="${esc(c.dataUrl)}" placeholder="https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/main/"></label>
      <label class="cc-field"><span>5e.tools-Bilder (leer = Standard)</span><input type="text" name="imgUrl" value="${esc(c.imgUrl)}" placeholder="https://raw.githubusercontent.com/5etools-mirror-3/5etools-img/main/"></label>
      <label class="cc-field"><span>Partnered/Homebrew-Archiv (leer = Standard)</span><input type="text" name="brewUrl" value="${esc(c.brewUrl)}" placeholder="https://raw.githubusercontent.com/TheGiddyLimit/homebrew/master/"></label>`;
  }

  /** Formularwerte in this.cfg übernehmen, damit Reiterwechsel nichts verliert. */
  #collect() {
    const form = this.element;
    if (!form?.elements) return;
    const c = this.cfg;
    const val = (n) => form.elements[n];
    const bool = (n) => (val(n) ? !!val(n).checked : c[n]);
    const num = (n, d) => (val(n) ? Number(val(n).value) || d : c[n]);
    const str = (n) => (val(n) ? String(val(n).value) : c[n]);
    const multi = (n) => (form.querySelector(`input[name="${n}"]`) ? [...form.querySelectorAll(`input[name="${n}"]:checked`)].map((i) => i.value) : c[n]);
    c.use5et = bool("use5et");
    const mb = (n, cur) => (val(n) ? val(n).checked : cur);
    c.methods = { pointbuy: mb("m_pointbuy", c.methods.pointbuy), array: mb("m_array", c.methods.array), roll: mb("m_roll", c.methods.roll), manual: mb("m_manual", c.methods.manual) };
    if (!Object.values(c.methods).some(Boolean)) c.methods.manual = true;
    c.rollFormula = str("rollFormula").trim() || "4d6kh3";
    c.rollCount = num("rollCount", 6);
    c.rollAttempts = val("rollAttempts") ? Math.max(0, Number(val("rollAttempts").value) || 0) : c.rollAttempts;
    c.pointBuy = num("pointBuy", 27);
    c.abilityCap = num("abilityCap", 20);
    c.rollPlayerEdit = bool("rollPlayerEdit");
    c.maxLevel = Math.min(20, Math.max(1, num("maxLevel", 20)));
    c.defaultLevel = Math.min(c.maxLevel, Math.max(1, num("defaultLevel", 1)));
    c.hpMode = str("hpMode");
    c.bonusFeat = bool("bonusFeat");
    c.allowLevelUp = bool("allowLevelUp");
    c.replaceSheetLevelUp = bool("replaceSheetLevelUp");
    c.playerRebuild = bool("playerRebuild");
    c.allowMulticlass = bool("allowMulticlass");
    c.mcPrereq = bool("mcPrereq");
    c.luHp = { max: mb("lu_max", c.luHp?.max ?? true), avg: mb("lu_avg", c.luHp?.avg ?? true), roll: mb("lu_roll", c.luHp?.roll ?? true) };
    if (!Object.values(c.luHp).some(Boolean)) c.luHp.avg = true;
    c.shopMode = str("shopMode");
    c.shopMaxRarity = str("shopMaxRarity");
    c.allowPlayers = bool("allowPlayers");
    c.assignCharacter = bool("assignCharacter");
    c.autoOpen = bool("autoOpen");
    c.folder = str("folder");
    c.preferPacks = bool("preferPacks");
    c.dataUrl = str("dataUrl").trim();
    c.imgUrl = str("imgUrl").trim();
    c.brewUrl = str("brewUrl").trim();
    c.packs = multi("packs");
    c.shopPacks = multi("shopPacks");
    c.matchPacks = multi("matchPacks");
    c.partneredFiles = multi("partnered");
    c.sources = [...this.sources];
  }

  static async #onTab(ev, target) { this.#collect(); this.tab = target.dataset.tab; await this.render(); }

  static async #onSrc(ev, target) {
    const id = target.dataset.source;
    if (this.sources.has(id)) this.sources.delete(id); else this.sources.add(id);
    target.classList.toggle("on", this.sources.has(id));
    const badge = this.element.querySelector(".cc-srcpanel .cc-badge");
    if (badge) badge.textContent = `${[...this.sources].filter((s) => this.srcCounts?.has(s)).length} gewählt`;
  }

  static async #onPreset(ev, target) {
    this.#collect();
    const p = target.dataset.preset;
    const ids = [...(this.srcCounts?.keys() ?? [])];
    const inf = (id) => this.ft.sources.info(id);
    if (p === "all") ids.forEach((i) => this.sources.add(i));
    else if (p === "none") this.sources.clear();
    else if (p === "core") { this.sources.clear(); ids.filter((i) => ["core", "adventure"].includes(inf(i).group) && !inf(i).legacy).forEach((i) => this.sources.add(i)); }
    else if (p === "vanilla") { this.sources.clear(); ids.filter((i) => inf(i).vanilla).forEach((i) => this.sources.add(i)); }
    else if (p === "2024") { this.sources.clear(); ids.filter((i) => inf(i).date >= "2024-09-01" && ["core", "adventure", "universesBeyond"].includes(inf(i).group)).forEach((i) => this.sources.add(i)); }
    else if (p === "legacy") ids.filter((i) => inf(i).legacy).forEach((i) => this.sources.add(i));
    else if (p.startsWith("group:")) {
      const [, g, mode] = p.split(":");
      ids.filter((i) => inf(i).group === g).forEach((i) => (mode === "on" ? this.sources.add(i) : this.sources.delete(i)));
    }
    this.cfg.sources = [...this.sources];
    await this.render();
  }

  static async #onLang() {
    this.#collect();
    await cycleLang();
    await this.render();
    try { this.window.title.textContent = this.title; } catch (e) { /* egal */ }
  }

  static async #onTheme() {
    this.#collect();
    const order = ["auto", "light", "dark"];
    const cur = game.settings.get(ID, "theme") ?? "auto";
    await game.settings.set(ID, "theme", order[(order.indexOf(cur) + 1) % order.length]);
    await this.render();
  }

  static #onCheckAll(ev, target) {
    const on = target.dataset.on === "1";
    this.element.querySelectorAll(`input[name="${target.dataset.name}"]`).forEach((i) => { i.checked = on; });
  }

  static async #onReload() { clearCache(); this.loadState = null; await this.render(); }

  static async #onSubmit() {
    this.#collect();
    await setConfig(this.cfg);
    clearCache();
    notify.info("Charaktercreator: Einstellungen gespeichert.");
  }
}
