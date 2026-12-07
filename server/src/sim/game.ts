// Fachada de la simulación: recibe órdenes, avanza el tiempo y construye lo
// que cada jugador puede ver. No sabe nada de sockets.

import { AMMO, SHATTER_AFTER, shieldBearer, BUILDING_DEFS, FACTIONS, TICK_MS, TICK_RATE, UNIT_DEFS, eraLabel, rankOf, stageLabel, stageReached } from '../../../shared/data.ts';
import type {
  BuildingView,
  Command,
  EconomyView,
  NodeView,
  PlayerSummary,
  PlayerView,
  UnitView,
} from '../../../shared/protocol.ts';
import { buildingCost, canHitAir, scaleCost } from '../../../shared/stats.ts';
import { TACTICAL_FLAGS } from '../../../shared/tactics.ts';
import { wallLine } from '../../../shared/wall.ts';
import { assignBuild, needsWork, updateBuilders } from './build.ts';
import { assignAttack, removeDead, spreadAttack, targetOf, updateCombat } from './combat.ts';
import { recordHistory } from './history.ts';
import { diplo, isEnemy, updateDiplomacy } from './diplomacy.ts';
import { assignField, assignGather, fieldFull, isOwnField, stopWork, updateGatherers } from './gather.ts';
import { generateWorld, type MapOptions } from './mapgen.ts';
import { manWalls, moveGroup, moveUnits, separateUnits } from './movement.ts';
import { tacticalFlags, updateTactics } from './tactics.ts';
import { updateHealing } from './healing.ts';
import { cancelQueued, queueTech, queueUnit, setRally, updateProduction } from './production.ts';
import { trade } from './market.ts';
import { retreat, startMarch, updateWar } from './war.ts';
import { updateMorale } from './morale.ts';
import { updateVision } from './vision.ts';
import { tires, updateFatigue } from './fatigue.ts';
import { updateSiege } from './siege.ts';
import { pathToRect, resetPathBudget } from './pathfinding.ts';
import { gloryOf, updateVictory } from './victory.ts';
import { warnIdleWorkers } from './idle.ts';
import { isHero, updateBuffs, useAbility } from './general.ts';
import type { Building, ResourceNode, Unit, World } from './world.ts';
import { resupply, updateKnockdowns, updateProjectiles } from './projectiles.ts';
import { regimentPanic } from './regiment.ts';
import { clearOrders, queueMoves, setAttackMove, updateOrders } from './orders.ts';

/** Radio (casillas) en el que un grupo de trabajadores se reparte los recursos. */
const GROUP_SPREAD_RADIUS = 4;

export class Game {
  readonly world: World;
  private queue: { playerId: number; cmd: Command }[] = [];

  /** Se crea desde opciones de mapa o desde un mundo ya armado (útil en pruebas). */
  constructor(source: MapOptions | World) {
    this.world = 'slots' in source ? generateWorld(source) : source;
  }

  /** Órdenes esperando el próximo paso. */
  queued(): number {
    return this.queue.length;
  }

  /** Las órdenes se aplican al inicio del siguiente paso, en orden de llegada. */
  enqueue(playerId: number, cmd: Command): void {
    this.queue.push({ playerId, cmd });
  }

  step(): void {
    const w = this.world;
    w.tick++;
    w.events = [];
    w.walker = 0;
    resetPathBudget();
    const dt = TICK_MS / 1000;
    for (const { playerId, cmd } of this.queue) this.apply(playerId, cmd);
    this.queue = [];
    updateDiplomacy(w);
    updateProduction(w, dt);
    updateCombat(w, dt);
    updateProjectiles(w);
    updateKnockdowns(w);
    resupply(w);
    updateMorale(w, dt);
    regimentPanic(w, dt);
    updateBuffs(w);
    updateHealing(w, dt);
    moveUnits(w, dt);
    updateFatigue(w, dt);
    updateTactics(w, dt);
    updateGatherers(w, dt);
    updateBuilders(w, dt);
    removeDead(w);
    updateOrders(w);
    recordHistory(w);
    updateWar(w);
    updateVictory(w);
    warnIdleWorkers(w);
    updateSiege(w);
    separateUnits(w);
    updateVision(w);
  }

