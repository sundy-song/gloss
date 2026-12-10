[English](README.md) · [中文](README.zh.md) · **Français** · [Español](README.es.md) · [Русский](README.ru.md) · [العربية](README.ar.md)

# Gloss

Une courte traduction sous chaque bloc anglais. L’original ne bouge pas.

Chrome ou Edge. Éteint tant que vous n’activez pas un site. Les notes restent sur cet ordinateur.

![Lecture bilingue](docs/img/01-bilingual.png)

## Installer

```bash
git clone https://github.com/sundy-song/gloss.git
```

Ouvrez `chrome://extensions`, activez le mode développeur, puis **Charger l’extension non empaquetée** et choisissez ce dossier. Edge : `edge://extensions`.

## Utiliser

- Icône de la barre, ou <kbd>Alt</kbd>+<kbd>T</kbd>. Chaque site est mémorisé à part.
- Le texte, les listes et les tableaux sont traduits **dans** le bloc. La page ne s’élargit pas.
- Navigation, boutons, étiquettes courtes, rangées de liens et blocs de code restent en anglais. Un mot dans `<code>` reste dans la phrase.
- OpenAI, Claude et les noms de personnes restent tels quels.
- Une pastille n’apparaît que pour une expression où l’on s’arrête. Deux au plus par paragraphe, une fois par page. Cliquez pour enregistrer. Supprimez-la dans la fenêtre.
- <kbd>Alt</kbd>+<kbd>E</kbd> exporte en HTML, PDF ou Markdown.

Un composant ouvert qui contient un paragraphe est traduit, avec les styles. Un shadow root fermé ne se lit pas. Le détail est dans [USAGE.md](USAGE.md) (en chinois).

## Ton

Seule **l’API personnalisée** change le ton : une note courte, les termes anglais gardés. Une pastille, c’est un équivalent, pas une phrase.

Le **modèle intégré de Chrome** et **Google** n’ont pas de réglage de ton. Le mode automatique prend l’un des deux et n’appelle pas votre clé.
