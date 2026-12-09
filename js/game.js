'use strict';
// Abyss Fall — version web. Portage fidèle du jeu Go en terminal (dossier piscine/).

const DATA = window.ABYSS_DATA;

// BUREAU : le jeu tourne dans l'application installée (Electron), pas dans un navigateur
const BUREAU = navigator.userAgent.includes('Electron/');
const PLEIN_ECRAN = navigator.platform.startsWith('Mac') ? 'Ctrl + Cmd + F' : 'F11';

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
  const header = ' ' + title.toUpperCase() + ' ';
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
  let lines = trimNL(art).split('\n');
  let artWidth = 0;
  for (const l of lines) artWidth = Math.max(artWidth, rlen(l));
  const maxW = cols - 2, maxH = Math.max(6, rows - panel.split('\n').length - 1);
  // trop grand pour l'écran : on réduit le dessin plutôt que de le cacher
  if (artWidth > maxW || lines.length > maxH) lines = shrinkArt(lines, artWidth, Math.min(artWidth, maxW), Math.min(lines.length, maxH));
  printCentered(0, uiGreen + lines.join('\n') + uiReset, '', panel);
}

// shrinkArt : réduit un dessin en caractères (échantillonnage des lignes et
// colonnes) ; un caractère plein l'emporte sur un vide pour garder les traits.
function shrinkArt(lines, width, outW, outH) {
  const grid = lines.map((l) => { const a = Array.from(l); while (a.length < width) a.push(' '); return a; });
  const out = [];
  for (let y = 0; y < outH; y++) {
    const y0 = Math.floor((y * grid.length) / outH), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * grid.length) / outH));
    let s = '';
    for (let x = 0; x < outW; x++) {
      const x0 = Math.floor((x * width) / outW), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / outW));
      let ch = ' ';
      for (let yy = y0; yy < y1 && ch === ' '; yy++) for (let xx = x0; xx < x1 && ch === ' '; xx++) ch = grid[yy][xx];
      s += ch;
    }
    out.push(s.replace(/\s+$/, ''));
  }
  return out;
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
  // trop peu de place : le décor est réduit (jamais masqué)
  const zoom = Math.max(0.25, Math.min((cols - 2) / (2 * width), (rows - panelHeight - 1) / grid.length, maxPixelZoom));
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
  'roi gobelin': { sante: 120, defense: 25, agilite: 50, argent: 60, xp: 60 },
  'seigneur squelette': { sante: 170, defense: 35, agilite: 45, argent: 90, xp: 80 },
  'vampire ancien': { sante: 220, defense: 45, agilite: 60, argent: 120, xp: 100 },
  'seigneur bandit': { sante: 260, defense: 55, agilite: 50, argent: 150, xp: 120 },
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
let godMode = false; // pseudo « SuperMax » : invincible, mana infini, bourse pleine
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

const weaponDamageBonus = () => Math.max((Joueur.equip[Joueur.classe.arme] || 0) - 1, 0) * 5 + legendaryBonus();
const armorDefenseBonus = () => Math.max((Joueur.equip[Joueur.classe.armure] || 0) - 1, 0) * 5;
const playerDamageTaken = (attack) => Math.max(enemyScale(attack) - idiv(Joueur.race.defense + armorDefenseBonus(), 10), 0);

// Décor du marchand en pixel art, dans le même style que la forge
// (# % + . : nuances de vert ; @ * o : : leurs versions claires).
const marchandPixelArt = [
  '################################################',
  '%%%%%%%%#%%%%%%%%%%%%%%#%%%%%%%%%%%%%%%#%%%%%%%%',
  '.... ...#.. ......  ...:...  .......#.... .... .',
  '############### ..    :@:    ..  ###############',
  '%.o..*..o..*..% ..   @*o*@   ..  %    o@@@o    %',
  '%.@..@..@..@..% ..    @#@    ..  %   @@#*#@@   %',
  '###############       %%%%       %   @@#*#@@   %',
  '%..*o..o*..*o.%     %%%%%%%%     %    o@@@o    %',
  '%..@@..@@..@@.%    %%%++++%%%    ###############',
  '###############    %%+@++@+%%    %  .o.   .o.  %',
  '%.o..o..*..o..%    %%++#+++%%    % .*@*. .*@*. %',
  '%.@..@..@..@..%     %######%     % .@@@. .@@@. %',
  '###############   %%%%####%%%%   ###############',
  ' .%%%%%.  .  .  ++%%%%%%%%%%%%++  .  ######### .',
  ' .%#%#%. .  .  ++%%%%%%%%%%%%%%++  . #%%%#%%%# .',
  '################################################',
  '%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%',
  '%  o*o   :@@:      o@o    o@o      :@@:   o*o  %',
  '%  *@*   @##@  .   @@@    @@@   .  @##@   *@*  %',
  '################################################',
  ' #..#  .     .     .      .         .     . #..#',
  ' #%%#    .      .      .      .      .      #%%#',
].join('\n');

// forge et marchand : le texte se réduit si besoin pour que le décor (22 lignes)
// et le menu tiennent toujours ensemble
const shopFit = { cols: 110, rows: 44 };

