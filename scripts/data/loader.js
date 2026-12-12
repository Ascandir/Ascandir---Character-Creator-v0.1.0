/**
 * Hält die geladenen 5e.tools-Daten für die Sitzung im Speicher.
 */
import { ID } from "../config.js";
import { FiveTools } from "./fivetools.js";

let cache = null;

export async function fallbackMeta() {
  try { return await (await fetch(`modules/${ID}/data/parser-meta.json`)).json(); } catch (e) { return null; }
}

/** Liefert eine geladene FiveTools-Instanz (lädt nur, wenn sich Quelle oder Partnered-Auswahl geändert haben). */
export async function getFiveTools(cfg, progress = () => {}) {
  const key = JSON.stringify([cfg.dataUrl, cfg.imgUrl, cfg.brewUrl, [...(cfg.partneredFiles ?? [])].sort()]);
  if (cache?.key === key) { await cache.promise; return cache.ft; }
  const ft = new FiveTools({ data: cfg.dataUrl, img: cfg.imgUrl, brew: cfg.brewUrl });
  const promise = (async () => {
    progress("Quellen werden gelesen …", 0.01);
    await ft.loadMeta(await fallbackMeta());
    if (cfg.partneredFiles?.length) await ft.partneredIndex().catch(() => null);
    await ft.loadAll({ partneredFiles: cfg.partneredFiles ?? [], progress });
  })();
  cache = { key, ft, promise };
  try { await promise; } catch (e) { cache = null; throw e; }
  return ft;
}

/** Nur Metadaten (für das SL-Fenster): Quellen + Partnered-Liste, ohne alle Inhalte. */
export async function getFiveToolsFull(cfg, progress) {
  return getFiveTools(cfg, progress);
}

export function clearCache() { cache = null; }
