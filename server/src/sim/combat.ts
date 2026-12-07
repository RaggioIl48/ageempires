// Combate sencillo de explicar:
//   daño = ataque × ventaja de tipo − armadura (mínimo 1)
// Cuerpo a cuerpo hay que tocar al objetivo; a distancia basta con tenerlo
// dentro del alcance. Las unidades militares quietas atacan solas a los
// enemigos que ven (primero a quien puede pelear, luego trabajadores y al
// final edificios). El Centro Urbano y las torres disparan a los enemigos
// cercanos. A los aviones solo los alcanzan los ataques a distancia.

import { BUILDING_DEFS, SHIELD_WALL_ARMOR, CHARGE_READY_SEC, CHARGE_THROUGH_TILES, FLANK_DAMAGE, MELEE_REACH, REAR_DAMAGE, ROUTING_DAMAGE, TICK_RATE, UNIT_DEFS, ELEV_RANGE_PER_LEVEL, CLIMB_DAMAGE_DEALT, CLIMB_DAMAGE_TAKEN, WALL_COVER, FATIGUE_CHARGE, FATIGUE_MELEE_HIT, FATIGUE_RANGED_HIT, GUARD_ENGAGE, GUARD_LEASH, ENGAGE_NEAR, MOVING_FIRE_SLOW, RANK_DAMAGE, SPEAR_BRACE_DAMAGE, SKIRMISH_DIST, SKIRMISH_STEP, SKIRMISH_MAX, SKIRMISH_WINDOW, REGIMENT_JOIN, rankOf, type AttackDef, type Category } from '../../../shared/data.ts';
import { canHitAir, chargeOf, damage } from '../../../shared/stats.ts';
import { elevationDamage } from '../../../shared/terrain.ts';
import { isEnemy } from './diplomacy.ts';
import { stopWork } from './gather.ts';
import { deathMorale, flankSide, hitMorale, isRouting } from './morale.ts';
import { buffArmor, buffDamage } from './general.ts';
import { fatigueOf, spend } from './fatigue.ts';
import { clearLine, pathBudgetLeft, pathToPoint, pathToRect } from './pathfinding.ts';
import { distanceToRect, type Building, type Point, type Unit, type World } from './world.ts';
import { chargeImpact, inForest, launch } from './projectiles.ts';
import { logCombat } from './combatlog.ts';
import { contactSector, contactSlots, sectorDirection, type ContactSlots } from './contact.ts';
import { COHESION, CONTACT, TEMPO } from '../../../shared/tactics.ts';
import { inStrikeArc, turnToward, turnsSlowly } from './facing.ts';
import { chargeSlope, cohesionMeleeTaken, formationOf, isBraced, shake, wallCovers } from './tactics.ts';

export type Target = { kind: 'unit'; unit: Unit } | { kind: 'building'; building: Building };

export function targetOf(world: World, id: number): Target | null {
  const unit = world.units.get(id);
  if (unit && unit.hp > 0) return { kind: 'unit', unit };
  const building = world.buildings.get(id);
  if (building && building.hp > 0) return { kind: 'building', building };
  return null;
}

function ownerOf(t: Target): number {
  return t.kind === 'unit' ? t.unit.owner : t.building.owner;
}

/** Cuadrícula de unidades para buscar vecinos rápido (se rehace en cada paso). */
export class UnitGrid {
  static readonly CELL = 4;
  private cells = new Map<number, Unit[]>();
  constructor(world: World) {
    for (const u of world.units.values()) {
      const k = this.key(Math.floor(u.x / UnitGrid.CELL), Math.floor(u.y / UnitGrid.CELL));
      let c = this.cells.get(k);
      if (!c) this.cells.set(k, (c = []));
      c.push(u);
    }
  }
  private key(cx: number, cy: number): number {
    return cy * 10_000 + cx;
  }
  /** Unidades vivas a distancia ≤ r de (x, y). (Un arreglo: mucho más rápido que un generador.) */
  near(x: number, y: number, r: number): Unit[] {
    const c = UnitGrid.CELL, r2 = r * r, out: Unit[] = [];
    const cx1 = Math.floor((x + r) / c), cy1 = Math.floor((y + r) / c);
    for (let cy = Math.floor((y - r) / c); cy <= cy1; cy++)
      for (let cx = Math.floor((x - r) / c); cx <= cx1; cx++) {
        const list = this.cells.get(this.key(cx, cy));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const u = list[i], dx = u.x - x, dy = u.y - y;
          if (u.hp > 0 && dx * dx + dy * dy <= r2) out.push(u);
        }
      }
    return out;
  }
}

/** Orden de atacar (del jugador o elegida por la propia unidad). */
export function assignAttack(u: Unit, targetId: number, auto = false): void {
  u.walking = false; // a la carga se va corriendo
  u.task = { kind: 'attack', targetId, auto };
  u.state = 'attacking';
  u.path = [];
  u.chaseGoal = null;
  u.repathIn = 0;
}

/**
 * Mejor objetivo enemigo cerca: gana el de menor "puntaje" = distancia +
 * penalización (trabajadores +3, edificios +6). Así se prioriza a quien pelea.
 */
