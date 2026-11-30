'use strict';
// Abyss Fall — version web. Portage fidèle du jeu Go en terminal (dossier piscine/).

const DATA = window.ABYSS_DATA;

// =====================================================================
// Outils
// =====================================================================
const ESC = '\x1b';
const uiReset = ESC + '[0m';
let uiGreen = ESC + '[32m';
let uiBrightGreen = ESC + '[92m';
const DIM = ESC + '[2m';
const ansiRe = /\x1b\[[0-9;]*m/g;

const rlen = (s) => Array.from(s).length;
const visibleLen = (s) => rlen(s.replace(ansiRe, ''));
const rep = (s, n) => (n > 0 ? s.repeat(n) : '');
const randInt = (n) => Math.floor(Math.random() * n);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const idiv = (a, b) => Math.trunc(a / b); // division entière comme en Go
const padR = (s, n) => s + rep(' ', n - rlen(s));
const padL = (s, n) => rep(' ', n - rlen(String(s))) + s;
const trimNL = (s) => s.replace(/^\n+|\n+$/g, '');
const termSize = () => [Term.cols, Term.rows];
const getKey = () => Input.getKey();
const isUp = (k) => k.key === 'up' || 'zZwW'.includes(k.ch || '#');
const isDown = (k) => k.key === 'down' || 'sS'.includes(k.ch || '#');
const isLeft = (k) => k.key === 'left' || 'qQaA'.includes(k.ch || '#');
const isRight = (k) => k.key === 'right' || 'dD'.includes(k.ch || '#');
const cycle = (v, d, n) => (v + d + n) % n;
const clone = (o) => ({ ...o });

async function waitEnter() {
  for (;;) { const k = await getKey(); if (k.key === 'enter') return; }
}

// =====================================================================
// Options (options.go)
// =====================================================================
let difficulte = 1;
let couleur = 0;
let tailleCase = 0;

const difficultes = [
  { nom: 'Facile', percent: 75 }, { nom: 'Normal', percent: 100 }, { nom: 'Difficile', percent: 150 },
];
const couleurs = [
  { nom: 'Vert', normal: ESC + '[32m', vif: ESC + '[92m' },
  { nom: 'Cyan', normal: ESC + '[36m', vif: ESC + '[96m' },
  { nom: 'Ambre', normal: ESC + '[33m', vif: ESC + '[93m' },
  { nom: 'Blanc', normal: ESC + '[37m', vif: ESC + '[97m' },
];
const enemyScale = (v) => idiv(v * difficultes[difficulte].percent, 100);
const tailleCaseNom = () => (tailleCase === 0 ? 'Auto' : String(tailleCase));

// =====================================================================
// Interface (ui.go)
// =====================================================================
const normalWidth = 42;
const largeWidth = 64;

function panelWidth(minWidth) {
  const [cols] = termSize();
  return Math.max(minWidth, Math.min(idiv(minWidth * cols, 80), 2 * minWidth, cols - 4));
}

function padLines(lines, minWidth) {
  const [, rows] = termSize();
  let pad = Math.min(idiv(rows, 20), 3);
  if (minWidth >= largeWidth) pad = Math.max(pad, 1);
  const blank = Array(pad).fill('');
  return [[...blank, ...lines, ...blank], pad];
}

function centerText(text, width) {
  const padding = Math.max(width - visibleLen(text), 0);
  const left = idiv(padding, 2);
  return rep(' ', left) + text + rep(' ', padding - left);
}

function gameMenu(title, details, items, selected, footer, minWidth) {
  details = details || [];
  items = items || [];
  let lines = [...details];
  if (details.length > 0) lines.push('');
  let itemStart = lines.length;
  items.forEach((item, i) => lines.push((i === selected ? '▸ ' : '  ') + item));
  if (items.length) lines.push('');
  if (footer) lines.push(footer);
  let pad;
  [lines, pad] = padLines(lines, minWidth);
  itemStart += pad;
  let width = panelWidth(minWidth);
  const header = ' A B Y S S   F A L L  /  ' + title.toUpperCase() + ' ';
  width = Math.max(width, visibleLen(header) + 2);
  for (const line of lines) width = Math.max(width, visibleLen(line) + 6);

  let out = uiGreen + '╔' + rep('═', width - 2) + '╗\n';
  out += '║' + centerText(header, width - 2) + '║\n';
  out += '╠' + rep('═', width - 2) + '╣\n';
  lines.forEach((line, i) => {
    const fill = rep(' ', width - 6 - visibleLen(line));
    if (items.length && i >= itemStart && i - itemStart === selected) {
      out += '║  ' + uiBrightGreen + line + uiGreen + fill + '  ║\n';
    } else {
      out += '║  ' + line + uiReset + uiGreen + fill + '  ║\n';
    }
  });
  out += '╚' + rep('═', width - 2) + '╝' + uiReset;
  return out;
}

const gamePanel = (title, lines, minWidth) => gameMenu(title, lines, null, -1, '', minWidth);

function printCentered(extraRows, ...blocks) {
  const [cols, rows] = termSize();
  let height = 0;
  for (const b of blocks) height += b.split('\n').length;
  for (let i = 0; i < Math.max(0, idiv(rows - height - extraRows, 2)); i++) Term.println('');
  let indent = '';
  for (const block of blocks) {
    const lines = block.split('\n');
    let width = 0;
    for (const l of lines) width = Math.max(width, visibleLen(l));
    indent = rep(' ', Math.max(0, idiv(cols - width, 2)));
    for (const l of lines) Term.println(indent + l);
  }
  return indent;
}

function printScene(art, panel) {
  const [cols, rows] = termSize();
  art = trimNL(art);
  let artWidth = 0;
  for (const l of art.split('\n')) artWidth = Math.max(artWidth, rlen(l));
  if (artWidth > cols || art.split('\n').length + panel.split('\n').length + 1 > rows) {
    printCentered(0, panel);
    return;
  }
  printCentered(0, uiGreen + art + uiReset, '', panel);
}

const pixelGlyphs = {
  '#': ['█', false], '%': ['▓', false], '+': ['▒', false], '.': ['░', false], ' ': [' ', false],
  '@': ['█', true], '*': ['▓', true], 'o': ['▒', true], ':': ['░', true],
};
const maxPixelZoom = 3.0;

function printPixelScene(art, panel) {
  const grid = trimNL(art).split('\n');
  let width = 0;
  for (const l of grid) width = Math.max(width, rlen(l));
  const [cols, rows] = termSize();
  const panelHeight = panel.split('\n').length;
  const zoom = Math.min(cols / (2 * width), (rows - panelHeight - 1) / grid.length, maxPixelZoom);
  if (zoom < 1) { printCentered(0, panel); return; }
  printCentered(0, renderPixelArt(grid, width, Math.floor(2 * width * zoom), Math.floor(grid.length * zoom)), '', panel);
}

function renderPixelArt(grid, width, outW, outH) {
  const pixels = grid.map((l) => Array.from(l + rep(' ', width - rlen(l))));
  const out = [];
  for (let y = 0; y < outH; y++) {
    const row = pixels[Math.floor((y * grid.length) / outH)];
    let bright = false;
    let s = uiGreen;
    for (let x = 0; x < outW; x++) {
      const px = pixelGlyphs[row[Math.floor((x * width) / outW)]] || pixelGlyphs[' '];
      if (px[1] !== bright) { bright = px[1]; s += bright ? uiBrightGreen : uiGreen; }
      s += px[0];
    }
    out.push(s + uiReset);
  }
  return out.join('\n');
}

// =====================================================================
// Données du jeu (artisan.go, maps.go, marchanddata.go…)
// =====================================================================
const CLASSES = {
  Guerrier: { arme: 'épée', armure: 'armure de plaque', skills: 'volonté de fer', bonus: 'defense',
    attaque1: "coup d'épée", attaque2: 'intimidation', attaque3: 'bouclier', sort1: 'bourasque', sort2: 'bouclier magic' },
  Roublard: { arme: 'dague', armure: 'armure en cuir', skills: 'recompense doublé', bonus: 'esquive',
    attaque1: 'coup de dague', attaque2: 'desquilibre', attaque3: 'attaque_poison', sort1: 'soufle toxic', sort2: 'soin' },
  Archer: { arme: 'arc', armure: 'armure en cuir clouté', skills: 'fleche destructrice', bonus: 'santé',
    attaque1: 'fleche', attaque2: 'coup au but', attaque3: 'desarmement', sort1: 'boule de feu', sort2: 'eclair' },
};
const RACES = {
  Humain: { sante: 100, defense: 40, agilite: 40, mana: 50, level: 0, xp: 0 },
  Elfe: { sante: 100, defense: 20, agilite: 40, mana: 50, level: 1, xp: 100 },
  Nain: { sante: 100, defense: 40, agilite: 20, mana: 50, level: 0, xp: 0 },
};
const INVENTAIRES = {
  Guerrier: { 'potion de soin': 0, argent: 0, 'potion de mana': 0, 'épée brisée': 0, 'arc usé': 0, 'dague émoussée': 0, "plaque d'armure": 0 },
  Roublard: { 'potion de soin': 0, argent: 0, 'potion de mana': 0, 'épée brisée': 0, 'dague émoussée': 0, 'piece de cuir': 0 },
  Archer: { 'potion de soin': 0, argent: 0, 'potion de mana': 0, 'arc usé': 0, 'piece de cuir': 0 },
};
const objetsbuff = { 'potion de soin': 50, 'potion de mana': 30 };

const dicoennemis = {
  bandit: { sante: 100, defense: 40, agilite: 40, argent: 30, xp: 30 },
  zombie: { sante: 50, defense: 20, agilite: 20, argent: 10, xp: 20 },
  squelette: { sante: 40, defense: 15, agilite: 50, argent: 2, xp: 20 },
  dragon: { sante: 250, defense: 80, agilite: 30, argent: 2000, xp: 200 },
  vampire: { sante: 125, defense: 30, agilite: 65, argent: 40, xp: 30 },
  pingouin: { sante: 300, defense: 80, agilite: 65, argent: 0, xp: 100 },
  gobelin: { sante: 30, defense: 10, agilite: 60, argent: 10, xp: 15 },
};
const AttaquePhysique = {
  "coup d'épée": 40, 'coup de poing': 10, "Coup d'os": 15, fleche: 30, 'souffle de feu': 70, calin: 0,
  'bourasque des aile': 20, 'coup de queue': 40, charge: 60, morsure: 25, 'coup de dague': 20,
  intimidation: 10, desquilibre: 15, 'coup au but': 35, desarmement: 15,
};
const Attaquemagicetat = {
  'boule de feu': 50, eclair: 15, 'boule de neige': 50, "get d'acide": 10, bourasque: 60,
  attaque_poison: 100, 'soufle toxic': 20, 'bouclier magic': 60, soin: 50,
};
const consoagicetat = {
  'boule de feu': 50, eclair: 25, 'boule de neige': 50, "get d'acide": 20, bourasque: 40,
  attaque_poison: 25, 'soufle toxic': 20, 'bouclier magic': 50, soin: 10,
};
const defensedebuff = { intimidation: -50, calin: 50, 'coup de queue': -30, 'coup de poing': -10, "Coup d'os": -15 };
const santedebuff = { contamination: 5, 'soufle toxic': 5, 'boule de feu': 5, 'Souffle de feu': 5, morsure: 10 };
const agilitedebuff = { desquilibre: 2, bourasque: 3, 'bourasque des aile': 2, 'coup de dague': 2 };
const santebuff = { soin: 60 };
const defensebuff = { rage: 50, 'bouclier magic': 60, bouclier: 30 };

// =====================================================================
// État de la partie
// =====================================================================
let Joueur = null;
let ClasseChoisie = '';
let RaceChoisie = '';
let savedCheckpoint = null;
let lastMsg = '';
let c = 0; // étage courant

const xpPerLevel = 100;
const startLives = 3;
const maxLives = 5;
const dungeonFloors = 5;

// =====================================================================
// Vies (vies.go)
// =====================================================================
const playerLives = () => (Joueur ? Joueur.vies : 0);
function loseLife() { Joueur.vies = Math.max(0, playerLives() - 1); return Joueur.vies; }
const heartsText = (n) => rep('♥', n) + rep('♡', startLives - n);
const heartsColored = (n) => ESC + '[91m' + rep('♥', n) + uiReset + DIM + uiGreen + rep('♡', startLives - n) + uiReset + uiGreen;

function buyLife(price) {
  const inv = Joueur.inventaire;
  const lives = playerLives();
  if (lives >= maxLives) return `Tu as déjà le maximum de vies (${maxLives}).`;
  if (inv.argent < price) return `pas assez d'argent : il faut ${price} pièces`;
  inv.argent -= price;
  Joueur.vies = lives + 1;
  return `Tu gagnes une vie ! ${heartsText(lives + 1)}`;
}

function healPlayer() {
  const r = Joueur.race;
  r.santeMax = Math.max(r.santeMax, r.sante);
  r.manaMax = Math.max(r.manaMax, r.mana);
  r.sante = r.santeMax;
  r.mana = r.manaMax;
}

// =====================================================================
// Montée de niveau (levelup_personnage.go)
// =====================================================================
function Levelup() {
  const r = Joueur.race;
  r.santeMax = Math.max(r.santeMax, r.sante);
  r.manaMax = Math.max(r.manaMax, r.mana);
  let gained = 0;
  while (idiv(r.xp, xpPerLevel) > r.level) {
    r.level++;
    gained++;
    r.santeMax += 10;
    r.manaMax += 5;
    r.defense += 2;
    r.agilite += 2;
    switch (Joueur.classe.bonus) {
      case 'santé': r.santeMax += 5; break;
      case 'defense': r.defense += 3; break;
      case 'esquive': r.agilite += 3; break;
    }
  }
  if (gained > 0) { r.sante = r.santeMax; r.mana = r.manaMax; }
  return gained;
}

// =====================================================================
// Commerce (commerce.go)
// =====================================================================
const marchandItems = [
  { name: 'potion de soin', price: 25 },
  { name: 'potion de mana', price: 20 },
  { name: 'fiole de vie', price: 150 },
];
const lootPrices = { 'épée brisée': 15, "plaque d'armure": 15, 'arc usé': 12, 'dague émoussée': 10, 'piece de cuir': 8 };

function sellLoot() {
  const inv = Joueur.inventaire;
  let total = 0;
  for (const [item, price] of Object.entries(lootPrices)) {
    total += (inv[item] || 0) * price;
    if (item in inv) inv[item] = 0;
  }
  if (total === 0) return "Tu n'as aucun butin à vendre.";
  inv.argent += total;
  return `Tu vends ton butin pour ${total} pièces.`;
}

function buyItem(item, price) {
  const inv = Joueur.inventaire;
  if (inv.argent < price) return `pas assez d'argent : il faut ${price} pièces`;
  inv.argent -= price;
  inv[item] = (inv[item] || 0) + 1;
  return null;
}

const nextUpgradePrice = (item) => (Joueur.equip[item] || 0) * 50;

function upgradeItem(item) {
  const eq = Joueur.equip;
  const inv = Joueur.inventaire;
  const level = eq[item];
  if (!level || level < 1) return `${item} n'est pas équipé`;
  if (level >= 10) return `${item} est déjà au niveau maximum`;
  const price = level * 50;
  if (inv.argent < price) return `pas assez d'argent : il faut ${price} pièces`;
  inv.argent -= price;
  eq[item] = level + 1;
  return `${item} passe au niveau ${eq[item]}.`;
}

const weaponDamageBonus = () => Math.max((Joueur.equip[Joueur.classe.arme] || 0) - 1, 0) * 5;
const armorDefenseBonus = () => Math.max((Joueur.equip[Joueur.classe.armure] || 0) - 1, 0) * 5;
const playerDamageTaken = (attack) => Math.max(enemyScale(attack) - idiv(Joueur.race.defense + armorDefenseBonus(), 10), 0);

async function runShopMenu(title, art, scene, itemsFn, selectItem) {
  let selected = 0;
  let message = '';
  for (;;) {
    const items = itemsFn();
    Term.show(() => {
      const details = [`Argent : ${Joueur.inventaire.argent} pièces`];
      if (message) details.push(message);
      scene(art, gameMenu(title, details, itemsFn(), selected, '↑/↓ ou Z/S : choisir  •  Entrée : valider  •  Échap : retour', normalWidth));
    });
    const k = await getKey();
    if (k.key === 'esc') return;
    if (isUp(k)) selected = cycle(selected, -1, items.length);
    else if (isDown(k)) selected = cycle(selected, 1, items.length);
    else if (k.key === 'enter') {
      if (selected === items.length - 1) return;
      message = selectItem(selected);
    }
  }
}

async function Marchand() {
  await runShopMenu('Marchand', DATA.art.marchand, printScene, () => [
    'Potion de soin - 25 pièces',
    'Potion de mana - 20 pièces',
    'Fiole de vie (+1 vie) - 150 pièces',
    'Vendre le butin des coffres',
    'Retour',
  ], (selected) => {
    if (selected === marchandItems.length) return sellLoot();
    if (selected > marchandItems.length) return '';
    const item = marchandItems[selected];
    if (item.name === 'fiole de vie') return buyLife(item.price);
    const err = buyItem(item.name, item.price);
    return err || `Achat effectué : ${item.name}.`;
  });
}

async function Amelioration() {
  const weapon = Joueur.classe.arme;
  const armor = Joueur.classe.armure;
  await runShopMenu('Forgeron', DATA.art.forge, printPixelScene, () => [
    `Améliorer ${weapon} (niv. ${Joueur.equip[weapon]}) - ${nextUpgradePrice(weapon)} pièces`,
    `Améliorer ${armor} (niv. ${Joueur.equip[armor]}) - ${nextUpgradePrice(armor)} pièces`,
    'Retour',
  ], (selected) => {
    if (selected === 0) return upgradeItem(weapon);
    if (selected === 1) return upgradeItem(armor);
    return '';
  });
}

// =====================================================================
// Fiche personnage (combats.go)
// =====================================================================
function characterSheet() {
  const r = Joueur.race;
  const cl = Joueur.classe;
  const inv = Joueur.inventaire;
  const eq = Joueur.equip;
  const lines = [
    `${Joueur.prenom}  •  ${ClasseChoisie} ${RaceChoisie}  •  Niveau ${r.level}`,
    'Vies : ' + heartsText(playerLives()),
    '',
    `PV : ${r.sante}/${Math.max(r.santeMax, r.sante)}    PM : ${r.mana}/${Math.max(r.manaMax, r.mana)}`,
    `Défense : ${r.defense}    Agilité : ${r.agilite}`,
    `XP : ${r.xp}  (niveau suivant à ${(r.level + 1) * xpPerLevel})`,
    '',
    `Arme : ${cl.arme} (niv. ${eq[cl.arme]})`,
    `Armure : ${cl.armure} (niv. ${eq[cl.armure]})`,
    `Attaques : ${cl.attaque1}, ${cl.attaque2}, ${cl.attaque3}`,
    `Sorts : ${cl.sort1}, ${cl.sort2}`,
    `Compétence : ${cl.skills}`,
    '',
    `Or : ${inv.argent} pièces`,
  ];
  const bag = Object.entries(inv).filter(([k, q]) => k !== 'argent' && q > 0).map(([k, q]) => `${k} x${q}`).sort();
  lines.push('Sac : ' + (bag.length ? bag.join(', ') : 'vide'));
  if (savedCheckpoint) lines.push(`Puits : sauvegarde à l'étage ${savedCheckpoint.floor}/${dungeonFloors}`);
  return lines;
}

async function affichestat() {
  Term.show(() => printCentered(0, gamePanel('Fiche personnage', [...characterSheet(), '', 'Appuie sur une touche pour reprendre.'], largeWidth)));
  await getKey();
}

// =====================================================================
// Carte : décor et rendu (map_design.go)
// =====================================================================
const tileTorch = 'T', tilePillar = 'I', tileCrate = 'B', tileRubble = 'R', tileWater = 'W';
const tileShrine = 'K', tileShrineLit = 'k';
const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const key = (x, y) => y * 1000 + x;

const isWallCell = (cell) => ['|', '-', '0', '_', '+', tileTorch].includes(cell);
const mapWalkable = (cell) => cell === ' ' || cell === 'C' || cell === 'O' || cell === tileShrine || cell === tileShrineLit;
const passableCell = (cell) => mapWalkable(cell) || cell === '#' || cell === 'D' || cell === 'P';
const inBounds = (m, x, y) => y > 0 && y < m.length - 1 && x > 0 && x < m[y].length - 1;

function roomExtent(m, x, y) {
  const maxRay = 60;
  const ray = (dx, dy) => {
    for (let step = 1; step <= maxRay; step++) {
      const nx = x + dx * step, ny = y + dy * step;
      if (!inBounds(m, nx, ny)) return [step, false];
      if (isWallCell(m[ny][nx])) return [step, true];
    }
    return [maxRay, false];
  };
  const [left, okL] = ray(-1, 0), [right, okR] = ray(1, 0), [up, okU] = ray(0, -1), [down, okD] = ray(0, 1);
  return { left, right, up, down, inside: okL && okR && okU && okD };
}

const insideMask = (m) => m.map((row, y) => row.map((cell, x) => !isWallCell(cell) && roomExtent(m, x, y).inside));

function clearAround(m, x, y, allowWalls) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cell = m[y + dy][x + dx];
      if (cell !== ' ' && !(allowWalls && isWallCell(cell))) return false;
    }
  }
  return true;
}