  /** Activa la niebla de guerra (al empezar la partida). */
  enableFog(): void {
    this.world.fog = true;
    updateVision(this.world);
  }

  /** Aplica una orden SOLO sobre lo que pertenece a quien la envía. */
  private apply(playerId: number, cmd: Command): void {
    const w = this.world;
    // Órdenes sobre edificios.
    switch (cmd.kind) {
      case 'train': {
        const b = w.buildings.get(cmd.buildingId);
        if (!b) return;
        const error = queueUnit(w, playerId, b, cmd.unit);
        if (error) w.notify(playerId, error);
        return;
      }
      case 'trade': {
        const b = w.buildings.get(cmd.buildingId);
        if (!b) return;
        const error = trade(w, playerId, b, cmd.resource, cmd.buy);
        if (error) w.notify(playerId, error);
        return;
      }
      case 'research': {
        const b = w.buildings.get(cmd.buildingId);
        if (!b) return;
        const error = queueTech(w, playerId, b, cmd.tech);
        if (error) w.notify(playerId, error);
        return;
      }
      case 'cancelTrain': {
        const b = w.buildings.get(cmd.buildingId);
        if (b) cancelQueued(w, playerId, b, cmd.index);
        return;
      }
      case 'rally': {
        const b = w.buildings.get(cmd.buildingId);
        if (b) setRally(w, playerId, b, clamp(cmd.x, 0, w.size - 0.01), clamp(cmd.y, 0, w.size - 0.01));
        return;
      }
      case 'delete':
        this.deleteOwn(playerId, cmd.ids);
        return;
      case 'retreat':
        retreat(w, playerId, cmd.battleId);
        return;
      case 'diplo':
        diplo(w, playerId, cmd.action, cmd.target);
        return;
    }

    // Órdenes sobre unidades.
    let units = cmd.unitIds
      .map((id) => w.units.get(id))
      .filter((u): u is Unit => u !== undefined && u.owner === playerId && u.hp > 0 && u.routing === 0); // los que huyen no obedecen
    if (units.length === 0) return;
    const workers = units.filter((u) => u.type === 'worker');
    // Una orden nueva borra el atacar-moviendo y la cola (salvo las que se agregan a la cola).
    if (cmd.kind !== 'stance' && cmd.kind !== 'ability' && cmd.kind !== 'shieldwall' && !(cmd.kind === 'move' && cmd.queue)) clearOrders(units);
    switch (cmd.kind) {
      case 'stop':
        for (const u of units) stopWork(u);
        break;
      case 'stance':
        // Modo guardia: el puesto es donde está ahora (o adonde va, si está marchando).
        for (const u of units) {
          u.guard = cmd.guard;
          const last = u.path[u.path.length - 1];
          u.post = cmd.guard ? (last ? { x: last.x, y: last.y } : { x: u.x, y: u.y }) : null;
        }
        break;
      case 'shieldwall': {
        // Solo los que llevan escudo; en muro marchan (no corren).
        const shields = units.filter((u) => shieldBearer(u.type));
        if (!shields.length) return w.notify(playerId, 'Only infantry with shields can form a shield wall');
        for (const u of shields) {
          u.wall = cmd.on;
          if (cmd.on) u.walking = true;
        }
        break;
      }
      case 'ability': {
        const error = useAbility(w, units, cmd.ability);
        if (error) w.notify(playerId, error);
        break;
      }
      case 'march': {
        const error = startMarch(w, playerId, units, cmd.target);
        if (error) w.notify(playerId, error);
        break;
      }
      case 'move':
        // Shift: a la cola (los que están quietos salen en el próximo paso).
        if (cmd.queue) {
          queueMoves(w, units, clamp(cmd.x, 0, w.size - 0.01), clamp(cmd.y, 0, w.size - 0.01), cmd.amove === true);
          break;
        }
        if (!cmd.front && manWalls(w, units, Math.floor(cmd.x), Math.floor(cmd.y))) break;
        moveGroup(
          w,
          units,
          clamp(cmd.x, 0, w.size - 0.01),
          clamp(cmd.y, 0, w.size - 0.01),
          cmd.formation ?? 'loose',
          cmd.front ? { x: cmd.front.fx, y: cmd.front.fy } : undefined,
          cmd.front?.width,
          cmd.walk !== true,
        );
        if (cmd.amove) setAttackMove(units);
        break;
      case 'gather': {
        const node = w.nodes.get(cmd.targetId);
        if (node) this.gatherGroup(workers, node);
        else {
          const field = w.buildings.get(cmd.targetId);
          if (isOwnField(field, playerId)) this.fieldGroup(workers, field);
        }
        break;
      }
      case 'build': {
        const def = BUILDING_DEFS[cmd.building];
        if (!def.buildable || workers.length === 0) return;
        if (def.faction && def.faction !== w.factionOf(playerId))
          return w.notify(playerId, `${def.label}: only the ${FACTIONS[def.faction].name} can build it`);
        // Una puerta sobre una pieza de muralla propia la reemplaza.
        if (cmd.building === 'gate') {
          const old = w.buildings.get(w.inBounds(cmd.tx, cmd.ty) ? w.occupant[cmd.ty * w.size + cmd.tx] : 0);
          if (old && old.owner === playerId && old.type === 'wall') {
            if (!w.canAfford(playerId, buildingCost('gate', w.techsOf(playerId)))) return w.notify(playerId, 'Not enough resources');
            w.removeBuilding(old.id);
          }
        }
        if (w.eraOf(playerId) < def.era) return w.notify(playerId, `${def.label}: you need the ${eraLabel(def.era)}`);
        if (!stageReached(def.stage, w.eraOf(playerId), w.stageOf(playerId))) return w.notify(playerId, `${def.label}: you need the ${stageLabel(def.stage!)}`);
        if (cmd.building === 'wonder' && [...w.buildings.values()].some((o) => o.owner === playerId && o.type === 'wonder'))
          return w.notify(playerId, 'You already have a Wonder: only one per empire');
        const error = w.placementError(cmd.building, cmd.tx, cmd.ty);
        if (error) return w.notify(playerId, error);
        if (!w.spend(playerId, buildingCost(cmd.building, w.techsOf(playerId)))) return w.notify(playerId, 'Not enough resources');
        const b = w.addBuilding(cmd.building, playerId, cmd.tx, cmd.ty, false)!;
        for (const u of workers) assignBuild(w, u, b);
        break;
      }
      case 'wall': {
        const def = BUILDING_DEFS.wall;
        if (workers.length === 0) return;
        if (w.eraOf(playerId) < def.era) return w.notify(playerId, `${def.label}: you need the ${eraLabel(def.era)}`);
        const placed: Building[] = [];
        let poor = false;
        for (const t of wallLine(cmd.x0, cmd.y0, cmd.x1, cmd.y1)) {
          if (w.placementError('wall', t.x, t.y)) continue; // lo ocupado se salta
          if (!w.spend(playerId, buildingCost('wall', w.techsOf(playerId)))) {
            poor = true;
            break;
          }
          placed.push(w.addBuilding('wall', playerId, t.x, t.y, false)!);
        }
        if (poor) w.notify(playerId, 'Not enough stone for the whole wall');
        if (placed.length === 0) return poor ? undefined : w.notify(playerId, 'You cannot build there');
        // Los trabajadores se reparten a lo largo de la muralla; al terminar su tramo siguen con el de al lado.
        workers.forEach((u, i) => assignBuild(w, u, placed[Math.floor((i * placed.length) / workers.length)]));
        break;
      }
      case 'construct': {
        const b = w.buildings.get(cmd.targetId);
        if (!b || b.owner !== playerId) return;
        if (needsWork(b)) for (const u of workers) assignBuild(w, u, b);
        else if (isOwnField(b, playerId)) this.fieldGroup(workers, b);
        break;
      }
      case 'attack': {
        const t = targetOf(w, cmd.targetId);
        if (!t) return;
        const owner = t.kind === 'unit' ? t.unit.owner : t.building.owner;
        if (owner !== playerId && !isEnemy(w, playerId, owner)) {
          const name = w.players.get(owner)?.name ?? '';
          const rel = w.relation(playerId, owner);
          return w.notify(playerId, rel === 'ally' ? `${name} is your ally: you cannot attack them` : `You are at peace with ${name}: declare war first`);
        }
        if (owner === playerId) return;
        // Torres de asedio: a la muralla enemiga elegida (se acoplan solas al llegar).
        const towers = units.filter((u) => UNIT_DEFS[u.type].docks);
        if (towers.length) {
          if (t.kind === 'building' && (t.building.type === 'wall' || t.building.type === 'gate')) {
            for (const u of towers) {
              u.task = null;
              u.path = pathToRect(w, u, t.building.tx, t.building.ty, t.building.size) ?? [];
              u.state = u.path.length ? 'moving' : 'idle';
            }
          } else w.notify(playerId, 'Siege towers go to enemy walls: right click a wall section');
          units = units.filter((u) => !UNIT_DEFS[u.type].docks);
          if (!units.length) return;
        }
        // Monjes: no pelean; acompañan al ataque y se quedan a un par de casillas, curando.
        const healers = units.filter((u) => UNIT_DEFS[u.type].heals);
        if (healers.length) {
          const c = t.kind === 'unit' ? t.unit : { x: t.building.tx + t.building.size / 2, y: t.building.ty + t.building.size / 2 };
          const near = healers[0], d = Math.hypot(c.x - near.x, c.y - near.y) || 1, back = Math.min(d, 3);
          moveGroup(w, healers, c.x - ((c.x - near.x) / d) * back, c.y - ((c.y - near.y) / d) * back);
          units = units.filter((u) => !UNIT_DEFS[u.type].heals);
          if (!units.length) return;
        }
        // A los aviones solo los alcanzan los ataques a distancia.
        let attackers = t.kind === 'unit' && w.statsOf(t.unit).flies ? units.filter((u) => canHitAir(w.statsOf(u).attack)) : units;
        if (t.kind === 'unit') {
          const before = attackers.length;
          attackers = attackers.filter((u) => !UNIT_DEFS[u.type].buildingsOnly);
          if (before && !attackers.length) return w.notify(playerId, 'Rams only attack buildings, walls and gates');
        }
        if (attackers.length === 0) return w.notify(playerId, 'Only ranged units can attack airplanes');
        if (t.kind === 'unit') spreadAttack(w, attackers, t.unit);
        else for (const u of attackers) {
          u.hold = false;
          assignAttack(u, cmd.targetId);
        }
        break;
      }
    }
  }

