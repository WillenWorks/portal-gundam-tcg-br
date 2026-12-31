import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const UNITS_GREEN: Record<string, CardDef> = {
  "GD07-019": {
    "code": "GD07-019",
    "nameEn": "Gouf Custom",
    "cardType": "UNIT",
    "color": "green",
    "level": 4,
    "cost": 3,
    "ap": 4,
    "hp": 3,
    "traits": [
      "Zeon",
      "Southeast Asian Battlefront"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Norris Packard"
      ]
    },
    "triggerKeywords": [
      "When Paired",
      "Deploy"
    ]
  },
  "GD07-020": {
    "code": "GD07-020",
    "nameEn": "Gundam AGE-3 Normal",
    "cardType": "UNIT",
    "color": "green",
    "level": 6,
    "cost": 5,
    "ap": 5,
    "hp": 4,
    "traits": [
      "Earth Federation",
      "AGE System"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "Asuno Family"
      ]
    },
    "triggerKeywords": [
      "When Paired",
      "Activate·Main"
    ]
  },
  "GD07-021": {
    "code": "GD07-021",
    "nameEn": "Apsaras II",
    "cardType": "UNIT",
    "color": "green",
    "level": 4,
    "cost": 2,
    "ap": 4,
    "hp": 3,
    "traits": [
      "Zeon",
      "Southeast Asian Battlefront"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Aina Sakhalin"
      ]
    },
    "triggerKeywords": [
      "Destroyed"
    ]
  },
  "GD07-022": {
    "code": "GD07-022",
    "nameEn": "Gundam AGE-3 Fortress",
    "cardType": "UNIT",
    "color": "green",
    "level": 7,
    "cost": 5,
    "ap": 5,
    "hp": 5,
    "traits": [
      "Earth Federation",
      "AGE System"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Kio Asuno"
      ]
    },
    "triggerKeywords": [
      "Deploy"
    ],
    "staticAbilities": [
      {
        "condition": "duringPair",
        "scope": "self",
        "keyword": "Repair",
        "keywordValue": 2,
        "boardCondition": {
          "kind": "pairedPilotHasTrait",
          "trait": "Asuno Family"
        },
        "sourceText": "【During Pair･(Asuno Family) Pilot】This Unit gains <Repair 2>."
      }
    ]
  },
  "GD07-023": {
    "code": "GD07-023",
    "nameEn": "Gundam AGE-1 Glansa",
    "cardType": "UNIT",
    "color": "green",
    "level": 4,
    "cost": 3,
    "ap": 3,
    "hp": 3,
    "traits": [
      "Earth Federation",
      "AGE System"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Flit Asuno"
      ]
    }
  },
  "GD07-024": {
    "code": "GD07-024",
    "nameEn": "Gundam AGE-FX",
    "cardType": "UNIT",
    "color": "green",
    "level": 8,
    "cost": 7,
    "ap": 5,
    "hp": 6,
    "traits": [
      "Earth Federation",
      "AGE System"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Kio Asuno"
      ]
    },
    "effectKeywords": [
      "Breach"
    ],
    "keywordTags": [
      "Breach 3"
    ],
    "triggerKeywords": [
      "When Linked"
    ]
  },
  "GD07-026": {
    "code": "GD07-026",
    "nameEn": "Hamma-Hamma",
    "cardType": "UNIT",
    "color": "green",
    "level": 4,
    "cost": 4,
    "ap": 4,
    "hp": 4,
    "traits": [
      "Neo Zeon"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Mashymre Cello"
      ]
    },
    "triggerKeywords": [
      "Deploy"
    ]
  },
  "GD07-028": {
    "code": "GD07-028",
    "nameEn": "Gundam AGE-1 Full Glansa",
    "cardType": "UNIT",
    "color": "green",
    "level": 5,
    "cost": 4,
    "ap": 3,
    "hp": 5,
    "traits": [
      "Earth Federation",
      "AGE System"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Flit Asuno"
      ]
    },
    "forcedAttackTarget": {
      "condition": "always",
      "scope": "self"
    },
    "structuredSourceText": {
      "forcedAttackTarget": "Enemy Units choose this rested Unit as their attack target if possible when attacking."
    }
  },
  "GD07-031": {
    "code": "GD07-031",
    "nameEn": "Apsaras I",
    "cardType": "UNIT",
    "color": "green",
    "level": 4,
    "cost": 2,
    "ap": 3,
    "hp": 3,
    "traits": [
      "Zeon",
      "Southeast Asian Battlefront"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Aina Sakhalin"
      ]
    },
    "triggerKeywords": [
      "Deploy"
    ]
  },
  "GD07-032": {
    "code": "GD07-032",
    "nameEn": "Dom",
    "cardType": "UNIT",
    "color": "green",
    "level": 3,
    "cost": 2,
    "ap": 3,
    "hp": 3,
    "traits": [
      "Zeon",
      "Southeast Asian Battlefront"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "Zeon"
      ]
    }
  },
  "GD07-033": {
    "code": "GD07-033",
    "nameEn": "Gouf Flight Type",
    "cardType": "UNIT",
    "color": "green",
    "level": 3,
    "cost": 2,
    "ap": 3,
    "hp": 2,
    "traits": [
      "Zeon",
      "Southeast Asian Battlefront"
    ],
    "innateDamageProtection": {
      "maxAttackerLevel": 4,
      "attackerHasKeyword": "Blocker",
      "duringYourTurnOnly": true
    },
    "structuredSourceText": {
      "innateDamageProtection": "During your turn, this Unit can't receive battle damage from enemy Units with <Blocker> that are Lv.4 or lower."
    }
  },
  "GD07-036": {
    "code": "GD07-036",
    "nameEn": "Gundam AGE-3 Orbital",
    "cardType": "UNIT",
    "color": "green",
    "level": 7,
    "cost": 5,
    "ap": 6,
    "hp": 4,
    "traits": [
      "Earth Federation",
      "AGE System"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Kio Asuno"
      ]
    },
    "triggerKeywords": [
      "Attack"
    ]
  },
};
