# Abyss Fall — version web

Version navigateur d'Abyss-Fall, le RPG d'aventure en terminal
écrit en Go. Le jeu est le même : crée un personnage, descends les cinq étages du
puits des abysses, affronte les monstres au tour par tour et terrasse le dragon.

Le rendu imite le terminal d'origine. Un terminal virtuel est dessiné sur un
`<canvas>`, ce qui garde les cadres, les cartes et les sprites alignés au pixel
près, quelles que soient les polices installées.

## Installer le jeu

Le jeu s'installe comme une application, sans navigateur ni connexion.

**Mac** (`AbyssFall-Mac.dmg`, puces Apple et Intel)

1. Ouvre le `.dmg` et glisse **Abyss Fall** dans **Applications**.
2. Lance le jeu. Au premier lancement, macOS le bloque car il n'est pas signé
   par un compte Apple payant : ferme le message, puis va dans *Réglages Système
   → Confidentialité et sécurité* et clique sur **Ouvrir quand même**.

**Windows** (`AbyssFall-Windows.exe`, Windows 10 et 11)

1. Ouvre le `.exe`. Si Windows affiche « Windows a protégé votre ordinateur »,
   clique sur **Informations complémentaires → Exécuter quand même**.
2. Le jeu s'installe, se lance et ajoute un raccourci sur le bureau.

Plein écran : `Ctrl + Cmd + F` sur Mac, `F11` sur Windows.

### Créer les installateurs

Il faut [Node.js](https://nodejs.org).

```sh
npm install
npm start         # tester l'application sans l'installer
npm run dist      # sur Mac : crée les deux installateurs dans dist/
npm run dist:win  # sur Windows : crée seulement le .exe
```

## Lancer en local

La version web est entièrement statique : pas de build, pas de dépendances.

```sh
python3 -m http.server 8000
# puis ouvre http://localhost:8000
```

(Ouvrir `index.html` directement dans le navigateur marche aussi.)

## Mettre en ligne

N'importe quel hébergeur de fichiers statiques convient :

- **GitHub Pages** : pousse le dépôt, puis dans *Settings → Pages* choisis la
  branche `main` et le dossier `/ (root)`.
- **Netlify / Vercel / Cloudflare Pages** : importe le dépôt, sans commande de
  build, avec la racine comme dossier de publication.
- **itch.io** : zippe le contenu du dossier (avec `index.html` à la racine) et
  publie-le comme jeu HTML.

## Commandes

| Action | Clavier |
| --- | --- |
| Se déplacer / naviguer | Flèches, `Z` `Q` `S` `D` (ou `W` `A`) |
| Valider | `Entrée` |
| Retour / quitter l'écran | `Échap` |
| Fiche du personnage (sur la carte) | `R` |

Sur mobile et tablette, une croix directionnelle et des boutons `Entrée`, `Échap`
et `R` s'affichent sous l'écran. Le jeu est plus confortable à l'horizontale.

Les règles complètes (classes, races, vies, points de sauvegarde, combat,
village) sont dans le README du projet Go et dans le menu **Options →
Commandes** du jeu.

## Organisation

- `index.html` : la page.
- `desktop/` : la fenêtre de l'application installable (Electron) et son icône.
- `css/style.css` : mise en page et commandes tactiles.
- `js/terminal.js` : terminal virtuel (rendu canvas des couleurs ANSI, blocs et
  cadres) et gestion du clavier et des boutons tactiles.
- `js/game.js` : le jeu, porté fonction par fonction depuis `piscine/` (combat,
  cartes, village, boutiques, vies, options).
- `js/data.js` : cartes du puits et dessins (écran-titre, village, forge,
  marchand, sprites). Ce fichier est généré à partir du code Go.

La partie s'enregistre depuis le menu pause (`Espace` sur la carte →
**Sauvegarde**). Les options, elles, ne sont pas conservées d'une fois à l'autre.