function connected(m, starts, walkable) {
  if (starts.length < 2) return true;
  const seen = new Set([key(...starts[0])]);
  const queue = [starts[0]];
  while (queue.length) {
    const [cx, cy] = queue.shift();
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!inBounds(m, nx, ny)) continue;
      if (!seen.has(key(nx, ny)) && walkable(m[ny][nx])) { seen.add(key(nx, ny)); queue.push([nx, ny]); }
    }
  }
  return starts.slice(1).every(([x, y]) => seen.has(key(x, y)));
}

function tryBlock(m, x, y, tile) {
  if (m[y][x] !== ' ') return false;
  m[y][x] = tile;
  for (const walkable of [mapWalkable, passableCell]) {
    const neighbors = DIRS.map(([dx, dy]) => [x + dx, y + dy]).filter(([nx, ny]) => walkable(m[ny][nx]));
    if (!connected(m, neighbors, walkable)) { m[y][x] = ' '; return false; }
  }
  return true;
}

function decorateMap(m, inside) {
  for (let y = 1; y < m.length - 1; y++) {
    for (let x = 1; x < m[y].length - 1; x++) {
      const cell = m[y][x];
      if (cell === '-' && x % 7 === 3 && m[y + 1][x] === ' ' && inside[y + 1][x] && m[y][x - 1] === '-' && m[y][x + 1] === '-') {
        m[y][x] = tileTorch;
        continue;
      }
      if (cell !== ' ') continue;
      if (inside[y][x]) {
        const { left, right, up, down } = roomExtent(m, x, y);
        const width = left + right - 1, roomHeight = up + down - 1;
        if (width >= 11 && roomHeight >= 7 && (up === 3 || down === 3) && left >= 3 && right >= 3 && (left - 3) % 5 === 0) {
          if (clearAround(m, x, y, false)) tryBlock(m, x, y, tilePillar);
        } else if ((left === 1 || right === 1) && (up === 1 || down === 1) && randInt(10) < 6) {
          if (clearAround(m, x, y, true)) tryBlock(m, x, y, tileCrate);
        }
      } else if (randInt(1000) < 12 && clearAround(m, x, y, false)) {
        tryBlock(m, x, y, tileRubble);
      }
    }
  }
  addPools(m, inside, 2);
}

