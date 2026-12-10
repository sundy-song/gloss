[English](README.md) · [中文](README.zh.md) · [Français](README.fr.md) · **Español** · [Русский](README.ru.md) · [العربية](README.ar.md)

# Gloss

Una traducción breve bajo cada bloque en inglés. El original se queda donde está.

Chrome o Edge. Apagado hasta que enciendes un sitio. Las notas se quedan en este equipo.

![Lectura bilingüe](docs/img/01-bilingual.png)

## Instalar

```bash
git clone https://github.com/sundy-song/gloss.git
```

Abre `chrome://extensions`, activa el modo de desarrollador y elige **Cargar descomprimida** con esta carpeta. Edge: `edge://extensions`.

## Usar

- Icono de la barra, o <kbd>Alt</kbd>+<kbd>T</kbd>. Cada sitio se recuerda por separado.
- Se traducen el texto, las listas y las tablas, **dentro** del bloque. La página no se ensancha.
- La navegación, los botones, las etiquetas cortas, las filas de enlaces y el código siguen en inglés. Una palabra en `<code>` se queda en la frase.
- OpenAI, Claude y los nombres de personas se dejan como están.
- La ficha aparece solo cuando la expresión merece una pausa. Dos como mucho por párrafo, una vez en la página. Pulsa para guardar. Bórrala en la ventana.
- <kbd>Alt</kbd>+<kbd>E</kbd> exporta HTML, PDF o Markdown.

Un componente abierto con un párrafo de verdad se traduce, con estilos. Un shadow root cerrado no se puede leer. La guía larga está en [USAGE.md](USAGE.md) (en chino).

## Voz

Solo la **API personalizada** cambia el tono: una nota corta, con los términos en inglés. La ficha es un equivalente, no una oración.

El **modelo integrado de Chrome** y **Google** no tienen ajuste de tono. El modo automático usa uno de los dos y no llama a tu clave.
