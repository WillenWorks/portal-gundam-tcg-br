import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const PILOTS: Record<string, CardDef> = {
  "GD07-093": {
    "code": "GD07-093",
    "nameEn": "Louise Halevy",
    "cardType": "PILOT",
    "color": "blue",
    "level": 4,
    "cost": 1,
    "ap": 1,
    "hp": 2,
    "traits": [
      "A-Laws"
    ],
    "triggerKeywords": [
      "Burst"
    ],
    "hasBurst": true
  },
  "GD07-094": {
    "code": "GD07-094",
    "nameEn": "Shiro Amada",
    "cardType": "PILOT",
    "color": "blue",
    "level": 4,
    "cost": 1,
    "ap": 2,
    "hp": 1,
    "traits": [
      "Earth Federation",
      "The 08th MS Team",
      "Southeast Asian Battlefront"
    ],
    "triggerKeywords": [
      "Burst",
      "When Paired"
    ],
    "hasBurst": true
  },
  "GD07-096": {
    "code": "GD07-096",
    "nameEn": "Kio Asuno",
    "cardType": "PILOT",
    "color": "green",
    "level": 4,
    "cost": 1,
    "ap": 0,
    "hp": 3,
    "traits": [
      "Earth Federation",
      "Asuno Family",
      "X-Rounder"
    ],
    "triggerKeywords": [
      "Burst",
      "When Linked"
    ],
    "hasBurst": true
  },
  "GD07-097": {
    "code": "GD07-097",
    "nameEn": "Norris Packard",
    "cardType": "PILOT",
    "color": "green",
    "level": 4,
    "cost": 1,
    "ap": 2,
    "hp": 1,
    "traits": [
      "Zeon",
      "Southeast Asian Battlefront"
    ],
    "triggerKeywords": [
      "Burst"
    ],
    "hasBurst": true,
    "innateDamageProtection": {
      "maxAttackerLevel": 3,
      "requiresOwnTrait": "Southeast Asian Battlefront",
      "duringYourTurnOnly": true
    },
    "structuredSourceText": {
      "innateDamageProtection": "During your turn, while this Unit is (Southeast Asian Battlefront), it can't receive battle damage from enemy Units that are Lv.3 or lower."
    }
  },
  "GD07-099": {
    "code": "GD07-099",
    "nameEn": "Allenby Beardsley",
    "cardType": "PILOT",
    "color": "purple",
    "level": 4,
    "cost": 1,
    "ap": 2,
    "hp": 1,
    "traits": [
      "Gundam Fighter"
    ],
    "triggerKeywords": [
      "Burst"
    ],
    "hasBurst": true,
    "staticAbilities": [
      {
        "condition": "always",
        "scope": "pairedUnit",
        "keyword": "Breach",
        "keywordValue": 1,
        "targetCondition": {
          "kind": "traitIs",
          "trait": "MF"
        },
        "sourceText": "While this Unit is (MF), it gains <Breach 1>."
      }
    ]
  },
  "GD07-101": {
    "code": "GD07-101",
    "nameEn": "Fram Nara",
    "cardType": "PILOT",
    "color": "purple",
    "level": 4,
    "cost": 1,
    "ap": 2,
    "hp": 1,
    "traits": [
      "Vagan",
      "X-Rounder"
    ],
    "triggerKeywords": [
      "Burst",
      "When Linked"
    ],
    "hasBurst": true
  },
  "GD07-103": {
    "code": "GD07-103",
    "nameEn": "Cima Garahau",
    "cardType": "PILOT",
    "color": "purple",
    "level": 4,
    "cost": 1,
    "ap": 1,
    "hp": 2,
    "traits": [
      "Zeon",
      "Delaz Fleet",
      "Space Pirates"
    ],
    "triggerKeywords": [
      "Burst",
      "When Paired"
    ],
    "hasBurst": true
  },
};