function addPools(m, inside, count) {
  const shape = [' WWW ', 'WWWWW', ' WWW '];
  for (let attempt = 0; attempt < 200 && count > 0; attempt++) {
    const y0 = 2 + randInt(Math.max(1, m.length - 7));
    const x0 = 2 + randInt(Math.max(1, m[0].length - 9));
    let free = true;
    for (let y = y0 - 1; y <= y0 + shape.length && free; y++) {
      for (let x = x0 - 1; x <= x0 + shape[0].length && free; x++) {
        free = inBounds(m, x, y) && m[y][x] === ' ' && !inside[y][x];
      }
    }
    if (!free) continue;
    shape.forEach((line, dy) => [...line].forEach((ch, dx) => { if (ch === 'W') tryBlock(m, x0 + dx, y0 + dy, tileWater); }));
    count--;
  }
}

const fixedColor = (code) => () => code;
const themeColor = () => uiGreen;
const themeBright = () => uiBrightGreen;
const themeDim = () => DIM + uiGreen;
const art = (color, small, big) => ({ color, small, big });

const playerArt = art(fixedColor(ESC + '[1;97m'), ['()', '/\\'], [' () ', '/||\\', ' || ', ' /\\ ']);
const crate = art(fixedColor(ESC + '[33m'), ['┌┐', '└┘'], ['┌──┐', '│╲╱│', '│╱╲│', '└──┘']);
const tileArts = {
  '#': art(fixedColor(ESC + '[91m'), ['◢◣', '◥◤'], [' ◢◣ ', '◢▀▀◣', '◥▄▄◤', ' ◥◤ ']),
  'C': art(fixedColor(ESC + '[93m'), ['▄▄', '██'], ['    ', '▄▄▄▄', '█▓▓█', '▀▀▀▀']),
  'O': art(fixedColor(ESC + '[96m'), [' ▄', '▄█'], ['   ▄', '  ▄█', ' ▄██', '▄███']),
  'D': art(fixedColor(ESC + '[95m'), ['▲▲', '◥◤'], ['◢◣◢◣', '████', '█◤◥█', '◥██◤']),
  'P': art(fixedColor(ESC + '[97m'), ['◢◣', '██'], [' ▄▄ ', '█▀▀█', '█  █', '▀▄▄▀']),
  '+': art(fixedColor(ESC + '[33m'), ['▐▌', '▐▌'], ['▛▀▀▜', '▌▐▌▐', '▌▐▌▐', '▙▄▄▟']),
  [tileTorch]: art(fixedColor(ESC + '[93m'), ['◢◣', '  '], ['    ', ' ◢◣ ', ' ▐▌ ', '    ']),
  [tilePillar]: art(themeBright, ['▄▄', '██'], [' ▄▄ ', '▐██▌', '▐██▌', '▀██▀']),
  'o': art(themeBright, ['▄▄', '▀▀'], [' ▄▄ ', '▐██▌', ' ██ ', '▀▀▀▀']),
  '_': art(themeColor, ['▄▄', '  '], ['    ', '▄▄▄▄', '████', '    ']),
  [tileCrate]: crate,
  'c': crate,
  [tileShrine]: art(themeDim, ['▗▖', '▐▌'], ['    ', ' ▗▖ ', ' ▐▌ ', '▝▀▀▘']),
  [tileShrineLit]: art(fixedColor(ESC + '[93m'), ['◢◣', '▐▌'], [' ◢◣ ', ' ██ ', ' ▐▌ ', '▝▀▀▘']),
  [tileRubble]: art(themeDim, ['▗▖', '▀▀'], ['    ', '  ▄ ', ' ▟█▖', '▀▀▀▀']),
  [tileWater]: art(fixedColor(ESC + '[94m'), ['≈≈', '≈≈'], ['≈≈≈≈', ' ≈≈ ', '≈≈≈≈', '≈ ≈ ']),
};
for (const a of [playerArt, ...Object.values(tileArts)]) {
  a.small = a.small.map((r) => Array.from(r));
  a.big = a.big.map((r) => Array.from(r));
}