export function findTarget(
  world: World,
  grid: UnitGrid,
  owner: number,
  x: number,
  y: number,
  radius: number,
  unitsOnly = false,
  hitsAir = false,
  buildingsOnly = false,
  crowd?: Map<number, number>,
): Target | null {
  let best: Target | null = null;
  let bestScore = Infinity;
  if (!buildingsOnly)
  for (const o of grid.near(x, y, radius)) {
    if (!isEnemy(world, owner, o.owner)) continue;
    if (!hitsAir && world.statsOf(o).flies) continue;
    const score = Math.hypot(o.x - x, o.y - y) + (o.type === 'worker' ? 3 : 0) + (crowd?.get(o.id) ?? 0) * CROWD_PENALTY;
    if (score < bestScore) {
      bestScore = score;
      best = { kind: 'unit', unit: o };
    }
  }
  if (!unitsOnly)
    for (const b of world.buildings.values()) {
      if (!isEnemy(world, owner, b.owner)) continue;
      const d = distanceToRect(x, y, b.tx, b.ty, b.size);
      if (d <= radius && d + 6 < bestScore) {
        bestScore = d + 6;
        best = { kind: 'building', building: b };
      }
    }
  return best;
}

/** Distancia de un punto al objetivo (al centro de la unidad o al borde del edificio). */
function distanceTo(x: number, y: number, t: Target): number {
  return t.kind === 'unit'
    ? Math.hypot(t.unit.x - x, t.unit.y - y)
    : distanceToRect(x, y, t.building.tx, t.building.ty, t.building.size);
}

/** ¿Alcanza a golpear? Cuerpo a cuerpo: contacto; a distancia: dentro del alcance. */
function inAttackRange(x: number, y: number, attack: AttackDef, t: Target): boolean {
  const d = distanceTo(x, y, t);
  if (attack.type === 'ranged') return d <= attack.range + (t.kind === 'unit' ? 0.5 : 0);
  return d <= (t.kind === 'unit' ? MELEE_REACH : 0.8);
}

function categoryOf(t: Target, world: World): Category {
  return t.kind === 'unit' ? world.statsOf(t.unit).category : 'building';
}

function centerOf(t: Target): Point {
  return t.kind === 'unit'
    ? { x: t.unit.x, y: t.unit.y }
    : { x: t.building.tx + t.building.size / 2, y: t.building.ty + t.building.size / 2 };
}

