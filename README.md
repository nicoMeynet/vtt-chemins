# VTT Chemins

Carte web qui colore tous les chemins praticables à VTT autour d'une localité suisse, selon le
**type de chemin** que tu acceptes et la **pente** (en montée et en descente).

**➡️ App : https://nicomeynet.github.io/vtt-chemins/**

## Ce que fait l'app

- **Zone** : tape une ville ou un lieu (recherche swisstopo) et choisis la largeur du carré (4 à 30 km), indépendamment.
  La zone hors du carré est grisée.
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
  - Un cul-de-sac coupé au bord de la zone n'est pas masqué, car il continue au-delà. Un chemin isolé qui touche le bord
    est gardé seulement si son réseau fait au moins 3 km.
- **Masquer les chemins trop raides** : retire les tronçons rouges (pente au-dessus de la limite en descente du type).
  Avec « chemins isolés », les morceaux coupés du réseau par un tronçon trop raide sont masqués aussi. Si un parcours n'a
  aucun passage dans les limites, le tracé de secours peut encore emprunter ces tronçons, signalés en rouge.
- **Descentes sympas** (onglet du tracé) : cherche dans toute la zone les descentes agréables, avec peu de goudron et une
  pente adaptée au niveau (cool, moyen, sportif). Au moins 1,5 km et 200 m de dénivelé, 60 % dans la plage de pente, presque
  pas de remontée, et au moins la moitié du tracé différente des autres. La difficulté technique n'est pas dans les données.
- **Dessin** (onglet du tracé) : écrit un texte (« 2027 », « Nicolas », ♥) avec un parcours sur les vrais chemins, avec une
  longueur maximale. Les textes courts sont les plus lisibles ; les liaisons entre les lettres font partie du parcours.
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

## Données par dalles et zones non calculées

Les données sont précalculées en **dalles de 5 × 5 km** (`web/data/dalles/`, index `web/data/dalles.json`).
L'app charge seulement les dalles qui couvrent la zone choisie. Si une partie de la zone n'est pas encore calculée,
un bandeau l'indique, avec le lieu et le rayon à donner au workflow :

Sur GitHub : **Actions → « Ajouter une région » → Run workflow**, avec un lieu (`Champéry`) ou des coordonnées
`lon,lat` (`7.01020,46.25050`) et un rayon en km (avec des coordonnées, remplir aussi le **nom**, pour que la région apparaisse dans la liste). Seules les dalles manquantes sont calculées (10 à 20 minutes),
puis le site se met à jour tout seul.

En local :

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python pipeline/build_region.py "Vionnaz" --rayon 10
python3 -m http.server -d web 8000   # puis http://localhost:8000
```

La liste **Régions** de l'app vient de `web/data/regions.json`, complétée automatiquement par le pipeline.

Couverture actuelle (±10 km) : Vionnaz, Vouvry, Villeneuve, Aigle, Leysin, Ollon VD, Bex, Monthey, Morgins, Champéry, Martigny, Verbier et Sion.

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

Tests des calculs : `node --test tests/*.test.js`

---

© Nicolas Meynet