  /** Un grupo se reparte entre el nodo elegido y los del mismo tipo más cercanos (y alcanzables). */
  private gatherGroup(workers: Unit[], node: ResourceNode): void {
    const w = this.world;
    const targets = [...w.nodes.values()]
      .filter(
        (n) =>
          n.type === node.type &&
          Math.hypot(n.tx - node.tx, n.ty - node.ty) <= GROUP_SPREAD_RADIUS &&
          w.isExposed(n.tx, n.ty),
      )
      .sort((a, b) => Math.hypot(a.tx - node.tx, a.ty - node.ty) - Math.hypot(b.tx - node.tx, b.ty - node.ty));
    if (targets.length === 0) targets.push(node); // se intentará igual y se buscará otro al fallar
    workers.forEach((u, i) => assignGather(w, u, targets[i % targets.length]));
  }

  /**
   * Un campo (granja, cantera, mina) admite pocos trabajadores: los que no caben van a
   * otros campos libres cercanos del mismo tipo.
   */
  private fieldGroup(workers: Unit[], field: Building): void {
    const w = this.world;
    const free = [field, ...[...w.buildings.values()].filter((b) => b !== field && b.type === field.type && isOwnField(b, field.owner))]
      .filter((b) => Math.hypot(b.tx - field.tx, b.ty - field.ty) <= 10)
      .sort((a, b) => Math.hypot(a.tx - field.tx, a.ty - field.ty) - Math.hypot(b.tx - field.tx, b.ty - field.ty));
    let left = 0;
    for (const u of workers) {
      const f = free.find((b) => !fieldFull(w, b, u));
      if (f && assignField(w, u, f)) continue;
      left++;
    }
    if (left > 0) {
      const def = BUILDING_DEFS[field.type];
      w.notify(field.owner, def.field!.workers === 1 ? `Each ${def.label.toLowerCase()} is worked by a single worker` : `A ${def.label.toLowerCase()} holds ${def.field!.workers} workers: build another one`);
    }
  }

