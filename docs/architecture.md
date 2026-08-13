# Architecture

La référence architecturale détaillée reste disponible dans
[ARCHITECTURE.md](../ARCHITECTURE.md).

## Vue synthétique

```text
Interface locale
      ↓
API Demo Studio
      ├── registre des projets
      ├── file des exécutions
      └── tâches système
              ↓
YAML → Playwright → audio/sous-titres → Rhubarb → Remotion/musique → MP4
```

Le moteur reste agnostique. Les URL, parcours, sélecteurs, secrets, médias et
règles propres à un produit appartiennent exclusivement au projet consommateur.
