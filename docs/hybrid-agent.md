# Agent local et mode hybride

Le mode hybride conserve les projets et le moteur vidéo sur la machine de
l’utilisateur tout en permettant à une interface séparée de piloter des tâches
structurées. Il ne transforme jamais Demo Studio en terminal distant.

## Démarrer l’agent

L’agent utilise le même registre de projets et le même moteur que
`demo-studio studio` :

```bash
demo-studio agent
```

Par défaut, il écoute uniquement sur `127.0.0.1:4174` et génère un jeton pour
la session. Pour conserver un jeton et autoriser une origine web précise :

```bash
DEMO_STUDIO_AGENT_TOKEN="un-secret-long-et-aleatoire" \
DEMO_STUDIO_AGENT_ORIGIN="https://studio.example.com" \
demo-studio agent
```

Sous Windows, ces deux valeurs peuvent être définies avec PowerShell ou dans
les variables d’environnement du système. Aucun script Bash n’est requis par
l’agent.

## Contrat de tâche

Le seul type de commande accepté dans cette première version est une exécution
de scénario :

```json
{
  "version": 1,
  "action": "run_journey",
  "projectId": "0123456789abcdef",
  "journeyId": "overview",
  "target": "all",
  "resume": true,
  "headed": false
}
```

Le projet doit déjà appartenir au registre local et le scénario doit être
`ready`. Les chemins de projets ne sont pas retournés à l’interface distante.
Les actions `shell`, les commandes libres et les chemins arbitraires sont
rejetés par le schéma.

## API locale

Toutes les routes `/v1` exigent `Authorization: Bearer <token>` :

- `GET /health` : disponibilité sans information privée ;
- `GET /v1/projects` : identifiants et noms des projets autorisés ;
- `POST /v1/tasks` : ajoute une tâche structurée ;
- `GET /v1/jobs` et `GET /v1/jobs/:id` : progression et journaux ;
- `DELETE /v1/jobs/:id` : arrêt avec conservation des checkpoints.

Une origine CORS n’est autorisée que si elle correspond exactement à
`DEMO_STUDIO_AGENT_ORIGIN`. Écouter sur une adresse autre que la boucle locale
exige toujours un jeton explicite.

## Ce qui est déjà compatible

- les mêmes YAML, médias et variables `.env` ;
- les quatre phases capture, narration, avatar et rendu ;
- les checkpoints et la reprise actuels ;
- la file d’exécution et l’arrêt ;
- Windows, Linux et macOS grâce aux API Node utilisées par le moteur.

## Connexion à une interface hébergée

L’agent fournit maintenant le moteur et le contrat sécurisé nécessaires. Une
interface hébergée peut s’y connecter dans un environnement maîtrisé en
configurant son origine. Pour un produit Internet général, l’étape suivante
sera un transport sortant : l’agent ouvrira lui-même une connexion chiffrée
vers un coordinateur, puis recevra les mêmes objets `run_journey`. Cela évitera
d’ouvrir un port entrant sur l’ordinateur et contournera proprement les
restrictions des navigateurs envers les réseaux privés.

Le transport futur ne modifiera ni les fichiers de projet ni le pipeline : il
ne fera que livrer le contrat déjà utilisé par le Studio local, le MCP et
l’agent.
