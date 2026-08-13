# Installation et prérequis

## Prérequis

- Windows 11, Linux ou macOS ;
- Node.js 22 ou supérieur ;
- Chromium Playwright pour la capture ;
- le Headless Shell Remotion pour le rendu ;
- FFmpeg et FFprobe pour les fonctions audio avancées.

## Installation locale depuis le dépôt

```bash
cd /Users/benloloumar/demo-studio
npm install
npm run build
npm link
```

Vérifier ensuite l’environnement :

```bash
demo-studio doctor
demo-studio studio
```

La page **Système** de l’interface peut installer Chromium et le navigateur
Remotion. Elle fournit une commande adaptée au système pour FFmpeg lorsque ce
dernier est absent.

## Installation après publication

```bash
npm install --global @demo-studio/cli
demo-studio studio
```