/** Aplica un golpe. `from` es la posición del atacante (para dibujar flechas). */
export function strike(world: World, owner: number, attack: AttackDef, cat: Category, from: Point, t: Target, attacker?: Unit): void {
  let armor = t.kind === 'unit' ? world.statsOf(t.unit).armor : BUILDING_DEFS[t.building.type].armor;
  if (t.kind === 'unit') {
    // Sobre la propia muralla, las almenas cubren de las flechas.
    const cover = attack.type === 'ranged' && world.onWall(t.unit) === 1 ? WALL_COVER : 0;
    // Muro de escudos: armadura extra cuerpo a cuerpo, solo hacia su frente (Battle Engine 2.0).
    const wall = attack.type === 'melee' && wallCovers(t.unit, from.x, from.y) ? SHIELD_WALL_ARMOR : 0;
    const extra = buffArmor(t.unit) + Math.max(0, rankOf(t.unit.kills) - 1) + cover + wall;
    if (extra) armor = { melee: armor.melee + extra, ranged: armor.ranged + extra };
  }
  const as = attacker ? world.statsOf(attacker) : undefined;
  const tw = t.kind === 'unit' ? world.statsOf(t.unit).weapon : undefined;
  // De qué lado llega el golpe: de frente (0), de costado (1) o por la espalda (2).
  const side: 0 | 1 | 2 = t.kind === 'unit' && attacker ? flankSide(t.unit, attacker.x, attacker.y) : 0;
  // El muro de lanzas solo protege de frente: por el costado o la espalda, la caballería entra igual.
  const twHit = tw === 'spear' && cat === 'cavalry' && side !== 0 ? undefined : tw;
  let dmg = damage(attack, cat, categoryOf(t, world), armor, as?.bonus, as?.weapon, twHit);
  if (attacker && attacker.buff === 1) dmg = Math.round(dmg * buffDamage(attacker));
  // Veteranía: cada rango pega un poco más y el veterano de rango 2+ tiene más armadura.
  if (attacker && attacker.kills) dmg = Math.round(dmg * (1 + RANK_DAMAGE * rankOf(attacker.kills)));
  // Cansancio: pega más flojo, y cada golpe cansa.
  if (attacker) {
    dmg = Math.max(1, Math.round(dmg * fatigueOf(attacker.stamina).attack));
    spend(attacker, attack.type === 'melee' ? FATIGUE_MELEE_HIT : FATIGUE_RANGED_HIT);
  }
  // Colinas: de arriba hacia abajo se pega más fuerte (y al revés, menos).
  {
    const c = centerOf(t);
    const hFrom = attacker ? world.unitHeight(attacker) : world.heightAt(from.x, from.y);
    const hTo = t.kind === 'unit' ? world.unitHeight(t.unit) : world.heightAt(c.x, c.y);
    const elev = elevationDamage(hFrom, hTo);
    if (elev !== 1 && t.kind === 'unit') logCombat(world, elev > 1 ? 'terrain.elevUp' : 'terrain.elevDown');
    dmg = Math.max(1, Math.round(dmg * elev));
  }
  // Asedio: el que trepa por la escala pega poco y queda expuesto.
  if (attacker && world.onWall(attacker) === 2) dmg = Math.max(1, Math.round(dmg * CLIMB_DAMAGE_DEALT));
  if (t.kind === 'unit' && world.onWall(t.unit) === 2) dmg = Math.round(dmg * CLIMB_DAMAGE_TAKEN);
  // Flancos (Attila): cuerpo a cuerpo de costado o por la espalda hace más daño; el que huye recibe más.
  if (t.kind === 'unit') {
    if (attack.type === 'melee') dmg = Math.round(dmg * (side === 2 ? REAR_DAMAGE : side === 1 ? FLANK_DAMAGE : 1));
    if (attack.type === 'melee' && side) logCombat(world, `hit.${owner}.${side === 2 ? 'rear' : 'flank'}`);
    if (isRouting(t.unit)) dmg = Math.round(dmg * ROUTING_DAMAGE);
    // Formación: cuánto recibe cuerpo a cuerpo (Battle Engine 2.0, shared/tactics.ts).
    if (attack.type === 'melee') dmg = Math.max(1, Math.round(dmg * formationOf(t.unit).meleeTaken * cohesionMeleeTaken(t.unit)));
    // Cohesión: atacado desde varios ángulos pierde el orden.
    if (attack.type === 'melee' && side) shake(t.unit, side === 2 ? COHESION.rearHit : COHESION.flankHit);
  }
  if (attacker && !turnsSlowly(attacker)) {
    // Siege engines and workers face what they hit at once (soldiers turn over time: facing.ts).
    // Quien golpea mira a su objetivo.
    const c = centerOf(t), dx = c.x - attacker.x, dy = c.y - attacker.y, d = Math.hypot(dx, dy);
    if (d > 1e-6) [attacker.fx, attacker.fy] = [dx / d, dy / d];
  }
  // Carga: la caballería cuerpo a cuerpo que lleva un rato sin pelear golpea más fuerte la primera vez.
  let charge = false;
  // En el bosque no se puede cargar (los árboles rompen la carrera).
  const forest = attacker && t.kind === 'unit' && (inForest(world, attacker.x, attacker.y) || inForest(world, t.unit.x, t.unit.y));
  if (attacker && !forest && cat === 'cavalry' && attack.type === 'melee' && world.tick - attacker.lastStrike >= CHARGE_READY_SEC * TICK_RATE) {
    spend(attacker, FATIGUE_CHARGE);
    if (tw === 'spear' && side === 0 && t.kind === 'unit' && isBraced(t.unit)) {
      // De frente contra las lanzas preparadas (quietas, en orden, mirando al enemigo): la carga se clava. Sin bonificación, y el jinete sale herido.
      attacker.hp -= SPEAR_BRACE_DAMAGE;
      logCombat(world, `charge.${owner}.braced`);
      world.events.push({ k: 'hit', x: attacker.x, y: attacker.y });
    } else {
      // Pendiente (Battle Engine 2.0): cuesta abajo la carga pega más; cuesta arriba pierde impulso.
      const slope = t.kind === 'unit' ? chargeSlope(world.unitHeight(attacker) - world.unitHeight(t.unit)) : 1;
      if (slope !== 1) logCombat(world, slope > 1 ? 'terrain.chargeDownhill' : 'terrain.chargeUphill');
      dmg = Math.round(dmg * (1 + (chargeOf(world.factionOf(owner)) - 1) * slope));
      charge = true;
      logCombat(world, `charge.${owner}.hit`);
      if (t.kind === 'unit') shake(t.unit, COHESION.chargeHit * slope);
    }
  }
  if (attacker) attacker.lastStrike = world.tick;
  // De dónde vino el golpe (para que el cliente haga caer al muerto hacia el lado correcto).
  if (attacker && t.kind === 'unit') {
    const a = Math.atan2(t.unit.y - attacker.y, t.unit.x - attacker.x);
    t.unit.hitFrom = (Math.round((a / (Math.PI * 2)) * 16) + 16) % 16;
    t.unit.hitHeavy = charge || cat === 'siege' || (cat === 'cavalry' && attack.type === 'melee');
  }
  const at = centerOf(t);
  // Flechas, jabalinas, piedras y balas vuelan: el daño se aplica al caer (projectiles.ts).
  if (attack.type === 'ranged' && t.kind === 'unit' && attacker) {
    const shot = launch(world, owner, attacker, t.unit, dmg);
    if (shot) {
      const look = UNIT_DEFS[attacker.type].shot;
      world.events.push({ k: 'shot', x1: from.x, y1: from.y, x2: shot.x, y2: shot.y, s: look === 'bullet' ? 1 : 0, ms: shot.ticks * (1000 / TICK_RATE) });
      notifyVictim(world, t);
      return;
    }
  }
  const before = t.kind === 'unit' ? t.unit.hp : t.building.hp;
  if (t.kind === 'unit') {
    t.unit.hp -= dmg;
    logCombat(world, `dmg.${owner}.${charge ? 'charge' : attack.type}`, dmg);
    hitMorale(world, t.unit, dmg, side, owner, attack.type === 'melee');
    if (attacker) splash(world, owner, attacker, t.unit, dmg);
  } else {
    t.building.hp -= dmg;
    // Quién golpeó la capital por última vez (si cae, la conquistó él).
    if (t.building.type === 'town_center') {
      const victim = world.players.get(t.building.owner);
      if (victim && owner !== victim.id) victim.capitalHitBy = owner;
    }
  }
  // Estadística: quién dio el golpe final.
  if (before > 0 && before - dmg <= 0) {
    const p = world.players.get(owner);
    if (p) p.kills++;
    if (attacker && t.kind === 'unit') {
      const before = rankOf(attacker.kills);
      attacker.kills++;
      if (rankOf(attacker.kills) > before) world.events.push({ k: 'rank', x: attacker.x, y: attacker.y, r: rankOf(attacker.kills) });
    }
  }
  // Choque de la carga: derriba, empuja y arrolla (projectiles.ts).
  if (charge && attacker && t.kind === 'unit') {
    chargeImpact(world, attacker, t.unit, dmg);
    chargeThrough(world, attacker, t.unit);
  }
  if (attack.type === 'ranged') {
    const look = attacker ? UNIT_DEFS[attacker.type].shot : undefined;
    world.events.push({ k: 'shot', x1: from.x, y1: from.y, x2: at.x, y2: at.y, s: look === 'bullet' ? 1 : look === 'shell' ? 2 : 0 });
  }
  else world.events.push({ k: 'hit', x: at.x, y: at.y, ...(charge ? { c: 1 as const } : {}), ...(side ? { fl: side } : {}) });

  notifyVictim(world, t);
  // Una unidad militar quieta que recibe un golpe responde.
  if (attacker && t.kind === 'unit' && t.unit.hp > 0 && !t.unit.task && t.unit.state === 'idle' && t.unit.type !== 'worker' && !isRouting(t.unit) && !UNIT_DEFS[t.unit.type].buildingsOnly && !UNIT_DEFS[t.unit.type].docks && !UNIT_DEFS[t.unit.type].heals)
    assignAttack(t.unit, attacker.id, true);
}

