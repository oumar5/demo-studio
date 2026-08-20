# Architecture

La référence architecturale détaillée reste disponible dans
[ARCHITECTURE.md](../ARCHITECTURE.md).

## Vue synthétique

```text
Interface locale, MCP ou agent
      ↓ tâche `run_journey` validée
Moteur Demo Studio
      ├── registre des projets
      ├── file des exécutions
      └── tâches système
              ↓
YAML → Playwright → audio/sous-titres → Rhubarb → Remotion/musique → MP4
```

Le moteur reste agnostique. Les URL, parcours, sélecteurs, secrets, médias et
règles propres à un produit appartiennent exclusivement au projet consommateur.

Le mode `studio` résout les tâches sur la même machine. Le mode `agent` expose
le même contrat derrière une authentification, sans accepter de commande shell.
Voir [Agent local et mode hybride](hybrid-agent.md).