// =====================================================================
// Exploration (création_perso.go, vies.go)
// =====================================================================
const chestPool = ['potion de soin', 'potion de mana', 'piece de cuir', "plaque d'armure", 'dague émoussée', 'arc usé', 'épée brisée', 'argent'];
const toGrid = (rows) => rows.map((r) => Array.from(r));
const cloneMap = (m) => m.map((r) => [...r]);

function hasMapMarker(m, marker) {
  for (let y = 0; y < m.length; y++) for (let x = 0; x < m[y].length; x++) if (m[y][x] === marker && inBounds(m, x, y)) return true;
  return false;
}

function reachableMapCells(m, sx, sy) {
  const dist = new Map([[key(sx, sy), { x: sx, y: sy, d: 0 }]]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [cx, cy] = queue.shift();
    const cd = dist.get(key(cx, cy)).d;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!inBounds(m, nx, ny) || dist.has(key(nx, ny)) || !mapWalkable(m[ny][nx])) continue;
      dist.set(key(nx, ny), { x: nx, y: ny, d: cd + 1 });
      queue.push([nx, ny]);
    }
  }
  return [...dist.values()];
}

function findMapSpawn(m, destination) {
  const candidates = [];
  const reachable = new Set();
  const queue = [];
  for (let y = 0; y < m.length; y++) {
    for (let x = 0; x < m[y].length; x++) {
      if (!inBounds(m, x, y)) continue;
      if (m[y][x] === ' ') candidates.push([x, y]);
      if (m[y][x] === destination) { reachable.add(key(x, y)); queue.push([x, y]); }
    }
  }
  candidates.sort((a, b) => (Math.abs(a[0] - 10) + Math.abs(a[1] - 10)) - (Math.abs(b[0] - 10) + Math.abs(b[1] - 10)));
  while (queue.length) {
    const [cx, cy] = queue.shift();
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!inBounds(m, nx, ny) || reachable.has(key(nx, ny)) || !mapWalkable(m[ny][nx])) continue;
      reachable.add(key(nx, ny));
      queue.push([nx, ny]);
    }
  }
  for (const [x, y] of candidates) if (reachable.has(key(x, y))) return [x, y];
  return candidates.length ? candidates[0] : [1, 1];
}

function addReachableExit(m, sx, sy) {
  let best = null, maxD = -1;
  for (const p of reachableMapCells(m, sx, sy)) {
    if (m[p.y][p.x] === ' ' && p.d > maxD) { best = p; maxD = p.d; }
  }
  if (maxD > 0) m[best.y][best.x] = 'O';
}

function placeShrine(m, inside, sx, sy) {
  const cells = reachableMapCells(m, sx, sy);
  let farthest = 0;
  for (const p of cells) farthest = Math.max(farthest, p.d);
  if (farthest < 10) return;
  let best = null, bestScore = -1;
  for (const p of cells) {
    if (m[p.y][p.x] !== ' ' || !clearAround(m, p.x, p.y, true)) continue;
    let score = Math.abs(p.d - idiv(farthest, 2));
    if (!inside[p.y][p.x]) score += 10;
    if (bestScore < 0 || score < bestScore) { best = p; bestScore = score; }
  }
  if (best) m[best.y][best.x] = tileShrine;
}

class Game {
  constructor(map, x, y, inside) {
    this.Map = map;
    this.PlayerX = x;
    this.PlayerY = y;
    this.inside = inside;
    this.checkX = x;
    this.checkY = y;
    this.over = false;
  }

  static create() {
    if (c < dungeonFloors - 1) {
      const mat = toGrid(DATA.maps[randInt(DATA.maps.length)]);
      const inside = insideMask(mat);
      decorateMap(mat, inside);
      const [sx, sy] = findMapSpawn(mat, 'O');
      if (!hasMapMarker(mat, 'O')) addReachableExit(mat, sx, sy);
      placeShrine(mat, inside, sx, sy);
      return new Game(mat, sx, sy, inside);
    }
    const mat = toGrid(DATA.boss);
    const inside = insideMask(mat);
    decorateMap(mat, inside);
    const [sx, sy] = findMapSpawn(mat, 'D');
    placeShrine(mat, inside, sx, sy);
    return new Game(mat, sx, sy, inside);
  }

  setCheckpoint(x, y) {
    this.checkX = x;
    this.checkY = y;
    savedCheckpoint = { floor: c, gameMap: cloneMap(this.Map), inside: this.inside, x, y };
  }

  static restore(cp) {
    return new Game(cloneMap(cp.gameMap), cp.x, cp.y, cp.inside);
  }

  lightShrine(x, y) {
    this.Map[y][x] = tileShrineLit;
    this.PlayerX = x;
    this.PlayerY = y;
    healPlayer();
    this.setCheckpoint(x, y);
    lastMsg = 'Flamme de sauvegarde allumée : point de sauvegarde enregistré, PV et PM restaurés.';
  }

  respawn() {
    const lives = playerLives();
    if (lives <= 0) { this.over = true; return; }
    this.PlayerX = this.checkX;
    this.PlayerY = this.checkY;
    lastMsg = `Tu reprends au dernier point de sauvegarde. Vies : ${heartsText(lives)}`;
  }

  baseGlyph(x, y, line, tileHeight, gx, gy) {
    const cell = this.Map[y][x];
    if (isWallCell(cell)) {
      if (cell === '0') return ['█', themeBright()];
      if (line === tileHeight - 1 && y + 1 < this.Map.length && !isWallCell(this.Map[y + 1][x])) return ['▀', themeColor()];
      if ((gx + 2 * (gy % 2)) % 4 === 3) return ['▓', themeColor()];
      return ['█', themeColor()];
    }
    if (this.inside && this.inside[y][x]) return [(x + y) % 2 === 0 ? '░' : ' ', themeDim()];
    if ((gx * 7 + gy * 13) % 31 === 0) return ['.', themeDim()];
    return [' ', themeDim()];
  }

  renderTileLine(state, x, y, line, tileWidth, tileHeight) {
    let a = tileArts[this.Map[y][x]];
    if (x === this.PlayerX && y === this.PlayerY) a = playerArt;
    const pattern = a ? (tileWidth >= 3 ? a.big : a.small) : null;
    let s = '';
    for (let column = 0; column < tileWidth; column++) {
      const gx = x * tileWidth + column, gy = y * tileHeight + line;
      let [glyph, color] = this.baseGlyph(x, y, line, tileHeight, gx, gy);
      if (pattern) {
        const row = pattern[Math.floor((line * pattern.length) / tileHeight)];
        const r = row[Math.floor((column * row.length) / tileWidth)];
        if (r !== ' ') { glyph = r; color = a.color(); }
      }
      if (color !== state.current) { s += uiReset + color; state.current = color; }
      s += glyph;
    }
    return s;
  }

  Render() {
    const [cols, allRows] = termSize();
    const rows = allRows - 2;
    const W = this.Map[0].length, H = this.Map.length;
    let tileSize = Math.max(2, Math.min(idiv(cols, W), idiv(rows, H)));
    if (tailleCase > 0) tileSize = tailleCase;
    const vw = Math.max(1, idiv(cols, tileSize)), vh = Math.max(1, idiv(rows, tileSize));
    const startX = Math.max(0, Math.min(this.PlayerX - idiv(vw, 2), W - vw));
    const startY = Math.max(0, Math.min(this.PlayerY - idiv(vh, 2), H - vh));
    const endY = Math.min(startY + vh, H);
    for (let y = startY; y < endY; y++) {
      for (let v = 0; v < tileSize; v++) {
        const endX = Math.min(startX + vw, this.Map[y].length);
        const state = { current: '' };
        let line = '';
        for (let x = startX; x < endX; x++) line += this.renderTileLine(state, x, y, v, tileSize, tileSize);
        Term.println(line + uiReset);
      }
    }
    const r = Joueur.race;
    Term.println(`${uiGreen} ${heartsColored(playerLives())}${uiGreen} │ Étage ${c} │ PV ${r.sante}/${Math.max(r.santeMax, r.sante)} │ ${uiBrightGreen}${lastMsg}${uiReset}`);
  }