/**
 * Piedras del mangonel: además del blanco, golpean a los enemigos que están a su lado (una parte
 * del daño). Por eso conviene contra bloques apretados de infantería y arqueros.
 */
function splash(world: World, owner: number, attacker: Unit, target: Unit, dmg: number): void {
  const sp = UNIT_DEFS[attacker.type].splash;
  if (!sp) return;
  const hit = Math.max(1, Math.round(dmg * sp.share));
  for (const o of world.units.values()) {
    if (o === target || o.hp <= 0 || UNIT_DEFS[o.type].flies || !isEnemy(world, owner, o.owner)) continue;
    if ((o.x - target.x) ** 2 + (o.y - target.y) ** 2 > sp.radius * sp.radius) continue;
    const before = o.hp;
    o.hp -= hit;
    logCombat(world, `dmg.${owner}.splash`, hit);
    hitMorale(world, o, hit, 0, owner, false);
    if (before > 0 && o.hp <= 0) {
      const p = world.players.get(owner);
      if (p) p.kills++;
    }
  }
}

/** Aviso para el atacado (como mucho uno cada 15 segundos). */
function notifyVictim(world: World, t: Target): void {
  const victim = world.players.get(ownerOf(t));
  if (victim && world.tick - victim.lastAttackNotice > 150) {
    victim.lastAttackNotice = world.tick;
    world.notify(victim.id, 'You are under attack!');
  }
}

/** Intervalo (pasos) entre búsquedas automáticas de objetivo, repartido por id. */
const SCAN_EVERY = 5;
/** Pasos entre recálculos del camino de persecución. */
const REPATH_TICKS = 5;

