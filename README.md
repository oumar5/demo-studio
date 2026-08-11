# Demo Studio

Demo Studio est un moteur agnostique et multiplateforme pour produire des démonstrations vidéo à partir d’interfaces web réelles. Un parcours YAML pilote Playwright, génère une chronologie et des captures, prépare les sous-titres, puis Remotion compose un MP4.

```text
demo.config.yaml + journey YAML
              ↓
       Playwright capture
              ↓
 timeline + frames + subtitles
              ↓
         Remotion → MP4
```

Le moteur ne connaît aucun produit, rôle métier, route ou marque. Toutes ces informations appartiennent au projet consommateur.

## Plateformes

- Windows 11 ;
- Linux x64/ARM64 selon les binaires Playwright disponibles ;
- macOS Intel et Apple Silicon ;
- Node.js 22 ou supérieur.

Le chemin nominal utilise Node.js, Playwright, Chromium et Remotion. FFmpeg et FFprobe sont recommandés pour les extensions audio. Aucun script Bash ou PowerShell n’est requis par la CLI.

## Installation

Le paquet n’est pas encore publié. Depuis ce dépôt :

```bash
npm install
npm run build
npm link
demo-studio --help
```

Après publication :

```bash
npm install --global @demo-studio/cli
demo-studio init my-product-demos
```

Une installation locale sera également possible :

```bash
npm install --save-dev @demo-studio/cli
npx demo-studio validate
```

## Démarrage

```bash
demo-studio init my-product-demos
cd my-product-demos
demo-studio doctor
demo-studio validate
```

Après avoir configuré l’URL et marqué un parcours `ready` :

```bash
demo-studio capture --journey overview
demo-studio narrate --journey overview
demo-studio render --journey overview
```

Ou en une commande :

```bash
demo-studio all --journey overview
```

## Configuration du projet consommateur

```yaml
version: 1
project:
  name: My Product
  language: fr
  fps: 30
surfaces:
  public-site:
    baseUrl: https://example.com
  application:
    baseUrl: https://app.example.com
paths:
  journeys: journeys
  public: public
  runs: public/runs
  output: output
theme:
  background: "#102a43"
  accent: "#2f80ed"
  text: "#ffffff"
  overlay: "rgba(8, 25, 40, 0.88)"
  logoText: My Product
```

Les noms de surfaces sont libres. Le moteur vérifie que chaque navigation référence une surface déclarée.

## Parcours YAML

```yaml
version: 1
id: overview
title: Product overview
description: A short demonstration of the actual product.
kind: overview
status: ready
language: en
audience: Prospects
chapters:
  - id: home
    title: Open the product
    narration: Discover the main value of the product.
    steps:
      - action: navigate
        surface: public-site
        path: /
        caption: Product home
        holdMs: 2500
      - action: click
        selector: {role: button, name: Get started, exact: true}
        caption: Start the workflow
        holdMs: 2500
```

Actions disponibles : `navigate`, `click`, `clickAt`, `fill`, `upload`, `totp`, `select`, `press`, `waitFor`, `pause`, `network` et `screenshot`.

Les secrets et chemins sensibles sont référencés par `valueFromEnv`, `pathFromEnv` ou `secretFromEnv`. Ils ne doivent jamais être écrits dans le YAML.

## Artefacts

```text
public/runs/<journey>/
├── frames/
├── capture.webm
├── timeline.json
├── narration.json
└── <language>.srt

output/
└── <journey>-<language>.mp4
```

## Narration et extensions

Le noyau fournit le mode portable `none` : sous-titres et chronologie, sans voix externe. Les fournisseurs de voix, d’avatar et d’authentification seront distribués comme paquets optionnels afin de ne pas imposer Python, un GPU ou un service commercial au noyau.

Paquets prévus :

- `@demo-studio/provider-elevenlabs` ;
- `@demo-studio/provider-chatterbox` ;
- `@demo-studio/provider-rhubarb` ;
- `@demo-studio/provider-musetalk`.

Voir [ARCHITECTURE.md](ARCHITECTURE.md) pour les frontières du projet.

## Développement

```bash
npm run typecheck
npm test
npm run build
npm pack --dry-run
```

La CI exécute ces contrôles sur Ubuntu, Windows et macOS.
