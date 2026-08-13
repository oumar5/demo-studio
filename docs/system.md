# Administration du système

La page **Système** est globale : ses composants sont partagés par tous les
projets.

## Composants contrôlés

- Node.js ;
- Playwright ;
- Chromium Playwright ;
- Remotion ;
- Remotion Headless Shell ;
- FFmpeg ;
- FFprobe.
- Chatterbox Multilingual ;
- OpenVoice V2 ;
- Rhubarb Lip Sync.

La page affiche également la version de Demo Studio, le système d’exploitation,
l’architecture et l’espace disque disponible.

## Installation

Chromium et le navigateur Remotion peuvent être installés séparément ou avec le
bouton **Installer les composants requis**. Les téléchargements apparaissent
comme des tâches avec progression, journaux et bouton d’arrêt.

FFmpeg et FFprobe restent facultatifs pour le noyau. Leur installation est
guidée selon le système, car elle peut nécessiter un gestionnaire de paquets et
des droits d’administration.

Chatterbox, OpenVoice et Rhubarb restent des runtimes locaux facultatifs. La page vérifie les chemins configurés dans `.env`; elle ne télécharge pas silencieusement leurs modèles.