  // TryMove renvoie true quand l'étage est terminé (escalier ou boss vaincu).
  async TryMove(dx, dy) {
    const nx = this.PlayerX + dx, ny = this.PlayerY + dy;
    if (!inBounds(this.Map, nx, ny)) return false;
    const cell = this.Map[ny][nx];
    if (cell === ' ' || cell === tileShrineLit) { this.PlayerX = nx; this.PlayerY = ny; return false; }
    if (cell === tileShrine) { this.lightShrine(nx, ny); return false; }
    if (cell === '#') {
      const res = await Combats();
      if (res === 'lose') this.respawn();
      if (res === 'win') { this.Map[ny][nx] = ' '; this.PlayerX = nx; this.PlayerY = ny; }
      return false;
    }
    if (cell === 'D' || cell === 'P') {
      const res = cell === 'D' ? await Combatsboss() : await Combatsarene();
      if (res === 'lose') this.respawn();
      if (res === 'win') { await Fin(); return true; }
      return false;
    }
    if (cell === 'O') return true;
    if (cell === 'C') {
      LootFromChest();
      this.Map[ny][nx] = ' ';
      this.PlayerX = nx;
      this.PlayerY = ny;
    }
    return false;
  }
}

function LootFromChest() {
  const choice = chestPool[randInt(chestPool.length)];
  const inv = Joueur.inventaire;
  if (choice === 'argent') {
    const n = randInt(16) + 10;
    lastMsg = `Vous trouvez ${n} pièces d'argent dans le coffre !`;
    inv.argent += n;
  } else {
    inv[choice] = (inv[choice] || 0) + 1;
    lastMsg = `Tu obtiens ${choice} (quantité : ${inv[choice]}).`;
  }
}

async function Deplacement() {
  c = 0;
  let resume = savedCheckpoint;
  for (;;) {
    let game;
    if (resume) {
      c = resume.floor;
      game = Game.restore(resume);
      lastMsg = `Tu reprends à l'étage ${c}, au dernier point de sauvegarde.`;
      resume = null;
    } else {
      game = Game.create();
      c++;
      game.setCheckpoint(game.PlayerX, game.PlayerY);
      lastMsg = c === dungeonFloors
        ? "Dernier étage : l'antre du dragon. Point de sauvegarde enregistré."
        : `Étage ${c} : point de sauvegarde enregistré.`;
    }
    Term.show(() => game.Render());

    for (;;) {
      const k = await getKey();
      let advanced = false;
      if (k.key === 'esc') return;
      if (isUp(k)) advanced = await game.TryMove(0, -1);
      else if (isDown(k)) advanced = await game.TryMove(0, 1);
      else if (isLeft(k)) advanced = await game.TryMove(-1, 0);
      else if (isRight(k)) advanced = await game.TryMove(1, 0);
      else if (k.ch === 'r' || k.ch === 'R') await affichestat();

      if (game.over) { await gameOver(); return; }
      if (advanced) {
        if (c >= dungeonFloors) { savedCheckpoint = null; return; }
        break;
      }
      Term.show(() => game.Render());
    }
  }
}

// =====================================================================
// Combat (generique.go)
// =====================================================================
const listEnnemis = ['gobelin', 'squelette', 'zombie', 'vampire', 'bandit'];
const S = DATA.art;
const enemyInfos = {
  gobelin: { title: 'Gobelin', intro: 'Un gobelin bondit des ténèbres !', moves: ['coup de dague'], sprite: S.gobelin },
  squelette: { title: 'Squelette', intro: "Un squelette se relève dans un cliquetis d'os !", moves: ["Coup d'os"], sprite: S.squelette },
  zombie: { title: 'Zombie', intro: 'Un zombie titube vers toi !', moves: ['coup de poing'], sprite: S.zombie },
  vampire: { title: 'Vampire', intro: 'Un vampire déploie sa cape !', moves: ['morsure'], sprite: S.vampire },
  bandit: { title: 'Bandit', intro: 'Un bandit te barre la route !', moves: ["coup d'épée"], sprite: S.bandit },
  dragon: { title: 'Dragon', intro: 'Le dragon des abysses rugit !', moves: ['souffle de feu', 'bourasque des aile', 'coup de queue'], sprite: S.dragon },
  pingouin: { title: 'Maman pingouin', intro: 'Maman pingouin protège son nid !', moves: ['charge', 'calin'], sprite: S.pingouin },
};

const Combats = () => runBattle(listEnnemis[randInt(listEnnemis.length)], true);
const Combatsboss = () => runBattle('dragon', false);
const Combatsarene = () => runBattle('pingouin', false);

const cmdAttack = 0, cmdMagic = 1, cmdItems = 2, cmdFlee = 3;
const commandNames = ['Attaque', 'Magie', 'Objets', 'Fuir'];
const commandHelp = ['Frapper avec ton arme.', 'Lancer un sort (consomme des PM).', 'Utiliser un objet de ton sac.', 'Tenter de prendre la fuite.'];
const potionNames = ['potion de soin', 'potion de mana'];

function lookupStat(table, name) {
  if (name in table) return [table[name], true];
  const low = name.toLowerCase();
  for (const [k, v] of Object.entries(table)) if (k.toLowerCase() === low) return [v, true];
  return [0, false];
}
function movePower(name) {
  const [p, ok] = lookupStat(AttaquePhysique, name);
  return ok ? p : lookupStat(Attaquemagicetat, name)[0];
}
const missed = (atk, def) => randInt(100) < clamp(5 + idiv(def - atk, 4), 5, 30);
function rollDamage(power, defense) {
  let damage = idiv(power * (90 + randInt(21)), 100) - idiv(defense, 10);
  const critical = randInt(100) < 10;
  if (critical) damage = idiv(damage * 3, 2);
  return [Math.max(1, damage), critical];
}

function applyEffects(move, target, poison, who, resist) {
  const msgs = [];
  const owner = who === 'Ta' ? 'Ta' : 'de ' + who;
  let [value, ok] = lookupStat(defensedebuff, move);
  if (ok) {
    if (resist) value = idiv(value, 2);
    target.defense = Math.max(0, target.defense + value);
    const verb = value > 0 ? 'augmente' : 'baisse';
    msgs.push(who === 'Ta' ? `Ta défense ${verb}.` : `La défense ${owner} ${verb}.`);
  }
  [value, ok] = lookupStat(agilitedebuff, move);
  if (ok && value > 1) {
    if (resist) value = Math.max(1, idiv(value, 2));
    target.agilite = idiv(target.agilite, value);
    msgs.push(who === 'Ta' ? 'Ton agilité baisse.' : `L'agilité ${owner} baisse.`);
  }
  [value, ok] = lookupStat(santedebuff, move);
  if (ok) {
    if (resist) value = Math.max(1, idiv(value, 2));
    poison.damage = value;
    poison.turns = 3;
    msgs.push(who === 'Ta' ? `Tu es affaibli : -${value} PV par tour.` : `${who} est affaibli : -${value} PV par tour.`);
  }
  return msgs;
}

const battleWidth = 76, leftColumn = 36, rightColumn = battleWidth - leftColumn, menuColumn = 18;
const padVisible = (s, w) => s + uiReset + uiGreen + rep(' ', w - visibleLen(s));
const centerVisible = (s, w) => padVisible(rep(' ', idiv(w - visibleLen(s), 2)) + s, w);
const paint = (code, text) => code + text + uiReset + uiGreen;

function statBar(current, maximum, width, color) {
  let filled = 0;
  if (maximum > 0) {
    filled = clamp(idiv(current * width, maximum), 0, width);
    if (current > 0 && filled === 0) filled = 1;
  }
  return paint(color, rep('█', filled)) + paint(DIM + uiGreen, rep('░', width - filled));
}
function hpColor(cur, max) {
  if (cur * 2 > max) return ESC + '[92m';
  if (cur * 5 > max) return ESC + '[93m';
  return ESC + '[91m';
}
function infoBox(width, ...lines) {
  return ['┌' + rep('─', width - 2) + '┐', ...lines.map((l) => '│ ' + padVisible(l, width - 4) + ' │'), '└' + rep('─', width - 2) + '┘'];
}

function halfBlockArt(grid, width) {
  const pixel = (y, x) => {
    if (y >= grid.length) return [false, false];
    const row = Array.from(grid[y]);
    if (x >= row.length || row[x] === ' ') return [false, false];
    return [true, (pixelGlyphs[row[x]] || [' ', false])[1]];
  };
  const out = [];
  for (let y = 0; y < grid.length; y += 2) {
    let s = '';
    for (let x = 0; x < width; x++) {
      const [top, tb] = pixel(y, x);
      const [bot, bb] = pixel(y + 1, x);
      const color = tb || bb ? uiBrightGreen : uiGreen;
      if (top && bot) s += color + '█';
      else if (top) s += color + '▀';
      else if (bot) s += color + '▄';
      else s += ' ';
    }
    out.push(s + uiReset + uiGreen);
  }
  return out;
}

