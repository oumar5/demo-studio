# Projets et scénarios

## Structure d’un projet

```text
my-product-demos/
├── demo.config.yaml
├── .env.example
├── .gitignore
├── README.md
├── journeys/
│   └── overview.yaml
├── public/
│   ├── assets/
│   ├── music/
│   ├── presenters/
│   └── runs/
├── media/
│   └── voices/
└── output/
```

La création depuis l’interface demande un dossier parent et génère un nouveau
sous-dossier à partir du nom du projet. Le scénario initial et son guide sont
générés en français lorsque la langue commence par `fr`. Demo Studio refuse
d’écrire dans un dossier non vide.

Les médias destinés au rendu sont séparés des voix de référence privées. Les
musiques et avatars peuvent être lus ou visualisés dans l’onglet **Médias**.

## Importation

Un projet peut être importé à partir :

- de son dossier racine ;
- de son fichier `demo.config.yaml` ;
- d’un dossier déposé dans la zone d’importation ;
- du sélecteur de dossiers natif.

L’importation ne déplace et ne copie aucun fichier. Le registre global ne
conserve que le chemin du projet.

## Scénarios

Chaque fichier YAML du dossier `journeys` représente un scénario indépendant.
Un scénario est composé de chapitres, eux-mêmes composés d’étapes.

Les statuts disponibles sont `draft`, `planned` et `ready`. Seuls les scénarios
`ready` peuvent être exécutés.