async function runShopMenu(title, art, scene, itemsFn, selectItem) {
  let selected = 0;
  let message = '';
  for (;;) {
    const items = itemsFn();
    Term.show(() => {
      const details = [`Argent : ${Joueur.inventaire.argent} pièces`];
      if (message) details.push(message);
      scene(art, gameMenu(title, details, itemsFn(), selected, '↑/↓ ou Z/S : choisir  •  Entrée : valider  •  Échap : retour', normalWidth));
    }, shopFit);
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
  await runShopMenu('Marchand', marchandPixelArt, printPixelScene, () => [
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
    ...(legendaryBonus() ? [`Arme légendaire : ${legendaryById(Joueur.legendaireEquipe).nom} (+${legendaryBonus()} dégâts)`] : []),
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
// Inventaire (touche I)
// =====================================================================
const isInventoryKey = (k) => k.ch === 'i' || k.ch === 'I';

function itemDescription(name) {
  if (name === 'potion de soin') return `rend ${objetsbuff[name]} PV`;
  if (name === 'potion de mana') return `rend ${objetsbuff[name]} PM`;
  if (lootPrices[name]) return `butin, se vend ${lootPrices[name]} pièces`;
  return '';
}

function inventoryItems() {
  const inv = Joueur.inventaire;
  const order = (n) => (n in objetsbuff ? 0 : 1);
  return Object.keys(inv)
    .filter((n) => n !== 'argent' && inv[n] > 0)
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b));
}

function usePotionOutside(name) {
  const inv = Joueur.inventaire;
  const r = Joueur.race;
  r.santeMax = Math.max(r.santeMax, r.sante);
  r.manaMax = Math.max(r.manaMax, r.mana);
  const [stat, max, label] = name === 'potion de mana' ? ['mana', 'manaMax', 'PM'] : ['sante', 'santeMax', 'PV'];
  if (r[stat] >= r[max]) return `Tes ${label} sont déjà au maximum.`;
  const gain = Math.min(objetsbuff[name], r[max] - r[stat]);
  inv[name]--;
  r[stat] += gain;
  return `Tu bois une ${name} : +${gain} ${label}.`;
}

// overlayPanel pose un panneau au centre de l'écran, par-dessus ce qui est déjà
// dessiné (la carte reste visible autour), avec une ombre portée.
function overlayPanel(panel) {
  const [cols, rows] = termSize();
  const lines = panel.split('\n');
  const width = Math.max(...lines.map(visibleLen));
  const row0 = Math.max(0, idiv(rows - lines.length, 2));
  const col0 = Math.max(0, idiv(cols - width, 2));
  const shadow = rep(' ', width);
  lines.forEach((_, i) => Term.overlay(row0 + i + 1, col0 + 2, shadow, '#000000'));
  lines.forEach((l, i) => Term.overlay(row0 + i, col0, uiGreen + l, Term.bgColor));
}

// ---------- Panneau « salle du donjon » ----------
// Même vocabulaire que la carte : murs pleins texturés (█ ▓), sol en damier (░),
// torches jaunes sur le mur du haut, barre d'état en bas comme sous la carte.
const wallRow = (width, row) => {
  let s = '';
  for (let x = 0; x < width; x++) s += (x + 2 * (row % 2)) % 4 === 3 ? '▓' : '█';
  return s;
};
const floorRow = (n, row, offset) => {
  let s = '';
  for (let i = 0; i < n; i++) s += (offset + i + row) % 2 === 0 ? '░' : ' ';
  return s;
};

// dungeonPanel : title (texte du mur du haut), lines (contenu, codes ANSI admis ;
// '' = ligne de sol), status (barre d'état sous le panneau).
function dungeonPanel(title, lines, status, minInner) {
  const [cols] = termSize();
  let inner = Math.max(minInner, ...lines.map((l) => visibleLen(l) + 6), visibleLen(title) + 16);
  inner = Math.min(inner, cols - 8);
  const W = inner + 4;
  const wall = themeColor(), floor = themeDim(), torch = ESC + '[1;93m', bright = themeBright();
  const out = [];
  // mur du haut : texture + torches + titre gravé au centre
  out.push(wall + wallRow(W, 0) + uiReset);
  const t = ` ${title} `;
  const tl = visibleLen(t);
  const tStart = idiv(W - tl, 2);
  const t1 = Math.max(2, idiv(tStart, 2) - 1), t2 = W - t1 - 2;
  let row1 = '';
  const base = wallRow(W, 1);
  for (let x = 0; x < W;) {
    if (x === t1 || x === t2) { row1 += torch + '◢◣' + uiReset + wall; x += 2; continue; }
    if (x === tStart) { row1 += uiReset + bright + t + uiReset + wall; x += tl; continue; }
    row1 += base[x]; x++;
  }
  out.push(wall + row1 + uiReset);
  // bord du mur au-dessus du sol (comme sur la carte)
  out.push(wall + '██' + rep('▀', inner) + '██' + uiReset);
  // sol + contenu
  const body = ['', ...lines, ''];
  body.forEach((l, i) => {
    const r = i + 3;
    const len = visibleLen(l);
    // sol en damier sur les bords, zone de texte dégagée au centre
    const edge = i === 0 || i === body.length - 1;
    if (edge) { out.push(wall + '██' + floor + floorRow(inner, r, 2) + uiReset + wall + '██' + uiReset); return; }
    const left = floorRow(2, r, 2);
    const right = floorRow(2, r, inner);
    const content = uiReset + uiGreen + l + uiReset + rep(' ', inner - 4 - len);
    out.push(wall + '██' + floor + left + content + floor + right + uiReset + wall + '██' + uiReset);
  });
  // mur du bas
  out.push(wall + wallRow(W, body.length + 3) + uiReset);
  // barre d'état, comme sous la carte
  out.push(uiReset + padVisible(status, W) + uiReset);
  return out.join('\n');
}

const invIcon = (name) => {
  if (name === 'potion de soin') return ESC + '[1;91m♥';
  if (name === 'potion de mana') return ESC + '[1;94m♦';
  return ESC + '[93m▪';
};

// Inventaire : under redessine l'écran de derrière (la carte, le village) et
// le panneau s'affiche par-dessus, comme une fenêtre dans la page.
async function Inventaire(under, big = false) {
  let selected = 0;
  let message = '';
  for (;;) {
    // entrées sélectionnables : armes légendaires puis objets du sac
    const legends = (Joueur.legendaires || []).map(legendaryById).filter(Boolean);
    const items = inventoryItems();
    const total = legends.length + items.length;
    selected = total ? clamp(selected, 0, total - 1) : 0;
    Term.show(() => {
      const r = Joueur.race, cl = Joueur.classe, eq = Joueur.equip, inv = Joueur.inventaire;
      const nameWidth = Math.max(16, ...items.map(rlen), ...legends.map((l) => rlen(l.nom)));
      const heading = (txt) => uiBrightGreen + '▌' + txt + uiReset;
      const dim = (txt) => DIM + uiGreen + txt + uiReset;
      const equippedLegend = Joueur.legendaireEquipe ? legendaryById(Joueur.legendaireEquipe) : null;
      const lines = [heading('ÉQUIPEMENT')];
      if (equippedLegend) lines.push(`  ${equippedLegend.color}⚔${uiReset} ${equippedLegend.color}${padR(equippedLegend.nom, nameWidth)}${uiReset}${dim(` légendaire, +${equippedLegend.bonus} dégâts`)}`);
      else lines.push(`  ${ESC}[97m⚔${uiReset} ${uiGreen}${padR(cl.arme, nameWidth)}${dim(` niv. ${eq[cl.arme]}`)}`);
      lines.push(`  ${ESC}[97m▣${uiReset} ${uiGreen}${padR(cl.armure, nameWidth)}${dim(` niv. ${eq[cl.armure]}`)}`);
      if (legends.length) {
        lines.push('', heading('ARMES LÉGENDAIRES'));
        legends.forEach((l, i) => {
          const sel = i === selected;
          const cursor = sel ? ESC + '[1;97m▸' : ' ';
          const on = Joueur.legendaireEquipe === l.id;
          const label = (sel ? uiBrightGreen : uiGreen) + padR(l.nom, nameWidth) + '  ' + (on ? ESC + '[1;93mÉQUIPÉE' : '       ');
          lines.push(` ${cursor}${uiReset}${l.color}★${uiReset} ${label}${uiReset} ${dim(`+${l.bonus} dégâts`)}`);
        });
      }
      lines.push('', heading('SAC'));
      if (!items.length) lines.push(dim('  Ton sac est vide.'));
      items.forEach((n, j) => {
        const i = j + legends.length;
        const sel = i === selected;
        const cursor = sel ? ESC + '[1;97m▸' : ' ';
        const label = (sel ? uiBrightGreen : uiGreen) + padR(n, nameWidth) + '  x' + padR(String(inv[n]), 3);
        lines.push(` ${cursor}${uiReset}${invIcon(n)}${uiReset} ${label}${uiReset} ${dim(itemDescription(n))}`);
      });
      lines.push('');
      if (message) lines.push(uiBrightGreen + message + uiReset, '');
      lines.push(dim(total ? '↑/↓ choisir  •  Entrée utiliser / équiper  •  I / Échap fermer' : 'I / Échap fermer'));
      const status = `${uiGreen} ${heartsColored(playerLives())}${uiGreen} │ Or ${inv.argent} │ PV ${r.sante}/${Math.max(r.santeMax, r.sante)} │ PM ${r.mana}/${Math.max(r.manaMax, r.mana)}${godMode ? ' │ ' + ESC + '[1;93mGOD MODE' : ''}`;
      const panel = dungeonPanel('I N V E N T A I R E', lines, status, 52);
      if (under) { under(); overlayPanel(panel); } else printCentered(0, panel);
    }, big);
    const k = await getKey();
    if (k.key === 'esc' || isInventoryKey(k)) return;
    if (!total) continue;
    if (isUp(k)) { selected = cycle(selected, -1, total); message = ''; }
    else if (isDown(k)) { selected = cycle(selected, 1, total); message = ''; }
    else if (k.key === 'enter') {
      if (selected < legends.length) {
        const l = legends[selected];
        if (Joueur.legendaireEquipe === l.id) { Joueur.legendaireEquipe = null; message = `Tu ranges ${l.nom}.`; }
        else { Joueur.legendaireEquipe = l.id; message = `Tu équipes ${l.nom} : +${l.bonus} dégâts.`; }
      } else {
        const name = items[selected - legends.length];
        message = name in objetsbuff ? usePotionOutside(name) : `${name} : à vendre chez le marchand.`;
      }
    }
  }
}

// =====================================================================
// Animation : perte d'une vie
// =====================================================================
const heartShape = [
  ' ## ## ',
  '#######',
  '#######',
  ' ##### ',
  '  ###  ',
  '   #   ',
];

// heartRows : un cœur en blocs. state : 'full' | 'flash' | 'crack1' | 'crack2' | 'empty'
function heartRows(state, scale) {
  const px = rep('█', 2 * scale), blank = rep(' ', 2 * scale);
  const color = state === 'flash' ? ESC + '[1;97m' : state === 'empty' ? ESC + '[90m' : ESC + '[1;91m';
  const gap = state === 'crack1' ? 1 : state === 'crack2' ? 2 : 0;
  const out = [];
  heartShape.forEach((row, r) => {
    const cells = Array.from(row);
    // fissure en zigzag au milieu du cœur
    const split = 3 + (r % 2);
    let s = '';
    cells.forEach((cch, x) => {
      if (gap && x === split) s += rep(' ', gap * scale);
      if (cch !== '#') s += blank;
      else if (state === 'empty') s += rep('░', 2 * scale);
      else s += px;
    });
    s += rep(' ', (2 - gap) * scale); // largeur constante
    for (let k = 0; k < scale; k++) out.push(color + s + uiReset);
  });
  return out;
}

async function lifeLostFx(before, after) {
  if (before <= after) return;
  Term.setLarge(true);
  const [cols, rows] = termSize();
  const n = Math.max(before, 1);
  const slot = (scale) => (14 + 2) * scale + 4;
  let scale = 2;
  if (n * slot(scale) > cols - 4 || heartShape.length * scale + 8 > rows) scale = 1;
  const draw = (states, text) => Term.show(() => {
    const hearts = states.map((st) => heartRows(st, scale));
    const lines = [];
    for (let r = 0; r < hearts[0].length; r++) lines.push(hearts.map((h) => h[r]).join('    '));
    printCentered(0, lines.join('\n'), '', text);
  }, true);
  const states = (last) => Array.from({ length: n }, (_, i) => (i < after ? 'full' : i === n - 1 ? last : 'empty'));
  // flash rouge sur tout l'écran
  for (const shade of ['▓', '▒', '░']) {
    Term.show(() => { for (let i = 0; i < rows; i++) Term.println(ESC + '[31m' + rep(shade, cols)); }, true);
    await sleep(55);
  }
  const title = ESC + '[1;91m' + 'T U   P E R D S   U N E   V I E' + uiReset;
  draw(states('full'), title);
  await sleep(450);
  for (let i = 0; i < 3; i++) {
    draw(states('flash'), title); await sleep(110);
    draw(states('full'), title); await sleep(110);
  }
  draw(states('crack1'), title); await sleep(160);
  draw(states('crack2'), title); await sleep(220);
  const left = after > 0
    ? `${uiGreen}Vies restantes : ${heartsColored(after)}`
    : ESC + "[91mTu n'as plus aucune vie...";
  draw(states('empty'), title + '\n\n' + left + uiReset);
  await sleep(1300);
  Input.flush();
}

// =====================================================================
// Carte : décor et rendu (map_design.go)
// =====================================================================
const tileTorch = 'T', tilePillar = 'I', tileCrate = 'B', tileRubble = 'R', tileWater = 'W';
const tileShrine = 'K', tileShrineLit = 'k';
// salles des armes légendaires : sols décorés (praticables), décors et piédestaux
const tileCarpet = 'r', tileGrass = 'v';
const tileArmor = 'a', tileTree = 't', tileTarget = 'g', tileAnvil = 'n', tileBrazier = 'f';
const tilePedestalEmpty = 'E';
const tilePortal = 'L', tileExit = 'X';
const tileSecret = 'H'; // mur fissuré qui cache le passage vers la salle légendaire
const tileFloorBoss = 'Z'; // boss d'étage : vaincu, il laisse place à l'escalier
const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const key = (x, y) => y * 1000 + x;

const isWallCell = (cell) => ['|', '-', '0', '_', '+', tileTorch, 'H'].includes(cell);
const mapWalkable = (cell) => cell === ' ' || cell === 'C' || cell === 'O' || cell === tileShrine || cell === tileShrineLit || cell === tileCarpet || cell === tileGrass;
const passableCell = (cell) => mapWalkable(cell) || cell === '#' || cell === 'D' || cell === 'P' || cell === 'Z';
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
  [tileCarpet]: art(fixedColor(ESC + '[31m'), ['▒▒', '▒▒'], ['▒▒▒▒', '▒▒▒▒', '▒▒▒▒', '▒▒▒▒']),
  [tileGrass]: art(fixedColor(ESC + '[32m'), ['▖ ', ' ▘'], ['▖ ▗ ', '  ▘ ', ' ▝  ', '▗  ▖']),
  [tileArmor]: art(fixedColor(ESC + '[37m'), ['▄▄', '▐▌'], [' ▄▄ ', '▐██▌', ' ██ ', ' ▐▌ ']),
  [tileTree]: art(fixedColor(ESC + '[32m'), ['▟▙', '▐▌'], [' ▄▄ ', '████', '▀██▀', ' ▐▌ ']),
  [tileTarget]: art(fixedColor(ESC + '[1;91m'), ['▛▜', '▙▟'], ['▗▄▄▖', '▌██▐', '▌██▐', '▝▀▀▘']),
  [tileAnvil]: art(fixedColor(ESC + '[90m'), ['▄▄', '▟▙'], ['▄▄▄▄', '▀██▀', ' ██ ', '▟██▙']),
  [tileBrazier]: art(fixedColor(ESC + '[1;91m'), ['◢◣', '▐▌'], [' ◢◣ ', '◢██◣', '▀██▀', ' ▐▌ ']),
  [tileSecret]: art(themeColor, ['█▚', '▞█'], ['████', '██▚█', '█▞██', '████']),
  [tileFloorBoss]: art(fixedColor(ESC + '[1;91m'), ['▲▲', '██'], ['▲◢◣▲', '████', '█◤◥█', '▀██▀']),
  [tilePortal]: art(fixedColor(ESC + '[1;95m'), ['◢◣', '▌▐'], [' ◢◣ ', '◢▀▀◣', '▌▒▒▐', '▌▒▒▐']),
  [tileExit]: art(fixedColor(ESC + '[93m'), ['▛▜', '▌▐'], ['▛▀▀▜', '▌  ▐', '▌  ▐', '▌  ▐']),
  [tilePedestalEmpty]: art(fixedColor(ESC + '[90m'), ['  ', '▟▙'], ['    ', '    ', ' ▄▄ ', '▟██▙']),
};
// =====================================================================
// Armes légendaires : une par étage profond (3 à 5), chacune dans sa propre salle,
// posée sur un piédestal au centre.
// =====================================================================
const LEGENDAIRES = {
  S: {
    id: 'lame', nom: "Lame d'Aube", type: 'épée', bonus: 30, floor: 3,
    salle: "Salle de la Lame d'Aube", color: ESC + '[1;96m',
    perk: "+30 dégâts. Forgée dans la première lueur du jour.",
    desc: "Une épée d'argent pâle dont le fil luit comme l'horizon au lever du soleil.",
    poids: 'Léger', origine: "Forge d'Orvan l'Aveugle",
    histoire: "Lorsque le premier soleil se leva sur les Abysses, le forgeron aveugle Orvan recueillit sa lueur dans un creuset d'argent et y trempa une lame sept jours durant. Les chroniques disent que la Lame d'Aube ne s'émousse jamais tant qu'il reste une étincelle d'espoir chez celui qui la porte.",
    small: ['◢◣', '▟▙'], big: [' ◢◣ ', ' ▐▌ ', '─┼┼─', '▟██▙'],
    art: [
      '   @   ',
      '  @#@  ',
      '  @#@  ',
      '  @#@  ',
      '  @#@  ',
      '  @#@  ',
      '  @#@  ',
      '  @#@  ',
      '+++++++',
      '  +%+  ',
      '   %   ',
      '   %   ',
      '  +++  ',
    ],
  },
  Y: {
    id: 'arc', nom: 'Arc de Sylve', type: 'arc', bonus: 25, floor: 4,
    salle: 'Bosquet de Sylve', color: ESC + '[1;92m',
    perk: '+25 dégâts. Taillé dans le cœur d\'un arbre millénaire.',
    desc: "Un arc de bois vivant, encore couvert de jeunes pousses, tendu d'un crin argenté.",
    poids: 'Très léger', origine: 'Grand Chêne de Sylve',
    histoire: "Taillé dans le cœur du Grand Chêne de Sylve, le dernier arbre à avoir poussé au fond du puits, cet arc fut tendu d'un crin de licorne par la gardienne Elwen. On raconte que ses flèches ne manquent jamais leur cible, car le vent lui-même se lève pour les guider.",
    small: ['◢▌', '▟▙'], big: [' ▄▀▌', '▐──▌', ' ▀▄▌', '▟██▙'],
    art: [
      '       ##    ',
      '      %  #   ',
      '     %    #  ',
      '    %     #  ',
      '   %      #  ',
      '  +@@@@@@@@@@',
      '   %      #  ',
      '    %     #  ',
      '     %    #  ',
      '      %  #   ',
      '       ##    ',
    ],
  },
  M: {
    id: 'masse', nom: 'Masse du Titan', type: 'masse', bonus: 40, floor: 5,
    salle: 'Forge du Titan', color: ESC + '[1;91m',
    perk: '+40 dégâts. Si lourde que seuls les braves la soulèvent.',
    desc: 'Une masse de pierre volcanique hérissée de pointes, encore tiède au toucher.',
    poids: 'Écrasant', origine: 'Cœur du volcan Gorrhak',
    histoire: "Le titan Gorrhak forgea cette masse dans le cœur d'un volcan pour briser les chaînes de son peuple. À sa mort, nul ne put la soulever pendant mille ans. Elle ne se laisse porter que par ceux dont le courage pèse plus lourd qu'elle.",
    small: ['██', '▟▙'], big: ['▗██▖', '▝██▘', ' ▐▌ ', '▟██▙'],
    art: [
      '   +@+   ',
      '  #####  ',
      ' ##@#### ',
      '@#######@',
      ' ##@##@# ',
      '  #####  ',
      '   +%+   ',
      '    %    ',
      '    %    ',
      '    %    ',
      '   +++   ',
    ],
  },
};
const legendaryById = (id) => Object.values(LEGENDAIRES).find((l) => l.id === id);
for (const [tile, l] of Object.entries(LEGENDAIRES)) tileArts[tile] = art(fixedColor(l.color), l.small, l.big);

function legendaryBonus() {
  if (!Joueur || !Joueur.legendaireEquipe) return 0;
  const l = legendaryById(Joueur.legendaireEquipe);
  return l ? l.bonus : 0;
}
const ownsLegendary = (id) => !!(Joueur && Joueur.legendaires && Joueur.legendaires.includes(id));

// legendaryArtLines : grand dessin de l'arme (chaque pixel = 2 cases)
function legendaryArtLines(l) {
  const colors = { '#': l.color, '@': ESC + '[1;97m', '%': ESC + '[33m', '+': ESC + '[1;93m' };
  return l.art.map((row) => {
    let s = '', cur = '';
    for (const ch of row) {
      if (ch === ' ') { s += '  '; continue; }
      if (colors[ch] !== cur) { cur = colors[ch]; s += uiReset + cur; }
      s += '██';
    }
    return s + uiReset;
  });
}

// wrapText : coupe un texte en lignes de largeur maximale width
function wrapText(text, width) {
  const out = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && rlen(line) + 1 + rlen(word) > width) { out.push(line); line = word; }
    else line = line ? line + ' ' + word : word;
  }
  if (line) out.push(line);
  return out;
}