function spriteLines(artStr, compact, hidden) {
  const grid = trimNL(artStr).split('\n');
  let width = 0;
  for (const l of grid) width = Math.max(width, rlen(l));
  let lines = compact ? halfBlockArt(grid, width) : renderPixelArt(grid, width, 2 * width, grid.length).split('\n');
  if (hidden) lines = lines.map(() => '');
  return lines;
}

function frame(lines) {
  const title = ' A B Y S S   F A L L  /  C O M B A T ';
  const side = idiv(battleWidth - rlen(title), 2);
  let out = uiGreen + '╔' + rep('═', side) + title + rep('═', battleWidth - side - rlen(title)) + '╗\n';
  let split = false;
  for (const line of lines) {
    if (line === '─') out += '╟' + rep('─', battleWidth) + '╢\n';
    else if (line === '┬') { out += '╟' + rep('─', menuColumn) + '┬' + rep('─', battleWidth - menuColumn - 1) + '╢\n'; split = true; }
    else out += '║' + padVisible(line, battleWidth) + '║\n';
  }
  const bottom = split ? rep('═', menuColumn) + '╧' + rep('═', battleWidth - menuColumn - 1) : rep('═', battleWidth);
  return out + '╚' + bottom + '╝' + uiReset;
}

function moveEffect(name) {
  const [heal, h] = lookupStat(santebuff, name);
  if (h) return `Soin +${heal}`;
  const [shield, s] = lookupStat(defensebuff, name);
  if (s) return `Défense +${shield}`;
  return `Puiss. ${movePower(name)}`;
}

class Battle {
  constructor(info, stats, canFlee) {
    this.info = info;
    this.enemy = clone(stats);
    this.enemy.sante = enemyScale(stats.sante);
    this.enemyMax = this.enemy.sante;
    this.player = Joueur.race;
    this.saved = clone(Joueur.race);
    this.canFlee = canFlee;
    this.enemyPoison = { damage: 0, turns: 0 };
    this.playerPoison = { damage: 0, turns: 0 };
    this.command = 0;
    this.sub = -1;
    this.subSel = 0;
    this.message = [];
    this.more = false;
    this.hideEnemy = false;
    this.hidePlayer = false;
  }

  get playerName() { return Joueur.prenom || 'Héros'; }
  get classe() { return Joueur.classe; }
  get inventory() { return Joueur.inventaire; }

  subItems(command) {
    const cl = this.classe;
    if (command === cmdAttack) return [cl.attaque1, cl.attaque2, cl.attaque3];
    if (command === cmdMagic) return [cl.sort1, cl.sort2];
    if (command === cmdItems) return potionNames;
    return [];
  }

  async playerTurn() {
    if (await this.tickPoison(this.playerPoison, this.player, 'Tu') && this.player.sante <= 0) return false;
    this.message = [`Que doit faire ${this.playerName} ?`];
    this.more = false;
    for (;;) {
      this.render();
      const k = await getKey();
      const items = this.sub >= 0 ? this.subItems(this.sub).length : commandNames.length;
      if (isUp(k)) this.moveCursor(-1, items);
      else if (isDown(k)) this.moveCursor(1, items);
      else if (k.key === 'esc') this.sub = -1;
      else if (k.key === 'enter') {
        if (this.sub < 0) {
          if (this.command === cmdFlee) {
            const [done, escaped] = await this.tryFlee();
            if (done) return escaped;
            continue;
          }
          this.sub = this.command;
          this.subSel = 0;
          continue;
        }
        if (await this.useSubItem()) { this.sub = -1; return false; }
        this.message = [`Que doit faire ${this.playerName} ?`];
        this.more = false;
      }
    }
  }

  moveCursor(delta, items) {
    if (this.sub < 0) this.command = cycle(this.command, delta, items);
    else this.subSel = cycle(this.subSel, delta, items);
  }

  async tryFlee() {
    if (!this.canFlee) { await this.say('Impossible de fuir ce combat !'); return [false, false]; }
    const chance = clamp(50 + idiv(this.player.agilite - this.enemy.agilite, 2), 20, 90);
    if (randInt(100) < chance) { await this.say('Tu prends la fuite !'); return [true, true]; }
    await this.say("Tu n'arrives pas à fuir !");
    return [true, false];
  }

  async useSubItem() {
    const name = this.subItems(this.sub)[this.subSel];
    if (this.sub === cmdItems) return this.usePotion(name);
    return this.playerAction(name, this.sub === cmdMagic);
  }

  async usePotion(name) {
    const inv = this.inventory;
    if (!(inv[name] > 0)) { await this.say(`Tu n'as plus de ${name}.`); return false; }
    inv[name]--;
    const [stat, max, label] = name === 'potion de mana' ? ['mana', 'manaMax', 'PM'] : ['sante', 'santeMax', 'PV'];
    const gain = Math.min(objetsbuff[name], this.player[max] - this.player[stat]);
    this.player[stat] += gain;
    await this.say(`Tu bois une ${name}.`, `Tu récupères ${gain} ${label}.`);
    return true;
  }

  async playerAction(name, spell) {
    const [cost] = lookupStat(consoagicetat, name);
    if (cost > this.player.mana) { await this.say(`Pas assez de PM pour ${name} (${cost} PM).`); return false; }
    this.player.mana -= cost;
    const msgs = [`${this.playerName} utilise ${name} !`];
    let [heal, h] = lookupStat(santebuff, name);
    if (h) {
      heal = Math.min(heal, this.player.santeMax - this.player.sante);
      this.player.sante += heal;
      await this.say(...msgs, `Tu récupères ${heal} PV.`);
      return true;
    }
    const [shield, s] = lookupStat(defensebuff, name);
    if (s) {
      this.player.defense += shield;
      await this.say(...msgs, `Ta défense augmente de ${shield}.`);
      return true;
    }
    if (missed(this.player.agilite, this.enemy.agilite)) {
      await this.say(...msgs, this.info.title + " esquive l'attaque !");
      return true;
    }
    let power = movePower(name);
    if (power > 0) {
      if (!spell) power += weaponDamageBonus();
      if (this.classe.skills === 'fleche destructrice') power += 5;
      const [damage, critical] = rollDamage(power, this.enemy.defense);
      this.enemy.sante -= damage;
      await this.blink(true);
      if (critical) msgs.push('Coup critique !');
      msgs.push(`${this.info.title} perd ${damage} PV.`);
    }
    msgs.push(...applyEffects(name, this.enemy, this.enemyPoison, this.info.title, false));
    await this.say(...msgs);
    return true;
  }

  async enemyTurn() {
    if (await this.tickPoison(this.enemyPoison, this.enemy, this.info.title) && this.enemy.sante <= 0) return;
    const move = this.info.moves[randInt(this.info.moves.length)];
    const msgs = [`${this.info.title} utilise ${move} !`];
    if (missed(this.enemy.agilite, this.player.agilite)) { await this.say(...msgs, 'Tu esquives !'); return; }
    const power = movePower(move);
    if (power > 0) {
      const damage = Math.max(1, idiv(playerDamageTaken(power) * (90 + randInt(21)), 100));
      this.player.sante -= damage;
      await this.blink(false);
      msgs.push(`Tu perds ${damage} PV.`);
    }
    const resist = this.classe.skills === 'volonté de fer';
    msgs.push(...applyEffects(move, this.player, this.playerPoison, 'Ta', resist));
    await this.say(...msgs);
  }

  async tickPoison(p, target, who) {
    if (p.turns <= 0) return false;
    p.turns--;
    target.sante -= p.damage;
    await this.say(who === 'Tu' ? `Le mal te ronge : tu perds ${p.damage} PV.` : `Le mal ronge ${who} : ${p.damage} PV perdus.`);
    return true;
  }

  async victory() {
    this.hideEnemy = true;
    let xp = this.enemy.xp, gold = this.enemy.argent;
    if (this.playerName.toLowerCase() === 'maxime') xp *= 2;
    if (this.classe.skills === 'recompense doublé') gold *= 2;
    this.player.xp += xp;
    this.inventory.argent += gold;
    const msgs = [`${this.info.title} est vaincu !`, `+${xp} XP   •   +${gold} pièces d'or`];
    this.restoreBuffs();
    if (Levelup() > 0) msgs.push(`Niveau ${this.player.level} atteint ! Stats augmentées, PV et PM restaurés.`);
    await this.say(...msgs);
    lastMsg = `Victoire contre ${this.info.title} : +${xp} XP, +${gold} pièces.`;
  }

