# Éditeur visuel

Demo Studio conserve les fichiers YAML comme source de vérité, mais permet de
les consulter et de les modifier sous forme de formulaires structurés.

## Configuration du projet

L’onglet **Configuration** permet de modifier :

- le nom, la langue et le nombre d’images par seconde ;
- les surfaces web et leurs URL ;
- l’identité visuelle ;
- les dossiers de scénarios, médias, historiques et vidéos finales.
- les fournisseurs de voix locale et de synchronisation de la bouche.

Une surface ne peut pas être retirée tant qu’un scénario la référence.

## Scénarios

L’onglet **Scénarios** présente chaque fichier comme une fiche lisible. Il est
possible de créer un scénario ou de dupliquer un scénario existant. Une copie
est toujours créée avec le statut `draft`.

L’éditeur d’un scénario couvre :

- les informations générales et le statut ;
- le persona, le présentateur, ses variantes de bouche et la musique ;
- les étapes de préparation de session ;
- les chapitres, leur narration et leurs étapes ;
- les sous-étapes de traitement de chaque chapitre : capture, audio, sous-titres, bouche et composition ;
- les douze actions prises en charge par le moteur.

Un scénario en brouillon peut être rendu exécutable directement depuis sa
carte avec **Rendre prêt**, ou depuis l’éditeur avec **Enregistrer et rendre
prêt**. Dans les deux cas, Demo Studio relit la dernière révision, valide le
document complet, crée sa sauvegarde `.bak` et passe son état à `ready`.

Les étapes peuvent être ajoutées, modifiées, retirées et réordonnées. Un
chapitre conserve toujours au moins une étape.

## Sauvegarde

Chaque document reçu par l’interface possède une empreinte de révision. Si le
fichier change sur le disque pendant l’édition, Demo Studio refuse d’écraser la
nouvelle version et demande de recharger.

Avant une écriture, le document complet est validé. L’ancienne version est
copiée dans un fichier `.bak`, puis le nouveau YAML est écrit dans un fichier
temporaire et renommé atomiquement.

La configuration ou un scénario en cours d’exécution ne peuvent pas être
modifiés.

Les boutons **Choisir** du présentateur et de la musique ouvrent le sélecteur de fichiers natif. L’image ou l’audio sélectionné est copié dans `public/presenters/` ou `public/music/`, puis son chemin relatif est inscrit dans le formulaire. Aucun média externe n’est écrasé.
