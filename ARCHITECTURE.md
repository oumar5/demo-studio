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
                         ├── local Studio API + UI
                         ├── authenticated local agent
                         ├── project registry + job queue
                         ├── schema
                         ├── Playwright capture
                         ├── portable narration
                         └── Remotion renderer

optional provider ───────► provider contract
```

Le Studio, le MCP et l’agent soumettent le même contrat sérialisable
`run_journey`. Un résolveur local transforme ensuite les seuls identifiants du
projet et du scénario en contexte d’exécution. Aucun chemin ou objet interne ne
fait partie du message transportable, et aucune commande shell n’est acceptée.

Le noyau ne doit jamais dépendre d’un projet consommateur ou d’un fournisseur optionnel.

## Studio local

`demo-studio studio` expose sur `127.0.0.1` une API HTTP et une interface web
statique livrée dans le paquet. Le registre global ne stocke que les chemins
des projets. La configuration, les parcours et les artefacts restent dans
chaque dossier consommateur.

Une file unique sérialise les exécutions afin que deux scénarios ne se
disputent pas le navigateur ou les ressources de rendu. La progression en
mémoire complète `run-state.json` : ce dernier demeure la référence durable
après un redémarrage, tandis que les journaux détaillés de la session restent
éphémères.

Les installations système utilisent une file séparée et des processus Node
sans shell. La page Système n’installe automatiquement que les composants dont
les CLI font partie des dépendances du paquet (navigateurs Playwright et
Remotion). Les outils nécessitant un gestionnaire de paquets ou des droits
administrateur, comme FFmpeg, restent explicitement guidés.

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
