[English](README.md) · [中文](README.zh.md) · [Français](README.fr.md) · Español · [Русский](README.ru.md) · [العربية](README.ar.md)

# Gloss

Lee una página en inglés con una traducción breve bajo cada bloque. El original se queda donde está.

Chrome / Edge, Manifest V3. Apagado hasta que enciendes un sitio. Las notas se quedan en este equipo.

![Lectura bilingüe](docs/img/01-bilingual.png)

## Instalar

```bash
git clone https://github.com/sundy-song/gloss.git
```

Abre `chrome://extensions`, activa el modo de desarrollador, elige **Cargar descomprimida** y selecciona esta carpeta. Edge: `edge://extensions`.

## Usar

- Pulsa el icono o <kbd>Alt</kbd>+<kbd>T</kbd>. El interruptor se recuerda **por sitio**. Los demás sitios siguen apagados.
- Se traducen el texto, las listas y las tablas, incluidos encabezados y celdas. La traducción se inserta **dentro** del bloque: las tarjetas, barras y tablas no se ensanchan.
- No se traducen la navegación, cabeceras, pies, barras laterales, botones, enlaces cortos ni etiquetas cortas. Tampoco una fila de enlaces cortos ni los bloques de código. Una palabra dentro de `<code>` sigue en la frase.
- Nombres como OpenAI, Claude y los de personas se dejan como están.
- Las fichas marcan una expresión en la que de verdad te pararías. No las siglas. Como mucho dos por párrafo, una vez en toda la página. Pulsa para guardar; bórrala en la ventana.
- <kbd>Alt</kbd>+<kbd>E</kbd> exporta HTML, PDF o Markdown.

Los componentes abiertos con un párrafo de verdad se traducen, con estilos. Un shadow root cerrado no se puede leer. La guía larga está en [USAGE.md](USAGE.md) (en chino).

## Voz

Solo la **API personalizada** cambia el tono: frases cortas, términos y nombres en inglés, como una nota al lado del párrafo. Cada ficha recibe un equivalente, no una oración.

El **modelo integrado de Chrome** y **Google** no tienen control de estilo. El modo automático usa uno de esos dos y no llama a tu clave. Sus frases siguen la voz de cada motor.
