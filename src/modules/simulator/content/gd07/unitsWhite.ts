import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const UNITS_WHITE: Record<string, CardDef> = {
  "GD07-073": {
    "code": "GD07-073",
    "nameEn": "Unicorn Gundam 02 Banshee Norn (Awakened)",
    "cardType": "UNIT",
    "color": "white",
    "level": 9,
    "cost": 9,
    "ap": 6,
    "hp": 6,
    "traits": [
      "Earth Federation"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Riddhe Marcenas"
      ]
    },
    "triggerKeywords": [
      "Deploy"
    ]
  },
  "GD07-074": {
    "code": "GD07-074",
    "nameEn": "Burning Gundam",
    "cardType": "UNIT",
    "color": "white",
    "level": 7,
    "cost": 6,
    "ap": 5,
    "hp": 6,
    "traits": [
      "MF",
      "Shuffle Alliance"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Domon Kasshu"
      ]
    },
    "triggerKeywords": [
      "Attack"
    ],
    "staticAbilities": [
      {
        "condition": "always",
        "scope": "self",
        "keyword": "Suppression",
        "boardCondition": {
          "kind": "activatedCommandWithTraitThisTurn",
          "trait": "Shuffle Alliance"
        },
        "sourceText": "When you activate a (Shuffle Alliance) Command's 【Main】/【Action】, this Unit gains <Suppression> during this turn."
      }
    ]
  },
  "GD07-079": {
    "code": "GD07-079",
    "nameEn": "Jesta Cannon",
    "cardType": "UNIT",
    "color": "white",
    "level": 4,
    "cost": 2,
    "ap": 3,
    "hp": 4,
    "traits": [
      "Earth Federation",
      "Londo Bell"
    ],
    "staticAbilities": [
      {
        "condition": "always",
        "scope": "self",
        "keyword": "Blocker",
        "boardCondition": {
          "kind": "trashCardTypeCountAtLeast",
          "cardType": "COMMAND",
          "n": 4
        },
        "sourceText": "While there are 4 or more Command cards in your trash, this Unit gains <Blocker>."
      }
    ]
  },
  "GD07-086": {
    "code": "GD07-086",
    "nameEn": "Shining Gundam",
    "cardType": "UNIT",
    "color": "white",
    "level": 4,
    "cost": 3,
    "ap": 4,
    "hp": 3,
    "traits": [
      "MF",
      "Shuffle Alliance"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Domon Kasshu"
      ]
    },
    "triggerKeywords": [
      "Destroyed"
    ]
  },
  "GD07-089": {
    "code": "GD07-089",
    "nameEn": "Graham's Union Flag",
    "cardType": "UNIT",
    "color": "white",
    "level": 3,
    "cost": 2,
    "ap": 3,
    "hp": 2,
    "traits": [
      "Superpower Bloc"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "Superpower Bloc"
      ]
    },
    "effectKeywords": [
      "Blocker"
    ]
  },
};
