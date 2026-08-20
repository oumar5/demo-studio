# Documentation de Demo Studio

Ce dossier regroupe la documentation fonctionnelle et technique de Demo Studio.
Le [README principal](../README.md) reste le point d’entrée pour l’installation
rapide et l’utilisation de la CLI.

## Guides

- [Installation et prérequis](installation.md)
- [Interface graphique](studio.md)
- [Éditeur visuel](visual-editor.md)
- [Projets et scénarios](projects-and-journeys.md)
- [Exécutions, checkpoints et reprise](runs-and-resume.md)
- [Administration du système](system.md)
- [Serveur MCP et automatisation](mcp.md)
- [Agent local et mode hybride](hybrid-agent.md)
- [Architecture](architecture.md)

## Sources de vérité

- `demo.config.yaml` configure un projet consommateur ;
- `journeys/*.yaml` décrit les scénarios ;
- `public/runs/<journey>/run-state.json` conserve l’avancement ;
- `output/*.mp4` contient les vidéos finales ;
- `~/.demo-studio/projects.json` référence les projets connus par l’interface.
