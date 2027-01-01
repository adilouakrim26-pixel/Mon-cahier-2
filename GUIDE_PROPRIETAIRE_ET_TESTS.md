# Mon Cahier — Guide Propriétaire & Checklist de Vérification

Ce document rassemble les contrôles manuels rapides (avant publication) et les opérations de maintenance régulières pour garder l'application rapide, sûre et fiable.

---

## 1. Commandes de vérification automatique

```bash
npm test      # Tests unitaires (notation QCU/QCM, validation/dédup, file hors ligne)
npm run lint  # Vérification TypeScript (tsc --noEmit)
npm run build # Compilation de production Vite
```

---

## 2. Checklist de vérification manuelle (avant mise en ligne)

### A. Permissions & compte étudiant (tester avec un compte NON-admin)
- [ ] L'onglet **Admin** n'apparaît pas dans la navigation et reste inaccessible via `?tab=admin`.
- [ ] Les brouillons (`visibility: 'draft'`) et les corbeilles (`trash`) n'apparaissent pas côté étudiant.
- [ ] Depuis **Paramètres**, **Exporter mes données** télécharge un fichier `.json` contenant uniquement le profil, les tentatives et les signets du compte connecté.
- [ ] La déconnexion (`Se déconnecter`) conserve le brouillon/cache local sur l'appareil (aucune perte en cas d'expiration de session).
- [ ] **Supprimer mon compte** demande une ré-authentification Google récente et efface les données Firestore + caches locaux.

### B. Hors ligne & synchronisation
- [ ] Télécharger 1 module complet, passer en **Mode Avion**, ouvrir le PDF et valider une leçon + soumettre une série QCM.
- [ ] Vérifier l'apparition de l'indicateur de synchronisation en attente (aucune erreur bloquante).
- [ ] Désactiver le Mode Avion : vérifier le vidage automatique de la file et la présence de la tentative dans Firestore sans doublon.
- [ ] Dans **Paramètres → Stockage**, vérifier la suppression sélective du cache d'un module.

### C. Qualité, Brouillons & Signalements
- [ ] Importer un JSON avec l'option **Brouillon (Draft)** cochée → vérifier que les questions n'apparaissent pas chez l'étudiant tant qu'elles ne sont pas publiées dans **Qualité**.
- [ ] Côté étudiant, après soumission d'une question, tester le bouton **Signaler** → vérifier son arrivée dans **Admin → Qualité**.

### D. Sécurité & Sauvegarde (compte Admin)
- [ ] Générer une série Gemini côté Admin (clé lue uniquement par `server.ts`, jamais dans le bundle client).
- [ ] Exporter une **sauvegarde ZIP complète** et vérifier que l'horodatage `Dernière sauvegarde` se met à jour dans **Sécurité** et **Santé**.
- [ ] Supprimer une question test → la restaurer depuis **Corbeille** → vérifier le journal d'audit.

---

## 3. Opérations du propriétaire (Routine simple)

### Quotidien / Après chaque import
1. Vérifier **Admin → Qualité** : traiter les signalements étudiants ouverts et publier les brouillons vérifiés.
2. Vérifier **Admin → Santé** : contrôler les leçons à `0 question` et s'assurer que le statut Firestore/application est vert.

### Hebdomadaire
1. Dans **Admin → Sécurité**, cliquer sur **Exporter sauvegarde ZIP** et conserver le fichier hors plateforme (Google Drive privé / disque local).
2. Vérifier qu'aucun ancien fichier inutile ne reste bloqué dans la **Corbeille** (purge au-delà de 30 jours si besoin).

### En cas d'incident (clé Gemini exposée ou quota dépassé)
1. **Révoquer immédiatement** l'ancienne clé dans Google AI Studio / Google Cloud Console.
2. Créer une nouvelle clé `GEMINI_API_KEY` et mettre à jour la variable d'environnement du serveur (`server.ts` / hébergeur) **sans** modifier le code client.
3. Redémarrer le serveur : la nouvelle clé est active instantanément pour les comptes Admin autorisés (`ADMIN_EMAILS`).
