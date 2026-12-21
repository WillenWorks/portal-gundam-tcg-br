import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const UNITS_PURPLE: Record<string, CardDef> = {
  "GD07-038": {
    "code": "GD07-038",
    "nameEn": "Noble Gundam (Berserker Mode)",
    "cardType": "UNIT",
    "color": "purple",
    "level": 6,
    "cost": 4,
    "ap": 4,
    "hp": 4,
    "traits": [
      "MF"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Allenby Beardsley"
      ]
    },
    "triggerKeywords": [
      "Deploy",
      "Activate·Main"
    ]
  },
  "GD07-042": {
    "code": "GD07-042",
    "nameEn": "Gundam Virsago Chest Break",
    "cardType": "UNIT",
    "color": "purple",
    "level": 7,
    "cost": 5,
    "ap": 5,
    "hp": 5,
    "traits": [
      "New UNE"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Shagia Frost"
      ]
    },
    "effectKeywords": [
      "Breach"
    ],
    "keywordTags": [
      "Breach 3"
    ],
    "triggerKeywords": [
      "When Paired"
    ]
  },
  "GD07-046": {
    "code": "GD07-046",
    "nameEn": "Gundam Exia",
    "cardType": "UNIT",
    "color": "purple",
    "level": 3,
    "cost": 2,
    "ap": 2,
    "hp": 4,
    "traits": [
      "CB",
      "GN Drive"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Setsuna F. Seiei"
      ]
    },
    "effectKeywords": [
      "Support"
    ],
    "keywordTags": [
      "Support 2"
    ],
    "triggerKeywords": [
      "Activate·Main"
    ]
  },
  "GD07-048": {
    "code": "GD07-048",
    "nameEn": "0 Gundam (Type A.C.D.)",
    "cardType": "UNIT",
    "color": "purple",
    "level": 4,
    "cost": 2,
    "ap": 3,
    "hp": 4,
    "traits": [
      "CB"
    ],
    "link": {
      "kind": "trait",
      "values": [
        "CB"
      ]
    }
  },
  "GD07-051": {
    "code": "GD07-051",
    "nameEn": "Noble Gundam",
    "cardType": "UNIT",
    "color": "purple",
    "level": 4,
    "cost": 2,
    "ap": 3,
    "hp": 4,
    "traits": [
      "MF"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Allenby Beardsley"
      ]
    }
  },
  "GD07-052": {
    "code": "GD07-052",
    "nameEn": "Mandala Gundam",
    "cardType": "UNIT",
    "color": "purple",
    "level": 4,
    "cost": 3,
    "ap": 3,
    "hp": 3,
    "traits": [
      "MF"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Kyral Mekirel"
      ]
    },
    "effectKeywords": [
      "First Strike"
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
  "GD07-087": {
    "code": "GD07-087",
    "nameEn": "Hurricane Gundam",
    "cardType": "UNIT",
    "color": "purple",
    "level": 2,
    "cost": 1,
    "ap": 2,
    "hp": 3,
    "traits": [
      "MF"
    ],
    "triggerKeywords": [
      "Attack"
    ],
    "staticAbilities": [
      {
        "condition": "always",
        "scope": "self",
        "keyword": "Blocker",
        "boardCondition": {
          "kind": "trashTraitCountAtLeast",
          "trait": "MF",
          "cardType": "UNIT",
          "n": 1
        },
        "sourceText": "While there is an (MF) Unit card in your trash, this Unit gains <Blocker>."
      }
    ]
  },
  "GD07-091": {
    "code": "GD07-091",
    "nameEn": "G-Exes Jackedge",
    "cardType": "UNIT",
    "color": "purple",
    "level": 3,
    "cost": 2,
    "ap": 2,
    "hp": 4,
    "traits": [
      "Space Pirates"
    ],
    "effectKeywords": [
      "Blocker"
    ]
  },
};
