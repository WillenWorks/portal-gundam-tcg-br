import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const UNITS_RED: Record<string, CardDef> = {
  "GD07-038": {
    "code": "GD07-038",
    "nameEn": "Noble Gundam (Berserker Mode)",
    "cardType": "UNIT",
    "color": "red",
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
  "GD07-039": {
    "code": "GD07-039",
    "nameEn": "00 Gundam",
    "cardType": "UNIT",
    "color": "red",
    "level": 6,
    "cost": 4,
    "ap": 5,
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
    "triggerKeywords": [
      "Attack",
      "When Linked"
    ]
  },
  "GD07-042": {
    "code": "GD07-042",
    "nameEn": "Gundam Virsago Chest Break",
    "cardType": "UNIT",
    "color": "red",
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
  "GD07-043": {
    "code": "GD07-043",
    "nameEn": "Seravee Gundam",
    "cardType": "UNIT",
    "color": "red",
    "level": 4,
    "cost": 3,
    "ap": 3,
    "hp": 3,
    "traits": [
      "CB",
      "GN Drive"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Tieria Erde"
      ]
    },
    "triggerKeywords": [
      "Deploy",
      "Destroyed"
    ]
  },
  "GD07-046": {
    "code": "GD07-046",
    "nameEn": "Gundam Exia",
    "cardType": "UNIT",
    "color": "red",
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
  "GD07-047": {
    "code": "GD07-047",
    "nameEn": "00 Gundam",
    "cardType": "UNIT",
    "color": "red",
    "level": 5,
    "cost": 3,
    "ap": 4,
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
    "triggerKeywords": [
      "Deploy"
    ]
  },
  "GD07-048": {
    "code": "GD07-048",
    "nameEn": "0 Gundam (Type A.C.D.)",
    "cardType": "UNIT",
    "color": "red",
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
    "color": "red",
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
    "color": "red",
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
  "GD07-054": {
    "code": "GD07-054",
    "nameEn": "Seraphim Gundam",
    "cardType": "UNIT",
    "color": "red",
    "level": 3,
    "cost": 2,
    "ap": 3,
    "hp": 2,
    "traits": [
      "CB",
      "GN Drive"
    ],
    "link": {
      "kind": "pilotName",
      "values": [
        "Tieria Erde"
      ]
    },
    "triggerKeywords": [
      "Attack"
    ]
  },
};