export function updateCombat(world: World, dt: number): void {
  const grid = new UnitGrid(world);

  const crowd = crowdMap(world);
  const slots = keepContacts(world);
  slots.cover = closedSides(world, grid);
  // Regimientos con alguien peleando: los demás soldados del regimiento salen a ayudar (ver REGIMENT_JOIN).
  const regFight = new Set<number>();
  for (const u of world.units.values()) if (u.reg && u.hp > 0 && u.task?.kind === 'attack') regFight.add(u.reg);
  for (const u of world.units.values()) {
    if (u.cooldown > 0) u.cooldown = Math.max(0, u.cooldown - dt);
    if (isRouting(u)) continue; // huyendo no pelea
    if (u.down > 0) continue; // derribado por una carga: todavía en el suelo
    if (UNIT_DEFS[u.type].docks || UNIT_DEFS[u.type].heals) continue; // la torre de asedio y los monjes no pelean
    // Sin munición: el tirador deja de tirar (la recupera cerca de un edificio propio).
    if (u.ammo <= 0) {
      if (u.task?.kind === 'attack') stopWork(u);
      continue;
    }
    const stats = world.statsOf(u);
    const onlyBuildings = UNIT_DEFS[u.type].buildingsOnly === true;
    const holding = u.guard || u.hold;

    // Hostigamiento: los arqueros retroceden si un enemigo cuerpo a cuerpo se les viene encima.
    if ((world.tick + u.id) % SCAN_EVERY === 0 && skirmish(world, grid, u, stats)) continue;
    // Militares quietos: buscan enemigos a la vista (en modo guardia, solo los que llegan cerca).
    const hitsAir = canHitAir(stats.attack);
    // Atacar-moviendo: también busca mientras marcha hacia su puesto.
    const scanning = !u.task && (u.state === 'idle' || (u.amove !== null && u.state === 'moving'));
    if (scanning && stats.category !== 'worker' && (world.tick + u.id) % SCAN_EVERY === 0) {
      let scan = holding ? (stats.attack.type === 'ranged' ? stats.attack.range + 0.5 : GUARD_ENGAGE) : stats.sight;
      // Un regimiento pelea entero (Total War): si un compañero ya pelea, busca enemigos más allá de su
      // propia vista. Antes, los que no veían al enemigo se quedaban mirando cómo caían los de adelante.
      if (!holding && u.reg && regFight.has(u.reg)) scan = Math.max(scan, stats.sight + REGIMENT_JOIN);
      const t = findTarget(world, grid, u.owner, u.x, u.y, scan, false, hitsAir, onlyBuildings, crowd);
      if (t) {
        assignAttack(u, t.kind === 'unit' ? t.unit.id : t.building.id, true);
        if (t.kind === 'unit') crowd.set(t.unit.id, (crowd.get(t.unit.id) ?? 0) + 1);
      }
    }
    // Orden de mover simple: dispara en marcha y traba combate con quien se le pegue.
    if (!u.task && u.state === 'moving' && u.amove === null && stats.category !== 'worker' && !holding && !onlyBuildings)
      marching(world, grid, u, stats, hitsAir, crowd);
    if (u.task?.kind !== 'attack') continue;

    let t = targetOf(world, u.task.targetId);
    if (t && !isEnemy(world, u.owner, ownerOf(t))) t = null;
    if (t && t.kind === 'unit' && !hitsAir && world.statsOf(t.unit).flies) t = null;
    if (t && t.kind === 'unit' && onlyBuildings) t = null;
    // Si lo eligió sola, lo deja si se aleja demasiado (no persigue por todo el mapa).
    if (t && u.task.auto && distanceTo(u.x, u.y, t) > stats.sight + 3) t = null;
    // Si la pelea le salió al paso en plena marcha, no se aparta mucho del camino.
    if (t && u.task.auto && u.resume && distanceTo(u.x, u.y, t) > nearRadius(stats) + 2.5) t = null;
    // En modo guardia no se aleja de su puesto: vuelve a él.
    if (t && u.task.auto && holding && u.post && Math.hypot(u.x - u.post.x, u.y - u.post.y) > GUARD_LEASH) {
      backToPost(world, u);
      continue;
    }
    if (!t) {
      // Objetivo muerto o perdido: si es militar, busca otro cerca; si no, queda libre.
      const scan = holding ? (stats.attack.type === 'ranged' ? stats.attack.range + 0.5 : GUARD_ENGAGE) : u.resume ? nearRadius(stats) + 1 : stats.sight;
      const next =stats.category !== 'worker' ? findTarget(world, grid, u.owner, u.x, u.y, scan, false, hitsAir, onlyBuildings, crowd) : null;
      if (next) {
        assignAttack(u, next.kind === 'unit' ? next.unit.id : next.building.id, true);
        if (next.kind === 'unit') crowd.set(next.unit.id, (crowd.get(next.unit.id) ?? 0) + 1);
      } else if (holding && u.post && Math.hypot(u.x - u.post.x, u.y - u.post.y) > 0.8) backToPost(world, u);
      else stopWork(u);
      continue;
    }

    // Atravesando la línea tras una carga: sigue de largo; después da la vuelta y vuelve a cargar.
    if (u.passUntil > world.tick) continue;
    if (inAttackRange(u.x, u.y, withHeight(world, stats.attack, u, t), t)) {
      u.path = [];
      u.chaseGoal = null;
      // Combat width: melee needs a free contact slot on the victim (contact.ts).
      if (stats.attack.type === 'melee' && t.kind === 'unit' && !slots.claim(u, t.unit)) {
        noSlot(world, grid, u, stats, hitsAir, onlyBuildings, slots, crowd, dt);
        continue;
      }
      if (face(u, centerOf(t), slots, dt) && u.cooldown <= 0) {
        strike(world, u.owner, stats.attack, stats.category, u, t, u);
        u.cooldown = interval(stats.attack, t.kind === 'unit' ? t.unit : null);
      }
      continue;
    }
    // Trabado: no llega a su objetivo pero tiene un enemigo pegado. Pelea con ese (como en Total War, se
    // traba con lo que tiene delante) en vez de quedarse parado contra la línea. Si el objetivo lo eligió
    // el jugador, lo conserva: cuando el de delante cae o se aparta, sigue hacia él.
    if (stats.attack.type === 'melee' && !onlyBuildings) {
      const blocker = contactEnemy(world, grid, u, hitsAir, slots);
      if (blocker && slots.claim(u, blocker)) {
        if (u.task.auto) assignAttack(u, blocker.id, true);
        u.path = [];
        u.chaseGoal = null;
        if (face(u, blocker, slots, dt) && u.cooldown <= 0) {
          strike(world, u.owner, stats.attack, stats.category, u, { kind: 'unit', unit: blocker }, u);
          u.cooldown = interval(stats.attack, blocker);
        }
        continue;
      }
    }
    // Battle Engine 2.0: braced spearmen and shield walls holding their line wait for the enemy to
    // reach them instead of stepping out (the rank is what protects them). A direct order still sends them.
    if (holding && u.task.auto && (isBraced(u) || u.wall)) continue;
    chase(world, u, t);
  }

  // Edificios que disparan (Centro Urbano y torres).
  for (const b of world.buildings.values()) {
    const def = BUILDING_DEFS[b.type];
    if (!def.attack || b.progress < 1) continue;
    if (b.cooldown > 0) b.cooldown = Math.max(0, b.cooldown - dt);
    if (b.cooldown > 0) continue;
    const cx = b.tx + b.size / 2, cy = b.ty + b.size / 2;
    // Alcance medido desde el borde del edificio.
    const t = findTarget(world, grid, b.owner, cx, cy, def.attack.range + b.size / 2 + Math.max(0, world.heightAt(cx, cy)) * ELEV_RANGE_PER_LEVEL, true, true);
    if (!t) continue;
    strike(world, b.owner, def.attack, 'building', { x: cx, y: cy - 1 }, t);
    b.cooldown = def.attack.cooldown;
  }
}

