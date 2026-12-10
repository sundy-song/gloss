[English](README.md) · [中文](README.zh.md) · Français · [Español](README.es.md) · [Русский](README.ru.md) · [العربية](README.ar.md)

# Gloss

Lire une page en anglais avec une courte traduction sous chaque bloc. Le texte d’origine ne bouge pas.

Chrome / Edge, Manifest V3. Éteint tant que vous n’activez pas un site. Les notes restent sur cette machine.

![Lecture bilingue](docs/img/01-bilingual.png)

## Installer

```bash
git clone https://github.com/sundy-song/gloss.git
```

Ouvrez `chrome://extensions`, activez le mode développeur, choisissez **Charger l’extension non empaquetée**, puis ce dossier. Edge : `edge://extensions`.

## Utiliser

- Cliquez l’icône ou appuyez sur <kbd>Alt</kbd>+<kbd>T</kbd>. L’interrupteur est mémorisé **par site**. Les autres sites restent éteints.
- Le corps du texte, les listes et les tableaux sont traduits, en-têtes compris. La traduction est insérée **dans** le bloc : cartes, barres d’outils et tableaux ne s’élargissent pas.
- Navigation, en-têtes, pieds de page, colonnes latérales, boutons, liens courts et étiquettes courtes restent tels quels. Idem pour une rangée de liens courts et pour les blocs de code. Un mot dans `<code>` reste dans la phrase.
- Les noms comme OpenAI, Claude et les noms de personnes ne sont pas traduits de force.
- Les pastilles marquent un tour que l’on s’arrêterait vraiment à lire. Pas les sigles. Deux au plus par paragraphe, une fois par page. Cliquez pour enregistrer, supprimez depuis la fenêtre.
- <kbd>Alt</kbd>+<kbd>E</kbd> exporte en HTML, PDF ou Markdown.

Les composants ouverts qui contiennent un vrai paragraphe sont traduits, avec les styles. Un shadow root fermé ne se lit pas. Le guide détaillé est [USAGE.md](USAGE.md) (en chinois).

## Ton

Seul **l’API personnalisée** change le ton : phrases courtes, termes et noms propres laissés en anglais, comme une note à côté du paragraphe. Une pastille ne reçoit qu’un équivalent, pas une phrase.

Le **modèle intégré de Chrome** et **Google** n’ont pas de réglage de style. Le mode automatique emprunte l’un des deux et n’appelle jamais votre clé. Leurs phrases gardent la voix de chaque moteur.
