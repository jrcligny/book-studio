# Chapitre 2 — Le tirage au sort

La stratégie la plus simple consiste à retenir toujours le jeton le plus probable.

Cette préférence locale peut conduire à des textes ternes et répétitifs. Les travaux sur ce phénomène ont motivé des méthodes qui tirent au hasard parmi les jetons les plus plausibles.

## La température

La température est un réglage qui resserre ou étale la distribution. Une valeur basse favorise les jetons les plus probables.

Lorsque le décodage comporte un tirage aléatoire, des appels identiques peuvent donner des textes différents.