/** Desde lo alto se dispara más lejos: alcance extra por cada nivel por encima del objetivo. */
export function withHeight(world: World, attack: AttackDef, u: Point, t: Target): AttackDef {
  if (attack.type !== 'ranged') return attack;
  const c = centerOf(t);
  const hu = 'owner' in u ? world.unitHeight(u as Unit) : world.heightAt(u.x, u.y);
  const ht = t.kind === 'unit' ? world.unitHeight(t.unit) : world.heightAt(c.x, c.y);
  const up = hu - ht;
  return up > 0 ? { ...attack, range: attack.range + up * ELEV_RANGE_PER_LEVEL } : attack;
}

/** Cuánto "cuesta" elegir a un enemigo que ya pelea con otros (evita que todos se amontonen sobre uno). */
const CROWD_PENALTY = 1.3;

/** Cuántos atacan a cada unidad ahora mismo. */
function crowdMap(world: World): Map<number, number> {
  const m = new Map<number, number>();
  for (const u of world.units.values()) if (u.task?.kind === 'attack') m.set(u.task.targetId, (m.get(u.task.targetId) ?? 0) + 1);
  return m;
}

/**
 * Orden de atacar a una unidad (Total War): como dos regimientos que chocan, cada soldado toma
 * al enemigo más cercano de ESA formación (los que están a menos de 6 casillas del elegido),
 * repartiéndose para que no se amontonen todos sobre uno.
 */
export function spreadAttack(world: World, attackers: Unit[], target: Unit): void {
  const cands = [target];
  for (const o of world.units.values())
    if (o !== target && o.owner === target.owner && o.hp > 0 && (o.x - target.x) ** 2 + (o.y - target.y) ** 2 <= 36 && (o.type !== 'worker' || target.type === 'worker'))
      cands.push(o);
  const cap = Math.max(1, Math.ceil(attackers.length / cands.length));
  const load = new Map<number, number>();
  const order = [...attackers].sort((a, b) => (a.x - target.x) ** 2 + (a.y - target.y) ** 2 - ((b.x - target.x) ** 2 + (b.y - target.y) ** 2));
  for (const u of order) {
    let best = target, bestScore = Infinity;
    for (const c of cands) {
      const n = load.get(c.id) ?? 0;
      if (n >= cap) continue;
      const s = Math.hypot(c.x - u.x, c.y - u.y) + n * CROWD_PENALTY * 2;
      if (s < bestScore) [bestScore, best] = [s, c];
    }
    load.set(best.id, (load.get(best.id) ?? 0) + 1);
    u.hold = false;
    assignAttack(u, best.id);
  }
}

/** Radio en el que una tropa en marcha traba combate con un enemigo que se le pega. */
function nearRadius(stats: ReturnType<World['statsOf']>): number {
  return Math.max(GUARD_ENGAGE, stats.sight * ENGAGE_NEAR);
}

/**
 * Marchando (orden de mover simple, sin atacar-moviendo):
 * - Los tiradores (arqueros, jinetes arqueros, honderos…) disparan sin detenerse al enemigo más
 *   cercano que tengan a tiro mientras dure la marcha. A pie recargan algo más lento.
 * - Los cuerpo a cuerpo traban combate si un enemigo militar se les pega (ENGAGE_NEAR de su
 *   visión); al terminar la pelea siguen hacia su destino (u.resume, ver orders.ts).
 */
function marching(world: World, grid: UnitGrid, u: Unit, stats: ReturnType<World['statsOf']>, hitsAir: boolean, crowd: Map<number, number>): void {
  if (u.passUntil > world.tick || u.climb > 0) return;
  if (stats.attack.type === 'ranged') {
    if (stats.category === 'siege' || u.cooldown > 0 || u.ammo <= 0) return;
    const reach = stats.attack.range + 0.5 + Math.max(0, world.unitHeight(u)) * ELEV_RANGE_PER_LEVEL;
    const t = findTarget(world, grid, u.owner, u.x, u.y, reach, true, hitsAir, false, crowd);
    if (!t || t.kind !== 'unit' || !inAttackRange(u.x, u.y, withHeight(world, stats.attack, u, t), t)) return;
    const [fx, fy] = [u.fx, u.fy];
    strike(world, u.owner, stats.attack, stats.category, u, t, u);
    [u.fx, u.fy] = [fx, fy]; // sigue mirando hacia donde marcha
    u.cooldown = interval(stats.attack, t.unit) * (stats.category === 'cavalry' ? 1 : MOVING_FIRE_SLOW);
    crowd.set(t.unit.id, (crowd.get(t.unit.id) ?? 0) + 1);
    return;
  }
  if ((world.tick + u.id) % SCAN_EVERY !== 0) return;
  const r = nearRadius(stats);
  const to = u.path[u.path.length - 1];
  let foe: Unit | null = null, best = r * r;
  for (const o of grid.near(u.x, u.y, r)) {
    if (!isEnemy(world, u.owner, o.owner) || o.type === 'worker' || isRouting(o)) continue;
    if (!hitsAir && world.statsOf(o).flies) continue;
    // An enemy it is being ordered away from: it does not turn back to fight it (Battle Engine 2.0).
    if (to && (to.x - u.x) * (o.x - u.x) + (to.y - u.y) * (o.y - u.y) < 0) continue;
    const d = (o.x - u.x) ** 2 + (o.y - u.y) ** 2;
    if (d < best) [best, foe] = [d, o];
  }
  if (!foe) return;
  assignAttack(u, foe.id, true);
  u.resume = to ? { x: to.x, y: to.y } : null;
  crowd.set(foe.id, (crowd.get(foe.id) ?? 0) + 1);
}

