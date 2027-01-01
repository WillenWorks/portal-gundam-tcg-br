import type { CardDef } from "../../engine/types";

// Gerado por scripts/gundam-gen-carddefs.mjs --set=GD07 (texto oficial + stats do apitcg); autoria de efeito à mão por cima.
export const COMMANDS: Record<string, CardDef> = {
  "GD07-108": {
    "code": "GD07-108",
    "nameEn": "Senior Noncom",
    "cardType": "COMMAND",
    "color": "blue",
    "level": 4,
    "cost": 1,
    "traits": [
      "Earth Federation",
      "The 08th MS Team",
      "Southeast Asian Battlefront"
    ],
    "pilotMode": {
      "pilotName": "Karen Joshua",
      "ap": 2,
      "hp": 0
    },
    "ap": 2,
    "hp": 0,
    "triggerKeywords": [
      "Main"
    ]
  },
  "GD07-111": {
    "code": "GD07-111",
    "nameEn": "Difference in Ability",
    "cardType": "COMMAND",
    "color": "green",
    "level": 3,
    "cost": 1,
    "triggerKeywords": [
      "Burst",
      "Action"
    ],
    "hasBurst": true
  },
  "GD07-117": {
    "code": "GD07-117",
    "nameEn": "Mandala-Enjin Gokurakuojo",
    "cardType": "COMMAND",
    "color": "red",
    "level": 4,
    "cost": 1,
    "traits": [
      "Gundam Fighter",
      "Special Move"
    ],
    "pilotMode": {
      "pilotName": "Kyral Mekirel",
      "ap": 2,
      "hp": 0
    },
    "ap": 2,
    "hp": 0,
    "triggerKeywords": [
      "Main",
      "Action"
    ]
  },
  "GD07-119": {
    "code": "GD07-119",
    "nameEn": "Betrayal",
    "cardType": "COMMAND",
    "color": "purple",
    "level": 6,
    "cost": 3,
    "triggerKeywords": [
      "Main"
    ]
  },
  "GD07-121": {
    "code": "GD07-121",
    "nameEn": "Marie's Memories",
    "cardType": "COMMAND",
    "color": "purple",
    "level": 4,
    "cost": 1,
    "traits": [
      "CB",
      "Super Soldier"
    ],
    "pilotMode": {
      "pilotName": "Soma Peries",
      "ap": 1,
      "hp": 1
    },
    "ap": 1,
    "hp": 1,
    "triggerKeywords": [
      "Action"
    ]
  },
  "GD07-122": {
    "code": "GD07-122",
    "nameEn": "Erupting Burning Finger",
    "cardType": "COMMAND",
    "color": "white",
    "level": 5,
    "cost": 2,
    "traits": [
      "Shuffle Alliance",
      "Special Move"
    ],
    "triggerKeywords": [
      "Burst",
      "Main",
      "Action"
    ],
    "hasBurst": true
  },
  "GD07-125": {
    "code": "GD07-125",
    "nameEn": "Anti Federation Group",
    "cardType": "COMMAND",
    "color": "white",
    "level": 1,
    "cost": 1,
    "triggerKeywords": [
      "Main",
      "Action"
    ]
  },
};
