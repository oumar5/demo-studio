# Plan des démonstrations

Une seule vidéo couvrant toute l’application serait longue, difficile à relire
et produirait trop de texte à l’écran. Le projet est donc découpé en parcours
courts et autonomes.

## Parcours prévus

1. **Démarrer et créer un projet** — accueil, structure d’un espace vidéo et
   création du premier projet. Le scénario YAML pilote existe déjà.
2. **Configurer un projet** — surfaces, langue, thème, voix et dossiers.
3. **Construire un scénario** — chapitres, étapes, narration, statut `ready` et
   réorganisation par glisser-déposer.
4. **Gérer les médias** — musique, avatar, formes de bouche et lecture des
   narrations générées.
5. **Enregistrer un parcours** — capture guidée, pause, chapitres, miniatures et
   génération du brouillon YAML.
6. **Produire et reprendre une vidéo** — phases du pipeline, progression,
   pause, reprise, empreintes et régénération ciblée.
7. **Administrer le système** — diagnostic et installation des composants.

## Environnement reproductible

Le scénario de création modifie le disque et le registre de Demo Studio. Avant
chaque capture, son serveur doit donc utiliser un registre isolé avec
`DEMO_STUDIO_REGISTRY`, et `DEMO_STUDIO_SHOWCASE_PARENT` doit pointer vers un
dossier de test dont le sous-dossier `projet-de-demonstration` est absent.

La prochaine évolution du moteur devrait formaliser cette préparation dans des
hooks multiplateformes exécutés avant et après la capture. En attendant, le
scénario reste volontairement en `draft`.

## Règles éditoriales

- une vidéo répond à un seul objectif ;
- une narration de chapitre reste courte ;
- un sous-titre affiche au maximum deux lignes ;
- les légendes d’action utilisent trois à cinq mots ;
- la zone centrale de l’interface reste dégagée ;
- aucun secret ni chemin personnel n’est écrit directement dans le YAML.