/** Modo guardia: vuelve a su puesto. */
function backToPost(world: World, u: Unit): void {
  stopWork(u);
  const p = u.post!;
  u.path = clearLine(world, u, p) ? [p] : (pathToPoint(world, u, p.x, p.y) ?? []);
  u.state = u.path.length ? 'moving' : 'idle';
}

/**
 * Hostigamiento (Total War): un arquero (o jinete arquero) que no está en modo guardia y no
 * recibió una orden directa retrocede si un enemigo cuerpo a cuerpo está por alcanzarlo.
 * Devuelve true si retrocedió.
 */
function skirmish(world: World, grid: UnitGrid, u: Unit, stats: ReturnType<World['statsOf']>): boolean {
  if (stats.attack.type !== 'ranged' || stats.category === 'siege' || stats.category === 'building' || u.guard || u.hold) return false;
  if (u.task && !(u.task.kind === 'attack' && u.task.auto)) return false; // el jugador le ordenó atacar: obedece
  if (world.tick < u.skirmishUntil || u.state === 'moving') return false;
  // Límite: tras SKIRMISH_MAX retiradas seguidas en la ventana, pelea donde está (la infantería la alcanza).
  const recent = u.retreats.filter((t) => world.tick - t < SKIRMISH_WINDOW * TICK_RATE);
  u.retreats = recent;
  // Solo la caballería: el tope es por su velocidad (a pie, el arquero sigue retrocediendo como antes).
  if (stats.category === 'cavalry' && recent.length >= SKIRMISH_MAX) return false;
  if (world.onWall(u) === 1) return false; // sobre su muralla está a salvo: no baja
  // Primero dispara: solo retrocede mientras recarga (si no, retrocedía sin parar y nunca tiraba).
  if (u.cooldown <= 0 && u.ammo > 0) return false;
  let threat: Unit | null = null, best = SKIRMISH_DIST ** 2;
  for (const o of grid.near(u.x, u.y, SKIRMISH_DIST)) {
    if (!isEnemy(world, u.owner, o.owner) || o.routing > 0) continue;
    const os = world.statsOf(o);
    if (os.attack.type !== 'melee' || os.category === 'worker' || UNIT_DEFS[o.type].buildingsOnly) continue;
    const d = (o.x - u.x) ** 2 + (o.y - u.y) ** 2;
    if (d < best) [best, threat] = [d, o];
  }
  if (!threat) return false;
  const dx = u.x - threat.x, dy = u.y - threat.y, len = Math.hypot(dx, dy) || 1;
  const goal = { x: u.x + (dx / len) * SKIRMISH_STEP, y: u.y + (dy / len) * SKIRMISH_STEP };
  if (!world.inBounds(Math.floor(goal.x), Math.floor(goal.y)) || !world.isWalkable(Math.floor(goal.x), Math.floor(goal.y))) return false;
  if (!clearLine(world, u, goal)) return false;
  stopWork(u);
  u.path = [goal];
  u.state = 'moving';
  u.skirmishUntil = world.tick + 2 * TICK_RATE;
  recent.push(world.tick);
  return true;
}

/**
 * Tras el choque de una carga, el jinete no se clava: sigue unas casillas a través de la línea
 * (como en Total War), y después gira en arco y vuelve a cargar cuando la carga se recarga.
 */
function chargeThrough(world: World, rider: Unit, target: Unit): void {
  const dx = target.x - rider.x, dy = target.y - rider.y, len = Math.hypot(dx, dy) || 1;
  const goal = { x: target.x + (dx / len) * CHARGE_THROUGH_TILES, y: target.y + (dy / len) * CHARGE_THROUGH_TILES };
  if (!world.inBounds(Math.floor(goal.x), Math.floor(goal.y)) || !world.isWalkable(Math.floor(goal.x), Math.floor(goal.y)) || !clearLine(world, rider, goal)) return;
  rider.path = [goal];
  rider.chaseGoal = null;
  rider.repathIn = 0;
  const speed = Math.max(0.5, world.statsOf(rider).speed);
  rider.passUntil = world.tick + Math.ceil(((len + CHARGE_THROUGH_TILES) / speed) * TICK_RATE);
}

/**
 * Combat width: the match's contact slots, minus those of attackers that stopped fighting that
 * enemy in melee reach since the last step (see contact.ts).
 */
function keepContacts(world: World): ContactSlots {
  const slots = contactSlots(world);
  slots.prune(world, MELEE_REACH, (u) => u.task?.kind === 'attack' && !isRouting(u) && u.down === 0);
  return slots;
}

/** Seconds until the next blow or shot: melee between soldiers is slower (TEMPO). */
function interval(attack: AttackDef, target: Unit | null): number {
  return attack.cooldown * (attack.type === 'melee' && target && turnsSlowly(target) ? TEMPO.soldierInterval : 1);
}

/**
 * A flank (or the rear) is closed to the enemy when the ground that way cannot be stood on, or a
 * comrade on its feet stands there shoulder to shoulder.
 */
export function closedSides(world: World, grid: UnitGrid): ContactSlots['cover'] {
  return (v, sector) => {
    if (sector === 0) return false;
    const [dx, dy] = sectorDirection(v, sector);
    world.setWalker(v);
    if (!world.isWalkable(Math.floor(v.x + dx * CONTACT.terrainProbe), Math.floor(v.y + dy * CONTACT.terrainProbe))) return true;
    return grid.near(v.x, v.y, CONTACT.coverRadius).some(
      (o) => o !== v && o.owner === v.owner && o.down === 0 && !isRouting(o) && turnsSlowly(o) && contactSector(v, o.x, o.y) === sector,
    );
  };
}

