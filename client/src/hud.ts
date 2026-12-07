// Interfaz en HTML sobre el lienzo: recursos arriba, información de la
// selección a la izquierda, unidades seleccionadas y acciones abajo.

import {
  BUILDING_DEFS,
  BUILD_MENU,
  CATEGORY_LABELS,
  ERAS,
  FACTIONS,
  NODE_DEFS,
  RELATION_LABELS,
  RESOURCE_LABELS,
  RESOURCE_TYPES,
  TECH_DEFS,
  UNIT_DEFS,
  eraLabel,
  CHARGE_BONUS,
  CREW_BONUS,
  CREW_SIZE,
  MARKET_LOT,
  TRADE_RESOURCES,
  sellPrice,
  type TradeResource,
  type Cost,
  type FactionId,
  type ResourceType,
  type TechId,
  type UnitType, ABILITIES, ABILITY_IDS, GENERAL_AURA, RANK_DAMAGE, RANK_NAMES, FATIGUE_TIERS, WALL_COVER, type AbilityId, regimentSize, shieldBearer, SHIELD_WALL_ARMOR,
  MEDIEVAL_ERA, MEDIEVAL_STAGES, POP_CAP_MAX, isAdvanceTech, stageLabel, stageReached } from '../../shared/data.ts';
import type { BuildingView, UnitView } from '../../shared/protocol.ts';
import { buildingCost, canAfford, carryCapacity, chargeOf, isUpgraded, techsOf, unitCost, trainCost, trainTime } from '../../shared/stats.ts';
import { goodAgainst, weakAgainst } from '../../shared/counters.ts';
import { unitPortrait } from './art.ts';
import {
  buildCategoryTabsHtml,
  buildCivilizationInfoCardHtml,
  buildDefenseInfoCardHtml,
  buildTownCenterHeaderHtml,
  categorizeBuildBuilding,
  categorizeBuildingAction,
  type CommandCategory,
} from './commandCenter.ts';
import { ACTION_KEYS, ARMY_GROUPS, type ArmyGroup, type Input } from './input.ts';
import type { NetStatus } from './net.ts';
import { buildRegimentCardData, renderRegimentCardHtml } from './regimentCards.ts';
import type { ClientState } from './state.ts';
import { heightAt } from './view.ts';

