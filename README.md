# Demo Studio

Demo Studio est un moteur agnostique et multiplateforme pour produire des démonstrations vidéo à partir d’interfaces web réelles. Un parcours YAML pilote Playwright, génère une chronologie et des captures, produit facultativement une voix locale avec Chatterbox ou OpenVoice, anime un avatar 2D avec Rhubarb, puis Remotion assemble la voix, les sous-titres, la musique et le MP4.

La documentation complète est organisée dans [`docs/`](docs/README.md).

```text
demo.config.yaml + journey YAML
              ↓
       Playwright capture
              ↓
 timeline + frames + audio + lip sync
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

## Interface graphique locale

L’interface fonctionne sans cloud ni base de données. Elle démarre sur la
boucle locale et pilote le même moteur que la CLI :

```bash
demo-studio studio
```

Ouvrir ensuite `http://127.0.0.1:4173`. Un autre port peut être choisi avec
`--port`.

Depuis l’interface, il est possible de :

- choisir un dossier parent puis créer toute la structure dans un nouveau sous-dossier sûr ;
- importer par glisser-déposer ou avec le sélecteur de dossiers natif ;
- importer directement un dossier ou son fichier `demo.config.yaml`, sans le copier ;
- passer d’un projet à l’autre ;
- consulter les scénarios YAML, chapitres et étapes ;
- exécuter tout le pipeline ou seulement `capture`, `narration`, `avatar` ou `render` ;
- suivre le chapitre, l’étape, les images rendues, les journaux et la progression ;
- arrêter une exécution et la reprendre depuis son checkpoint ;
- lire la vidéo finale et réinitialiser les artefacts d’un scénario.
- configurer visuellement les surfaces, le thème et les chemins d’un projet ;
- créer, dupliquer et modifier les scénarios sans éditer directement le YAML ;
- réordonner les étapes par glisser-déposer ;
- importer, visualiser et écouter les présentateurs, musiques et narrations ;
- enregistrer un parcours guidé dans le produit puis générer un scénario YAML brouillon ;
- structurer les personas, présentateurs, musiques, chapitres et étapes ;
- protéger les modifications par validation, révision et sauvegarde `.bak`.

### Administration du système

La page **Système** centralise l’environnement de toutes les démonstrations :

- versions de Demo Studio, Node.js, Playwright et Remotion ;
- état de Chromium, du Headless Shell Remotion, de FFmpeg, FFprobe, Chatterbox, OpenVoice et Rhubarb ;
- architecture du système et espace disque disponible ;
- installation individuelle des navigateurs manquants ;
- bouton d’installation de tous les composants requis ;
- progression, arrêt et journaux des téléchargements en temps réel.

Chromium et le navigateur Remotion sont installés automatiquement depuis cette
page. FFmpeg et FFprobe sont facultatifs pour le noyau ; lorsqu’ils manquent,
la page affiche la commande adaptée au système au lieu de demander des droits
d’administration silencieusement.

Le registre des projets contient uniquement leurs chemins et se trouve dans
`~/.demo-studio/projects.json`. Retirer un projet de l’interface ne supprime
jamais son dossier. Les fichiers YAML restent la source de vérité et peuvent
toujours être édités ou versionnés avec Git.

La création refuse d’écrire dans un dossier non vide. Sur Linux, le sélecteur
graphique utilise Zenity puis KDialog ; si aucun des deux n’est disponible, le
chemin peut toujours être saisi ou déposé manuellement.

## Serveur MCP

Demo Studio peut être piloté par un assistant ou une automatisation compatible
avec le Model Context Protocol :

```bash
demo-studio mcp
```

Le serveur local expose la création et l’import de projets, l’édition structurée
des configurations et scénarios, les diagnostics, ainsi que l’exécution
asynchrone avec suivi, arrêt et reprise. Il ne divulgue pas les fichiers `.env`
et ne permet pas de supprimer le dossier d’un projet.

Voir le [guide de connexion MCP](docs/mcp.md) pour la configuration du client et
le contrat complet des outils.

## Agent local et mode hybride

Le moteur peut aussi fonctionner comme agent authentifié en conservant les
projets et les traitements sur la machine locale :

```bash
demo-studio agent
```

L’agent reçoit uniquement des tâches structurées (`run_journey`) et réutilise
la même file, les mêmes checkpoints et le même pipeline que l’interface locale.
Il n’expose aucun terminal. Consultez le
[guide du mode hybride](docs/hybrid-agent.md) pour le jeton, l’origine web et le
contrat HTTP.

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

## Reprise après interruption

Chaque exécution conserve atomiquement son avancement dans
`public/runs/<journey>/run-state.json`. Pour reprendre les phases déjà terminées et
le premier chapitre de capture incomplet :

```bash
demo-studio status --journey overview
demo-studio all --journey overview --resume
```

La capture crée un checkpoint après chaque chapitre. Chaque phase mémorise aussi
une empreinte de ses entrées. Si le scénario, une URL, la voix, l’avatar, la
musique ou le thème change, l’interface marque uniquement les phases concernées
comme **À régénérer** au lieu de réutiliser silencieusement d’anciens artefacts.
Lors d’une reprise, les
chapitres terminés sont rejoués rapidement afin de reconstruire la session web,
puis l’enregistrement reprend au début du chapitre incomplet. Une narration déjà
terminée est réutilisée. Un MP4 terminé est également réutilisé ; un rendu
Remotion interrompu redémarre au début de la phase de rendu.

Pour supprimer les checkpoints, les captures et la vidéo finale du parcours :

```bash
demo-studio reset --journey overview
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
pipeline:
  narration:
    provider: chatterbox # none, chatterbox ou openvoice
  avatar:
    provider: rhubarb # none ou rhubarb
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
├── run-state.json
└── <language>.srt

output/
└── <journey>-<language>.mp4
```

## Narration et avatar open source

Le mode `none` produit seulement les sous-titres. `chatterbox` et `openvoice` utilisent des installations Python locales indiquées dans `.env`. `rhubarb` analyse ensuite chaque WAV sur CPU et choisit les variantes `small`, `round` et `wide` du portrait. Aucune API commerciale n’est requise.

Une voix de référence n’est utilisée que si `VOICE_REFERENCE_CONSENT=yes`. Les modèles et runtimes restent hors des projets et peuvent être partagés entre plusieurs projets Demo Studio.

Voir [ARCHITECTURE.md](ARCHITECTURE.md) pour les frontières du projet.

## Développement

```bash
npm run typecheck
npm test
npm run build
npm pack --dry-run
```

La CI exécute ces contrôles sur Ubuntu, Windows et macOS.