// legendCard : la fenêtre « arme mythique ». À gauche, l'arme dans un cadre
// doré (reflet qui glisse, étincelles) ; à droite, rang, caractéristiques,
// description et légende qui s'écrit peu à peu (reveal = caractères visibles).
function legendCard(l, frame, reveal, equipped) {
  const [cols] = termSize();
  const gold = ESC + '[1;93m', goldDim = ESC + '[33m', white = ESC + '[1;97m';
  const dim = DIM + uiGreen, text = uiGreen;
  const artW = Math.max(...l.art.map(rlen));
  const leftIn = Math.max(26, artW * 2 + 6);
  const rightW = clamp(cols - leftIn - 12, 30, 46);

  // --- colonne de droite ---
  const right = [];
  const add = (str) => right.push(str);
  const heading = (t) => add(gold + '◆ ' + t + uiReset);
  add(l.color + l.nom.toUpperCase().split('').join(' ') + uiReset);
  add(gold + '★★★★★ MYTHIQUE' + uiReset + dim + '  ·  ' + l.type + ' légendaire' + uiReset);
  add(goldDim + rep('─', rightW) + uiReset);
  heading('CARACTÉRISTIQUES');
  const stat = (k, v) => add(`  ${dim}${padR(k, 10)}${uiReset}${text}${v}${uiReset}`);
  stat('Dégâts', `${white}+${l.bonus}${uiReset}${text}  (attaques physiques)`);
  stat('Type', l.type[0].toUpperCase() + l.type.slice(1));
  stat('Rareté', gold + 'Mythique' + uiReset);
  stat('Poids', l.poids);
  stat('Origine', l.origine);
  stat('Statut', equipped ? uiBrightGreen + 'Équipée' + uiReset : 'Dans ton sac');
  add('');
  heading('DESCRIPTION');
  for (const w of wrapText(l.desc, rightW - 2)) add('  ' + text + w + uiReset);
  add('');
  heading('LÉGENDE');
  let left = reveal;
  for (const w of wrapText('« ' + l.histoire + ' »', rightW - 2)) {
    const shown = Array.from(w).slice(0, Math.max(0, left)).join('');
    left -= rlen(w) + 1;
    add('  ' + dim + shown + (left < 0 && left > -rlen(w) - 1 && frame % 2 ? gold + '▌' : '') + uiReset);
  }

  // --- colonne de gauche : l'arme dans son cadre ---
  const innerH = Math.max(l.art.length + 4, right.length - 2);
  const cells = Array.from({ length: innerH }, () => Array.from({ length: leftIn }, () => null));
  const top = idiv(innerH - l.art.length, 2), x0 = idiv(leftIn - artW * 2, 2);
  const pal = { '#': l.color, '%': goldDim, '+': gold };
  const shine = [white, gold, l.color, white];
  l.art.forEach((row, y) => Array.from(row).forEach((ch, x) => {
    if (ch === ' ') return;
    let color = ch === '@' ? shine[idiv(frame, 2) % 4] : pal[ch];
    if ((x + y - frame) % 12 === 0) color = white; // reflet qui glisse sur l'arme
    cells[top + y][x0 + 2 * x] = cells[top + y][x0 + 2 * x + 1] = ['█', color];
  }));
  // étincelles qui scintillent autour de l'arme
  for (let k = 0; k < 7; k++) {
    const h = (frame * 13 + k * 97) % (leftIn * innerH);
    const sx = (h * 7 + k * 31) % leftIn, sy = (h * 3 + k * 17) % innerH;
    if (!cells[sy][sx]) cells[sy][sx] = [['✦', '✧', '·', '⋆'][(k + frame) % 4], (k + frame) % 3 ? gold : white];
  }
  const leftRows = cells.map((row) => {
    let str = '', cur = '';
    for (const c of row) {
      if (!c) { str += ' '; continue; }
      if (c[1] !== cur) { cur = c[1]; str += uiReset + cur; }
      str += c[0];
    }
    return str + uiReset;
  });
  const leftBox = [
    l.color + '┌' + rep('─', leftIn) + '┐' + uiReset,
    ...leftRows.map((r) => l.color + '│' + uiReset + r + l.color + '│' + uiReset),
    l.color + '└' + rep('─', leftIn) + '┘' + uiReset,
  ];

  // --- assemblage dans le cadre doré ---
  const H = Math.max(leftBox.length, right.length);
  const innerW = leftIn + 2 + 3 + rightW;
  const title = ' ✦  A R M E   L É G E N D A I R E  ✦ ';
  const side = idiv(innerW + 2 - rlen(title), 2);
  const out = [];
  out.push(gold + '╔' + rep('═', side) + white + title + gold + rep('═', innerW + 2 - side - rlen(title)) + '╗' + uiReset);
  out.push(gold + '║' + uiReset + rep(' ', innerW + 2) + gold + '║' + uiReset);
  for (let i = 0; i < H; i++) {
    const lb = leftBox[i] || rep(' ', leftIn + 2);
    const rt = padVisible(right[i] || '', rightW);
    out.push(gold + '║' + uiReset + ' ' + lb + '   ' + rt + ' ' + gold + '║' + uiReset);
  }
  out.push(gold + '║' + uiReset + rep(' ', innerW + 2) + gold + '║' + uiReset);
  const foot = ' Entrée : continuer ';
  const fs = idiv(innerW + 2 - rlen(foot), 2);
  out.push(gold + '╚' + rep('═', fs) + uiReset + dim + foot + uiReset + gold + rep('═', innerW + 2 - fs - rlen(foot)) + '╝' + uiReset);
  return out.join('\n');
}