  async defeat() {
    this.hidePlayer = true;
    this.restoreBuffs();
    this.player.sante = this.player.santeMax;
    this.player.mana = this.player.manaMax;
    const lives = loseLife();
    if (lives === 0) { await this.say("Tu t'effondres...", "Tu n'as plus aucune vie."); return; }
    await this.say("Tu t'effondres...", `Tu perds une vie. Vies restantes : ${heartsColored(lives)}`, 'Tu reprends au dernier point de sauvegarde.');
  }

  restoreBuffs() {
    this.player.defense = this.saved.defense;
    this.player.agilite = this.saved.agilite;
  }

  heroSprite() {
    const arme = this.classe.arme;
    return arme === 'arc' ? S.archer : arme === 'dague' ? S.roublard : S.guerrier;
  }

  itemLabel(command, name) {
    if (command === cmdItems) return `${padR(name, 16)} x${this.inventory[name] || 0}`;
    if (command === cmdMagic) {
      const [cost] = lookupStat(consoagicetat, name);
      return `${padR(name, 18)} ${padL(cost, 3)} PM   ${moveEffect(name)}`;
    }
    return `${padR(name, 18)} ${moveEffect(name)}`;
  }

  screen(compact) {
    let enemyStatus = paint(uiBrightGreen, this.info.title.toUpperCase());
    if (this.enemyPoison.turns > 0) enemyStatus += '  ' + paint(ESC + '[95m', 'AFFAIBLI');
    const e = this.enemy;
    const enemyBox = infoBox(leftColumn - 2, enemyStatus,
      `PV ${statBar(e.sante, this.enemyMax, 16, hpColor(e.sante, this.enemyMax))} ${padL(Math.max(0, e.sante), 3)}/${this.enemyMax}`);

    const p = this.player;
    let header = `${paint(uiBrightGreen, this.playerName.toUpperCase())}  ${ClasseChoisie}`;
    header = padVisible(header, rightColumn - 12) + `Nv ${p.level}`;
    if (this.playerPoison.turns > 0) header += ' ' + paint(ESC + '[95m', '☠');
    const playerBox = infoBox(rightColumn - 2, header,
      `PV ${statBar(p.sante, p.santeMax, 20, hpColor(p.sante, p.santeMax))} ${padL(Math.max(0, p.sante), 3)}/${p.santeMax}`,
      `PM ${statBar(p.mana, p.manaMax, 20, ESC + '[94m')} ${padL(p.mana, 3)}/${p.manaMax}`,
      `XP ${statBar(p.xp % xpPerLevel, xpPerLevel, 20, ESC + '[96m')} ${padL(p.xp % xpPerLevel, 3)}/${xpPerLevel}`,
      'Vies ' + heartsColored(playerLives()));

    const enemySprite = spriteLines(this.info.sprite, compact, this.hideEnemy);
    const heroSprite = spriteLines(this.heroSprite(), compact, this.hidePlayer);
    const height = Math.max(enemySprite.length + playerBox.length, enemyBox.length + 1 + heroSprite.length);
    const left = Array(height).fill(''), right = Array(height).fill('');
    enemyBox.forEach((l, i) => { left[i] = ' ' + l; });
    heroSprite.forEach((l, i) => { left[height - heroSprite.length + i] = centerVisible(l, leftColumn); });
    enemySprite.forEach((l, i) => { right[i] = centerVisible(l, rightColumn); });
    playerBox.forEach((l, i) => { right[height - playerBox.length + i] = ' ' + l; });

    const lines = left.map((l, i) => padVisible(l, leftColumn) + right[i]);
    lines.push('─');
    const message = [...this.message];
    while (message.length < 3) message.push('');
    if (this.more) message[2] = padVisible(message[2], battleWidth - 4) + paint(uiBrightGreen, '▼');
    for (const l of message.slice(0, 3)) lines.push('  ' + l);
    lines.push('┬');

    const menu = commandNames.map((name, i) => {
      if (i !== this.command) return '   ' + name;
      return paint(this.sub >= 0 ? uiGreen : uiBrightGreen, ' ▸ ' + name);
    });
    const detail = ['', '', '', ''];
    if (this.sub < 0) {
      detail[0] = commandHelp[this.command];
      detail[3] = paint(DIM + uiGreen, 'Entrée : choisir   ↑/↓ : naviguer');
    } else {
      this.subItems(this.sub).forEach((name, i) => {
        const label = this.itemLabel(this.sub, name);
        detail[i] = i === this.subSel ? paint(uiBrightGreen, '▸ ' + label) : '  ' + label;
      });
      detail[3] = paint(DIM + uiGreen, 'Entrée : valider   Échap : retour');
    }
    for (let i = 0; i < menu.length; i++) lines.push(padVisible(menu[i], menuColumn) + '│ ' + detail[i]);
    return lines;
  }

  render() {
    Term.show(() => {
      const [, rows] = termSize();
      let lines = this.screen(false);
      if (lines.length + 2 > rows) lines = this.screen(true);
      printCentered(0, frame(lines));
    });
  }

  async say(...lines) {
    this.message = lines;
    this.more = true;
    this.render();
    await getKey();
    this.more = false;
  }

  async blink(enemy) {
    for (let i = 0; i < 2; i++) {
      if (enemy) this.hideEnemy = true; else this.hidePlayer = true;
      this.render();
      await sleep(70);
      this.hideEnemy = false;
      this.hidePlayer = false;
      this.render();
      await sleep(70);
    }
  }
}

async function battleTransition() {
  for (const shade of ['░', '▒', '▓', '█', '▓', '▒', '░']) {
    Term.show(() => {
      const [cols, rows] = termSize();
      const line = rep(shade, cols);
      for (let i = 0; i < rows; i++) Term.println(uiGreen + line);
    });
    await sleep(40);
  }
  Input.flush();
}

async function runBattle(name, canFlee) {
  const info = enemyInfos[name], stats = dicoennemis[name];
  if (!info || !stats || !Joueur) return 'lose';
  const race = Joueur.race;
  const b = new Battle(info, stats, canFlee);
  race.santeMax = Math.max(race.santeMax, race.sante);
  race.manaMax = Math.max(race.manaMax, race.mana);

  await battleTransition();
  await b.say(info.intro);

  let playerFirst = race.agilite > b.enemy.agilite;
  for (;;) {
    if (playerFirst) {
      if (await b.playerTurn()) { b.restoreBuffs(); return 'flee'; }
      if (race.sante <= 0) { await b.defeat(); return 'lose'; }
      if (b.enemy.sante <= 0) { await b.victory(); return 'win'; }
    }
    playerFirst = true;
    await b.enemyTurn();
    if (b.enemy.sante <= 0) { await b.victory(); return 'win'; }
    if (race.sante <= 0) { await b.defeat(); return 'lose'; }
  }
}

// =====================================================================
// Fins de partie (inventaire.go, vies.go)
// =====================================================================
async function Fin() {
  const r = Joueur.race;
  const lines = [
    'Le dragon des abysses est vaincu !',
    'La lumière revient sur le village.',
    '',
    `Niveau : ${r.level}   •   Vies restantes : ${heartsText(playerLives())}`,
    `Pièces d'or : ${Joueur.inventaire.argent}`,
    '',
    "Merci d'avoir joué à Abyss Fall.",
    'Appuie sur Entrée pour revenir au village.',
  ];
  Term.show(() => printCentered(0, uiBrightGreen + trimNL(S.victory) + uiReset, '', gamePanel("Fin de l'aventure", lines, largeWidth)));
  await waitEnter();
  lastMsg = '';
}

async function gameOver() {
  const r = Joueur.race;
  const lines = [
    'Tu as perdu ta dernière vie dans les abysses.',
    '',
    `Étage atteint : ${c}`,
    `Niveau : ${r.level}   •   XP : ${r.xp}`,
    `Pièces d'or : ${Joueur.inventaire.argent}`,
    '',
    "Appuie sur Entrée pour revenir à l'écran-titre.",
  ];
  Term.show(() => printCentered(0, ESC + '[91m' + trimNL(S.gameover) + uiReset, '', gamePanel('Game over', lines, largeWidth)));
  await waitEnter();
  Joueur = null;
  savedCheckpoint = null;
  lastMsg = '';
}

// =====================================================================
// Création du personnage (marchand.go)
// =====================================================================
async function AskPseudo() {
  let input = '';
  let message = '';
  Input.setTextMode(true);
  try {
    for (;;) {
      Term.show(() => {
        const lines = ['Entre ton pseudo (lettres uniquement).', '', uiBrightGreen + '>>> ' + uiReset + uiGreen + input + uiBrightGreen + '█'];
        if (message) lines.push('', message);
        lines.push('', 'Entrée : valider  •  Échap : retour');
        printCentered(0, gamePanel('Création du personnage', lines, largeWidth));
      });
      const k = await getKey();
      if (k.key === 'esc') return null;
      if (k.key === 'backspace') { input = Array.from(input).slice(0, -1).join(''); continue; }
      if (k.key === 'enter') {
        if (/^[a-zA-Z]+$/.test(input)) {
          const low = input.toLowerCase();
          return low[0].toUpperCase() + low.slice(1);
        }
        message = 'Pseudo invalide : utilise uniquement des lettres.';
        input = '';
        continue;
      }
      if (k.ch && rlen(input) < 20) input += k.ch;
    }
  } finally {
    Input.setTextMode(false);
  }
}