  private deleteOwn(playerId: number, ids: number[]): void {
    const w = this.world;
    for (const id of ids) {
      const u = w.units.get(id);
      if (u && u.owner === playerId) u.hp = 0;
      const b = w.buildings.get(id);
      if (b && b.owner === playerId) {
        // Un cimiento sin terminar devuelve lo que falta por construir.
        if (b.progress < 1) w.refund(playerId, scaleCost(buildingCost(b.type, w.techsOf(playerId)), 1 - b.progress));
        b.hp = 0;
      }
    }
  }

  // ---------- Vistas para la red ----------

  playerViews(): PlayerView[] {
    return [...this.world.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      faction: p.faction,
      connected: p.connected,
    }));
  }

  /** Avisos pendientes de un jugador (y los borra). */
  takeNotices(playerId: number): string[] {
    const p = this.world.players.get(playerId);
    if (!p || p.notices.length === 0) return [];
    const out = p.notices;
    p.notices = [];
    return out;
  }

  nodeViews(): NodeView[] {
    return [...this.world.nodes.values()].map(nodeView);
  }

  /** Resultado de cada jugador (para la pantalla final). */
  summary(): PlayerSummary[] {
    const w = this.world;
    return [...w.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      faction: p.faction,
      gathered: p.gathered,
      units: [...w.units.values()].filter((u) => u.owner === p.id).length,
      buildings: [...w.buildings.values()].filter((b) => b.owner === p.id && b.progress >= 1).length,
      kills: p.kills,
      lost: p.lost,
      era: p.era,
      glory: gloryOf(w, p.id),
      conquered: p.conquered,
      defeated: p.defeated,
    }));
  }

  unitViews(): UnitView[] {
    return [...this.world.units.values()].map((u) => unitView(u, this.world.tick));
  }

  /** Edificios; la cola, el punto de reunión y la falta de casas solo los ve el dueño. */
  buildingViews(playerId: number): BuildingView[] {
    return [...this.world.buildings.values()].map((b) => buildingView(b, b.owner === playerId));
  }

  /** Nodos modificados desde la última llamada (y los limpia). */
  takeNodeChanges(): { changed: NodeView[]; removed: number[] } {
    const w = this.world;
    const changed: NodeView[] = [];
    for (const id of w.changedNodes) {
      const n = w.nodes.get(id);
      if (n) changed.push(nodeView(n));
    }
    const removed = [...w.removedNodes];
    w.changedNodes.clear();
    w.removedNodes.length = 0;
    return { changed, removed };
  }

  economyOf(playerId: number): EconomyView {
    const w = this.world;
    const p = w.players.get(playerId);
    const workers: EconomyView['workers'] = { idle: 0, other: 0, food: 0, wood: 0, stone: 0, metal: 0 };
    for (const u of w.units.values()) {
      if (u.owner !== playerId || u.type !== 'worker') continue;
      if (u.task?.kind === 'gather') workers[u.task.resource]++;
      else if (!u.task && u.state === 'idle') workers.idle++;
      else workers.other++;
    }
    return {
      resources: p ? { ...p.resources } : { food: 0, wood: 0, stone: 0, metal: 0 },
      ...w.popOf(playerId),
      workers,
      perMinute: w.perMinute(playerId),
    };
  }
}

