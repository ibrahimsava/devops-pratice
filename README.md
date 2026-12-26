# DevOps en pratique : Java et Angular

Mes notes pour passer d'un projet qui tourne sur mon PC à une application en ligne. Le fil conducteur est toujours le même : une API **Spring Boot** et une interface **Angular**.

| Guide | Quand le lire |
|---|---|
| **Avec Docker** (cette page) | Pour lancer toute l'application avec une seule commande |
| [Sur un serveur Linux](DEPLOYMENT_PROCESS.md) ([PDF](files/process_deploy_exemple_java_angular.pdf)) | Pour installer l'application directement sur un serveur, sans conteneur |

Les captures viennent d'une petite application de démonstration, installée en suivant ce guide.

## Docker en trois mots

- **Dockerfile** : la recette. Elle décrit comment construire l'application.
- **Image** : le résultat de la recette. Elle contient l'application et tout ce qu'il lui faut pour tourner.
- **Conteneur** : une image en cours d'exécution.

L'intérêt : la même image tourne à l'identique sur mon PC, chez un collègue et sur le serveur. Personne n'a besoin d'installer Java ou Node.js pour lancer le projet.

## Prérequis

[Docker Desktop](https://docs.docker.com/get-started/get-docker/) sous Windows et macOS, ou Docker Engine sous Linux. Pour vérifier :

```bash
docker --version
docker compose version
```

## Organisation du projet

```text
mon-app/
├── compose.yaml
├── back/                 # projet Spring Boot (Maven)
│   ├── Dockerfile
│   ├── .dockerignore     # contient : target
│   ├── pom.xml
│   └── src/
└── front/                # projet Angular nommé "front"
    ├── Dockerfile
    ├── .dockerignore     # contient : node_modules et dist
    ├── nginx.conf
    ├── package.json
    └── src/
```

## 1. L'image de l'API Spring Boot

Fichier `back/Dockerfile` :

```dockerfile
# Étape 1 : compiler avec Maven
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -q dependency:go-offline
COPY src ./src
RUN mvn -q package -DskipTests

# Étape 2 : ne garder que Java et le .jar
FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/target/*.jar app.jar
USER 1001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
```

Deux points à retenir :

- Le `pom.xml` est copié avant le code. Tant qu'il ne change pas, Docker réutilise les dépendances déjà téléchargées.
- `-DskipTests` suppose que les tests sont lancés ailleurs, par exemple dans l'intégration continue.

## 2. L'image de l'interface Angular

Fichier `front/Dockerfile` :

```dockerfile
# Étape 1 : construire l'interface avec Node.js
FROM node:24-alpine AS build
WORKDIR /src
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# Étape 2 : servir les fichiers générés avec Nginx
FROM nginx:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist/front/browser /usr/share/nginx/html
EXPOSE 80
```

Dans `dist/front/browser`, `front` est le nom du projet Angular. Le sous-dossier `browser` existe avec les projets créés depuis Angular 17.

Fichier `front/nginx.conf` :

```nginx
server {
    listen 80;
    root /usr/share/nginx/html;

    # Les routes Angular n'existent pas sur le disque : on renvoie index.html
    location / {
        try_files $uri $uri/ /index.html;
    }

    # "back" est le nom du service dans compose.yaml
    location /api/ {
        proxy_pass http://back:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

L'interface appelle l'API avec une adresse relative, comme `/api/hello`. Tout passe par la même adresse, donc il n'y a pas de CORS à configurer.

## 3. Tout lancer ensemble

Fichier `compose.yaml` :

```yaml
services:
  back:
    build: ./back
    restart: unless-stopped

  front:
    build: ./front
    ports:
      - "8080:80"
    depends_on:
      - back
    restart: unless-stopped
```

Seule l'interface est exposée. L'API reste joignable uniquement à travers Nginx.

```bash
docker compose up -d --build
```

Les deux conteneurs doivent être démarrés, et l'API doit répondre à travers Nginx :

![Les conteneurs back et front démarrés, et la réponse de l'API](images/docker-conteneurs.png)

L'application répond sur <http://localhost:8080> :

![La page Angular affiche le message renvoyé par Spring Boot](images/application-docker.png)

## Commandes utiles

| Besoin | Commande |
|---|---|
| Voir l'état des conteneurs | `docker compose ps` |
| Suivre les logs de l'API | `docker compose logs -f back` |
| Reconstruire après une modification | `docker compose up -d --build` |
| Tout arrêter | `docker compose down` |

## En cas de problème

- **Erreur 502 sur `/api/`** : l'API n'a pas fini de démarrer ou s'est arrêtée. Regarder ses logs.
- **Page d'accueil de Nginx à la place de l'application** : le chemin `dist/...` du Dockerfile ne correspond pas au projet Angular.
- **`port is already allocated`** : le port 8080 est déjà pris. Changer le premier nombre, par exemple `"8085:80"`.

---

Ibrahim SAVADOGO