// Íconos originales (SVG sencillos).
const ICONS: Record<ResourceType | 'pop' | UnitType | 'tech' | 'era', string> = {
  food: '<svg viewBox="0 0 16 16"><circle cx="5" cy="9" r="3.2" fill="#d8434f"/><circle cx="10.5" cy="9.5" r="3.2" fill="#c23644"/><circle cx="8" cy="5.5" r="3" fill="#e0525d"/><path d="M8 2.5 L9.5 0.8" stroke="#3f7c35" stroke-width="1.4"/></svg>',
  wood: '<svg viewBox="0 0 16 16"><rect x="1" y="5" width="13" height="6" rx="3" fill="#8a5a2b"/><ellipse cx="13" cy="8" rx="2.2" ry="3" fill="#d9b27c"/><ellipse cx="13" cy="8" rx="1" ry="1.4" fill="#a8783e"/></svg>',
  stone: '<svg viewBox="0 0 16 16"><path d="M1 13 L3 6 L8 3 L13 5 L15 12 Z" fill="#b3b3ad"/><path d="M8 3 L13 5 L15 12 L9 13 Z" fill="#85857f"/></svg>',
  metal: '<svg viewBox="0 0 16 16"><path d="M2 12 L4.5 5 L13.5 5 L15 12 Z" fill="#8fa9c4"/><path d="M4.5 5 L13.5 5 L12.5 7 L5.5 7 Z" fill="#cfdceb"/></svg>',
  pop: '<svg viewBox="0 0 16 16"><circle cx="8" cy="4.5" r="3" fill="#e2b68c"/><path d="M3 15 Q3 8.5 8 8.5 Q13 8.5 13 15 Z" fill="#6c8fd6"/></svg>',
  worker: '<svg viewBox="0 0 16 16"><ellipse cx="8" cy="3.5" rx="4.5" ry="1.4" fill="#d8c070"/><circle cx="8" cy="5.5" r="2.6" fill="#e2b68c"/><rect x="4.5" y="8" width="7" height="7" rx="1" fill="currentColor"/></svg>',
  warrior: '<svg viewBox="0 0 16 16"><path d="M5 5 L8 1 L11 5 Z" fill="#8a9099"/><circle cx="8" cy="6" r="2.4" fill="#e2b68c"/><rect x="5" y="8.5" width="6" height="6.5" rx="1" fill="currentColor"/><ellipse cx="4" cy="11" rx="2.6" ry="3.2" fill="#d9d2c0"/><path d="M12 13 L15 4" stroke="#cfd3d8" stroke-width="1.4"/></svg>',
  scout: '<svg viewBox="0 0 16 16"><ellipse cx="7" cy="11" rx="5.5" ry="2.8" fill="#8a5a3b"/><path d="M11 10 L14.5 6.5 L15.5 8 L12.5 11 Z" fill="#7a4d31"/><rect x="5" y="4.5" width="4" height="5" fill="currentColor"/><circle cx="7" cy="3.2" r="1.8" fill="#e2b68c"/><path d="M3 9 L13 1" stroke="#c8b27a" stroke-width="1"/></svg>',
  spearman: '<svg viewBox="0 0 16 16"><path d="M5 6 L8 2 L11 6 Z" fill="#8a9099"/><circle cx="8" cy="6.5" r="2.2" fill="#e2b68c"/><rect x="5" y="9" width="6" height="6" rx="1" fill="currentColor"/><path d="M12.5 15 L14 1" stroke="#8b6a3e" stroke-width="1.3"/><path d="M14 0.5 L13 3 L15 3 Z" fill="#cfd3d8"/></svg>',
  swordsman: '<svg viewBox="0 0 16 16"><path d="M5 5.5 Q8 1 11 5.5 Z" fill="#aab0b8"/><circle cx="8" cy="6.3" r="2.3" fill="#e2b68c"/><rect x="5" y="8.7" width="6" height="6.3" rx="1" fill="currentColor"/><path d="M2 9 L6 9 L6 13 L4 15 L2 13 Z" fill="#b5503c"/><path d="M12 14 L14.5 3" stroke="#dfe3e8" stroke-width="1.6"/><path d="M11 11 L14 12" stroke="#8b6a3e" stroke-width="1.2"/></svg>',
  archer: '<svg viewBox="0 0 16 16"><circle cx="7" cy="5" r="3" fill="#4e5a30"/><circle cx="7.5" cy="5.2" r="1.8" fill="#e2b68c"/><rect x="4" y="8.5" width="6" height="6.5" rx="1" fill="currentColor"/><path d="M11 2 Q16 8 11 14" stroke="#7a5230" stroke-width="1.4" fill="none"/><path d="M11 2 L11 14" stroke="#e8e0c8" stroke-width="0.6"/></svg>',
  knight: '<svg viewBox="0 0 16 16"><ellipse cx="7" cy="11" rx="5.5" ry="2.8" fill="#5a4a3e"/><rect x="2.5" y="9" width="9" height="4" fill="currentColor"/><path d="M11 10 L14.5 6.5 L15.5 8 L12.5 11 Z" fill="#4f4136"/><rect x="5" y="4.5" width="4" height="5" fill="#8a9099"/><path d="M5.3 3.5 L7 0.5 L8.7 3.5 Z" fill="#aab0b8"/><circle cx="7" cy="3.6" r="1.7" fill="#8a9099"/><path d="M3 9 L15 0.5" stroke="#c8b27a" stroke-width="1"/></svg>',
  rifleman: '<svg viewBox="0 0 16 16"><path d="M4 6 Q4 2.5 8 2.5 Q12 2.5 12 6 Z" fill="#4b5536"/><circle cx="8" cy="6.5" r="2.2" fill="#e2b68c"/><rect x="5" y="9" width="6" height="6" rx="1" fill="#5d6b3f"/><rect x="6" y="9.5" width="4" height="3" fill="currentColor"/><path d="M3 12 L15 8" stroke="#3b2f25" stroke-width="1.5"/></svg>',
  machine_gun: '<svg viewBox="0 0 16 16"><path d="M1 6 Q1 3 4 3 Q7 3 7 6 Z" fill="#4b5536"/><circle cx="4" cy="6.5" r="1.8" fill="#e2b68c"/><rect x="1.5" y="8.5" width="5" height="5" fill="currentColor"/><path d="M5 10 L15.5 8.5" stroke="#2b2b2b" stroke-width="2"/><path d="M10 10 L8 15 M10 10 L12.5 15" stroke="#2b2b2b" stroke-width="1"/></svg>',
  antitank: '<svg viewBox="0 0 16 16"><path d="M4 7 Q4 3.5 8 3.5 Q12 3.5 12 7 Z" fill="#4b5536"/><circle cx="8" cy="7.5" r="2" fill="#e2b68c"/><rect x="5" y="10" width="6" height="5.5" rx="1" fill="currentColor"/><path d="M1 8 L15 5" stroke="#4a5238" stroke-width="2.6"/></svg>',
  light_vehicle: '<svg viewBox="0 0 16 16"><path d="M2 13 L4 9 L9 8 L12 5 L14 6 L12 9 L13 13 L11.5 13 L10.5 10 L6 11 L4.5 13 Z" fill="#2b2b2b"/><path d="M7 8 L8 4 L10 4 L10 8 Z" fill="currentColor"/><path d="M7.5 3.5 L10.5 3.5 L9 2 Z" fill="#1a1a1a"/><path d="M10 5 L14 1" stroke="#ccc" stroke-width="1"/></svg>',
  mech_infantry: '<svg viewBox="0 0 16 16"><path d="M1 12 L15 12 L15 8 L11 6 L1 6 Z" fill="#5b6446"/><rect x="1" y="8.5" width="12" height="1.6" fill="currentColor"/><circle cx="4" cy="5" r="1.6" fill="#4b5536"/><circle cx="7.5" cy="5" r="1.6" fill="#4b5536"/><rect x="1" y="11.5" width="8" height="3" rx="1.5" fill="#2f3329"/><circle cx="13" cy="13" r="2" fill="#1f1f1f"/></svg>',
  artillery: '<svg viewBox="0 0 16 16"><path d="M5 10 L1 14" stroke="#4b4f3f" stroke-width="1.6"/><path d="M5 9 L15 3" stroke="#3d4436" stroke-width="2.4"/><path d="M6 5 L9 4 L9 10 L6 11 Z" fill="currentColor"/><circle cx="6" cy="12" r="3" fill="#1f1f1f"/><circle cx="6" cy="12" r="1.2" fill="#6d6d6d"/></svg>',
  heavy_artillery: '<svg viewBox="0 0 16 16"><rect x="1" y="10" width="12" height="3" fill="#4b4f3f"/><path d="M3 10 L15.5 2" stroke="#3d4436" stroke-width="3.2"/><path d="M4 5 L8 4 L8 10 L4 11 Z" fill="currentColor"/><circle cx="3.5" cy="13.5" r="2" fill="#1f1f1f"/><circle cx="10" cy="13.5" r="2" fill="#1f1f1f"/></svg>',
  tank: '<svg viewBox="0 0 16 16"><rect x="1" y="10" width="14" height="4.5" rx="2.2" fill="#2f3329"/><path d="M1.5 10 L14.5 10 L13 6.5 L3 6.5 Z" fill="#5b6446"/><rect x="2.5" y="7.8" width="11" height="1.4" fill="currentColor"/><path d="M5 6.5 L11 6.5 L10.5 3.5 L5.5 3.5 Z" fill="#66704e"/><path d="M10 5 L16 4.3" stroke="#4b543a" stroke-width="1.6"/></svg>',
  airplane: '<svg viewBox="0 0 16 16"><ellipse cx="8" cy="8" rx="7.5" ry="2" fill="#7b8468"/><path d="M6 8.5 L9 8.5 L8 14 L4.5 14 Z" fill="#6b7359"/><path d="M6.5 7.5 L9 7.5 L8 3 L5.5 3 Z" fill="#5e6650"/><path d="M0.5 8 L2.5 8 L1 4 Z" fill="currentColor"/><circle cx="6.5" cy="11.5" r="1.1" fill="currentColor"/><rect x="15" y="5.5" width="1" height="5" fill="#ddd"/></svg>',
  legionary: '<svg viewBox="0 0 16 16"><path d="M5 5.5 Q5 2.5 8 2.5 Q11 2.5 11 5.5 Z" fill="#b8a47a"/><ellipse cx="8" cy="2" rx="3" ry="1.2" fill="#c0392b"/><circle cx="8" cy="6.5" r="2.1" fill="#e2b68c"/><rect x="6" y="9" width="6" height="6" fill="#9b2d20"/><rect x="1.5" y="7" width="5" height="8.5" rx="0.8" fill="currentColor"/><path d="M4 7 L4 15.5" stroke="#e8c872" stroke-width="0.8"/><path d="M12 11 L15.5 10" stroke="#d6d9de" stroke-width="1.4"/></svg>',
  scorpion: '<svg viewBox="0 0 16 16"><path d="M8 9 L3 15 M8 9 L13 15 M8 9 L8 15" stroke="#6b4a2b" stroke-width="1.4"/><path d="M1 10 L15 5" stroke="#8b6a3e" stroke-width="2.2"/><path d="M9 1.5 Q14 6 10 12" stroke="#5a3d26" stroke-width="1.4" fill="none"/><path d="M6 5 L9 4 L9 9 L6 10 Z" fill="currentColor"/></svg>',
  horse_archer: '<svg viewBox="0 0 16 16"><ellipse cx="7" cy="11" rx="5.5" ry="2.8" fill="#8a5a3b"/><path d="M11 10 L14.5 6.5 L15.5 8 L12.5 11 Z" fill="#7a4d31"/><rect x="5" y="4.5" width="4" height="5" fill="currentColor"/><circle cx="7" cy="3.2" r="1.8" fill="#e2b68c"/><path d="M11 1 Q15 5 11 9" stroke="#7a5230" stroke-width="1.2" fill="none"/><path d="M11 1 L11 9" stroke="#e8e0c8" stroke-width="0.5"/></svg>',
  keshig: '<svg viewBox="0 0 16 16"><ellipse cx="7" cy="11" rx="5.5" ry="2.8" fill="#b58a55"/><rect x="2.5" y="9" width="9" height="4" fill="currentColor"/><path d="M11 10 L14.5 6.5 L15.5 8 L12.5 11 Z" fill="#9c7648"/><rect x="5" y="4.5" width="4" height="5" fill="#8a9099"/><path d="M5 3.8 Q7 0 9 3.8 Z" fill="#6b4a2b"/><circle cx="7" cy="4" r="1.6" fill="#e2b68c"/><path d="M3 9 L15 0.5" stroke="#c8b27a" stroke-width="1"/></svg>',
  fanatic: '<svg viewBox="0 0 16 16"><path d="M5 5 Q5 2.5 8 2.5 Q11 2.5 11 5 Z" fill="#c98a3c"/><circle cx="8" cy="5.8" r="2.2" fill="#e2b68c"/><rect x="5" y="8.5" width="6" height="6.5" rx="1" fill="#d9a47a"/><rect x="5" y="12" width="6" height="3" fill="currentColor"/><path d="M11 12 L15.5 1" stroke="#d6d9de" stroke-width="1.5"/></svg>',
  chosen_swordsman: '<svg viewBox="0 0 16 16"><path d="M5 5.5 Q5 2.5 8 2.5 Q11 2.5 11 5.5 Z" fill="#4b5536"/><circle cx="8" cy="6.3" r="2.1" fill="#e2b68c"/><rect x="5" y="9" width="6" height="6" rx="1" fill="#3f6b3a"/><ellipse cx="3.5" cy="11" rx="3" ry="4.5" fill="currentColor" stroke="#d9c27a" stroke-width="0.7"/><path d="M11 11 L15.5 6" stroke="#d6d9de" stroke-width="1.5"/></svg>',
  chosen_spearman: '<svg viewBox="0 0 16 16"><path d="M5 6 Q5 3 8 3 Q11 3 11 6 Z" fill="#4b5536"/><circle cx="8" cy="6.8" r="2.1" fill="#e2b68c"/><rect x="5" y="9.5" width="6" height="5.5" rx="1" fill="#5a4a36"/><ellipse cx="4" cy="11.5" rx="2.8" ry="3.4" fill="currentColor"/><path d="M12.5 15.5 L15 0.5" stroke="#8b6a3e" stroke-width="1.3"/><path d="M15 0 L14 2.8 L16 2.8 Z" fill="#cfd3d8"/></svg>',
  axe_thrower: '<svg viewBox="0 0 16 16"><path d="M5 5 Q5 2.5 8 2.5 Q11 2.5 11 5 Z" fill="#c98a3c"/><circle cx="8" cy="5.8" r="2.2" fill="#e2b68c"/><rect x="5" y="8.5" width="6" height="6.5" rx="1" fill="#6b5a3a"/><rect x="6" y="9" width="4" height="3" fill="currentColor"/><path d="M11 10 L14 4" stroke="#6b4a2b" stroke-width="1.3"/><ellipse cx="14" cy="4" rx="2" ry="1.5" fill="#cfd3d8"/></svg>',
  gothic_knight: '<svg viewBox="0 0 16 16"><ellipse cx="7" cy="11" rx="5.5" ry="2.8" fill="#3e3530"/><rect x="2" y="8.5" width="10" height="4.5" fill="currentColor"/><path d="M11 10 L14.5 6.5 L15.5 8 L12.5 11 Z" fill="#332b27"/><rect x="5" y="4.5" width="4" height="5" fill="#8a9099"/><path d="M5.3 3.5 L7 0.5 L8.7 3.5 Z" fill="#aab0b8"/><circle cx="7" cy="3.6" r="1.7" fill="#8a9099"/><path d="M3 9 L15 0.5" stroke="#c8b27a" stroke-width="1"/></svg>',
  armored_archer: '<svg viewBox="0 0 16 16"><path d="M4 5.5 Q4 2.5 7 2.5 Q10 2.5 10 5.5 Z" fill="#4b5536"/><circle cx="7" cy="6" r="2" fill="#e2b68c"/><rect x="4" y="8.5" width="6" height="6.5" rx="1" fill="#7a7f86"/><rect x="5" y="9" width="4" height="3" fill="currentColor"/><path d="M11 2 Q16 8 11 14" stroke="#7a5230" stroke-width="1.4" fill="none"/><path d="M11 2 L11 14" stroke="#e8e0c8" stroke-width="0.6"/></svg>',
  gothic_lancer: '<svg viewBox="0 0 16 16"><ellipse cx="7" cy="11" rx="5.5" ry="2.8" fill="#d7c9b0"/><rect x="2.5" y="9" width="9" height="4" fill="currentColor"/><path d="M11 10 L14.5 6.5 L15.5 8 L12.5 11 Z" fill="#c2b49b"/><rect x="5" y="4.5" width="4" height="5" fill="#8a9099"/><circle cx="7" cy="3.6" r="1.7" fill="#8a9099"/><path d="M2 10 L16 0" stroke="#c8b27a" stroke-width="1.1"/><path d="M13 2 L15 1 L14 3.5 Z" fill="currentColor"/></svg>',
  heavy_spearman: '<svg viewBox="0 0 16 16"><path d="M5 6 L8 2 L11 6 Z" fill="#8a9099"/><circle cx="8" cy="6.8" r="2.1" fill="#e2b68c"/><rect x="5" y="9.5" width="6" height="5.5" rx="1" fill="#7a7f86"/><path d="M1 8 L6 7.5 L6 14 L3.5 15.5 L1 14 Z" fill="currentColor"/><path d="M12.5 15.5 L15 0.5" stroke="#8b6a3e" stroke-width="1.3"/><path d="M15 0 L14 2.8 L16 2.8 Z" fill="#cfd3d8"/></svg>',
  berserker: '<svg viewBox="0 0 16 16"><circle cx="8" cy="5" r="3.4" fill="#6b4a2b"/><circle cx="8.5" cy="5.4" r="2" fill="#e2b68c"/><rect x="5" y="8.5" width="6" height="6.5" rx="1" fill="#d9a47a"/><rect x="5" y="12" width="6" height="3" fill="currentColor"/><path d="M11 11 L14.5 5" stroke="#6b4a2b" stroke-width="1.3"/><ellipse cx="14.5" cy="5" rx="1.8" ry="1.4" fill="#cfd3d8"/><path d="M5 11 L1.5 5" stroke="#6b4a2b" stroke-width="1.3"/><ellipse cx="1.5" cy="5" rx="1.8" ry="1.4" fill="#cfd3d8"/></svg>',
  huscarl: '<svg viewBox="0 0 16 16"><path d="M5 6 L8 2 L11 6 Z" fill="#8a9099"/><circle cx="8" cy="6.5" r="2.1" fill="#e2b68c"/><rect x="5" y="9" width="6" height="6" rx="1" fill="#6f757d"/><circle cx="3.5" cy="11" r="3.3" fill="currentColor" stroke="#d9d2c0" stroke-width="0.7"/><path d="M11 14 L14 2" stroke="#6b4a2b" stroke-width="1.3"/><path d="M13 1 Q16.5 2.5 14.5 5.5 Z" fill="#cfd3d8"/></svg>',
  triarius: '<svg viewBox="0 0 16 16"><path d="M5 5.5 Q5 2.5 8 2.5 Q11 2.5 11 5.5 Z" fill="#b8a47a"/><ellipse cx="8" cy="1.8" rx="3.2" ry="1.3" fill="#c0392b"/><circle cx="8" cy="6.5" r="2.1" fill="#e2b68c"/><rect x="6" y="9" width="6" height="6" fill="#9b2d20"/><rect x="1.5" y="7" width="5" height="8.5" rx="0.8" fill="currentColor"/><path d="M13 15.5 L15.3 0.5" stroke="#8b6a3e" stroke-width="1.3"/><path d="M15.3 0 L14.3 2.8 L16 2.8 Z" fill="#cfd3d8"/></svg>',
  trebuchet: '<svg viewBox="0 0 16 16"><path d="M1 14 L15 14" stroke="#6b4a2b" stroke-width="1.6"/><path d="M4 14 L8 5 L12 14" stroke="#7d5431" stroke-width="1.4" fill="none"/><path d="M11 9 L3 1" stroke="#8b6a3e" stroke-width="1.4"/><rect x="10" y="8" width="4" height="4" fill="#5a5a5a"/><path d="M3 1 L3 4" stroke="#3b2818" stroke-width="0.8"/><circle cx="3" cy="4.5" r="1" fill="#8a8a8a"/><path d="M14 14 L14 7" stroke="#3a3a3a" stroke-width="0.8"/><path d="M14 7 L16 8 L14 9 Z" fill="currentColor"/></svg>',
  war_chariot: '<svg viewBox="0 0 16 16"><ellipse cx="11" cy="9" rx="4" ry="2.4" fill="#8a5a3b"/><path d="M13.5 8 L16 5 L16 7.5 L14.5 9.5 Z" fill="#7a4d31"/><rect x="1.5" y="6" width="6" height="4" fill="#7d5431"/><rect x="1.5" y="7.2" width="6" height="1.3" fill="currentColor"/><circle cx="4.5" cy="12" r="2.8" fill="#3b2818"/><path d="M1.8 12 L0 12.5" stroke="#cfd3d8" stroke-width="1"/><circle cx="3" cy="3.5" r="1.4" fill="#e2b68c"/><circle cx="6" cy="3" r="1.4" fill="#e2b68c"/><path d="M11 12 L11 15 M13 12 L13 15" stroke="#5b3a24" stroke-width="1"/></svg>',
  chosen_axeman: '<svg viewBox="0 0 16 16"><path d="M5 5 Q5 2.5 8 2.5 Q11 2.5 11 5 Z" fill="#c98a3c"/><circle cx="8" cy="5.8" r="2.2" fill="#e2b68c"/><rect x="5" y="8.5" width="6" height="6.5" rx="1" fill="#6b5a3a"/><circle cx="3.5" cy="11" r="3.2" fill="currentColor"/><path d="M11 14 L14 3" stroke="#6b4a2b" stroke-width="1.3"/><path d="M13 2 Q16.5 3.5 14.5 6.5 Z" fill="#cfd3d8"/></svg>',
  javelin_rider: '<svg viewBox="0 0 16 16"><ellipse cx="7" cy="11" rx="5.5" ry="2.8" fill="#3e3530"/><path d="M11 10 L14.5 6.5 L15.5 8 L12.5 11 Z" fill="#332b27"/><rect x="5" y="4.5" width="4" height="5" fill="currentColor"/><circle cx="7" cy="3.6" r="1.7" fill="#e2b68c"/><path d="M5.3 3.4 L7 0.8 L8.7 3.4 Z" fill="#8a9099"/><path d="M8 5 L15 0.5" stroke="#8b6a3e" stroke-width="1"/><circle cx="3.5" cy="7" r="1.8" fill="currentColor" stroke="#d9d2c0" stroke-width="0.5"/></svg>',
  gothic_warband: '<svg viewBox="0 0 16 16"><path d="M5 6 L8 2 L11 6 Z" fill="#8a9099"/><circle cx="8" cy="6.5" r="2.1" fill="#e2b68c"/><rect x="5" y="9" width="6" height="6" rx="1" fill="#8a6a20"/><ellipse cx="3.5" cy="11" rx="2.6" ry="4" fill="currentColor"/><path d="M11 11 L15 7" stroke="#d6d9de" stroke-width="1.4"/></svg>',
  ulfhednar: '<svg viewBox="0 0 16 16"><path d="M4.5 4 L5.5 0.5 L7 3.5 Z M11.5 4 L10.5 0.5 L9 3.5 Z" fill="#7e7b74"/><circle cx="8" cy="5" r="3.3" fill="#8f8b84"/><circle cx="8.5" cy="5.5" r="2" fill="#e2b68c"/><rect x="5" y="8.5" width="6" height="6.5" rx="1" fill="#d9a47a"/><rect x="5" y="12" width="6" height="3" fill="currentColor"/><path d="M11 11 L14.5 5" stroke="#6b4a2b" stroke-width="1.3"/><ellipse cx="14.5" cy="5" rx="1.8" ry="1.4" fill="#cfd3d8"/></svg>',
  general: '<svg viewBox="0 0 16 16"><path d="M3 2 L3 15" stroke="#6b5234" stroke-width="1.4"/><path d="M3 2 L13 3.5 L11 6 L13 8.5 L3 8 Z" fill="currentColor" stroke="#f0c14b" stroke-width="0.8"/><path d="M8 11 L9 13 L11.2 13.2 L9.6 14.6 L10.1 16 L8 15 L5.9 16 L6.4 14.6 L4.8 13.2 L7 13 Z" fill="#f0c14b"/></svg>',
  siege_tower: '<svg viewBox="0 0 16 16"><path d="M4 15 L5 3 L11 3 L12 15 Z" fill="#7d5431"/><path d="M5 3 L8 1 L11 3 Z" fill="#5a3d26"/><path d="M5.5 6 H10.5 M5.3 9 H10.7 M5.1 12 H10.9" stroke="#3b2818"/><path d="M11 5 L15 6" stroke="#9a9a9a" stroke-width="1.4"/><circle cx="5" cy="15" r="1.2" fill="#222"/><circle cx="11" cy="15" r="1.2" fill="#222"/></svg>',
  ram: '<svg viewBox="0 0 16 16"><path d="M2 9 L8 4 L14 9 Z" fill="#7d5431"/><rect x="2" y="9" width="12" height="3" fill="#5a3d26"/><rect x="0" y="7.5" width="5" height="2" fill="#9a9a9a"/><circle cx="4" cy="13" r="2" fill="#3b2818"/><circle cx="12" cy="13" r="2" fill="#3b2818"/><path d="M8 4 L8 2 L11 2.8 L8 3.6" fill="currentColor"/></svg>',
  monk: '<svg viewBox="0 0 16 16"><path d="M4 15 L5.5 7 L10.5 7 L12 15 Z" fill="#6e5a44"/><circle cx="8" cy="5" r="3.2" fill="#5c4a37"/><ellipse cx="8.3" cy="5.4" rx="1.9" ry="2.1" fill="#e2b68c"/><path d="M5.5 10.5 H10.5" stroke="currentColor" stroke-width="1.4"/><path d="M13.5 15 V2.5 M12 4.5 H15" stroke="#7a5532" stroke-width="1.2"/></svg>',
  mangonel: '<svg viewBox="0 0 16 16"><path d="M1 13 L15 13" stroke="#6b4a2b" stroke-width="1.8"/><circle cx="3.5" cy="14" r="1.6" fill="#3b2818"/><circle cx="12.5" cy="14" r="1.6" fill="#3b2818"/><path d="M9 13 V6 M12 13 V6 M8 6 H13" stroke="#7d5431" stroke-width="1.3"/><path d="M5 12 L2 5" stroke="#8b6a3e" stroke-width="1.6"/><circle cx="2" cy="4.2" r="1.6" fill="#8a8a8a"/><path d="M14.5 13 V8 L16 9 L14.5 10" fill="currentColor" stroke="#3a3a3a" stroke-width="0.6"/></svg>',
  counterweight_trebuchet: '<svg viewBox="0 0 16 16"><path d="M1 14 L15 14" stroke="#6b4a2b" stroke-width="1.6"/><path d="M4 14 L8 5 L12 14" stroke="#7d5431" stroke-width="1.4" fill="none"/><path d="M12 8 L2 1" stroke="#8b6a3e" stroke-width="1.4"/><rect x="10" y="7.5" width="5" height="5" fill="#4a4a4a"/><path d="M2 1 L2 4" stroke="#3b2818" stroke-width="0.8"/><circle cx="2" cy="4.6" r="1.1" fill="#8a8a8a"/><path d="M1 14 L1 9 L3.5 10 L1 11" fill="currentColor"/></svg>',
  tech: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.2" fill="#c9ccd1" stroke="#6d7077" stroke-width="1.6" stroke-dasharray="2.2 1.3"/><circle cx="8" cy="8" r="2" fill="#6d7077"/></svg>',
  era: '<svg viewBox="0 0 16 16"><path d="M8 1 L10 6 L15.5 6.3 L11.2 9.6 L12.7 15 L8 12 L3.3 15 L4.8 9.6 L0.5 6.3 L6 6 Z" fill="#f0c14b" stroke="#a87b1f" stroke-width="0.8"/></svg>',
};