// Plans des salles (porte en bas, au centre). Le piédestal est au centre.
// 0 - | : murs   T : torche   r : tapis   v : herbe   W : eau
const LEGENDARY_ROOMS = {
  S: [
    '0---T-----T-----T---0',
    '|                   |',
    '| a  I    r    I  a |',
    '| a      rrr      a |',
    '| I      rSr      I |',
    '| a      rrr      a |',
    '| a  I    r    I  a |',
    '|         r         |',
    '0---------r---------0',
  ],
  Y: [
    '0-------------------0',
    '|vt  vvv  vvv  vv tv|',
    '|t g   v   v     g t|',
    '|v  vv  vvvvv  vv  v|',
    '|t   vv   Y   vv   t|',
    '|v  vv  vvvvv  vv  v|',
    '|t WWW   v v   WWW t|',
    '|vt  v   v v   v  tv|',
    '0---------v---------0',
  ],
  M: [
    '0---T-----T-----T---0',
    '|f  n    f f    n  f|',
    '|                   |',
    '| n  R    n    R  n |',
    '|  R     fMf     R  |',
    '|     f       f     |',
    '| n  R         R  n |',
    '|f   n         n   f|',
    '0--------- ---------0',
  ],
};

// placeLegendarySecret : cache l'entrée de la salle légendaire derrière un mur
// fissuré, au fond de l'étage (loin du départ). Il faut foncer dans le mur pour
// découvrir le passage.
function placeLegendarySecret(m, inside, sx, sy, floor) {
  const tile = legendaryTileForFloor(floor);
  if (!tile || ownsLegendary(LEGENDAIRES[tile].id)) return;
  const dist = new Map();
  let farthest = 0;
  for (const p of reachableMapCells(m, sx, sy)) { dist.set(key(p.x, p.y), p.d); farthest = Math.max(farthest, p.d); }
  const spots = [];
  for (let y = 1; y < m.length - 1; y++) {
    for (let x = 1; x < m[y].length - 1; x++) {
      if (m[y][x] !== '-' && m[y][x] !== '|') continue;
      if (!inBounds(m, x, y)) continue;
      // un seul côté donne sur une case atteignable : mur de fond, pas un couloir
      const open = DIRS.filter(([dx, dy]) => dist.has(key(x + dx, y + dy)) && m[y + dy][x + dx] === ' ');
      if (open.length !== 1) continue;
      const d = dist.get(key(x + open[0][0], y + open[0][1]));
      if (d >= farthest * 0.6) spots.push({ x, y, d });
    }
  }
  if (!spots.length) return;
  spots.sort((p, q) => q.d - p.d);
  const pick = spots[randInt(Math.min(spots.length, 12))];
  m[pick.y][pick.x] = tileSecret;
}

const legendaryTileForFloor = (floor) => Object.keys(LEGENDAIRES).find((t) => LEGENDAIRES[t].floor === floor);

// buildLegendaryRoom : la salle comme une petite carte à part. Une rangée vide
// l'entoure (les bords de carte ne sont pas jouables) et la porte devient la sortie.
function buildLegendaryRoom(tile) {
  const plan = LEGENDARY_ROOMS[tile];
  const W = plan[0].length;
  const blank = rep(' ', W + 2);
  const rows = [blank, ...plan.map((r) => ' ' + r + ' '), blank];
  const m = toGrid(rows);
  const doorY = plan.length, doorX = 1 + idiv(W, 2);
  m[doorY][doorX] = tileExit;
  if (ownsLegendary(LEGENDAIRES[tile].id)) {
    for (const row of m) row.forEach((cell, x) => { if (cell === tile) row[x] = tilePedestalEmpty; });
  }
  const inside = m.map((row, y) => row.map((_, x) => y > 1 && y < plan.length && x > 1 && x < W));
  const g = new Game(m, doorX, doorY - 1, inside);
  g.room = LEGENDAIRES[tile];
  return g;
}

for (const a of [playerArt, ...Object.values(tileArts)]) {
  a.small = a.small.map((r) => Array.from(r));
  a.big = a.big.map((r) => Array.from(r));
}

