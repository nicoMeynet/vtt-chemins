# Descentes sympas – design (approuvé le 23.12.2026)

**Pourquoi** : découvrir où descendre dans une zone, sans trop de goudron et avec une pente agréable, sans devoir connaître un départ.

**Ce que voit l'utilisateur**
- Bouton « Descentes sympas » dans Tracé ; recherche dans toute la zone affichée.
- Chaque descente a sa couleur et des flèches dans le sens de la descente.
- Liste triée, les plus sympas en haut : longueur, dénivelé, pente moyenne, % goudron, part de sentier 1 m.
  Toucher une ligne met la descente en évidence sur la carte, et inversement.
- « Utiliser ce parcours » : la descente devient le tracé (profil, GPX, lien de partage).
- Réglages : goudron maximum (25 % au départ) et niveau (cool, moyen, sportif).

**Règles**
- Au moins 1,5 km et 200 m de dénivelé, 60 % du parcours dans la plage de pente du niveau (cool : 3–15 %), presque pas de remontée.
- Au moins la moitié du tracé différente des descentes mieux classées.
- Types, limites de pente et filtres de l'utilisateur respectés. Calcul dans le navigateur, sans serveur.

**Hors périmètre** : difficulté technique réelle (absente des données), départ choisi à la main.

**Approches** : recherche dans toute la zone (retenue par l'utilisateur, pour découvrir) ; depuis un point de départ
(plus ciblé, mais il faut savoir d'où partir).

## Ajout du même jour : mode dessin

L'utilisateur tape un texte (« 2027 », « Bonne année », « Nicolas ») et l'app propose des parcours qui l'écrivent.
Chaque lettre est tracée d'un seul trait ; l'app choisit l'emplacement, la taille et l'inclinaison, laisse chaque lettre
bouger un peu, puis suit les chemins. Calcul en arrière-plan (`web/calcul.js`). Longueur maximale réglable.
