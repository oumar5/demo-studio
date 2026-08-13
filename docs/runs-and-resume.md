# Exécutions, checkpoints et reprise

Une exécution suit quatre phases :

```text
capture → narration audio et sous-titres → avatar → rendu et musique
```

L’interface peut exécuter le pipeline complet ou une seule phase. Pendant une
exécution, le bouton **Mettre en pause** conserve le checkpoint courant. Le
bouton devient ensuite **Reprendre** et continue depuis ce checkpoint. Une
exécution encore dans la file peut seulement être **Annulée**, puisqu’aucun
checkpoint n’a encore été produit.

## Checkpoints

L’avancement durable est écrit atomiquement dans :

```text
public/runs/<journey>/run-state.json
```

Un checkpoint de capture est validé après chaque chapitre. Après une
interruption, Demo Studio rejoue rapidement les chapitres terminés pour
reconstruire la session web, puis reprend au premier chapitre incomplet.

Une narration et une analyse Rhubarb déjà terminées sont réutilisées lorsque le fournisseur configuré n’a pas changé. Modifier un fournisseur invalide automatiquement ce bloc et tous les blocs suivants. Un rendu Remotion
interrompu redémarre au début de la phase de rendu.

## Commandes équivalentes

```bash
demo-studio status --journey overview
demo-studio all --journey overview --resume
demo-studio reset --journey overview
```