/** Ícono de una tecnología: estrella (era), la unidad que evoluciona, o un engranaje. */
function techIcon(t: TechId): string {
  const def = TECH_DEFS[t];
  if (isAdvanceTech(t)) return ICONS.era;
  if (def.heal) return ICONS.monk;
  const unit = def.unitMods ? (Object.keys(def.unitMods)[0] as UnitType) : undefined;
  return unit ? ICONS[unit] : ICONS.tech;
}

/** Ícono de un elemento de la cola: la unidad, o un engranaje / estrella para las tecnologías. */
function queueIcon(q: { unit?: UnitType; tech?: TechId }, faction?: FactionId, color?: string): string {
  if (q.tech) return techIcon(q.tech);
  return iconOf(q.unit!, faction, color);
}

const STATE_TEXT: Record<UnitView['state'], string> = {
  idle: 'Idle',
  moving: 'Walking',
  toResource: 'Going to gather',
  gathering: 'Gathering',
  returning: 'Carrying resources to a drop-off',
  toBuild: 'Going to build',
  building: 'Building',
  attacking: 'Attacking',
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Ícono de una unidad: su retrato (del arte de sprites) con el color del jugador, o el
 * dibujo SVG si no tiene o aún se está preparando. Lo usa también la guía del ejército.
 */
export function iconOf(type: UnitType, faction?: FactionId, color?: string): string {
  const url = faction && color ? unitPortrait(faction, type, color) : null;
  return url ? `<img class="portrait" src="${url}" alt="">` : ICONS[type];
}

function el(id: string): HTMLElement {
  return document.getElementById(id)!;
}

const htmlCache = new WeakMap<HTMLElement, string>();
/** Asigna innerHTML solo si cambió (sin guardar copias grandes en data-html del DOM). */
function setHtml(node: HTMLElement, html: string): void {
  if (htmlCache.get(node) !== html) {
    htmlCache.set(node, html);
    node.innerHTML = html;
  }
}

/** Costo con íconos; en rojo lo que falta. */
function costHtml(cost: Cost, have?: Record<ResourceType, number>): string {
  return RESOURCE_TYPES.filter((r) => cost[r])
    .map((r) => `<span class="cost ${have && have[r] < cost[r]! ? 'short' : ''}"><span class="icon mini">${ICONS[r]}</span>${cost[r]}</span>`)
    .join(' ');
}

const NOTICE_MS = 4000;
/** Aumento de la cuadrilla en porcentaje (5,5 veces = +450 %). */
const CREW_PCT = Math.round((CREW_BONUS - 1) * 100);

/** Datos del profesor cuando mira una partida. */
export interface SpectatorInfo {
  code: string;
  paused: boolean;
}

export type TeacherAction = 'pause' | 'resume' | 'end' | 'back';

export class Hud {
  private notices: { text: string; until: number }[] = [];
  /** Solo cuando mira el profesor. */
  spectator: SpectatorInfo | null = null;
  onTeacherAction: (a: TeacherAction) => void = () => {};
  /** Abre el menú para marchar sobre una ciudad (lo conecta GameView). */
  onMarch: () => void = () => {};
  /** Tiempo suavizado (ms) de actualización del HUD. */
  lastUpdateMs = 0;
  private lastClockKey = '';
  private lastTopKey = '';
  private lastIdleArmyKey = '';
  private lastPlayersKey = '';
  private lastArmyKey = '';
  private lastNoticesKey = '';
  private selVersion = 0;
  private lastInfoKey = '';
  private ccTab: CommandCategory = 'all';
  private buildTab: CommandCategory = 'all';
  private lastBuildingId: number | null = null;

  reset(): void {
    this.notices.length = 0;
    this.lastClockKey = '';
    this.lastTopKey = '';
    this.lastIdleArmyKey = '';
    this.lastPlayersKey = '';
    this.lastArmyKey = '';
    this.lastNoticesKey = '';
    this.lastInfoKey = '';
    this.ccTab = 'all';
    this.buildTab = 'all';
    this.lastBuildingId = null;
    this.selVersion++;
  }

  bumpSelection(): void {
    this.selVersion++;
  }

  constructor(
    private state: ClientState,
    private input: Input,
  ) {
    el('selection-grid').addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const card = target.closest<HTMLElement>('[data-id]');
      if (card) {
        const id = Number(card.dataset.id);
        if (e.shiftKey) return this.input.toggleUnitSelection(id);
        return this.input.selectOnly({ kind: 'unit', id });
      }
      const queued = target.closest<HTMLElement>('[data-action="cancel"]');
      if (queued) this.input.cancelTrain(Number(queued.dataset.arg));
    });
    el('selection-grid').addEventListener('dblclick', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (card) this.input.centerOnUnit(Number(card.dataset.id));
    });
    el('actions').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!btn || btn.hasAttribute('disabled')) return;
      const arg = btn.dataset.arg ?? '';
      switch (btn.dataset.action) {
        case 'teacher':
          return this.onTeacherAction(arg as TeacherAction);
        case 'stop':
          return this.input.stopSelected();
        case 'delete':
          return this.input.deleteSelected();
        case 'build':
          return this.input.startPlacing(arg as (typeof BUILD_MENU)[number]);
        case 'act':
          return this.input.act(Number(arg));
        case 'cancel':
          return this.input.cancelTrain(Number(arg));
        case 'formation':
          this.input.formation = arg as Input['formation'];
          return;
        case 'march':
          return this.onMarch();
        case 'ability':
          return this.input.ability(arg as AbilityId);
        case 'guard':
          return this.input.toggleGuard();
        case 'pace':
          this.input.togglePace();
          return this.update();
        case 'amove':
          this.input.toggleAttackMove();
          return this.update();
        case 'shieldwall':
          return this.input.toggleShieldWall();
        case 'cc-tab':
          this.ccTab = arg as CommandCategory;
          return this.update();
        case 'build-tab':
          this.buildTab = arg as CommandCategory;
          return this.update();
      }
    });
    el('army-bar').addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const army = t.closest<HTMLElement>('[data-army]');
      if (army) return this.input.selectArmy(army.dataset.army as ArmyGroup | 'all', e.shiftKey);
      const group = t.closest<HTMLElement>('[data-group]');
      if (group) this.input.recallGroup(Number(group.dataset.group), performance.now(), e.shiftKey);
    });
    el('info').addEventListener('click', (e) => {
      const keep = (e.target as HTMLElement).closest<HTMLElement>('[data-keep]');
      if (keep) this.input.keepOnly(keep.dataset.keep as UnitType);
    });
    el('btn-idle').addEventListener('click', () => this.input.nextIdleWorker());
    el('btn-idle-army').addEventListener('click', (e) => this.input.nextIdleMilitary(e.shiftKey));
    el('btn-home').addEventListener('click', () => this.input.goHome());
    // La era se avanza en el Centro Urbano: pulsar la facción/era lleva allí.
    el('faction').addEventListener('click', () => this.input.goHome());
  }

  setStatus(s: NetStatus): void {
    const overlay = el('overlay');
    const text: Record<NetStatus, string> = {
      connecting: 'Connecting to the server…',
      online: '',
      offline: 'Connection lost. Retrying…',
    };
    overlay.textContent = text[s];
    overlay.classList.toggle('hidden', s === 'online');
  }

  update(): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    this.renderClock();
    this.renderTop();
    this.renderInfo();
    this.renderBottom();
    this.renderArmyBar();
    this.renderNotices();
    if (typeof performance !== 'undefined') {
      const dt = performance.now() - t0;
      this.lastUpdateMs = this.lastUpdateMs ? this.lastUpdateMs * 0.85 + dt * 0.15 : dt;
    }
  }

  // ---------- Barra del ejército ----------

  /** Botones para elegir todos los soldados de un tipo, y los grupos guardados (1 a 9). */
  private renderArmyBar(): void {
    const bar = el('army-bar');
    if (this.state.spectator) {
      if (this.lastArmyKey !== 'spec') {
        this.lastArmyKey = 'spec';
        setHtml(bar, '');
        bar.classList.add('hidden');
      }
      return;
    }
    const count = { infantry: 0, ranged: 0, cavalry: 0, siege: 0 } as Record<ArmyGroup, number>;
    for (const cu of this.state.units.values()) {
      if (cu.v.owner !== this.state.you) continue;
      const cat = UNIT_DEFS[cu.v.type].category;
      for (const g of Object.keys(ARMY_GROUPS) as ArmyGroup[]) if ((ARMY_GROUPS[g] as readonly string[]).includes(cat)) count[g]++;
    }
    let key = `${count.infantry},${count.ranged},${count.cavalry},${count.siege}`;
    for (const [n, ids] of this.input.groups) {
      let alive = 0;
      for (let i = 0; i < ids.length; i++) if (this.state.units.has(ids[i])) alive++;
      if (alive) key += `|${n}:${alive}`;
    }
    if (key === this.lastArmyKey) return;
    this.lastArmyKey = key;
    const LABEL: Record<ArmyGroup, string> = { infantry: '⚔ Infantry', ranged: '🏹 Ranged', cavalry: '🐎 Cavalry', siege: '💣 Siege' };
    const chips = (Object.keys(count) as ArmyGroup[])
      .filter((g) => count[g] > 0)
      .map((g) => `<button class="chip" data-army="${g}" title="Select all your ${g} (Shift: add to the selection)">${LABEL[g]} <b>${count[g]}</b></button>`)
      .join('');
    const total = Object.values(count).reduce((a, b) => a + b, 0);
    const groups = [...this.input.groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([n, ids]) => {
        const alive = ids.filter((id) => this.state.units.has(id)).length;
        return alive ? `<button class="chip group" data-group="${n}" title="Group ${n}: press ${n} (twice: go there). Ctrl+${n} saves · Shift+${n} adds.">${n}<small>·${alive}</small></button>` : '';
      })
      .join('');
    const html = total || groups
      ? `${chips}${total ? `<button class="chip" data-army="all" title="Select all your soldiers">All <b>${total}</b></button>` : ''}${groups}`
      : '';
    setHtml(bar, html);
    bar.classList.toggle('hidden', html === '');
  }

  // ---------- Barra superior ----------

  private renderClock(): void {
    const [elapsed, limit] = this.state.clock;
    const key = `${elapsed}|${limit}`;
    if (key === this.lastClockKey) return;
    this.lastClockKey = key;
    const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    const box = el('clock');
    if (limit > 0) {
      const left = Math.max(0, limit - elapsed);
      setHtml(box, `⏱ ${fmt(left)}`);
      box.title = 'Time left';
      box.classList.toggle('warn', left <= 120);
    } else {
      setHtml(box, `⏱ ${fmt(elapsed)}`);
      box.title = 'Game time';
    }
  }

  private renderTop(): void {
    const spectating = this.state.spectator;
    for (const id of ['btn-home', 'btn-idle', 'btn-idle-army', 'faction']) el(id).classList.toggle('hidden', spectating);
    if (!spectating) this.renderIdleArmy();
    if (spectating) {
      const skey = `spec|${this.spectator?.code ?? ''}`;
      if (skey !== this.lastTopKey) {
        this.lastTopKey = skey;
        setHtml(
          el('resources'),
          `<div class="spectating">👁 Watching game <b>${esc(this.spectator?.code ?? '')}</b>
            <span class="muted">(you see the whole map; you give no orders)</span></div>`,
        );
      }
      this.renderPlayerDots();
      return;
    }
    const e = this.state.economy;
    if (!e) return;
    const me = this.state.players.get(this.state.you);
    const era = me ? this.state.eraOf(me.id) : 1;
    const stage = me && era === MEDIEVAL_ERA ? this.state.stageOf(me.id) : 0;
    const topKey = `${Math.floor(e.resources.food)}|${Math.floor(e.resources.wood)}|${Math.floor(e.resources.stone)}|${Math.floor(e.resources.metal)}|${e.workers.food},${e.workers.wood},${e.workers.stone},${e.workers.metal},${e.workers.idle}|${e.perMinute.food},${e.perMinute.wood},${e.perMinute.stone},${e.perMinute.metal}|${e.pop}/${e.popCap}|${e.units ?? 0}/${e.unitCap ?? 0}|${era}|${stage}|${this.state.techVersion}|${me?.color ?? ''}`;
    if (topKey !== this.lastTopKey) {
      this.lastTopKey = topKey;
      const res = RESOURCE_TYPES.map(
        (r) => `<div class="res" title="${RESOURCE_LABELS[r]}">
          <span class="icon">${ICONS[r]}</span>
          <div><div class="amount">${Math.floor(e.resources[r])}</div>
          <div class="sub"><span class="icon mini">${ICONS.worker}</span>${e.workers[r]} · +${e.perMinute[r]}/min</div></div>
        </div>`,
      ).join('');
      const army = e.unitCap ? e.units ?? 0 : 0;
      const full = e.pop >= e.popCap || (!!e.unitCap && army >= e.unitCap);
      const tip = `Population: a whole regiment takes 1 place, like a worker. Build houses to raise it (maximum ${POP_CAP_MAX}).` +
        (e.unitCap ? `\nUnits: ${army} of ${e.unitCap} allowed per player in this game (so the server stays fast).` : '');
      const pop = `<div class="res ${full ? 'warn' : ''}" title="${esc(tip)}"><span class="icon">${ICONS.pop}</span>
        <div><div class="amount">${e.pop}/${e.popCap}</div><div class="sub">${e.unitCap ? `${army}/${e.unitCap} units` : 'Population'}</div></div></div>`;
      setHtml(el('resources'), res + pop);

      const idle = el('btn-idle');
      setHtml(idle, `<span class="icon mini">${ICONS.worker}</span> Idle: ${e.workers.idle}`);
      idle.classList.toggle('alert', e.workers.idle > 0);

      if (me) {
        const f = FACTIONS[me.faction];
        const techs = techsOf(this.state.techsOf(me.id)).filter((t) => !isAdvanceTech(t));
        const stg = stage ? MEDIEVAL_STAGES[stage - 1] : undefined;
        const mTip =
          `${f.name}: «${f.motto}»\n\nStrong in:\n• ${f.strengths.join('\n• ')}\n\nWeak in:\n• ${f.weaknesses.join('\n• ')}` +
          `\n\nAbilities:\n✦ ${f.abilities.join('\n✦ ')}` +
          `\n\n${eraLabel(era)}${stg ? ` · ${stg.label} (${stg.years})` : ''}\nTechnologies: ${techs.length ? techs.map((t) => TECH_DEFS[t].label).join(', ') : 'none yet'}` +
          '\n\nClick: go to your Town Center (you advance the age there)';
        const box = el('faction');
        setHtml(box, `<i style="background:${me.color}"></i>${esc(f.name)} <span class="era-tag"><span class="icon mini">${ICONS.era}</span>${ERAS[era - 1].short}${stg ? ` · ${stg.short}` : ''}</span>`);
        box.title = mTip;
      }
    }
    this.renderPlayerDots();
  }

  /** Un cuadrito por jugador (cabe con 16); el nombre aparece al pasar el ratón. */
  private renderPlayerDots(): void {
    const all = [...this.state.players.values()];
    const pKey = `${this.state.you}|${this.state.techVersion}|${all.map((p) => `${p.id}:${p.connected ? 1 : 0}:${this.state.eraOf(p.id)}:${p.color}`).join(',')}`;
    if (pKey === this.lastPlayersKey) return;
    this.lastPlayersKey = pKey;
    const online = all.filter((p) => p.connected).length;
    const players =
      `<span class="count">${online}/${all.length}</span>` +
      all
        .map(
          (p) =>
            `<i class="dot ${p.connected ? '' : 'off'} ${p.id === this.state.you ? 'me' : ''}" style="background:${p.color}"
              title="${esc(p.name)}${p.id === this.state.you ? ' (you)' : ''} · ${esc(FACTIONS[p.faction].name)} · ${eraLabel(this.state.eraOf(p.id))} · ${p.connected ? 'connected' : 'not connected'}"></i>`,
        )
        .join('');
    setHtml(el('players'), players);
  }

  // ---------- Panel izquierdo ----------

  private renderInfo(): void {
    const sel = this.input.sel;
    const box = el('info');
    if (sel.units.size > 1) {
      const mKey = `multi|${this.selVersion}|${sel.units.size}|${this.state.techVersion}`;
      if (mKey === this.lastInfoKey) return;
      this.lastInfoKey = mKey;
    } else if (sel.units.size === 0 && sel.building === null && sel.node === null) {
      if (this.lastInfoKey === 'empty') return;
      this.lastInfoKey = 'empty';
      setHtml(box, '');
      box.classList.add('hidden');
      return;
    } else {
      this.lastInfoKey = '';
    }
    let html = '';
    if (sel.units.size === 1) {
      const u = this.state.units.get([...sel.units][0])?.v;
      if (u) html = this.unitInfo(u);
    } else if (sel.units.size > 1) {
      const units = [...sel.units].map((id) => this.state.units.get(id)?.v).filter((u): u is UnitView => !!u);
      const groups: Record<string, number> = {};
      const typeOf: Record<string, UnitType> = {};
      for (const u of units) {
        const k = this.state.labelOf(u.owner, u.type);
        groups[k] = (groups[k] ?? 0) + 1;
        typeOf[k] = u.type;
      }
      const many = Object.keys(groups).length > 1;
      html =
        `<h3>${units.length} units</h3>` +
        Object.entries(groups)
          .map(([k, n]) => (many ? `<button class="row keep" data-keep="${typeOf[k]}" title="Keep only these">${esc(k)}: <b>${n}</b></button>` : `<div class="row">${esc(k)}: <b>${n}</b></div>`))
          .join('') +
        (many ? '<p class="muted small">Click a type to keep only those.</p>' : '');
    } else if (sel.building !== null) {
      const b = this.state.buildings.get(sel.building);
      if (b) html = this.buildingInfo(b);
    } else if (sel.node !== null) {
      const n = this.state.nodes.get(sel.node);
      if (n) {
        const def = NODE_DEFS[n.type];
        html = `<h3>${def.label}</h3><div class="row"><span class="icon mini">${ICONS[def.resource]}</span>
          <b>${n.amount}</b> ${RESOURCE_LABELS[def.resource]} left</div>`;
      }
    }
    setHtml(box, html);
    box.classList.toggle('hidden', html === '');
  }

  private unitInfo(u: UnitView): string {
    const def = UNIT_DEFS[u.type];
    const st = this.state.statsOf(u.owner, u.type);
    const task = u.task ? ` ${RESOURCE_LABELS[u.task]}` : '';
    const doing = u.state === 'gathering' || u.state === 'toResource' ? STATE_TEXT[u.state] + task : STATE_TEXT[u.state];
    const carry =
      u.carryType && u.carryAmount
        ? `<div class="row"><span class="icon mini">${ICONS[u.carryType]}</span>Carrying: ${u.carryAmount}/${carryCapacity(this.state.techsOf(u.owner))}</div>`
        : '';
    // Comparación con la unidad "base": muestra la ventaja o desventaja de la facción.
    const mark = (val: number, base: number, fmt = (v: number) => String(Math.round(v * 10) / 10)) =>
      val > base + 1e-6 ? `<b class="up">${fmt(val)} ▲</b>` : val < base - 1e-6 ? `<b class="down">${fmt(val)} ▼</b>` : `<b>${fmt(val)}</b>`;
    const range = st.attack.type === 'ranged' ? `range ${mark(st.attack.range, def.attack.range)}` : 'melee';
    const elite = isUpgraded(u.type, this.state.techsOf(u.owner)) ? ' <span class="elite">★</span>' : '';
    const unique = def.faction ? ` <span class="uniq-tag">${esc(FACTIONS[def.faction].name)}</span>` : '';
    const extras = [
      st.regen > 0 ? `Heals ${Math.round(st.regen * 10) / 10} health/s` : '',
      st.category === 'cavalry' && st.attack.type === 'melee' ? `Charge ×${chargeOf(this.state.faction(u.owner))}` : '',
      def.hero ? `Aura: soldiers within ${GENERAL_AURA} tiles lose less morale and recover it faster · never routs` : '',
      heightAt(u.x, u.y) >= 0.75 ? `⛰ High ground (level ${Math.round(heightAt(u.x, u.y))}): hits harder downhill${st.attack.type === 'ranged' ? ' and shoots farther' : ''}` : '',
      u.rank ? `${'▲'.repeat(u.rank)} ${RANK_NAMES[u.rank]}: +${Math.round(RANK_DAMAGE * u.rank * 100)}% damage, steadier${u.rank >= 2 ? `, +${u.rank - 1} armor` : ''}` : '',
      def.category !== 'worker' && def.category !== 'siege' && st.attack.type === 'ranged' && !u.guard ? 'Skirmish: backs away when melee enemies get close' : '',
      u.guard ? '🛡 Guard mode: holds position' : '',
      u.st !== undefined ? (() => {
        const t = FATIGUE_TIERS.find((f) => (u.st ?? 100) >= f.min) ?? FATIGUE_TIERS[FATIGUE_TIERS.length - 1];
        return `💧 Stamina ${u.st}% · ${t.name}${t.speed < 1 ? ` (−${Math.round((1 - t.speed) * 100)}% speed, −${Math.round((1 - t.attack) * 100)}% attack): rest them` : ''}`;
      })() : '',
      onWallText(this.state, u),
      u.cl ? '🪜 Climbing a ladder: slow, weak and exposed for a few seconds' : '',
      def.docks ? (u.dk ? '🏰 Docked to the wall: your infantry crosses onto it fast and safe' : 'Right click an enemy wall: it docks when it arrives') : '',
      u.buff ? (u.buff === 1 ? '📯 Inspired: +25% damage' : '🛡 Holding the line: +3 armor, steadier') : '',
    ].filter(Boolean);
    const n = u.crew ?? 1;
    const crew =
      u.task && u.owner === this.state.you
        ? `<div class="row ${n >= CREW_SIZE ? 'up' : 'muted'}" title="${CREW_SIZE} or more workers gathering the same resource close together: each trip delivers +${CREW_PCT}%">👥 Crew ${n}/${CREW_SIZE}${n >= CREW_SIZE ? ` · <b>+${CREW_PCT}%</b>` : ''}</div>`
        : '';
    // Compacto: lo que hace falta mirar en plena batalla. La descripción, contra quién sirve y quién
    // le gana van en el ⓘ (al pasar el mouse), en la pantalla de carga y en 📖 Army: antes el panel
    // ocupaba media pantalla y tapaba el campo.
    const urgent = [u.st !== undefined && (u.st ?? 100) < 60 ? `💧 ${u.st}%` : '', u.guard ? '🛡 Guard' : '', u.rank ? `${'▲'.repeat(u.rank)} ${RANK_NAMES[u.rank]}` : '', u.cl ? '🪜 Climbing' : '', u.buff ? (u.buff === 1 ? '📯 Inspired' : '🛡 Holding') : ''].filter(Boolean);
    const info = [
      `${CATEGORY_LABELS[st.category]}${st.flies ? ' (flies)' : ''}: ${def.strong}. ${def.weak}.`,
      goodAgainst(u.type).length ? `Good against: ${goodAgainst(u.type).join(', ')}` : '',
      weakAgainst(u.type).length ? `Weak against: ${weakAgainst(u.type).join(', ')}` : '',
      ...extras,
    ].filter(Boolean).join('\n');
    return `<h3>${esc(this.state.labelOf(u.owner, u.type))}${elite}${unique} <span class="info-tip" title="${esc(info)}">ⓘ</span></h3>${this.ownerLine(u.owner)}${hpBar(u.hp, st.hp)}
      <div class="row">${doing}${urgent.length ? ` · <span class="up">${urgent.join(' · ')}</span>` : ''}</div>${carry}${crew}${MORALE_CATS.includes(def.category) ? moraleRow(u) : ''}
      <div class="stats compact">⚔ ${mark(st.attack.damage, def.attack.damage)} ${range} · 🛡 ${mark(st.armor.melee, def.armor.melee)}/${mark(st.armor.ranged, def.armor.ranged)} · 👟 ${mark(st.speed, def.speed, (v) => v.toFixed(1))} · ❤ ${mark(st.hp, def.hp)}</div>`;
  }

  private buildingInfo(b: BuildingView): string {
    const def = BUILDING_DEFS[b.type];
    const max = this.state.maxHpOf(b);
    let html = `<h3>${def.label}</h3>${this.ownerLine(b.owner)}${hpBar(b.hp, max)}`;
    if (b.progress < 1) return html + `<div class="row">Under construction: <b>${Math.floor(b.progress * 100)}%</b></div>`;
    html = html.replace('</h3>', ` <span class="info-tip" title="${esc(def.description)}">ⓘ</span></h3>`);
    const field = BUILDING_DEFS[b.type].field;
    if (field) html += `<div class="row"><span class="icon mini">${ICONS[field.resource]}</span><b>${b.stock ?? 0}</b> ${RESOURCE_LABELS[field.resource]} left${field.workers > 1 ? ` · up to ${field.workers} workers` : ''}</div>`;
    if (def.popProvided) html += `<div class="row">Population: +${def.popProvided}</div>`;
    if (def.attack) html += `<div class="row">Shoots: ${def.attack.damage} damage, range ${def.attack.range} (airplanes too)</div>`;
    if (b.type === 'gate') html += '<div class="row">Your units and your allies pass through; enemies do not.</div>';
    return html;
  }

  private ownerLine(owner: number): string {
    const p = this.state.players.get(owner);
    if (!p) return '';
    const who = owner === this.state.you ? 'Yours' : esc(p.name);
    const rel = this.state.spectator || owner === this.state.you ? '' : ` · <span class="rel ${this.state.relation(this.state.you, owner)}">${RELATION_LABELS[this.state.relation(this.state.you, owner)]}</span>`;
    return `<div class="row owner"><i style="background:${p.color}"></i>${who} · ${esc(FACTIONS[p.faction].name)}${rel}</div>`;
  }

  // ---------- Barra inferior ----------

  private renderBottom(): void {
    const sel = this.input.sel;
    const units = [...sel.units].map((id) => this.state.units.get(id)?.v).filter((u): u is UnitView => !!u);
    // Tarjetas: una por regimiento (Total War), con vida, moral y munición promedio; el resto, una por unidad.
    const regs = new Map<number, UnitView[]>();
    const singles: UnitView[] = [];
    for (const u of units) {
      if (u.rg) {
        const list = regs.get(u.rg) ?? [];
        list.push(u);
        regs.set(u.rg, list);
      } else singles.push(u);
    }
    const regCards = [...regs.values()].map((list) => {
      const card = buildRegimentCardData(list, this.state, this.input.groupOfUnit(list[0].id));
      const iconHtml = iconOf(card.unitType, this.state.faction(card.owner), card.color);
      return renderRegimentCardHtml(card, iconHtml);
    });
    const singleCards = singles.map((u) => {
      const frac = u.hp / this.state.statsOf(u.owner, u.type).hp;
      return `<div class="card" data-id="${u.id}" title="${esc(this.state.labelOf(u.owner, u.type))}" style="color:${this.state.color(u.owner)}">
          ${iconOf(u.type, this.state.faction(u.owner), this.state.color(u.owner))}<div class="hp"><div style="width:${Math.round(frac * 100)}%"></div></div></div>`;
    });
    const cards = [...regCards, ...singleCards].slice(0, 36).join('');
    if (this.state.spectator) {
      setHtml(el('selection-grid'), this.economyTable());
      setHtml(el('actions'), this.teacherActions());
      return;
    }
    const b = this.input.ownBuilding();
    setHtml(el('selection-grid'), units.length > 0 ? cards : b ? this.queueHtml(b) : '');
    setHtml(el('actions'), this.actionsHtml(b));
  }

  /** Profesor: economía de cada estudiante (se actualiza cada segundo). */
  private economyTable(): string {
    const rows = [...this.state.players.values()]
      .map((p) => {
        const e = this.state.economies.get(p.id);
        if (!e) return '';
        const cells = RESOURCE_TYPES.map((r) => `<td>${Math.floor(e.resources[r])}</td>`).join('');
        return `<tr class="${p.connected ? '' : 'off'}"><td><i style="background:${p.color}"></i>${esc(p.name)}</td>${cells}
          <td>${e.pop}/${e.popCap}</td><td class="${e.workers.idle > 0 ? 'warn-text' : ''}">${e.workers.idle}</td>
          <td title="${eraLabel(this.state.eraOf(p.id))}">${ERAS[this.state.eraOf(p.id) - 1].short}</td></tr>`;
      })
      .join('');
    const head = RESOURCE_TYPES.map((r) => `<th title="${RESOURCE_LABELS[r]}"><span class="icon mini">${ICONS[r]}</span></th>`).join('');
    return `<table class="eco"><tr><th>Player</th>${head}<th>Pop.</th><th title="Idle workers">Idle</th><th>Age</th></tr>${rows}</table>`;
  }

  private teacherActions(): string {
    const paused = this.spectator?.paused;
    return `<button class="act small" data-action="teacher" data-arg="${paused ? 'resume' : 'pause'}">${paused ? '▶ Resume' : '⏸ Pause'}</button>
      <button class="act small" data-action="teacher" data-arg="end">■ End game</button>
      <button class="act small" data-action="teacher" data-arg="back">← Back to the panel</button>
      <p class="hint">Click units or buildings to see their information. Drag on the minimap to move around the map.</p>`;
  }

  private actionsHtml(b: BuildingView | undefined): string {
    const have = this.state.economy?.resources;
    const own = this.input.ownSelected();
    const workers = this.input.ownWorkersSelected();
    if (this.input.ghost) {
      const def = BUILDING_DEFS[this.input.ghost.type];
      return this.input.ghost.type === 'wall'
        ? `<p class="hint"><b>Placing: ${def.label}</b>. ${this.input.wallPending ? '<b>Now click where the wall ends.</b>' : '<b>Click where the wall starts, then click where it ends</b> (or drag).'} One order builds the whole line (Shift: keep building walls).
        Right click or Esc to cancel. Green = OK, red = blocked.</p>`
        : `<p class="hint"><b>Placing: ${def.label}</b>. Left click to build (Shift: several).${this.input.ghost.type === 'gate' ? ' Place it on your own wall to replace that section.' : ''}
        Right click or Esc to cancel. Green = OK, red = not allowed.</p>`;
    }
    if (workers.length > 0) {
      const menu = this.input.buildMenu();
      const tabs = buildCategoryTabsHtml(this.buildTab, ['all', 'economy', 'military', 'defense', 'technology', 'civilization'], 'build-tab');
      const buttons = menu
        .map((type, i) => ({ type, i }))
        .filter(({ type }) => this.buildTab === 'all' || categorizeBuildBuilding(type) === this.buildTab)
        .map(({ type, i }) => {
          const def = BUILDING_DEFS[type];
          const cost = buildingCost(type, this.state.techsOf(this.state.you));
          const ok = !have || canAfford(have, cost);
          const tipHtml = `<div class="tip-title">${esc(def.label)}</div><div class="tip-body">${esc(def.description)}</div>`;
          return `<button class="act" data-action="build" data-arg="${type}" ${ok ? '' : 'disabled'} data-tip-html="${esc(tipHtml)}" aria-label="${esc(def.description)}">
            <span class="key">${ACTION_KEYS[i] ?? ''}</span><b>${def.label}</b><span class="costs">${costHtml(cost, have)}</span></button>`;
        })
        .join('');
      const era = this.state.eraOf(this.state.you), stage = this.state.stageOf(this.state.you);
      const faction = this.state.faction(this.state.you);
      const next = BUILD_MENU.filter((t) => !menu.includes(t) && (!BUILDING_DEFS[t].faction || BUILDING_DEFS[t].faction === faction)).map((t) => BUILDING_DEFS[t]);
      const byStage = next.filter((d) => d.era <= era && !stageReached(d.stage, era, stage));
      const locked = byStage.length
        ? `<p class="hint">Unlocks in ${stageLabel(byStage[0].stage!)}: ${byStage.map((d) => d.label).join(', ')}.</p>`
        : next.length
          ? `<p class="hint">Unlocks in ${eraLabel(next[0].era)}: ${next.filter((d) => d.era === next[0].era).map((d) => d.label).join(', ')}.</p>`
          : '';
      return `${tabs}${buttons || '<p class="hint">No buildings in this category yet.</p>'}<button class="act small" data-action="stop" data-tip="Stop current action">■ Stop</button>${locked}
        <button class="act small" data-action="delete" data-tip="Delete selected unit (Del)">✖ Delete</button>
        <p class="hint">Right click: resource = gather · foundation/damaged = build/repair · enemy = attack.</p>`;
    }
    if (own.length > 0) {
      const soldiers = own.length - workers.length;
      const F: [Input['formation'], string, string][] = [
        ['line', '▤ Line', 'Rows: infantry in front, ranged behind, cavalry on the flanks. Everyone marches at the pace of the slowest. Spearmen standing still in line brace against cavalry.'],
        ['column', '▥ Column', 'Narrow column, 3 wide: good for roads and gaps in walls. Tires less on the march, but takes more damage and cannot brace.'],
        ['loose', '⁘ Loose', 'Spread out at full speed: arrows hit less, but it takes more melee damage and keeps less order.'],
      ];
      const formation =
        soldiers >= 2
          ? `<div class="formations"><span class="muted">Formation:</span>${F.map(([f, label, tip]) => `<button class="act small ${this.input.formation === f ? 'on' : ''}" data-action="formation" data-arg="${f}" title="${tip}">${label}</button>`).join('')}</div>`
          : '';
      const gen = own.map((id) => this.state.units.get(id)?.v).find((u) => u?.type === 'general');
      const abilities = gen
        ? `<div class="abilities">${ABILITY_IDS.map((a, i) => {
            const d = ABILITIES[a], wait = gen.cd?.[i] ?? 0;
            return `<button class="act ability" data-action="ability" data-arg="${a}" ${wait > 0 ? 'disabled' : ''} title="${esc(d.description)} (radius ${d.radius}, cooldown ${d.cooldown} s)">
              <span class="key">${ACTION_KEYS[i]}</span><b>${d.icon} ${d.label}</b><span class="costs">${wait > 0 ? `ready in ${wait} s` : 'ready'}</span></button>`;
          }).join('')}</div>`
        : '';
      const soldierViews = own.map((id) => this.state.units.get(id)?.v).filter((u) => u && u.type !== 'worker');
      const guardOn = soldierViews.length > 0 && soldierViews.every((u) => u!.guard);
      const guard = soldiers > 0
        ? `<button class="act small ${guardOn ? 'on' : ''}" data-action="guard" title="Guard mode (G): they hold their position and formation, only fight enemies that come close and do not chase. Archers without guard mode back away from melee (skirmish).">🛡 Guard mode: ${guardOn ? 'ON' : 'off'} <span class="key">G</span></button>`
        : '';
      const pace = soldiers > 0
        ? `<button class="act small ${this.input.pace === 'run' ? 'on' : ''}" data-action="pace" title="Walk: slower but they barely tire. Run: full speed, but they get tired. Double right click = run just that order.">${this.input.pace === 'run' ? '🏃 Run' : '🚶 Walk'} <span class="key">R</span></button>`
        : '';
      const amove = soldiers > 0
        ? `<button class="act small ${this.input.attackMove ? 'on' : ''}" data-action="amove" title="Attack-move: they advance to the point you right click next and fight every enemy they meet on the way. Shortcut: Ctrl + right click. Shift + right click: add the order to a queue (one after the other).">⚔ Attack-move</button>`
        : '';
      const shieldIds = own.filter((id) => { const t = this.state.units.get(id)?.v.type; return t !== undefined && shieldBearer(t); });
      const wallOn = shieldIds.length > 0 && shieldIds.every((id) => this.state.units.get(id)?.v.sw);
      const wall = shieldIds.length
        ? `<button class="act small ${wallOn ? 'on' : ''}" data-action="shieldwall" title="Shield wall (F): the infantry with shields locks shields. Arrows do 35 % damage, +${SHIELD_WALL_ARMOR} melee armor and a cavalry charge from the front does not knock them down, but they march at half speed. Good against archers and charges.">🛡 Shield wall: ${wallOn ? 'ON' : 'off'} <span class="key">F</span></button>`
        : '';
      const march = soldiers > 0 ? '<button class="act small march-btn" data-action="march" title="Forced march on an enemy city (Total War style): your soldiers leave the map and appear in front of the city, and a battle begins">⚔ March on a city</button>' : '';
      return `${abilities}${formation}${pace}${amove}${wall}${guard}${march}<button class="act small" data-action="stop">■ Stop</button>
        <button class="act small" data-action="delete" title="Delete (Del)">✖ Delete</button>
        <p class="hint">Right click an enemy to attack, or the ground to move.
        <b>Right-drag</b> on the ground to draw the front line (Total War style): they line up along it, face forward and hold their spot.
        <b>Ctrl</b> + right click: attack-move · <b>Shift</b> + right click: queue the order. Clicking a soldier selects his whole regiment.
        Idle troops attack the enemies they see on their own.</p>`;
    }
    if (b) {
      if (b.id !== this.lastBuildingId) {
        this.ccTab = 'all';
        this.lastBuildingId = b.id;
      }
      if (b.progress < 1)
        return `<button class="act small" data-action="delete" data-tip="Cancel construction and refund remaining cost">✖ Cancel construction</button>
          <p class="hint">Select workers and right click the foundation to help.</p>`;
      const actions = this.input.buildingActions(b);
      const renderAct = (a: (typeof actions)[number], i: number) =>
        a.kind === 'train' ? this.trainButton(a.unit, i) : a.kind === 'research' ? this.researchButton(a.tech, i) : this.tradeButton(a.resource, a.buy, i);
      const rally = actions.some((a) => a.kind === 'train') ? '<p class="hint">Right click map: set rally point (on resource: workers gather).</p>' : '';
      const warn = b.needsHouses ? '<p class="warn-text">⚠ Population limit reached: build more houses.</p>' : '';

      if (b.type === 'town_center') {
        const eco = this.state.economy;
        const header = buildTownCenterHeaderHtml({
          faction: this.state.faction(this.state.you),
          era: this.state.eraOf(this.state.you),
          stage: this.state.stageOf(this.state.you),
          pop: eco?.pop ?? 0,
          popCap: eco?.popCap ?? 0,
          idleWorkers: eco?.workers.idle ?? 0,
          ageQueuePct: b.queue?.find((q) => q.tech && isAdvanceTech(q.tech))?.progress ?? null,
        });
        const tabs = buildCategoryTabsHtml(this.ccTab, ['all', 'economy', 'technology', 'defense', 'civilization'], 'cc-tab');
        if (this.ccTab === 'defense') {
          let ownedTowers = 0;
          let ownedWalls = 0;
          let ownedCastles = 0;
          for (const ob of this.state.buildings.values()) {
            if (ob.owner !== this.state.you || ob.progress < 1) continue;
            if (ob.type === 'tower') ownedTowers++;
            else if (ob.type === 'wall' || ob.type === 'gate') ownedWalls++;
            else if (ob.type === 'fortress' || ob.type === 'castrum') ownedCastles++;
          }
          return `${header}${tabs}${buildDefenseInfoCardHtml({
            ownedTowers,
            ownedWalls,
            ownedCastles,
            pop: eco?.pop ?? 0,
            popCap: eco?.popCap ?? 0,
          })}${warn}`;
        }
        if (this.ccTab === 'civilization') {
          return `${header}${tabs}${buildCivilizationInfoCardHtml({
            faction: this.state.faction(this.state.you),
            era: this.state.eraOf(this.state.you),
            stage: this.state.stageOf(this.state.you),
          })}${warn}`;
        }
        const buttons = actions
          .map((a, i) => ({ a, i }))
          .filter(({ a }) => this.ccTab === 'all' || categorizeBuildingAction(a) === this.ccTab)
          .map(({ a, i }) => renderAct(a, i))
          .join('');
        return `${header}${tabs}${buttons || '<p class="hint">All technologies in this category are completed or require advancing further.</p>'}${warn}${rally}`;
      }

      const buttons = actions.map((a, i) => renderAct(a, i)).join('');
      return `${buttons}<button class="act small" data-action="delete" data-tip="Delete building (Del)">✖ Delete</button>${warn}${rally}`;
    }
    this.lastBuildingId = null;
    return `<p class="hint">Drag to select (soldiers first; Alt includes workers). <b>H</b>: Town Center · <b>.</b>: idle worker · <b>,</b>: idle regiment · <b>Space</b>: jump to alert ·
      <b>Ctrl+1…9</b>: save group, <b>Shift+1…9</b>: add, <b>1…9</b>: select (×2: center) · <b>Right-drag</b>: draw front.</p>`;
  }

  private renderIdleArmy(): void {
    const n = this.input.idleMilitaryCount();
    const key = String(n);
    if (key === this.lastIdleArmyKey) return;
    this.lastIdleArmyKey = key;
    const btn = el('btn-idle-army');
    setHtml(btn, `<span class="icon mini">${ICONS.warrior}</span> Idle Army: ${n}`);
    btn.classList.toggle('alert', n > 0);
  }

  private trainButton(type: UnitType, i: number): string {
    const have = this.state.economy?.resources;
    const u = UNIT_DEFS[type];
    const st = this.state.statsOf(this.state.you, type);
    const name = this.state.labelOf(this.state.you, type);
    const cost = trainCost(type, this.state.techsOf(this.state.you));
    const ok = !have || canAfford(have, cost);
    const reg = regimentSize(type);
    const tipHtml = `<div class="tip-title">${esc(name)}${reg ? ` <span class="tip-sub">(Regiment ×${reg})</span>` : ''}</div>
      <div class="tip-body">${esc(u.strong)}. ${esc(u.weak)}.</div>
      <div class="tip-grid">
        <span>Good vs</span><b>${esc(goodAgainst(type).join(', ') || '—')}</b>
        <span>Weak vs</span><b>${esc(weakAgainst(type).join(', ') || '—')}</b>
        <span>Health / Atk</span><b>${st.hp} HP · ${st.attack.damage} atk</b>
        <span>Speed / Time</span><b>${st.speed.toFixed(1)} · ${Math.round(trainTime(type))}s</b>
      </div>${reg ? '<div class="tip-body muted">Shift+click queues 5 orders.</div>' : ''}`;
    const tipPlain = `${name}: ${u.strong}. ${u.weak}.`;
    const icon = iconOf(type, this.state.faction(this.state.you), this.state.color(this.state.you));
    const portrait = icon.startsWith('<img');
    return `<button class="act with-icon ${portrait ? 'with-portrait' : ''}" data-action="act" data-arg="${i}" ${ok ? '' : 'disabled'} data-tip-html="${esc(tipHtml)}" aria-label="${esc(tipPlain)}">
      <span class="key">${ACTION_KEYS[i] ?? ''}</span><span class="icon unit" style="color:${this.state.color(this.state.you)}">${icon}</span>
      <b>${esc(name)}${u.faction ? ' ⚜' : ''}${reg ? ` <span class="squad">×${reg}</span>` : ''}</b><span class="costs">${costHtml(cost, have)}</span></button>`;
  }

  /** Botón del Mercado: comprar o vender un lote. */
  private tradeButton(resource: TradeResource, buy: boolean, i: number): string {
    const have = this.state.economy?.resources;
    const price = this.state.market[TRADE_RESOURCES.indexOf(resource)] ?? 0;
    const metal = buy ? price : sellPrice(price);
    const ok = !have || (buy ? have.metal >= price : have[resource] >= MARKET_LOT);
    const tip = buy
      ? `Buy ${MARKET_LOT} ${RESOURCE_LABELS[resource]} for ${price} metal. Buying increases market price.`
      : `Sell ${MARKET_LOT} ${RESOURCE_LABELS[resource]} for ${metal} metal. Selling lowers market price.`;
    return `<button class="act with-icon trade-btn" data-action="act" data-arg="${i}" ${ok ? '' : 'disabled'} data-tip="${esc(tip)}" aria-label="${esc(tip)}">
      <span class="key">${ACTION_KEYS[i] ?? ''}</span><span class="icon unit">${ICONS[resource]}</span>
      <b>${buy ? 'Buy' : 'Sell'} ${MARKET_LOT} ${RESOURCE_LABELS[resource]}</b>
      <span class="costs"><span class="cost ${buy && have && have.metal < price ? 'short' : ''}"><span class="icon mini">${ICONS.metal}</span>${buy ? '−' : '+'}${metal}</span></span></button>`;
  }

  private researchButton(tech: TechId, i: number): string {
    const have = this.state.economy?.resources;
    const t = TECH_DEFS[tech];
    const missing = t.requires && !this.input.hasFinished(t.requires) ? BUILDING_DEFS[t.requires].label : '';
    const ok = !missing && (!have || canAfford(have, t.cost));
    const tipHtml = `<div class="tip-title">${esc(t.label)} <span class="tip-sub">(${t.time}s)</span></div>
      <div class="tip-body">${esc(t.description)}</div>${missing ? `<div class="tip-body down">Requires completed ${esc(missing)}.</div>` : ''}`;
    const tipPlain = `${t.label}: ${t.description} (${t.time}s)`;
    const kind = isAdvanceTech(tech) ? 'era-btn' : t.unitMods ? 'upgrade-btn' : 'tech-btn';
    return `<button class="act with-icon ${kind}" data-action="act" data-arg="${i}" ${ok ? '' : 'disabled'} data-tip-html="${esc(tipHtml)}" aria-label="${esc(tipPlain)}">
      <span class="key">${ACTION_KEYS[i] ?? ''}</span><span class="icon unit" style="color:${this.state.color(this.state.you)}">${techIcon(tech)}</span>${t.unitMods ? '<span class="up-badge">⬆</span>' : ''}
      <b>${t.label}</b><span class="costs">${missing ? `<span class="cost short">Needs: ${esc(missing)}</span>` : costHtml(t.cost, have)}</span></button>`;
  }

  /** Cola de producción del edificio elegido: clic en un elemento para cancelarlo. */
  private queueHtml(b: BuildingView): string {
    if (!b.queue || b.queue.length === 0) return '';
    return b.queue
      .map(
        (q, i) => `<button class="card queue" data-action="cancel" data-arg="${i}" title="Click to cancel (refunds the cost)"
          style="color:${this.state.color(this.state.you)}">${queueIcon(q, this.state.faction(this.state.you), this.state.color(this.state.you))}
          <div class="hp prog"><div style="width:${Math.round(q.progress * 100)}%"></div></div></button>`,
      )
      .join('');
  }

  // ---------- Avisos ----------

  private renderNotices(): void {
    const now = performance.now();
    for (const text of this.state.notices.splice(0)) {
      this.notices = this.notices.filter((n) => n.text !== text);
      this.notices.push({ text, until: now + NOTICE_MS });
    }
    this.notices = this.notices.filter((n) => n.until > now).slice(-4);
    const key = this.notices.map((n) => n.text).join('\0');
    if (key === this.lastNoticesKey) return;
    this.lastNoticesKey = key;
    setHtml(el('notices'), this.notices.map((n) => `<div class="notice">${esc(n.text)}</div>`).join(''));
  }
}

