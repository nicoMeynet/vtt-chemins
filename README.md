# VTT Chemins

Carte web qui colore tous les chemins praticables à VTT autour d'une localité suisse, selon le
**type de chemin** que tu acceptes et la **pente** (en montée et en descente).

**➡️ App : https://nicomeynet.github.io/vtt-chemins/**

## Ce que fait l'app

- Fond de carte national swisstopo (couleur, gris ou photo aérienne).
- Chaque chemin est découpé en segments d'environ 50 m, avec leur pente calculée sur le modèle de terrain swissALTI3D (2 m).
- Pour chaque type de chemin, tu choisis s'il est accepté et la pente max en **montée** et en **descente** :

  | Type dans l'app | Données swissTLM3D | Sur la carte swisstopo |
  |---|---|---|
  | Route | routes de 3 m et plus | route blanche bordée de noir |
  | Chemin 2 m | chemin de 2 m (et fragments) | ligne noire continue |
  | Chemin 1 m | chemin de 1 m (et fragments) | traitillé large |
  | Trace | trace balisée | pointillé |

- Deux options pour alléger la carte (l'itinéraire n'utilise plus ce qui est masqué) :
  - **Masquer les culs-de-sac** : les bouts de chemin qui ne mènent nulle part (accès à une maison, à un alpage, fin de
    piste), calculés sur tout le réseau, quel que soit le type coché. Les boucles sont gardées.
  - **Masquer les chemins isolés** : les morceaux qui ne rejoignent plus le réseau principal avec les types cochés
    (par exemple des chemins de 1 m quand les chemins de 2 m sont décochés).
  - Dans les deux cas, un chemin coupé au bord de la région n'est pas masqué, car il continue au-delà.
- Couleurs : 🟢 praticable dans les deux sens · 🟠 seulement en descente (une flèche › indique le sens) · 🔴 trop raide.
- Mode « Pente » : dégradé de 0 à 55 %.
- Filtres par revêtement (dur / naturel), chemins barrés, interdictions de circulation, et couche des itinéraires VTT officiels SuisseMobile.
- Un clic sur un segment affiche son type, son revêtement, sa pente moyenne et max (sur 20 m) et ses altitudes.
- **Tracer un parcours** (bouton « Parcours ») : touche la carte pour placer le départ, les étapes et l'arrivée.
  L'itinéraire suit uniquement les chemins acceptés, dans un sens où la pente est dans tes limites
  (une montée à 30 % reste possible en descente si tu l'acceptes). Les points se déplacent en les glissant,
  un double-clic les supprime ; boutons Annuler, Inverser, Boucler, Effacer.
  - **Partager** : crée un lien qui contient la région, les points et tes réglages (types de chemin, pentes, filtres) ;
    la personne qui l'ouvre voit exactement le même tracé. Sur téléphone, le menu de partage s'ouvre ; sur ordinateur, le lien est copié.
  - Distance, montée, descente, pente max, et profil altimétrique coloré par pente (le survol montre le point sur la carte).
  - S'il n'existe aucun passage dans tes limites, l'app propose le meilleur tracé possible et marque en rouge les tronçons trop raides.
  - **Export GPX** (avec altitudes) pour SuisseMobile, Garmin, Komoot…
- Les réglages et le parcours sont mémorisés dans le navigateur. L'URL contient la position (`#zoom/lat/lon`) pour partager un endroit.

## Ajouter une région

Sur GitHub : **Actions → « Ajouter une région » → Run workflow**, puis indiquer une localité (ex. `Champéry`)
et le rayon en km. Le calcul prend environ 10 à 20 minutes ; le site se met à jour tout seul.

En local :

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python pipeline/build_region.py "Vionnaz" --rayon 10
python3 -m http.server -d web 8000   # puis http://localhost:8000
```

## Données

- [swissTLM3D](https://www.swisstopo.admin.ch/fr/modele-du-territoire-swisstlm3d) (routes et chemins), via l'API geo.admin.ch.
- [swissALTI3D](https://www.swisstopo.admin.ch/fr/modele-altimetrique-swissalti3d) (modèle de terrain, 2 m).
- Fond de carte : WMTS swisstopo. Itinéraires VTT : SuisseMobile / OFROU.

Toutes ces données sont des géodonnées ouvertes de la Confédération (© swisstopo). Hors de Suisse, il n'y a pas de données.

## Limites

- La pente est celle du terrain sous le chemin (modèle à 2 m) : les ponts, tunnels et murs de soutènement peuvent fausser la valeur sur quelques segments.
- Le type de chemin ne dit rien de l'état du sol (racines, pierres, marches).
- Les règles d'accès au VTT dépendent du canton et de la signalisation locale ; l'app n'affiche que les restrictions présentes dans swissTLM3D.

## Prochaines étapes

- Estimation du temps et de la batterie pour le VTT électrique.
- Tuiles vectorielles (PMTiles) pour charger plus vite les grandes régions sur mobile.
