# Déployer Spring Boot et Angular sur un serveur Linux

Objectif : installer une API Spring Boot et une interface Angular sur un serveur **Oracle Linux 8 ou 9**, avec un redémarrage automatique en cas de panne.

## Le principe

```text
Navigateur ──> Nginx (port 81) ──┬── /       ──> fichiers Angular
                                 └── /api/   ──> Spring Boot (127.0.0.1:8080)
```

Nginx est la seule porte d'entrée. Une fois construite, une application Angular n'est qu'un ensemble de fichiers HTML, CSS et JavaScript : le serveur n'a donc pas besoin de Node.js.

Les captures viennent d'une petite application de démonstration, installée en suivant ce guide sur Oracle Linux 8.10.

Valeurs utilisées dans ce guide, à adapter :

| Élément | Valeur |
|---|---|
| Adresse du serveur | `192.168.1.50` |
| Compte SSH, avec les droits `sudo` | `admin` |
| Nom de l'application | `mon-app` |
| Dossier de l'API | `/opt/mon-app` |
| Dossier de l'interface | `/var/www/mon-app` |

## Étape 1 : construire l'application (sur le PC)

Dans le projet Spring Boot :

```bash
mvn clean package
```

Le `.jar` se trouve dans `target/`. Son nom contient la version, par exemple `mon-app-0.0.1-SNAPSHOT.jar`.

Dans le projet Angular :

```bash
npm ci
npm run build
```

Le résultat est dans `dist/<projet>/browser/` pour les projets créés depuis Angular 17, et dans `dist/<projet>/` pour les plus anciens. Le bon dossier est celui qui contient `index.html`.

## Étape 2 : préparer le serveur

Se connecter :

```bash
ssh admin@192.168.1.50
```

Mettre à jour le système, puis installer Java et Nginx :

```bash
sudo dnf upgrade -y
sudo dnf install -y java-21-openjdk-headless nginx
java -version
```

![Résultat de java -version : OpenJDK 21](images/serveur-java.png)

La version de Java du serveur doit être au moins égale à celle utilisée pour compiler.

Créer un compte sans droit de connexion pour l'API, et les deux dossiers :

```bash
sudo useradd --system --shell /sbin/nologin mon-app
sudo mkdir -p /opt/mon-app /var/www/mon-app
```

Faire tourner l'API sous ce compte plutôt qu'en `root` limite les dégâts si elle est piratée.

## Étape 3 : envoyer les fichiers (depuis le PC)

Le `.jar` est renommé `mon-app.jar` au passage, pour garder le même nom d'une version à l'autre. Lancer chaque commande `scp` depuis le dossier du projet concerné.

```bash
ssh admin@192.168.1.50 "mkdir -p ~/livraison"
scp target/mon-app-0.0.1-SNAPSHOT.jar admin@192.168.1.50:livraison/mon-app.jar
scp -r dist/front/browser admin@192.168.1.50:livraison/
```

`scp` est fourni avec Windows 10 et 11, macOS et Linux. Un outil graphique comme WinSCP ou FileZilla convient aussi.

Sur le serveur, mettre les fichiers en place :

```bash
sudo cp ~/livraison/mon-app.jar /opt/mon-app/mon-app.jar
sudo cp -r ~/livraison/browser/. /var/www/mon-app/
```

## Étape 4 : faire de l'API un service

Lancée avec un simple `java -jar`, l'API s'arrête quand on ferme le terminal. Avec systemd, elle démarre avec le serveur et se relance toute seule après une erreur.

Créer `/etc/systemd/system/mon-app.service` :

```ini
[Unit]
Description=API Spring Boot mon-app
After=network.target

[Service]
User=mon-app
WorkingDirectory=/opt/mon-app
ExecStart=/usr/bin/java -jar /opt/mon-app/mon-app.jar --server.address=127.0.0.1 --server.port=8080
SuccessExitStatus=143
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`--server.address=127.0.0.1` rend l'API inaccessible de l'extérieur sans passer par Nginx. Le code 143 est celui que Java renvoie lors d'un arrêt normal.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now mon-app
sudo systemctl status mon-app
```

Le statut doit indiquer `active (running)` :

![Le service mon-app est actif et Spring Boot a démarré sur le port 8080](images/serveur-service-api.png)

Sinon, la cause est dans les logs :

```bash
sudo journalctl -u mon-app -n 50
```

## Étape 5 : configurer Nginx

Créer `/etc/nginx/conf.d/mon-app.conf` :

```nginx
server {
    listen 81;
    root /var/www/mon-app;

    # Les routes Angular n'existent pas sur le disque : on renvoie index.html
    location / {
        try_files $uri $uri/ /index.html;
    }

    # L'API doit répondre sous /api/...
    location /api/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Le port 80 est déjà occupé par la page d'accueil de Nginx, d'où le port 81. Avec un nom de domaine, utiliser plutôt `listen 80;` et `server_name mon-domaine.com;`.

Oracle Linux active SELinux par défaut. Il faut l'autoriser à laisser Nginx lire les fichiers et contacter l'API :

```bash
sudo restorecon -R /var/www/mon-app
sudo setsebool -P httpd_can_network_connect 1
```

Vérifier la configuration, puis démarrer :

```bash
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
```

![La configuration Nginx est valide et le service est actif](images/serveur-nginx.png)

Tester l'API à travers Nginx, depuis le serveur, avec une adresse de votre API :

![L'API répond à travers Nginx sur le port 81](images/serveur-test-api.png)

## Étape 6 : ouvrir le pare-feu

```bash
sudo firewall-cmd --permanent --add-port=81/tcp
sudo firewall-cmd --reload
```

![Le port 81 est ouvert dans le pare-feu](images/serveur-pare-feu.png)

Le message `FirewallD is not running` signifie que le pare-feu du serveur est arrêté : il n'y a rien à ouvrir à ce niveau. Chez un hébergeur cloud, il faut aussi autoriser le port dans la console.

L'application répond sur `http://192.168.1.50:81` :

![La page Angular servie par Nginx affiche le message renvoyé par Spring Boot](images/application-serveur.png)

## Livrer une nouvelle version

Refaire les étapes 1 et 3, puis relancer l'API :

```bash
sudo systemctl restart mon-app
```

Garder une copie de l'ancien `.jar` avant de le remplacer permet de revenir en arrière rapidement. Nginx n'a pas besoin d'être relancé.

## Dépannage

| Symptôme | Cause probable | Que faire |
|---|---|---|
| La page ne charge pas du tout | Port fermé | Revoir l'étape 6 |
| Erreur 403 | Droits ou SELinux | Relancer `restorecon` et vérifier que `index.html` est dans `/var/www/mon-app` |
| Erreur 502 sur `/api/` | API arrêtée ou bloquée par SELinux | `sudo systemctl status mon-app`, puis la commande `setsebool` |
| Erreur 404 sur `/api/` | L'API ne répond pas sous `/api/` | Vérifier les `@RequestMapping` du projet Spring |

## Astuce : tester l'interface sans Nginx

Depuis Java 18, le JDK contient un petit serveur de fichiers. Pour contrôler un build Angular sur son PC :

```bash
jwebserver -p 8090 -d /chemin/complet/vers/dist/front/browser
```

L'interface s'affiche sur <http://localhost:8090>. À garder pour les tests : `/api/` ne fonctionne pas, et recharger une page interne donne une erreur 404.

---

Ibrahim SAVADOGO