/** Categorías con moral (como en el servidor). */
const MORALE_CATS: string[] = ['infantry', 'cavalry', 'ranged'];

/** Estado de ánimo de un soldado. */
function moraleRow(u: UnitView): string {
  if (u.rout) return '<div class="row down" title="Routing: runs home, cannot be ordered and takes extra damage. Rallies when safe.">🏳 Routing!</div>';
  const m = u.morale ?? 100;
  const word = m >= 70 ? 'Steady' : m >= 35 ? 'Wavering' : 'Breaking';
  return `<div class="row ${m >= 70 ? 'muted' : 'down'}" title="Morale drops when hit (more from the flank or rear) and when allies fall nearby. At 0 the unit routs.">⚑ Morale ${m}% · ${word}</div>`;
}

function hpBar(hp: number, max: number): string {
  const frac = Math.max(0, Math.min(1, hp / max));
  return `<div class="hpbar"><div style="width:${Math.round(frac * 100)}%"></div><span>${Math.ceil(hp)}/${max}</span></div>`;
}

/** ¿Está sobre una muralla? (la propia: arriba y cubierto; la enemiga: trepando) */
function onWallText(state: ClientState, u: UnitView): string {
  const tx = Math.floor(u.x), ty = Math.floor(u.y);
  for (const b of state.buildings.values())
    if (b.type === 'wall' && b.tx === tx && b.ty === ty)
      return state.relation(u.owner, b.owner) === 'ally'
        ? `🏰 On the walls: higher ground, farther shots and +${WALL_COVER} armor against arrows`
        : u.cl ? '🪜 Climbing the walls: slow, weak and exposed!' : '⚔ Fighting on the enemy walls';
  return '';
}