// Motifs des animations
const tinted = (a, code) => ({ color: fixedColor(code), small: a.small, big: a.big });
// shifted décale un motif d'une colonne (coffre qui tremble)
const shifted = (a, d) => ({
  color: a.color,
  small: a.small,
  big: a.big.map((r) => (d > 0 ? [' ', ...r.slice(0, -1)] : [...r.slice(1), ' '])),
});
const chestOpenArt = art(fixedColor(ESC + '[1;93m'), ['✦✦', '██'], ['▗✦✦▖', '▌  ▐', '█▓▓█', '▀▀▀▀']);
const sparkleArts = [
  art(fixedColor(ESC + '[1;93m'), ['✦ ', ' ·'], ['  ✦ ', '    ', '✦   ', '   ·']),
  art(fixedColor(ESC + '[97m'), [' ✧', '· '], ['·   ', '   ✧', '    ', ' ✦  ']),
];
for (const a of [chestOpenArt, ...sparkleArts]) {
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

// placeSpawnAndBoss : dans la plus grande zone accessible de l'étage, le boss
// (qui garde le seul escalier) et le point d'arrivée sont placés aux deux bouts
// les plus éloignés : on n'arrive jamais à côté du boss.
function placeSpawnAndBoss(m, inside) {
  const distances = (sx, sy) => {
    const d = new Map([[key(sx, sy), 0]]);
    const q = [[sx, sy]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!inBounds(m, nx, ny) || d.has(key(nx, ny)) || !passableCell(m[ny][nx])) continue;
        d.set(key(nx, ny), d.get(key(x, y)) + 1);
        q.push([nx, ny]);
      }
    }
    return d;
  };
  // les escaliers d'origine disparaissent : le boss garde le seul escalier
  for (const row of m) row.forEach((cell, x) => { if (cell === 'O') row[x] = ' '; });
  // la zone la plus riche : pièces, coffres et ennemis (pas le vide extérieur)
  const seen = new Set();
  let best = null;
  for (let y = 1; y < m.length - 1; y++) {
    for (let x = 1; x < m[y].length - 1; x++) {
      if (m[y][x] !== ' ' || seen.has(key(x, y))) continue;
      const d = distances(x, y);
      let score = 0;
      for (const k of d.keys()) {
        seen.add(k);
        const cx = k % 1000, cy = Math.floor(k / 1000), cell = m[cy][cx];
        score += (inside[cy][cx] ? 1 : 0) + (cell === 'C' || cell === '#' ? 1000 : 0);
      }
      if (!best || score > best.score) best = { x, y, score };
    }
  }
  if (!best) return [1, 1, 0];
  // case vide la plus éloignée de (x, y), dégagée autour si possible
  const farthest = (x, y) => {
    const d = distances(x, y);
    let pick = null;
    for (const [k, dist] of d) {
      const cx = k % 1000, cy = Math.floor(k / 1000);
      if (m[cy][cx] !== ' ') continue;
      const score = dist + (clearAround(m, cx, cy, true) ? 1000 : 0);
      if (!pick || score > pick.score) pick = { x: cx, y: cy, score };
    }
    return pick || { x, y };
  };
  const a = farthest(best.x, best.y); // un bout de la zone
  const boss = farthest(a.x, a.y);    // l'autre bout : le boss
  const spawn = farthest(boss.x, boss.y); // l'arrivée : le plus loin possible du boss
  m[boss.y][boss.x] = tileFloorBoss;
  return [spawn.x, spawn.y, distances(boss.x, boss.y).get(key(spawn.x, spawn.y)) || 0];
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
    this.fx = new Map(); // animations : case -> motif affiché à la place de la case
    this.labels = [];    // textes flottants au-dessus de la carte
    this.view = null;    // cadrage du dernier rendu
  }

  static create() {
    if (c < dungeonFloors - 1) {
      // on tire une carte où le boss est loin de l'arrivée (au moins 60 pas)
      let mat, inside, sx, sy;
      for (let attempt = 0; attempt < 12; attempt++) {
        mat = toGrid(DATA.maps[randInt(DATA.maps.length)]);
        inside = insideMask(mat);
        decorateMap(mat, inside);
        let dist;
        [sx, sy, dist] = placeSpawnAndBoss(mat, inside);
        if (dist >= 60) break;
      }
      placeLegendarySecret(mat, inside, sx, sy, c + 1);
      placeShrine(mat, inside, sx, sy);
      return new Game(mat, sx, sy, inside);
    }
    const mat = toGrid(DATA.boss);
    const inside = insideMask(mat);
    decorateMap(mat, inside);
    const [sx, sy] = findMapSpawn(mat, 'D');
    placeLegendarySecret(mat, inside, sx, sy, c + 1);
    placeShrine(mat, inside, sx, sy);
    return new Game(mat, sx, sy, inside);
  }

  setCheckpoint(x, y) {
    this.checkX = x;
    this.checkY = y;
    savedCheckpoint = { floor: c, gameMap: cloneMap(this.Map), inside: this.inside, x, y };
  }

  static restore(cp) {
    const m = cloneMap(cp.gameMap);
    // une arme déjà récupérée ne réapparaît pas sur son piédestal
    for (const row of m) row.forEach((cell, x) => { if (LEGENDAIRES[cell] && ownsLegendary(LEGENDAIRES[cell].id)) row[x] = tilePedestalEmpty; });
    return new Game(m, cp.x, cp.y, cp.inside.map((r) => [...r]));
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
    if (this.room) return [' ', themeDim()]; // autour de la salle : le vide
    if ((gx * 7 + gy * 13) % 31 === 0) return ['.', themeDim()];
    return [' ', themeDim()];
  }

  renderTileLine(state, x, y, line, tileWidth, tileHeight) {
    let a = tileArts[this.Map[y][x]];
    if (x === this.PlayerX && y === this.PlayerY) a = playerArt;
    if (this.fx.has(key(x, y))) a = this.fx.get(key(x, y));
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
    let th = tileSize, tw = tileSize;
    // salle légendaire : cases deux fois plus larges (carrées à l'écran) et salle centrée
    if (this.room) { th = Math.max(1, Math.min(idiv(rows, H), idiv(cols, 2 * W))); tw = 2 * th; }
    const vw = Math.max(1, idiv(cols, tw)), vh = Math.max(1, idiv(rows, th));
    const startX = Math.max(0, Math.min(this.PlayerX - idiv(vw, 2), W - vw));
    const startY = Math.max(0, Math.min(this.PlayerY - idiv(vh, 2), H - vh));
    const endY = Math.min(startY + vh, H);
    const offX = this.room ? Math.max(0, idiv(cols - W * tw, 2)) : 0;
    const offY = this.room ? Math.max(0, idiv(rows - H * th, 2)) : 0;
    this.view = { startX, startY, tw, th, offX, offY };
    for (let i = 0; i < offY; i++) Term.println('');
    for (let y = startY; y < endY; y++) {
      for (let v = 0; v < th; v++) {
        const endX = Math.min(startX + vw, this.Map[y].length);
        const state = { current: '' };
        let line = rep(' ', offX);
        for (let x = startX; x < endX; x++) line += this.renderTileLine(state, x, y, v, tw, th);
        Term.println(line + uiReset);
      }
    }
    for (let i = 0; i < rows - offY - (endY - startY) * th; i++) Term.println('');
    const r = Joueur.race;
    for (const l of this.labels) {
      const { row, col } = this.screenPos(l.x, l.y);
      Term.overlay(row + l.dy, col - idiv(visibleLen(l.text), 2), l.text, l.bg || Term.bgColor);
    }
    Term.println(`${uiGreen} ${heartsColored(playerLives())}${uiGreen} │ Étage ${c} │ PV ${r.sante}/${Math.max(r.santeMax, r.sante)} │ ${godMode ? ESC + '[1;93mGOD MODE' + uiReset + uiGreen + ' │ ' : ''}${DIM}${uiGreen}Espace : menu${uiReset}${uiGreen} │ ${uiBrightGreen}${lastMsg}${uiReset}`);
  }

  // screenPos : case de l'écran au centre de la case (x, y) de la carte.
  screenPos(x, y) {
    const v = this.view || { startX: 0, startY: 0, tw: 2, th: 2, offX: 0, offY: 0 };
    return { row: v.offY + (y - v.startY) * v.th + idiv(v.th - 1, 2), col: v.offX + (x - v.startX) * v.tw + idiv(v.tw, 2) };
  }

  async frame(ms) {
    Term.show(() => this.Render(), true);
    await sleep(ms);
  }

  // encounterFx : « ! » au-dessus du héros puis l'ennemi clignote avant le combat.
  async encounterFx(nx, ny, boss) {
    const base = tileArts[this.Map[ny][nx]];
    const mark = boss ? ' !! ' : ' ! ';
    this.labels = [{ x: this.PlayerX, y: this.PlayerY, dy: -2, text: ESC + '[1;97m' + mark, bg: '#c62828' }];
    await this.frame(boss ? 420 : 300);
    for (let i = 0; i < (boss ? 4 : 3); i++) {
      this.fx.set(key(nx, ny), tinted(base, ESC + '[1;97m'));
      await this.frame(65);
      this.fx.delete(key(nx, ny));
      await this.frame(65);
    }
    this.labels = [];
    const center = this.screenPos(this.PlayerX, this.PlayerY);
    return { center, under: () => this.Render() };
  }

  // chestFx : le coffre tremble, s'ouvre en scintillant et le butin s'envole.
  async chestFx(nx, ny) {
    const k = key(nx, ny);
    const closed = tileArts.C;
    for (let i = 0; i < 2; i++) {
      this.fx.set(k, shifted(closed, 1));
      await this.frame(60);
      this.fx.set(k, shifted(closed, -1));
      await this.frame(60);
    }
    this.fx.set(k, chestOpenArt);
    const around = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = nx + dx, y = ny + dy;
        if ((dx || dy) && this.Map[y] && this.Map[y][x] === ' ' && !(x === this.PlayerX && y === this.PlayerY)) around.push(key(x, y));
      }
    }
    for (let i = 0; i < 4; i++) {
      for (const a of around) this.fx.set(a, sparkleArts[(i + a) % 2]);
      await this.frame(90);
    }
    for (const a of around) this.fx.delete(a);
    const loot = LootFromChest();
    for (let f = 0; f < 7; f++) {
      this.labels = [{ x: nx, y: ny, dy: -1 - f, text: loot.color + ' ' + loot.text + ' ' }];
      await this.frame(f === 6 ? 450 : 80);
    }
    this.labels = [];
    this.fx.delete(k);
    Input.flush();
  }

  // stairsFx : le boss vaincu, l'escalier apparaît dans un scintillement
  async stairsFx(x, y) {
    this.Map[y][x] = 'O';
    const around = [];
    for (const [dx, dy] of [...DIRS, [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const ax = x + dx, ay = y + dy;
      if (this.Map[ay] && this.Map[ay][ax] === ' ' && !(ax === this.PlayerX && ay === this.PlayerY)) around.push(key(ax, ay));
    }
    for (let i = 0; i < 5; i++) {
      for (const a of around) this.fx.set(a, sparkleArts[(i + a) % 2]);
      this.labels = [{ x, y, dy: -1 - Math.min(i, 3), text: ESC + '[1;96m ▼ ESCALIER ▼ ' }];
      await this.frame(110);
    }
    for (const a of around) this.fx.delete(a);
    this.labels = [];
    lastMsg = "Le boss est vaincu : l'escalier vers l'étage suivant est apparu !";
    Input.flush();
  }

  // secretFx : le mur fissuré tremble puis s'effondre, révélant le portail
  async secretFx(x, y) {
    const k = key(x, y);
    const wall = tileArts[tileSecret];
    for (let i = 0; i < 3; i++) {
      this.fx.set(k, shifted(wall, 1)); await this.frame(60);
      this.fx.set(k, shifted(wall, -1)); await this.frame(60);
    }
    for (const a of [tileArts[tileRubble], sparkleArts[0], sparkleArts[1]]) { this.fx.set(k, a); await this.frame(120); }
    this.fx.delete(k);
    this.Map[y][x] = tilePortal;
    this.labels = [{ x, y, dy: -1, text: ESC + '[1;95m ✦ PASSAGE SECRET ✦ ' }];
    await this.frame(700);
    this.labels = [];
    lastMsg = 'Le mur fissuré s\'effondre : un passage secret mène à une salle oubliée...';
    Input.flush();
  }

  // legendaryFx : le piédestal s'illumine, des étincelles jaillissent, l'arme
  // s'élève puis un éclair révèle l'arme obtenue.
  async legendaryFx(nx, ny, tile) {
    const l = LEGENDAIRES[tile];
    const k = key(nx, ny);
    const base = tileArts[tile];
    const around = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = nx + dx, y = ny + dy;
        if (!(dx || dy) || (x === this.PlayerX && y === this.PlayerY) || !this.Map[y]) continue;
        const cell = this.Map[y][x];
        if (cell === ' ' || cell === tileCarpet || cell === tileGrass) around.push(key(x, y));
      }
    }
    // 1. le piédestal pulse
    const glow = [ESC + '[1;97m', l.color, ESC + '[1;93m', l.color];
    for (let i = 0; i < 8; i++) {
      this.fx.set(k, tinted(base, glow[i % glow.length]));
      await this.frame(85);
    }
    // 2. étincelles tout autour
    for (let i = 0; i < 6; i++) {
      for (const a of around) this.fx.set(a, sparkleArts[(i + a) % 2]);
      this.fx.set(k, tinted(base, glow[i % 2 ? 0 : 2]));
      await this.frame(90);
    }
    for (const a of around) this.fx.delete(a);
    // 3. l'arme s'élève au-dessus du piédestal
    this.Map[ny][nx] = tilePedestalEmpty;
    this.fx.delete(k);
    for (let f = 0; f < 6; f++) {
      this.labels = [{ x: nx, y: ny, dy: -1 - f, text: l.color + ' ✦ ' + l.nom.toUpperCase() + ' ✦ ' }];
      await this.frame(f === 5 ? 400 : 110);
    }
    this.labels = [];
    // 4. éclair
    for (const shade of [ESC + '[97m█', ESC + '[1;93m▓', l.color + '▒', l.color + '░']) {
      Term.show(() => {
        this.Render();
        const [cols, rows] = termSize();
        const line = shade.replace(/[█▓▒░]$/, (m) => rep(m, cols));
        for (let i = 0; i < rows; i++) Term.overlay(i, 0, line);
      }, true);
      await sleep(60);
    }
    // 5. l'arme est obtenue et équipée
    Joueur.legendaires = Joueur.legendaires || [];
    if (!Joueur.legendaires.includes(l.id)) Joueur.legendaires.push(l.id);
    const previous = Joueur.legendaireEquipe ? legendaryById(Joueur.legendaireEquipe) : null;
    if (!previous || previous.bonus < l.bonus) Joueur.legendaireEquipe = l.id;
    const equipped = Joueur.legendaireEquipe === l.id;
    lastMsg = `Tu obtiens ${l.nom} !`;
    Input.flush();
    // fenêtre « arme mythique », animée jusqu'à ce qu'on appuie sur Entrée
    const total = rlen(l.histoire) + 4;
    let keyP = getKey();
    for (let f = 0; ; f++) {
      const reveal = Math.min(total + 10, f * 6);
      Term.show(() => { this.Render(); overlayPanel(legendCard(l, f, reveal, equipped)); }, true);
      const k2 = await Promise.race([keyP, sleep(90).then(() => null)]);
      if (!k2) continue;
      if (k2.key === 'enter' || k2.key === 'esc') {
        if (f * 6 < total) { f = Math.ceil(total / 6); keyP = getKey(); continue; } // 1er appui : tout afficher
        break;
      }
      keyP = getKey();
    }
    Input.flush();
  }

  // TryMove renvoie true quand l'étage est terminé (escalier ou boss vaincu).
  async TryMove(dx, dy) {
    const nx = this.PlayerX + dx, ny = this.PlayerY + dy;
    if (!inBounds(this.Map, nx, ny)) return false;
    const cell = this.Map[ny][nx];
    if (cell === ' ' || cell === tileShrineLit || cell === tileCarpet || cell === tileGrass) {
      this.PlayerX = nx; this.PlayerY = ny;
      return false;
    }
    if (cell === tilePortal) {
      const tile = legendaryTileForFloor(c);
      if (tile) this.enterRoom = tile;
      else lastMsg = 'Le portail est éteint.';
      return false;
    }
    if (cell === tileExit) { this.exitRoom = true; return false; }
    if (LEGENDAIRES[cell]) { await this.legendaryFx(nx, ny, cell); return false; }
    if (cell === tilePedestalEmpty) { lastMsg = 'Le piédestal est vide.'; return false; }
    if (cell === tileShrine) { this.lightShrine(nx, ny); return false; }
    if (cell === '#') {
      const res = await Combats(await this.encounterFx(nx, ny, false));
      if (res === 'lose') this.respawn();
      if (res === 'win') { this.Map[ny][nx] = ' '; this.PlayerX = nx; this.PlayerY = ny; }
      return false;
    }
    if (cell === tileFloorBoss) {
      const fx = await this.encounterFx(nx, ny, true);
      const res = await CombatsFloorBoss(fx);
      if (res === 'lose') this.respawn();
      if (res === 'win') await this.stairsFx(nx, ny);
      return false;
    }
    if (cell === tileSecret) { await this.secretFx(nx, ny); return false; }
    if (cell === 'D' || cell === 'P') {
      const fx = await this.encounterFx(nx, ny, true);
      const res = cell === 'D' ? await Combatsboss(fx) : await Combatsarene(fx);
      if (res === 'lose') this.respawn();
      if (res === 'win') { await Fin(); return true; }
      return false;
    }
    if (cell === 'O') return true;
    if (cell === 'C') {
      await this.chestFx(nx, ny);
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
    return { text: `+${n} pièces`, color: ESC + '[1;93m' };
  }
  inv[choice] = (inv[choice] || 0) + 1;
  lastMsg = `Tu obtiens ${choice} (quantité : ${inv[choice]}).`;
  const color = choice === 'potion de soin' ? ESC + '[1;91m' : choice === 'potion de mana' ? ESC + '[1;94m' : ESC + '[1;97m';
  return { text: `+1 ${choice}`, color };
}

