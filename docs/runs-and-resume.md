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

Chaque phase conserve une empreinte de ses entrées : scénario, surfaces,
viewport, voix, avatar, musique et thème selon le bloc. Une ancienne capture
n’est réutilisée que si son empreinte correspond encore. Une modification
invalide automatiquement la phase concernée et toutes les phases suivantes.

Une narration terminée vérifie également ses textes, son fournisseur et la
présence de ses fichiers audio. Un rendu marqué comme terminé mais dont le MP4
a disparu est affiché **À régénérer** au lieu de **Vidéo prête**.

**Reprendre** réutilise les checkpoints encore valides. **Réinitialiser**
supprime tous les artefacts du scénario et sa vidéo finale.

## Commandes équivalentes

```bash
demo-studio status --journey overview
demo-studio all --journey overview --resume
demo-studio reset --journey overview
```
