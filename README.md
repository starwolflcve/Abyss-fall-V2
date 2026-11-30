# Abyss Fall — version web

Version navigateur d'Abyss-Fall, le RPG d'aventure en terminal
écrit en Go. Le jeu est le même : crée un personnage, descends les cinq étages du
puits des abysses, affronte les monstres au tour par tour et terrasse le dragon.

Le rendu imite le terminal d'origine. Un terminal virtuel est dessiné sur un
`<canvas>`, ce qui garde les cadres, les cartes et les sprites alignés au pixel
près, quelles que soient les polices installées.

## Lancer en local

Le site est entièrement statique : pas de build, pas de dépendances.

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
- `css/style.css` : mise en page et commandes tactiles.
- `js/terminal.js` : terminal virtuel (rendu canvas des couleurs ANSI, blocs et
  cadres) et gestion du clavier et des boutons tactiles.
- `js/game.js` : le jeu, porté fonction par fonction depuis `piscine/` (combat,
  cartes, village, boutiques, vies, options).
- `js/data.js` : cartes du puits et dessins (écran-titre, village, forge,
  marchand, sprites). Ce fichier est généré à partir du code Go.

Comme dans la version terminal, la progression et les options ne sont pas
sauvegardées : recharger la page relance une partie.