// =====================================================================
// Sauvegarde (stockée dans le navigateur)
// =====================================================================
const SAVE_KEY = 'abyssfall.sauvegarde.v1';

function readSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && data.joueur && data.checkpoint ? data : null;
  } catch (e) { return null; }
}

// writeSave : enregistre le personnage et sa position exacte dans le puits
function writeSave(game) {
  const data = {
    version: 1,
    date: new Date().toISOString(),
    joueur: Joueur,
    classe: ClasseChoisie,
    race: RaceChoisie,
    godMode,
    checkpoint: { floor: c, gameMap: game.Map, inside: game.inside, x: game.PlayerX, y: game.PlayerY },
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
}

function loadSave(data) {
  Joueur = data.joueur;
  Joueur.legendaires = Joueur.legendaires || [];
  ClasseChoisie = data.classe;
  RaceChoisie = data.race;
  godMode = !!data.godMode;
  savedCheckpoint = data.checkpoint; // le puits reprend à l'endroit sauvegardé
}

const saveDate = (iso) => {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} à ${p(d.getHours())}h${p(d.getMinutes())}`;
};
const saveSummary = (data) => `${data.joueur.prenom}, ${data.classe} ${data.race} niv. ${data.joueur.race.level}, étage ${data.checkpoint.floor}/${dungeonFloors}`;

// pauseMenu : menu de la touche Espace sur la carte, par-dessus la carte.
// Renvoie 'retour', 'village' ou 'menu'.
async function pauseMenu(game, saveGame) {
  const items = ['Retour', 'Village', 'Menu', 'Sauvegarde'];
  const help = [
    'Reprendre l\'exploration.',
    'Remonter au village (le puits reprendra au dernier point de sauvegarde).',
    "Revenir à l'écran-titre.",
    'Enregistrer la partie à cet endroit précis.',
  ];
  let selected = 0;
  let message = '';
  for (;;) {
    Term.show(() => {
      game.Render();
      const lines = [];
      items.forEach((it, i) => {
        const sel = i === selected;
        lines.push(sel ? `${ESC}[1;97m▸ ${uiBrightGreen}${it}${uiReset}` : `  ${uiGreen}${it}${uiReset}`);
      });
      lines.push('', DIM + uiGreen + help[selected] + uiReset);
      const save = readSave();
      lines.push(DIM + uiGreen + (save ? `Dernière sauvegarde : ${saveDate(save.date)}` : 'Aucune sauvegarde pour le moment.') + uiReset);
      if (message) lines.push('', message);
      lines.push('', DIM + uiGreen + '↑/↓ choisir  •  Entrée valider  •  Espace / Échap / P fermer' + uiReset);
      overlayPanel(dungeonPanel('P A U S E', lines, '', 44));
    }, true);
    const k = await getKey();
    if (k.key === 'esc' || k.ch === ' ' || k.ch === 'p' || k.ch === 'P') return 'retour';
    if (isUp(k)) { selected = cycle(selected, -1, items.length); message = ''; }
    else if (isDown(k)) { selected = cycle(selected, 1, items.length); message = ''; }
    else if (k.key === 'enter') {
      if (selected === 0) return 'retour';
      if (selected === 1) return 'village';
      if (selected === 2) return 'menu';
      message = writeSave(saveGame)
        ? `${ESC}[1;93m✦ Partie sauvegardée !${uiReset}`
        : `${ESC}[91mImpossible de sauvegarder (stockage bloqué).${uiReset}`;
    }
  }
}

// portalFx : tourbillon violet qui recouvre (closing) ou dévoile l'écran.
async function portalFx(game, closing) {
  const shades = ['░', '▒', '▓', '█'];
  const seq = closing ? shades : [...shades].reverse();
  for (const sh of seq) {
    Term.show(() => {
      game.Render();
      const [cols, rows] = termSize();
      for (let i = 0; i < rows; i++) Term.overlay(i, 0, ESC + '[35m' + rep(sh, cols));
    }, true);
    await sleep(55);
  }
  Input.flush();
}

async function Deplacement() {
  c = 0;
  let parentGame = null; // étage quitté pour une salle légendaire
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
    Term.show(() => game.Render(), true);

    for (;;) {
      const k = await getKey();
      let advanced = false;
      if (k.ch === ' ' || k.key === 'esc' || k.ch === 'p' || k.ch === 'P') {
        // dans une salle légendaire, on sauvegarde la position sur l'étage
        const choice = await pauseMenu(game, parentGame || game);
        if (choice === 'village') return 'village';
        if (choice === 'menu') return 'menu';
      }
      else if (isUp(k)) advanced = await game.TryMove(0, -1);
      else if (isDown(k)) advanced = await game.TryMove(0, 1);
      else if (isLeft(k)) advanced = await game.TryMove(-1, 0);
      else if (isRight(k)) advanced = await game.TryMove(1, 0);
      else if (k.ch === 'r' || k.ch === 'R') await affichestat();
      else if (isInventoryKey(k)) await Inventaire(() => game.Render(), true);

      if (game.over) { await gameOver(); return; }
      // portail : on entre dans la salle de l'arme légendaire, puis on en ressort
      if (game.enterRoom) {
        const tile = game.enterRoom;
        game.enterRoom = null;
        await portalFx(game, true);
        parentGame = game;
        game = buildLegendaryRoom(tile);
        lastMsg = ownsLegendary(LEGENDAIRES[tile].id)
          ? `${LEGENDAIRES[tile].salle} : le piédestal est vide.`
          : `${LEGENDAIRES[tile].salle} : une arme légendaire repose ici...`;
        await portalFx(game, false);
      } else if (game.exitRoom && parentGame) {
        game.exitRoom = false;
        await portalFx(game, true);
        game = parentGame;
        parentGame = null;
        lastMsg = `Tu reviens à l'étage ${c}.`;
        await portalFx(game, false);
      }
      if (advanced) {
        if (c >= dungeonFloors) { savedCheckpoint = null; return; }
        break;
      }
      Term.show(() => game.Render(), true);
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
  // boss d'étage
  'roi gobelin': { title: 'Roi Gobelin', intro: 'Le Roi Gobelin garde l\'escalier !', moves: ['coup de dague', 'charge'], sprite: S.gobelin },
  'seigneur squelette': { title: 'Seigneur Squelette', intro: 'Le Seigneur Squelette se dresse devant l\'escalier !', moves: ["Coup d'os", 'intimidation'], sprite: S.squelette },
  'vampire ancien': { title: 'Vampire Ancien', intro: "Le Vampire Ancien s'éveille de son sommeil millénaire !", moves: ['morsure', 'bourasque des aile'], sprite: S.vampire },
  'seigneur bandit': { title: 'Seigneur Bandit', intro: 'Le Seigneur Bandit et sa lame barrent la descente !', moves: ["coup d'épée", 'intimidation', 'charge'], sprite: S.bandit },
};
const floorBosses = ['roi gobelin', 'seigneur squelette', 'vampire ancien', 'seigneur bandit'];

const Combats = (fx) => runBattle(listEnnemis[randInt(listEnnemis.length)], true, fx);
const Combatsboss = (fx) => runBattle('dragon', false, fx);
const Combatsarene = (fx) => runBattle('pingouin', false, fx);
const CombatsFloorBoss = (fx) => runBattle(floorBosses[clamp(c - 1, 0, floorBosses.length - 1)], false, fx);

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

// l'écran de combat s'élargit avec la fenêtre (76 colonnes au minimum)
let battleWidth = 76, leftColumn = 36, rightColumn = battleWidth - leftColumn;
const menuColumn = 18;
function setBattleLayout() {
  const [cols] = termSize();
  battleWidth = clamp(cols - 4, 76, 150);
  leftColumn = Math.round((battleWidth * 36) / 76);
  rightColumn = battleWidth - leftColumn;
}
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

// zoom < 1 : demi-blocs compacts ; sinon le sprite est agrandi du facteur zoom
function spriteLines(artStr, zoom, hidden) {
  const grid = trimNL(artStr).split('\n');
  let width = 0;
  for (const l of grid) width = Math.max(width, rlen(l));
  let lines = zoom < 1 ? halfBlockArt(grid, width)
    : renderPixelArt(grid, width, Math.round(2 * width * zoom), Math.round(grid.length * zoom)).split('\n');
  if (hidden) lines = lines.map(() => '');
  return lines;
}

function frame(lines) {
  const title = ' C O M B A T ';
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
    this.reveal = Infinity;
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
    let [cost] = lookupStat(consoagicetat, name);
    if (godMode) cost = 0;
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
    if (godMode) { await this.say(...msgs, 'Le coup ricoche sur toi. GOD MODE : aucun dégât.'); return; }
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
    const before = playerLives();
    const lives = loseLife();
    await lifeLostFx(before, lives);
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

  screen(zoom) {
    let enemyStatus = paint(uiBrightGreen, this.info.title.toUpperCase());
    if (this.enemyPoison.turns > 0) enemyStatus += '  ' + paint(ESC + '[95m', 'AFFAIBLI');
    const e = this.enemy;
    const enemyBox = infoBox(leftColumn - 2, enemyStatus,
      `PV ${statBar(e.sante, this.enemyMax, leftColumn - 20, hpColor(e.sante, this.enemyMax))} ${padL(Math.max(0, e.sante), 3)}/${this.enemyMax}`);

    const p = this.player;
    let header = `${paint(uiBrightGreen, this.playerName.toUpperCase())}  ${ClasseChoisie}`;
    if (godMode) header += ' ' + paint(ESC + '[1;93m', 'GOD');
    header = padVisible(header, rightColumn - 12) + `Nv ${p.level}`;
    if (this.playerPoison.turns > 0) header += ' ' + paint(ESC + '[95m', '☠');
    const playerBox = infoBox(rightColumn - 2, header,
      `PV ${statBar(p.sante, p.santeMax, rightColumn - 20, hpColor(p.sante, p.santeMax))} ${padL(Math.max(0, p.sante), 3)}/${p.santeMax}`,
      `PM ${statBar(p.mana, p.manaMax, rightColumn - 20, ESC + '[94m')} ${padL(p.mana, 3)}/${p.manaMax}`,
      `XP ${statBar(p.xp % xpPerLevel, xpPerLevel, rightColumn - 20, ESC + '[96m')} ${padL(p.xp % xpPerLevel, 3)}/${xpPerLevel}`,
      'Vies ' + heartsColored(playerLives()));

    const rv = zoom < 1 ? this.reveal / 2 : this.reveal * zoom;
    const enemySprite = spriteLines(this.info.sprite, zoom, this.hideEnemy).map((l, i) => (i < rv ? l : ''));
    const heroFull = spriteLines(this.heroSprite(), zoom, this.hidePlayer);
    const heroSprite = heroFull.map((l, i) => (i >= heroFull.length - rv ? l : ''));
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
      setBattleLayout();
      // plus grand zoom des sprites qui tient dans la fenêtre
      const spriteWidth = (art) => Math.max(...trimNL(art).split('\n').map(rlen));
      const fits = (z) => z === 1 || (2 * spriteWidth(this.info.sprite) * z <= rightColumn - 2
        && 2 * spriteWidth(this.heroSprite()) * z <= leftColumn - 2);
      let lines = null;
      for (const z of [3, 2.5, 2, 1.75, 1.5, 1.25, 1]) {
        if (!fits(z)) continue;
        lines = this.screen(z);
        if (lines.length + 2 <= rows) break;
        lines = null;
      }
      if (!lines) lines = this.screen(0.5);
      printCentered(0, frame(lines));
    }, true);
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

// battleTransition : l'écran se referme en cercle autour du héros, éclair, puis
// balayage avant le combat.
async function battleTransition(fx) {
  Term.setLarge(true);
  const [cols, rows] = termSize();
  const cx = fx ? fx.center.col : cols / 2, cy = fx ? fx.center.row : rows / 2;
  const maxR = Math.hypot(Math.max(cx, cols - cx), 2 * Math.max(cy, rows - cy)) + 1;
  const steps = 14;
  for (let f = 1; f <= steps; f++) {
    const r = maxR * (1 - (f / steps) ** 1.4);
    Term.show(() => {
      if (fx) fx.under();
      for (let row = 0; row < rows; row++) {
        // demi-largeur du cercle sur cette ligne (les cases sont deux fois plus hautes que larges)
        const dy = 2 * (row + 0.5 - cy);
        const half = r * r - dy * dy;
        const w = half > 0 ? Math.sqrt(half) : -1;
        const a = Math.max(0, Math.floor(cx - w)), b = Math.min(cols, Math.ceil(cx + w));
        if (w < 0) { Term.overlay(row, 0, uiGreen + rep('█', cols)); continue; }
        if (a > 0) Term.overlay(row, 0, uiGreen + rep('█', a - 1) + '▓');
        if (b < cols) Term.overlay(row, b, uiGreen + '▓' + rep('█', cols - b - 1));
      }
    }, true);
    await sleep(28);
  }
  for (const shade of [ESC + '[97m█', uiBrightGreen + '▓', uiGreen + '▒', uiGreen + '░']) {
    Term.show(() => {
      const line = shade.replace(/[█▓▒░]$/, (m) => rep(m, cols));
      for (let i = 0; i < rows; i++) Term.println(line);
    }, true);
    await sleep(45);
  }
  Input.flush();
}

async function runBattle(name, canFlee, fx) {
  const info = enemyInfos[name], stats = dicoennemis[name];
  if (!info || !stats || !Joueur) return 'lose';
  const race = Joueur.race;
  const b = new Battle(info, stats, canFlee);
  race.santeMax = Math.max(race.santeMax, race.sante);
  race.manaMax = Math.max(race.manaMax, race.mana);

  await battleTransition(fx);
  // apparition : l'ennemi se dessine de haut en bas, le héros de bas en haut
  for (let r = 0; r <= 16; r += 2) {
    b.reveal = r;
    b.render();
    await sleep(35);
  }
  b.reveal = Infinity;
  Input.flush();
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
  let prenom = await AskPseudo();
  if (!prenom) return;
  const god = prenom.toLowerCase() === 'supermax';
  if (god) prenom = 'SuperMax';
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
    legendaires: [],       // armes légendaires récupérées (id)
    legendaireEquipe: null, // arme légendaire équipée (id)
  };
  godMode = god;
  if (god) {
    Joueur.inventaire.argent = 99999;
    Joueur.inventaire['potion de soin'] = 99;
    Joueur.inventaire['potion de mana'] = 99;
  }
  Term.show(() => printCentered(0, gamePanel('Fiche personnage', [...characterSheet(), '', 'Appuie sur une touche pour continuer.'], largeWidth)));
  await getKey();
}

// =====================================================================
// Village (affichestat.go)
// =====================================================================
async function pause(title, text, drawFn, mode = false) {
  Term.show(() => drawFn(gamePanel(title, [text, '', 'Appuie sur une touche pour continuer.'], normalWidth)), mode);
  await getKey();
}

// la page village réduit la taille du texte pour que le dessin (145 colonnes)
// et le menu tiennent toujours en entier
const villageFit = { cols: 149, rows: 40 };

async function Village() {
  const items = ['Forge', 'Marchand', 'Puits', 'Revenir au menu'];
  let selected = 0;
  let message = '';
  for (;;) {
    const drawVillage = () => {
      const r = Joueur.race;
      const details = [
        `Vies : ${heartsText(playerLives())}   PV : ${r.sante}/${Math.max(r.santeMax, r.sante)}`,
        `Or : ${Joueur.inventaire.argent} pièces`,
      ];
      if (savedCheckpoint) details.push(`Puits : sauvegarde à l'étage ${savedCheckpoint.floor}/${dungeonFloors}`);
      if (message) details.push('', message);
      printScene(S.hub, gameMenu('Village', details, items, selected, '↑/↓ ou Z/S : naviguer  •  Entrée : entrer  •  I : inventaire  •  Échap : menu', normalWidth));
    };
    Term.show(drawVillage, villageFit);
    const k = await getKey();
    if (k.key === 'esc') return;
    if (isInventoryKey(k)) await Inventaire(drawVillage, villageFit);
    else if (isUp(k)) selected = cycle(selected, -1, items.length);
    else if (isDown(k)) selected = cycle(selected, 1, items.length);
    else if (k.key === 'enter') {
      if (selected === 0) {
        await pause('La forge', 'Le forgeron attise les braises.', (p) => printPixelScene(S.forge, p), shopFit);
        await Amelioration();
      } else if (selected === 1) {
        await pause('Le marchand', "Le marchand t'accueille dans sa boutique.", (p) => printPixelScene(marchandPixelArt, p), shopFit);
        await Marchand();
      } else if (selected === 2) {
        await pause('Le puits', 'Tu descends dans le puits des abysses.', (p) => printCentered(0, p));
        const res = await Deplacement();
        if (!Joueur) return;
        healPlayer();
        if (res === 'menu') return;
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
        'R : fiche    I : inventaire    Espace / Échap / P : menu pause',
        'Échap : retour / quitter',
        ...(BUREAU ? [PLEIN_ECRAN + ' : plein écran'] : []),
        '',
        'Sur la carte :',
        '  personnage blanc : toi      losange rouge : ennemi',
        '  bloc jaune : coffre         escalier cyan : étage suivant',
        '  couronne rouge : boss d\'étage (vaincu, il libère l\'escalier)',
        '  mur fissuré : il cache peut-être quelque chose...',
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
  let items = ['Lancer le jeu', 'Options', 'Quitter'];
  // le logo en pixel art, sans la ligne « A B Y S S   F A L L » en dessous
  const title = () => uiGreen + trimNL(trimNL(S.title).split('\n').filter((l) => !l.includes('A B Y S S')).join('\n')) + uiReset;
  if (!Joueur) {
    Term.show(() => printCentered(0, title(), '', uiGreen + "Appuie sur n'importe quelle touche..." + uiReset));
    await sleep(120);
    await getKey();
  } else {
    items[0] = 'Continuer';
  }
  let selected = 0;
  for (;;) {
    const save = readSave();
    items = items.filter((it) => it !== 'Charger la partie');
    if (save) items.splice(Joueur ? 1 : 0, 0, 'Charger la partie');
    if (!Joueur && save && items[1] === 'Lancer le jeu') items[1] = 'Nouvelle partie';
    selected = clamp(selected, 0, items.length - 1);
    const details = save ? [`Sauvegarde : ${saveSummary(save)}`, `Enregistrée le ${saveDate(save.date)}`] : null;
    Term.show(() => printCentered(0, title(), '',
      gameMenu('Choisis ton destin', details, items, selected, '↑/↓ ou Z/S : naviguer  •  Entrée : choisir  •  Échap : quitter', largeWidth)));
    const k = await getKey();
    if (k.key === 'esc') return 'quitter';
    if (isUp(k)) selected = cycle(selected, -1, items.length);
    else if (isDown(k)) selected = cycle(selected, 1, items.length);
    else if (k.key === 'enter') {
      const choice = items[selected];
      if (choice === 'Continuer') return 'lancer';
      if (choice === 'Charger la partie') { loadSave(save); return 'lancer'; }
      if (choice === 'Lancer le jeu' || choice === 'Nouvelle partie') {
        await CreationPerso();
        if (!Joueur) continue;
        return 'lancer';
      }
      if (choice === 'Options') await Options();
      if (choice === 'Quitter') return 'quitter';
    }
  }
}

async function quitScreen() {
  if (BUREAU) {
    Term.show(() => printCentered(0, gamePanel('Quitter', ['Merci d\'avoir joué à Abyss Fall.', '', 'Ce qui n\'a pas été sauvegardé sera perdu.', '', 'Entrée : fermer le jeu  •  Échap : revenir à l\'écran-titre'], normalWidth)));
    for (;;) {
      const k = await getKey();
      if (k.key === 'enter') { window.close(); return; }
      if (k.key === 'esc') return;
    }
  }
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
  Term.show(() => printCentered(0, gamePanel('Erreur', [String(err && err.message || err), '', BUREAU ? 'Ferme puis rouvre le jeu.' : 'Recharge la page pour relancer le jeu.'], normalWidth)));
});
