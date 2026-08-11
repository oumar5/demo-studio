# Architecture de Demo Studio

## Frontière du noyau

Le noyau possède uniquement :

- le contrat de configuration et de parcours ;
- l’orchestration de la CLI ;
- la capture Playwright ;
- la chronologie et les artefacts ;
- le rendu Remotion générique ;
- le contrat des extensions.

Le projet consommateur possède :

- les URL et surfaces ;
- les parcours, personas et préconditions ;
- les sélecteurs et textes ;
- la marque, les couleurs et les médias ;
- les secrets d’environnement ;
- les adaptateurs d’authentification propres au produit.

## Dépendances

```text
content project ──► @demo-studio/cli
                         │
                         ├── schema
                         ├── Playwright capture
                         ├── portable narration
                         └── Remotion renderer

optional provider ───────► provider contract
```

Le noyau ne doit jamais dépendre d’un projet consommateur ou d’un fournisseur optionnel.

## Règles de portabilité

- utiliser les API Node pour les chemins, processus et fichiers ;
- ne pas invoquer de shell pour composer une commande ;
- ne pas supposer `/tmp`, `$HOME`, Bash ou PowerShell ;
- configurer les exécutables natifs ou les détecter avec `doctor` ;
- tester le schéma et la construction sur les trois systèmes ;
- conserver le rendu de base fonctionnel sans Python ni GPU.

## Contrat d’extension cible

Les futurs fournisseurs implémenteront un manifeste npm et une interface stable :

```ts
export interface NarrationProvider {
  name: string;
  doctor(): Promise<Diagnostic[]>;
  synthesize(request: NarrationRequest): Promise<NarrationResult>;
}
```

La résolution se fera par nom de paquet déclaré dans `demo.config.yaml`, jamais par une condition métier codée dans le noyau.

## Extraction de Solmik

`product-demos` reste temporairement la référence fonctionnelle. Sa migration se fera après validation de ce noyau :

1. créer un projet de contenu Solmik ;
2. convertir ses surfaces vers la configuration libre ;
3. déplacer marque, parcours et médias dans ce projet ;
4. créer les fournisseurs Chatterbox et Rhubarb ;
5. comparer les MP4 avant suppression de l’ancien moteur.