async function menuSelect(title, items, footer, minWidth, details) {
  let selected = 0;
  for (;;) {
    Term.show(() => printCentered(0, gameMenu(title, details ? details(selected) : null, items, selected, footer, minWidth)));
    const k = await getKey();
    if (k.key === 'esc') return -1;
    if (k.key === 'enter') return selected;
    if (isUp(k)) selected = cycle(selected, -1, items.length);
    else if (isDown(k)) selected = cycle(selected, 1, items.length);
  }
}

async function CreationPerso() {
  const prenom = await AskPseudo();
  if (!prenom) return;
  const footer = '↑/↓ ou Z/S : naviguer  •  Entrée : choisir  •  Échap : retour au menu';
  const classNames = ['Guerrier', 'Roublard', 'Archer'];
  const ci = await menuSelect('Choisis ta CLASSE', classNames, footer, largeWidth, (sel) => {
    const cl = CLASSES[classNames[sel]];
    return [`Arme : ${cl.arme}  •  Armure : ${cl.armure}`, `Compétence : ${cl.skills}`];
  });
  if (ci < 0) return;
  const raceNames = ['Humain', 'Elfe', 'Nain'];
  const ri = await menuSelect('Choisis ta RACE', raceNames, footer, largeWidth, (sel) => {
    const r = RACES[raceNames[sel]];
    return [`PV ${r.sante}  •  PM ${r.mana}  •  Défense ${r.defense}  •  Agilité ${r.agilite}  •  Niveau ${r.level}`];
  });
  if (ri < 0) return;

  ClasseChoisie = classNames[ci];
  RaceChoisie = raceNames[ri];
  const cl = CLASSES[ClasseChoisie];
  const race = clone(RACES[RaceChoisie]);
  race.santeMax = race.sante;
  race.manaMax = race.mana;
  Joueur = {
    prenom,
    race,
    classe: clone(cl),
    inventaire: clone(INVENTAIRES[ClasseChoisie]),
    equip: { [cl.arme]: 1, [cl.armure]: 1 },
    vies: startLives,
  };
  Term.show(() => printCentered(0, gamePanel('Fiche personnage', [...characterSheet(), '', 'Appuie sur une touche pour continuer.'], largeWidth)));
  await getKey();
}

// =====================================================================
// Village (affichestat.go)
// =====================================================================
async function pause(title, text, drawFn) {
  Term.show(() => drawFn(gamePanel(title, [text, '', 'Appuie sur une touche pour continuer.'], normalWidth)));
  await getKey();
}

async function Village() {
  const items = ['Forge', 'Marchand', 'Puits', 'Revenir au menu'];
  let selected = 0;
  let message = '';
  for (;;) {
    Term.show(() => {
      const r = Joueur.race;
      const details = [
        `Vies : ${heartsText(playerLives())}   PV : ${r.sante}/${Math.max(r.santeMax, r.sante)}`,
        `Or : ${Joueur.inventaire.argent} pièces`,
      ];
      if (savedCheckpoint) details.push(`Puits : sauvegarde à l'étage ${savedCheckpoint.floor}/${dungeonFloors}`);
      if (message) details.push('', message);
      printScene(S.hub, gameMenu('Village', details, items, selected, '↑/↓ ou Z/S : naviguer  •  Entrée : entrer  •  Échap : menu', normalWidth));
    });
    const k = await getKey();
    if (k.key === 'esc') return;
    if (isUp(k)) selected = cycle(selected, -1, items.length);
    else if (isDown(k)) selected = cycle(selected, 1, items.length);
    else if (k.key === 'enter') {
      if (selected === 0) {
        await pause('La forge', 'Le forgeron attise les braises.', (p) => printPixelScene(S.forge, p));
        await Amelioration();
      } else if (selected === 1) {
        await pause('Le marchand', "Le marchand t'accueille dans sa boutique.", (p) => printScene(S.marchand, p));
        await Marchand();
      } else if (selected === 2) {
        await pause('Le puits', 'Tu descends dans le puits des abysses.', (p) => printCentered(0, p));
        await Deplacement();
        if (!Joueur) return;
        healPlayer();
        message = 'Tu te reposes au village : PV et PM restaurés.';
      } else {
        return;
      }
    }
  }
}

// =====================================================================
// Options (options.go)
// =====================================================================
function applyTheme() {
  uiGreen = couleurs[couleur].normal;
  uiBrightGreen = couleurs[couleur].vif;
  document.documentElement.dataset.theme = couleurs[couleur].nom.toLowerCase();
}

async function Options() {
  let selected = 0;
  for (;;) {
    const items = [
      'Difficulté : ◂ ' + difficultes[difficulte].nom + ' ▸',
      'Couleur : ◂ ' + couleurs[couleur].nom + ' ▸',
      'Taille des cases : ◂ ' + tailleCaseNom() + ' ▸',
      'Commandes',
      'Retour',
    ];
    Term.show(() => printCentered(0, gameMenu('Options', null, items, selected, '↑/↓ : naviguer  •  ←/→ ou Entrée : changer  •  Échap : retour', largeWidth)));
    const k = await getKey();
    let delta = 0;
    if (k.key === 'esc') return;
    if (isUp(k)) selected = cycle(selected, -1, items.length);
    else if (isDown(k)) selected = cycle(selected, 1, items.length);
    else if (isLeft(k)) delta = -1;
    else if (isRight(k) || k.key === 'enter') delta = 1;
    if (delta === 0) continue;
    if (selected === 0) difficulte = cycle(difficulte, delta, difficultes.length);
    else if (selected === 1) { couleur = cycle(couleur, delta, couleurs.length); applyTheme(); }
    else if (selected === 2) tailleCase = cycle(tailleCase, delta, 4);
    else if (selected === 3 && k.key === 'enter') {
      Term.show(() => printCentered(0, gamePanel('Commandes', [
        'Menus : ↑/↓ ou Z/S, Entrée pour valider',
        'Carte : flèches ou Z/Q/S/D (W/A aussi)',
        'R : fiche du personnage    Échap : retour / quitter',
        '',
        'Sur la carte :',
        '  personnage blanc : toi      losange rouge : ennemi',
        '  bloc jaune : coffre         escalier cyan : étage suivant',
        '  flamme : point de sauvegarde (à allumer en marchant dessus)',
        '  monstre violet : le dragon, au dernier étage',
        '',
        'Tu as 3 vies : une défaite en coûte une et te ramène',
        'au dernier point de sauvegarde. Plus de vies : game over.',
        '',
        'Appuie sur une touche pour revenir.',
      ], largeWidth)));
      await getKey();
    } else if (selected === 4 && k.key === 'enter') return;
  }
}

// =====================================================================
// Écran-titre (hub_art.go)
// =====================================================================
async function Accueil() {
  const items = ['Lancer le jeu', 'Options', 'Quitter'];
  const title = () => uiGreen + trimNL(S.title) + uiReset;
  if (!Joueur) {
    Term.show(() => printCentered(0, title(), '', uiGreen + "Appuie sur n'importe quelle touche..." + uiReset));
    await sleep(120);
    await getKey();
  } else {
    items[0] = 'Continuer';
  }
  let selected = 0;
  for (;;) {
    Term.show(() => printCentered(0, title(), '',
      gameMenu('Choisis ton destin', null, items, selected, '↑/↓ ou Z/S : naviguer  •  Entrée : choisir  •  Échap : quitter', largeWidth)));
    const k = await getKey();
    if (k.key === 'esc') return 'quitter';
    if (isUp(k)) selected = cycle(selected, -1, items.length);
    else if (isDown(k)) selected = cycle(selected, 1, items.length);
    else if (k.key === 'enter') {
      if (selected === 0) {
        if (!Joueur) {
          await CreationPerso();
          if (!Joueur) continue;
        }
        return 'lancer';
      }
      if (selected === 1) await Options();
      if (selected === 2) return 'quitter';
    }
  }
}

async function quitScreen() {
  Term.show(() => printCentered(0, gamePanel('À bientôt', ['Merci d\'avoir joué à Abyss Fall.', '', 'Appuie sur une touche pour revenir à l\'écran-titre.'], normalWidth)));
  await getKey();
}

// =====================================================================
// Boucle principale (main.go)
// =====================================================================
async function main() {
  applyTheme();
  for (;;) {
    if ((await Accueil()) === 'lancer') await Village();
    else await quitScreen();
  }
}

main().catch((err) => {
  console.error(err);
  Term.show(() => printCentered(0, gamePanel('Erreur', [String(err && err.message || err), '', 'Recharge la page pour relancer le jeu.'], normalWidth)));
});
