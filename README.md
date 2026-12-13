# Mains poker live

Petite appli web pour noter très vite ses mains de poker jouées en live, puis les revoir.

- **Saisie rapide** : tes cartes, ta position et celles des adversaires dans le coup (les autres sont foldés automatiquement), les actions street par street avec l'ordre de parole, le pot et le montant à payer calculés tout seuls.
- **Pré-remplissage** : tournoi, niveau et tapis repris de la main précédente (le tapis est mis à jour avec le résultat).
- **Liste** : recherche (AK, BTN, un mot de la note…), filtres par tournoi et « à revoir », détail street par street.
- **Sauvegarde** : export / import d'un fichier JSON.
- Les données restent **uniquement sur l'appareil** (IndexedDB). L'appli marche hors ligne et s'installe sur l'écran d'accueil.

Aucune dépendance, aucun build : ce sont des fichiers statiques (HTML, CSS, JS).

## Lancer en local

```sh
npx http-server .
```

## Structure

- `js/engine.js` : moteur de coup (ordre de parole, pot, tailles de mise, résultat)
- `js/app.js` : écrans et interactions
- `js/db.js` : stockage local (IndexedDB)
- `sw.js` : cache hors ligne
