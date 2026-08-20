# Démonstration Demo Studio

Ce projet produit les vidéos qui présentent Demo Studio lui-même. Il a été créé
depuis l’interface afin de tester le même parcours que celui des utilisateurs.

## Démarrage

```bash
demo-studio validate
demo-studio studio
```

Les scénarios restent en `draft` tant que leur environnement de test n’est pas
réinitialisable. Pour le parcours de création, définir
`DEMO_STUDIO_SHOWCASE_PARENT` vers un dossier de test existant dans lequel le
sous-dossier `projet-de-demonstration` n’existe pas encore.

Voir [docs/scenarios.md](docs/scenarios.md) pour le découpage éditorial.

Les musiques se trouvent dans `public/music/`, les présentateurs dans
`public/presenters/` et les voix de référence privées dans `media/voices/`.
