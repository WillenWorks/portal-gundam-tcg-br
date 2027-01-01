import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const UNITS_PURPLE: Record<string, CardDef> = {
  "GD07-055": {
    "code": "GD07-055",
    "nameEn": "Cherudim Gundam",
    "cardType": "UNIT",
    "color": "purple",
    "level": 5,
    "cost": 4,
    "ap": 4,
    "hp": 4,
    "traits": [
      "CB",
      "GN Drive"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Lockon Stratos"
      ]
    },
    "triggerKeywords": [
      "Destroyed",
      "When Linked"
    ]
  },
  "GD07-058": {
    "code": "GD07-058",
    "nameEn": "Gerbera Tetra",
    "cardType": "UNIT",
    "color": "purple",
    "level": 5,
    "cost": 4,
    "ap": 4,
    "hp": 3,
    "traits": [
      "Zeon",
      "Space Pirates"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Cima Garahau"
      ]
    },
    "triggerKeywords": [
      "When Paired"
    ],
    "staticAbilities": [
      {
        "condition": "always",
        "scope": "self",
        "keyword": "First Strike",
        "boardCondition": {
          "kind": "opponentHasExResource"
        },
        "sourceText": "While your opponent has an EX Resource, this Unit gains <First Strike>."
      }
    ]
  },
  "GD07-060": {
    "code": "GD07-060",
    "nameEn": "Ghirarga",
    "cardType": "UNIT",
    "color": "purple",
    "level": 7,
    "cost": 5,
    "ap": 5,
    "hp": 5,
    "traits": [
      "Vagan"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "X-Rounder"
      ]
    },
    "effectKeywords": [
      "High-Maneuver"
    ],
    "triggerKeywords": [
      "When Paired"
    ]
  },
  "GD07-061": {
    "code": "GD07-061",
    "nameEn": "Fawn Farsia",
    "cardType": "UNIT",
    "color": "purple",
    "level": 3,
    "cost": 2,
    "ap": 3,
    "hp": 3,
    "traits": [
      "Vagan"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Fram Nara"
      ]
    },
    "triggerKeywords": [
      "Attack"
    ]
  },
  "GD07-062": {
    "code": "GD07-062",
    "nameEn": "Anavel Gato's Gelgoog",
    "cardType": "UNIT",
    "color": "purple",
    "level": 3,
    "cost": 2,
    "ap": 4,
    "hp": 2,
    "traits": [
      "Zeon"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Anavel Gato"
      ]
    },
    "triggerKeywords": [
      "Attack"
    ]
  },
  "GD07-063": {
    "code": "GD07-063",
    "nameEn": "Gelgoog Marine Commander Type",
    "cardType": "UNIT",
    "color": "purple",
    "level": 4,
    "cost": 3,
    "ap": 4,
    "hp": 3,
    "traits": [
      "Zeon",
      "Delaz Fleet",
      "Space Pirates"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Cima Garahau"
      ]
    },
    "triggerKeywords": [
      "Destroyed"
    ]
  },
  "GD07-064": {
    "code": "GD07-064",
    "nameEn": "Cherudim Gundam",
    "cardType": "UNIT",
    "color": "purple",
    "level": 4,
    "cost": 2,
    "ap": 3,
    "hp": 3,
    "traits": [
      "CB",
      "GN Drive"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Lockon Stratos"
      ]
    },
    "triggerKeywords": [
      "Deploy"
    ]
  },
  "GD07-066": {
    "code": "GD07-066",
    "nameEn": "Ghirarga Custom",
    "cardType": "UNIT",
    "color": "purple",
    "level": 4,
    "cost": 3,
    "ap": 4,
    "hp": 3,
    "traits": [
      "Vagan"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "Vagan"
      ]
    },
    "effectKeywords": [
      "Blocker"
    ]
  },
  "GD07-072": {
    "code": "GD07-072",
    "nameEn": "Jilsbain",
    "cardType": "UNIT",
    "color": "purple",
    "level": 3,
    "cost": 2,
    "ap": 3,
    "hp": 2,
    "traits": [
      "Vagan"
    ],
    "triggerKeywords": [
      "Deploy"
    ]
  },
};
