# Serveur MCP

Demo Studio fournit un serveur [Model Context Protocol](https://modelcontextprotocol.io/) local. Un client MCP peut ainsi créer ou importer un projet, lire et modifier sa configuration structurée, gérer les scénarios et piloter le pipeline vidéo sans analyser directement les fichiers YAML.

## Démarrage

Après construction ou installation du paquet :

```bash
demo-studio mcp
```

Le transport est `stdio`. La sortie standard est réservée au protocole ; les journaux des traitements sont envoyés sur la sortie d’erreur.

Exemple de configuration d’un client MCP lorsque la commande est installée globalement :

```json
{
  "mcpServers": {
    "demo-studio": {
      "command": "demo-studio",
      "args": ["mcp"]
    }
  }
}
```

Depuis un clone local non lié globalement :

```json
{
  "mcpServers": {
    "demo-studio": {
      "command": "node",
      "args": ["/chemin/vers/demo-studio/dist/cli.js", "mcp"]
    }
  }
}
```

Le registre est partagé par défaut avec l’interface graphique dans `~/.demo-studio/projects.json`. Pour isoler un client ou une automatisation :

```json
{
  "env": {
    "DEMO_STUDIO_REGISTRY": "/chemin/absolu/projects.json"
  }
}
```

## Outils disponibles

- Projets : `list_projects`, `create_project`, `import_project`, `unregister_project` ;
- configuration : `get_project_config`, `update_project_config`, `import_asset` ;
- scénarios : `list_scenarios`, `get_scenario`, `create_scenario`, `update_scenario` ;
- environnement : `system_diagnostics` ;
- exécution : `run_scenario`, `list_jobs`, `get_job`, `stop_job`, `get_run_status`, `reset_scenario`.

`run_scenario` est asynchrone : il retourne immédiatement un `job.id`. Le client interroge ensuite `get_job` jusqu’à `completed`, `failed` ou `cancelled`. `stop_job` interrompt le processus en conservant son checkpoint durable ; un prochain `run_scenario` avec `resume: true` reprend ce qui peut l’être.

Les tâches présentes dans `list_jobs` appartiennent au processus MCP courant. En revanche, `get_run_status` lit `run-state.json` et reste donc utile après un redémarrage du serveur.

## Garde-fous

- Le MCP ne retourne jamais le contenu du fichier `.env` ;
- les modifications de YAML exigent la révision lue auparavant afin de détecter les conflits ;
- un projet ou un scénario en cours d’exécution ne peut pas être reconfiguré ;
- `unregister_project` retire uniquement l’entrée du registre et ne supprime aucun fichier ;
- `reset_scenario` exige que `confirmJourneyId` corresponde exactement à `journeyId` ;
- aucun terminal arbitraire ni outil de suppression de projet n’est exposé.

Un projet reste portable : le serveur ne stocke que son chemin dans le registre, et les fichiers `demo.config.yaml`, `journeys/*.yaml` et `run-state.json` restent les sources de vérité.