/** Cuánto se sigue informando el último golpe (pasos). */
const STRIKE_MEMORY = 100;

function unitView(u: Unit, tick: number): UnitView {
  const v: UnitView = {
    id: u.id,
    owner: u.owner,
    type: u.type,
    x: round2(u.x),
    y: round2(u.y),
    hp: Math.ceil(u.hp),
    state: u.state,
  };
  if (u.path.length > 0) v.walk = 1;
  if (u.task?.kind === 'gather') v.task = u.task.resource;
  if (u.task && u.task.kind !== 'gather') v.targetId = u.task.targetId;
  if (u.carryType && u.carryAmount > 0) {
    v.carryType = u.carryType;
    v.carryAmount = u.carryAmount;
  }
  if (u.crew > 1) v.crew = u.crew;
  if (u.morale < 100) v.morale = Math.max(0, Math.floor(u.morale / 10) * 10);
  if (u.routing > 0) v.rout = 1;
  if (u.buff) v.buff = u.buff;
  const rank = rankOf(u.kills);
  if (rank) v.rank = rank;
  if (u.guard) v.guard = 1;
  if (tires(u) && u.stamina < 100) v.st = Math.floor(u.stamina / 5) * 5;
  if (u.climb > 0) v.cl = 1;
  if (u.docked) v.dk = 1;
  v.fc = (Math.round(Math.atan2(u.fy, u.fx) / (Math.PI / 4)) + 8) % 8;
  // Último golpe (si fue en los últimos 10 s): el cliente anima el impacto en ese instante.
  if (Number.isFinite(u.lastStrike) && tick - u.lastStrike <= STRIKE_MEMORY) v.sk = u.lastStrike;
  if (u.reg) v.rg = u.reg;
  if (Number.isFinite(u.ammo)) v.am = Math.round((100 * u.ammo) / AMMO);
  if (u.down > 0) v.dn = 1;
  if (u.wall) v.sw = 1;
  if (u.routs >= SHATTER_AFTER) v.sh = 1;
  // Battle Engine 2.0: cohesion (in steps of 10, so it does not resend the unit every step), flags and formation.
  if (u.cohesion < 100) v.co = Math.max(0, Math.floor(u.cohesion / 10) * 10);
  const tf = tacticalFlags(u) | (u.passUntil > tick && u.down === 0 && u.routing === 0 ? TACTICAL_FLAGS.charging : 0);
  if (tf) v.tf = tf;
  if (u.formation !== 'line') v.fm = u.formation;
  if (isHero(u)) v.cd = [Math.max(0, Math.ceil((u.ready.inspire - tick) / TICK_RATE)), Math.max(0, Math.ceil((u.ready.hold - tick) / TICK_RATE))];
  return v;
}

/** Vista de un edificio. `includePrivate`: cola, punto de reunión y falta de casas (solo para el dueño). */
export function buildingView(b: Building, includePrivate: boolean): BuildingView {
  const v: BuildingView = {
    id: b.id,
    owner: b.owner,
    type: b.type,
    tx: b.tx,
    ty: b.ty,
    hp: Math.ceil(b.hp),
    progress: Math.round(b.progress * 1000) / 1000,
  };
  if (BUILDING_DEFS[b.type].field) v.stock = Math.ceil(b.stock);
  if (includePrivate) {
    if (b.queue.length > 0)
      v.queue = b.queue.map((q) => ({ ...(q.tech ? { tech: q.tech } : { unit: q.unit }), progress: Math.round(q.progress * 100) / 100 }));
    if (b.rally) v.rally = { x: round2(b.rally.x), y: round2(b.rally.y) };
    if (b.needsHouses) v.needsHouses = 1;
  }
  return v;
}

function nodeView(n: ResourceNode): NodeView {
  return { id: n.id, type: n.type, tx: n.tx, ty: n.ty, amount: n.amount };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