/**
 * Turns towards what it fights (slower if someone is fighting it); true once it can strike. A shield
 * wall on its post keeps its front: it only turns for what its weapon cannot reach as it stands.
 */
function face(u: Unit, at: { x: number; y: number }, slots: ContactSlots, dt: number): boolean {
  if (u.wall && (u.hold || u.guard) && inStrikeArc(u, at.x, at.y)) return true;
  turnToward(u, at.x - u.x, at.y - u.y, dt, slots.count(u.id) > 0);
  return inStrikeArc(u, at.x, at.y);
}

/**
 * In reach of its target but every slot on that side is taken: it deals no melee damage. It fights
 * another enemy in reach that has room, or (if it chose the target itself) looks for a free enemy
 * nearby; otherwise it waits where it is instead of pushing into the melee.
 */
function noSlot(world: World, grid: UnitGrid, u: Unit, stats: ReturnType<World['statsOf']>, hitsAir: boolean, onlyBuildings: boolean, slots: ContactSlots, crowd: Map<number, number>, dt: number): void {
  logCombat(world, 'contact.denied');
  const other = onlyBuildings ? null : contactEnemy(world, grid, u, hitsAir, slots);
  if (other && slots.claim(u, other)) {
    if (u.task?.kind === 'attack' && u.task.auto) assignAttack(u, other.id, true);
    if (face(u, other, slots, dt) && u.cooldown <= 0) {
      strike(world, u.owner, stats.attack, stats.category, u, { kind: 'unit', unit: other }, u);
      u.cooldown = interval(stats.attack, other);
    }
    return;
  }
  if (u.task?.kind === 'attack' && u.task.auto && (world.tick + u.id) % SCAN_EVERY === 0) {
    const next = findTarget(world, grid, u.owner, u.x, u.y, CONTACT.retargetRadius, false, hitsAir, onlyBuildings, crowd);
    if (next && next.kind === 'unit' && next.unit.id !== u.task.targetId) {
      assignAttack(u, next.unit.id, true);
      crowd.set(next.unit.id, (crowd.get(next.unit.id) ?? 0) + 1);
    }
  }
}

/** El enemigo más cercano en contacto (al alcance del cuerpo a cuerpo), o null. */
function contactEnemy(world: World, grid: UnitGrid, u: Unit, hitsAir: boolean, slots?: ContactSlots): Unit | null {
  let best: Unit | null = null, bd = MELEE_REACH * MELEE_REACH;
  for (const o of grid.near(u.x, u.y, MELEE_REACH)) {
    if (o === u || !isEnemy(world, u.owner, o.owner)) continue;
    if (slots && !slots.free(o, u)) continue; // no room to fight this one
    if (!hitsAir && world.statsOf(o).flies) continue;
    const d = (o.x - u.x) ** 2 + (o.y - u.y) ** 2;
    if (d <= bd) [bd, best] = [d, o];
  }
  return best;
}

/** Persigue al objetivo: en línea recta si se puede, si no con A*. */
function chase(world: World, u: Unit, t: Target): void {
  const goal = centerOf(t);
  const moved = !u.chaseGoal || Math.hypot(goal.x - u.chaseGoal.x, goal.y - u.chaseGoal.y) > 1.5;
  if (u.repathIn > 0) u.repathIn--;
  if (u.path.length > 0 && (!moved || u.repathIn > 0)) return;
  const flies = world.statsOf(u).flies;
  // Sin presupuesto de búsqueda en este paso: sigue con su camino (o espera) y prueba en el próximo.
  if (!flies && t.kind === 'building' && !pathBudgetLeft()) {
    u.repathIn = 1;
    return;
  }
  u.repathIn = REPATH_TICKS;
  u.chaseGoal = goal;
  let path: Point[] | null;
  if (flies) path = [goal];
  else if (t.kind === 'building') path = pathToRect(world, u, t.building.tx, t.building.ty, t.building.size);
  else if (clearLine(world, u, goal)) path = [goal];
  else if (!pathBudgetLeft()) {
    u.repathIn = 1;
    if (!u.path.length) u.path = [goal]; // hacia el objetivo en línea recta mientras tanto
    return;
  } else path = pathToPoint(world, u, goal.x, goal.y);
  if (!path) {
    stopWork(u); // no hay forma de llegar
    return;
  }
  u.path = path;
}

/** Quita del mapa lo que se quedó sin vida. */
export function removeDead(world: World): void {
  for (const u of world.units.values()) {
    if (u.hp > 0) continue;
    deathMorale(world, u);
    const owner = world.players.get(u.owner);
    if (owner) owner.lost++;
    world.units.delete(u.id);
    world.events.push({ k: 'death', x: u.x, y: u.y, ...(u.hitFrom >= 0 ? { d: u.hitFrom } : {}), ...(u.hitHeavy ? { h: 1 as const } : {}) });
  }
  for (const b of world.buildings.values()) {
    if (b.hp > 0) continue;
    world.removeBuilding(b.id);
    world.events.push({ k: 'destroyed', x: b.tx + b.size / 2, y: b.ty + b.size / 2, size: b.size });
    world.notify(b.owner, `You lost a building: ${BUILDING_DEFS[b.type].label}`);
  }
}
