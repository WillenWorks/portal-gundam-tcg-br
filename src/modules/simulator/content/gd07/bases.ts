import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const BASES: Record<string, CardDef> = {
  "GD07-127": {
    "code": "GD07-127",
    "nameEn": "Lhasa Base",
    "cardType": "BASE",
    "color": "green",
    "level": 2,
    "cost": 1,
    "ap": 0,
    "hp": 5,
    "traits": [
      "Zeon",
      "Southeast Asian Battlefront",
      "Stronghold"
    ],
    "triggerKeywords": [
      "Burst",
      "Deploy"
    ],
    "hasBurst": true
  },
  "GD07-128": {
    "code": "GD07-128",
    "nameEn": "Ptolemaios 2",
    "cardType": "BASE",
    "color": "red",
    "level": 4,
    "cost": 1,
    "ap": 0,
    "hp": 5,
    "traits": [
      "CB",
      "Warship"
    ],
    "triggerKeywords": [
      "Burst",
      "Deploy"
    ],
    "hasBurst": true
  },
  "GD07-130": {
    "code": "GD07-130",
    "nameEn": "13th Gundam Fight Tournament Finals Arena",
    "cardType": "BASE",
    "color": "white",
    "level": 6,
    "cost": 1,
    "ap": 0,
    "hp": 6,
    "traits": [
      "Stronghold"
    ],
    "triggerKeywords": [
      "Burst",
      "Deploy",
      "Activate·Main"
    ],
    "hasBurst": true
  },
};
