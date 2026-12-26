export const ID = "ascandir-dnd5e-character-creator";
export const TITLE = "Ascandir - Character Creator";

/** Voreinstellung der SL-Konfiguration. */
export const DEFAULTS = {
  use5et: true,
  dataUrl: "",
  imgUrl: "",
  brewUrl: "",
  sources: ["XPHB", "XDMG", "XGE", "TCE", "MPMM", "FTD", "SCAG", "BMT", "SatO", "EFA", "FRHoF"],
  partneredFiles: [],
  packs: [],
  methods: { roll: true, pointbuy: true, array: true, manual: true },
  rollFormula: "4d6kh3",
  rollCount: 6,
  rollPlayerEdit: true,
  rollAttempts: 0,
  pointBuy: 27,
  abilityCap: 20,
  maxLevel: 20,
  defaultLevel: 1,
  bonusFeat: false,
  hpMode: "avg",
  luHp: { max: true, avg: true, roll: true },
  allowLevelUp: true,
  replaceSheetLevelUp: false,
  playerRebuild: true,
  allowMulticlass: true,
  mcPrereq: true,
  shopMode: "5et",
  shopPacks: [],
  shopMaxRarity: "none",
  preferPacks: true,
  matchPacks: [],
  allowPlayers: true,
  assignCharacter: true,
  autoOpen: false,
  folder: ""
};

export function getConfig() {
  let c = {};
  try { c = game.settings.get(ID, "config") ?? {}; } catch (e) { c = {}; }
  return foundry.utils.mergeObject(foundry.utils.deepClone(DEFAULTS), c, { inplace: false, insertKeys: true, insertValues: true, overwrite: true });
}

export async function setConfig(patch) {
  const c = foundry.utils.mergeObject(getConfig(), patch, { inplace: false });
  // Arrays vollständig übernehmen (mergeObject würde sonst mischen)
  for (const [k, v] of Object.entries(patch)) if (Array.isArray(v)) c[k] = v;
  return game.settings.set(ID, "config", c);
}
