# Déploiement automatique avec GitHub Actions et Docker

Un `git push` sur la branche `production`, et l'application **Spring Boot + Angular** est testée, construite et mise en ligne sur le serveur. Sans autre manipulation.

![Du push à la mise en ligne : tests, construction des images, envoi par SSH, démarrage sur le serveur](images/schema-pipeline.png)

Ce dépôt contient une petite application d'exemple et tout ce qu'il faut pour la déployer. Pour un autre projet, voir [Adapter à son projet](#adapter-à-son-projet).

## Exemple réel

J'ai utilisé ce type de déploiement pour mettre en ligne [skulvicv.cloud](https://skulvicv.cloud), une plateforme de recrutement, sur un **VPS OVHcloud**. Le site est servi en HTTPS.

[![Page d'accueil de skulvicv.cloud](images/exemple-skulvi.png)](https://skulvicv.cloud)

**Sommaire**

1. [Lancer l'application avec Docker](#1-lancer-lapplication-avec-docker)
2. [Préparer le serveur](#2-préparer-le-serveur)
3. [Créer la clé SSH](#3-créer-la-clé-ssh)
4. [Ajouter les secrets et les variables dans GitHub](#4-ajouter-les-secrets-et-les-variables-dans-github)
5. [Comprendre le workflow](#5-comprendre-le-workflow)
6. [Déployer](#6-déployer)
7. [Revenir à la version précédente](#7-revenir-à-la-version-précédente)
8. [Dépannage](#8-dépannage)

## Organisation du projet

```text
.
├── .github/workflows/deploy.yml   # le déploiement automatique
├── compose.yaml                   # lance les deux conteneurs ensemble
├── back/                          # API Spring Boot
│   └── Dockerfile
└── front/                         # interface Angular
    ├── Dockerfile
    └── nginx.conf                 # sert Angular et transmet /api/ au back
```

## 1. Lancer l'application avec Docker

![Un Dockerfile devient une image, puis un conteneur](images/schema-docker.png)

- Le **Dockerfile** décrit comment construire l'application. Il y en a un pour l'[API](back/Dockerfile) et un pour l'[interface](front/Dockerfile).
- L'**image** est le résultat. La même image tourne à l'identique sur mon PC et sur le serveur.
- Le **conteneur** est une image en marche.
- **Docker Compose** démarre les deux conteneurs ensemble, à partir de [compose.yaml](compose.yaml).

Avec [Docker Desktop](https://docs.docker.com/get-started/get-docker/) installé et démarré, à la racine du projet :

```bash
docker compose up -d --build
docker compose ps
```

![Les images sont construites, les conteneurs tournent et l'API répond](images/docker-local.png)

L'application s'affiche sur <http://localhost:8080> :

![La page Angular affiche le message renvoyé par Spring Boot](images/application.png)

Si cette étape fonctionne sur le PC, les images fonctionneront aussi sur le serveur. Pour arrêter : `docker compose down`.

## 2. Préparer le serveur

À faire une seule fois, sur un serveur **Ubuntu 24.04**, avec un compte qui a les droits `sudo`.

**Installer Docker :**

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2 curl
sudo systemctl enable --now docker
```

![Docker et Docker Compose sont installés, le service est actif](images/serveur-docker.png)

**Créer un compte réservé au déploiement**, et le dossier de l'application :

```bash
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo mkdir -p /opt/mon-app
sudo chown deploy:deploy /opt/mon-app
```

![Le compte deploy appartient au groupe docker et possède le dossier /opt/mon-app](images/serveur-compte.png)

Ce compte n'a pas de mot de passe : on s'y connecte seulement avec la clé SSH de l'étape suivante.

> **Attention :** appartenir au groupe `docker` donne presque les mêmes pouvoirs que `root`. La clé de ce compte doit donc rester secrète.

**Ouvrir les ports** 22 (SSH) et 80 (web) dans le pare-feu de l'hébergeur.

## 3. Créer la clé SSH

GitHub doit pouvoir se connecter au serveur sans mot de passe. On crée pour cela une paire de clés réservée au déploiement.

![La clé privée va dans GitHub, la clé publique va sur le serveur](images/schema-cles.png)

> **En clair :** la clé publique est comme un **cadenas** posé sur le serveur, et la clé privée est la **clé** qui l'ouvre. On donne la clé privée à GitHub pour qu'il puisse entrer, et à personne d'autre.

**Sur le PC**, dans PowerShell ou un terminal :

```bash
cd ~/.ssh
ssh-keygen -t ed25519 -C github-actions -f mon-app-deploy
```

Si le dossier `.ssh` n'existe pas, le créer d'abord avec `mkdir ~/.ssh`. Quand une *passphrase* est demandée, appuyer deux fois sur **Entrée** : GitHub ne pourrait pas la saisir.

![Création de la paire de clés](images/cle-ssh.png)

**Donner la clé publique au serveur.** L'afficher sur le PC et la copier :

```bash
cat mon-app-deploy.pub
```

Puis, **sur le serveur**, la coller à la place de `CLE_PUBLIQUE` :

```bash
sudo install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo 'CLE_PUBLIQUE' | sudo tee -a /home/deploy/.ssh/authorized_keys
sudo chown deploy:deploy /home/deploy/.ssh/authorized_keys
sudo chmod 600 /home/deploy/.ssh/authorized_keys
```

**Tester depuis le PC**, avec l'adresse du serveur :

```bash
ssh -i mon-app-deploy deploy@ADRESSE_DU_SERVEUR "docker ps"
```

Une liste de conteneurs, même vide, confirme que la clé et Docker fonctionnent.

## 4. Ajouter les secrets et les variables dans GitHub

Dans le dépôt GitHub : **Settings → Secrets and variables → Actions**.

- Un **secret** est chiffré et masqué dans les journaux. Pour tout ce qui est sensible.
- Une **variable** reste lisible. Pour la configuration ordinaire.

**Onglet Secrets**, bouton **New repository secret** :

| Nom | Valeur |
|---|---|
| `SSH_HOST` | L'adresse IP ou le nom de domaine du serveur |
| `SSH_PRIVATE_KEY` | Tout le contenu du fichier `mon-app-deploy`, lignes `BEGIN` et `END` comprises |
| `SSH_KNOWN_HOSTS` | La ligne affichée par `ssh-keyscan -t ed25519 ADRESSE_DU_SERVEUR` |

**Onglet Variables**, bouton **New repository variable** :

| Nom | Valeur |
|---|---|
| `SSH_USER` | `deploy` |
| `SSH_PORT` | `22`, ou le port SSH du serveur s'il est différent |

Pour copier la clé privée sans oublier un caractère, sous Windows :

```powershell
Get-Content mon-app-deploy | Set-Clipboard
```

> **En clair :** `SSH_KNOWN_HOSTS` est la **carte d'identité du serveur**. GitHub la contrôle avant d'envoyer l'application, pour être sûr de parler à la bonne machine.

Pour vérifier cette valeur, comparer la partie qui commence par `AAAA` avec celle affichée sur le serveur par `cat /etc/ssh/ssh_host_ed25519_key.pub`. Avec un port différent de 22, ajouter `-p PORT` à `ssh-keyscan`.

> **Ne jamais mettre la clé privée dans le code**, même dans un dépôt privé. Si elle a été publiée, la retirer de `authorized_keys` et en créer une nouvelle.

## 5. Comprendre le workflow

GitHub lit automatiquement les fichiers placés dans `.github/workflows/`, à la racine du dépôt. Le fichier complet est [deploy.yml](.github/workflows/deploy.yml). En voici les parties importantes.

**Quand se lance-t-il ?** Seulement lors d'un push sur `production`. Un push sur `main` ne déploie rien.

```yaml
on:
  push:
    branches: [production]
```

**Dans quel ordre ?** Le déploiement attend la réussite des tests grâce à `needs`.

```yaml
jobs:
  tests:
    # mvn verify
  deploiement:
    needs: tests
```

**Comment utilise-t-il la configuration ?** Les secrets se lisent avec `secrets`, les variables avec `vars`.

```yaml
env:
  SSH_HOST: ${{ secrets.SSH_HOST }}
  SSH_USER: ${{ vars.SSH_USER }}
```

**Que fait le déploiement ?**

| Étape | Rôle |
|---|---|
| Construire les images Docker | Chaque image porte le numéro du commit, donc on sait toujours quelle version tourne |
| Préparer la connexion SSH | Écrit la clé sur la machine temporaire de GitHub, détruite à la fin |
| Envoyer les images sur le serveur | Les images passent directement par SSH, sans compte Docker Hub |
| Démarrer la nouvelle version | `docker compose up -d` remplace les anciens conteneurs |
| Vérifier que l'application répond | Appelle `/api/hello`. Sans réponse, le déploiement est marqué en échec |

## 6. Déployer

**La première fois**, créer la branche `production` :

```bash
git switch -c production
git push -u origin production
git switch main
```

**Ensuite**, travailler sur `main`, puis mettre en ligne quand tout est prêt :

```bash
git push origin main
git push origin main:production
```

> **En clair :** `main:production` se lit « de `main` vers `production` ». La seconde commande envoie le `main` du PC sur la branche `production` de GitHub, et c'est ce qui lance le déploiement.

On le suit dans l'onglet **Actions** du dépôt. Le journal affiche ceci :

![Journal des étapes du déploiement](images/deploiement-etapes.png)

Les quelques erreurs `502` sont normales : Spring Boot met quelques secondes à démarrer et la vérification réessaie. L'application est donc brièvement indisponible à chaque déploiement.

Sur le serveur, les conteneurs utilisent la nouvelle version :

![Les conteneurs tournent sur le serveur avec la version déployée](images/serveur-production.png)

L'application est en ligne sur `http://ADRESSE_DU_SERVEUR`. Avant une vraie mise en production, ajouter un nom de domaine et le HTTPS.

*Les captures viennent d'un serveur de test. La version s'y appelle `demo2` ; en réel, c'est le numéro du commit.*

## 7. Revenir à la version précédente

**Méthode normale :** annuler le dernier commit et redéployer.

```bash
git revert HEAD
git push origin main
git push origin main:production
```

**En urgence**, directement sur le serveur, avec le compte `deploy`. Les anciennes images y sont encore :

```bash
cd /opt/mon-app
docker images mon-app-back     # repérer le TAG précédent
nano .env                      # remplacer la valeur de TAG
docker compose up -d --no-build
```

## 8. Dépannage

| Message ou symptôme | Cause probable | Solution |
|---|---|---|
| Rien ne se lance dans Actions | Le push n'est pas sur `production` | `git push origin main:production` |
| `Permission denied (publickey)` | La clé publique manque sur le serveur, ou la clé privée est mal copiée | Refaire le test de l'étape 3, puis recréer `SSH_PRIVATE_KEY` |
| `Host key verification failed` | `SSH_KNOWN_HOSTS` est vide ou ne correspond pas au serveur | Relancer `ssh-keyscan` et vérifier l'empreinte |
| `Connection timed out` | Mauvaise adresse, ou port 22 fermé | Vérifier `SSH_HOST` et le pare-feu de l'hébergeur |
| `permission denied` avec `docker.sock` | `deploy` n'est pas dans le groupe `docker` | `sudo usermod -aG docker deploy` |
| `port is already allocated` | Un autre programme utilise le port 80 | L'arrêter, ou changer `PORT=80` dans `deploy.yml` |
| `exec format error` | Serveur ARM, images construites pour x86 | Utiliser `runs-on: ubuntu-24.04-arm` pour le job `deploiement` |
| Erreur 502 qui dure | L'API ne démarre pas | Sur le serveur : `cd /opt/mon-app && docker compose logs back` |
| Disque plein | Les anciennes images s'accumulent | `docker image prune -a` supprime **toutes** les images inutilisées du serveur |

## Adapter à son projet

1. Copier `.github/`, `compose.yaml`, les deux `Dockerfile`, les deux `.dockerignore` et `front/nginx.conf`.
2. Remplacer `mon-app` par le nom du projet dans `compose.yaml` et `deploy.yml`.
3. Dans `front/Dockerfile`, remplacer `front` dans `dist/front/browser` par le nom du projet Angular.
4. Dans `deploy.yml`, remplacer `/api/hello` par une adresse publique de l'API.
5. Vérifier que les versions de Java et de Node.js correspondent à celles du projet.

---

Ibrahim SAVADOGO
