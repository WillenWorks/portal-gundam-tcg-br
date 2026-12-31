import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const UNITS_BLUE: Record<string, CardDef> = {
  "GD07-001": {
    "code": "GD07-001",
    "nameEn": "Gundam Ez8",
    "cardType": "UNIT",
    "color": "blue",
    "level": 5,
    "cost": 4,
    "ap": 4,
    "hp": 4,
    "traits": [
      "Earth Federation",
      "The 08th MS Team",
      "Southeast Asian Battlefront"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Shiro Amada",
        "Aina Sakhalin"
      ]
    },
    "effectKeywords": [
      "Repair"
    ],
    "keywordTags": [
      "Repair 2"
    ],
    "triggerKeywords": [
      "Deploy"
    ]
  },
  "GD07-004": {
    "code": "GD07-004",
    "nameEn": "Gundam Ground Type",
    "cardType": "UNIT",
    "color": "blue",
    "level": 3,
    "cost": 2,
    "ap": 3,
    "hp": 2,
    "traits": [
      "Earth Federation",
      "The 08th MS Team",
      "Southeast Asian Battlefront"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "The 08th MS Team"
      ]
    },
    "triggerKeywords": [
      "Attack"
    ]
  },
  "GD07-005": {
    "code": "GD07-005",
    "nameEn": "Kshatriya Repaired",
    "cardType": "UNIT",
    "color": "blue",
    "level": 5,
    "cost": 4,
    "ap": 4,
    "hp": 4,
    "traits": [
      "Neo Zeon"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Marida Cruz"
      ]
    },
    "triggerKeywords": [
      "Deploy"
    ]
  },
  "GD07-006": {
    "code": "GD07-006",
    "nameEn": "Ξ Gundam",
    "cardType": "UNIT",
    "color": "blue",
    "level": 6,
    "cost": 4,
    "ap": 4,
    "hp": 5,
    "traits": [
      "Mafty"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Hathaway Noa"
      ]
    },
    "effectKeywords": [
      "Repair"
    ],
    "keywordTags": [
      "Repair 2"
    ],
    "staticAbilities": [
      {
        "condition": "always",
        "scope": "self",
        "stat": "ap",
        "amount": 2,
        "boardCondition": {
          "kind": "friendlyLinkUnitTraitCountAtLeast",
          "trait": "Mafty",
          "n": 1
        },
        "sourceText": "While you have a (Mafty) Link Unit in play, this Unit gets AP+2."
      }
    ]
  },
  "GD07-007": {
    "code": "GD07-007",
    "nameEn": "Ahead Quantum Brainwave Type (Smultron)",
    "cardType": "UNIT",
    "color": "blue",
    "level": 5,
    "cost": 3,
    "ap": 4,
    "hp": 4,
    "traits": [
      "A-Laws"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Soma Peries"
      ],
      "orTraits": [
        "A-Laws"
      ]
    },
    "onSelfHeal": {
      "duringPairOnly": true,
      "oncePerTurn": true,
      "drawAmount": 1,
      "sourceText": "【During Pair】【Once per Turn】During your turn, when this Unit recovers HP, draw 1."
    }
  },
  "GD07-009": {
    "code": "GD07-009",
    "nameEn": "Gundam Ground Type (GM Head)",
    "cardType": "UNIT",
    "color": "blue",
    "level": 4,
    "cost": 3,
    "ap": 4,
    "hp": 3,
    "traits": [
      "Earth Federation",
      "The 08th MS Team",
      "Southeast Asian Battlefront"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "The 08th MS Team"
      ]
    },
    "effectKeywords": [
      "Blocker"
    ]
  },
  "GD07-010": {
    "code": "GD07-010",
    "nameEn": "Gundam GP03S Stamen",
    "cardType": "UNIT",
    "color": "blue",
    "level": 5,
    "cost": 3,
    "ap": 4,
    "hp": 4,
    "traits": [
      "Earth Federation",
      "Albion Squad"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "Albion Squad"
      ]
    },
    "effectKeywords": [
      "Blocker"
    ]
  },
  "GD07-011": {
    "code": "GD07-011",
    "nameEn": "Ahead",
    "cardType": "UNIT",
    "color": "blue",
    "level": 4,
    "cost": 3,
    "ap": 3,
    "hp": 4,
    "traits": [
      "A-Laws"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "A-Laws"
      ]
    },
    "triggerKeywords": [
      "Attack"
    ]
  },
  "GD07-015": {
    "code": "GD07-015",
    "nameEn": "GM Ground Type",
    "cardType": "UNIT",
    "color": "blue",
    "level": 3,
    "cost": 2,
    "ap": 2,
    "hp": 3,
    "traits": [
      "Earth Federation",
      "Southeast Asian Battlefront"
    ],
    "effectKeywords": [
      "Repair"
    ],
    "keywordTags": [
      "Repair 2"
    ]
  },
  "GD07-018": {
    "code": "GD07-018",
    "nameEn": "GN-X III (A-Laws Type)",
    "cardType": "UNIT",
    "color": "blue",
    "level": 3,
    "cost": 2,
    "ap": 3,
    "hp": 3,
    "traits": [
      "A-Laws"
    ],
    "triggerKeywords": [
      "Attack"
    ]
  },
};
