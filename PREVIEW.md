# SoccerFans V3 Ultimate Premium

Branche soccerfans-v3-preview uniquement. Node 24, npm ci, npm run build, npm start.
Le catalogue et les photos restent ceux de main. En production, configurer les quatre variables séparément avec une base dédiée et un bot réel. Les commandes utilisent le schéma sf_live. Sans configuration, le service reste désactivé.

## Configuration privée

Sur le projet Next.js, limiter les quatre variables à Preview et à cette branche. Redéployer la Preview après configuration.

- V3_DATABASE_URL pour un PostgreSQL de test vide avec TLS et droit de créer le schéma sf_preview. Les tables sont initialisées lors de la première requête authentifiée.
- V3_BOT_TOKEN pour un bot Telegram de test distinct.
- V3_ADMIN_IDS pour les identifiants numériques des administrateurs, séparés par des virgules.
- V3_ADMIN_CHAT_ID pour le chat recevant les alertes vendeur.

Ouvrir la Preview depuis le bot de test. Chaque utilisateur doit démarrer le bot pour recevoir les messages. Les données signées expirent après une heure. Rouvrir la mini-app pour renouveler la session.

## Recette

1. Vérifier la commande dans Compte, puis dans Compte → Administration avec le compte vendeur.
2. Confirmer la disponibilité et les coordonnées de livraison avec le client. Créer une facture commerciale PayPal, vérifier son montant et son destinataire, coller son lien /invoice/p/ ou /invoice/s/ puis valider. Utiliser uniquement des données fictives en test.
3. Vérifier le paiement dans PayPal avant de le confirmer manuellement. Les ventes incluent livraison et remises. Aucun rapprochement automatique.
4. Saisir le transporteur et le numéro de suivi, puis confirmer manuellement la livraison. Le client retrouve les informations dans Compte. En cas d’échec Telegram, actualiser et relancer la notification depuis Administration.
5. Avant tout usage réel, définir la politique de conservation et de suppression des données et la procédure pour les remboursements.

## Tests locaux

node test-v3.mjs vérifie les tarifs. Pour le parcours complet, démarrer une instance PostgreSQL jetable sur 127.0.0.1 port 55439 avec base et rôle postgres, puis exécuter SF_LOCAL_TEST=1 node test-v3.mjs. Le test écrit dans sf_preview et simule Telegram en mémoire. Aucun paiement.
