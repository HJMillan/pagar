# DESIGN.md: identidad visual de pag.ar

Este documento define cómo se ve pag.ar y por qué. Las reglas funcionales de interfaz están en `docs/06-ui-flujos.md`; las de código, en `AGENTS.md`.

## La idea: el ticket

pag.ar toma un gasto y muestra la cuenta completa, renglón por renglón. La Home pública lo cuenta con el objeto que todos conocen: un ticket largo que se imprime a medida que se baja por la página. A la izquierda va la explicación y a la derecha, el tramo de ticket que la demuestra.

El ticket es lo único llamativo. Todo lo demás acompaña en silencio.

## Dónde se aplica

| Superficie | Identidad |
|---|---|
| Home pública (`/`) | El ticket, con los tokens de `frontend/src/styles/home.css` |
| Login, registro y app interna | Tokens de `frontend/src/styles/tokens.css`, Inter y JetBrains Mono |

La clase `.home-theme` redefine los tokens semánticos (`--background`, `--card`, `--primary`…) dentro de la Home. Por eso los componentes compartidos toman su paleta sin necesitar variantes.

## Color

La Home abre siempre en oscuro. Solo abre en claro si la persona eligió ese tema, y esa apertura en oscuro no se guarda como preferencia.

| Papel | Token | Oscuro (principal) | Claro |
|---|---|---|---|
| Fondo | `background` | Azul noche | Celeste |
| Papel del ticket | `card` | Azul medio | Blanco |
| Texto | `foreground` | Casi blanco | Azul tinta |
| Acción principal | `primary` | Celeste | Azul tinta |
| Marcador | `mark` | Amarillo | Amarillo |
| Corte punteado | `perforation` | Azul grisáceo | Gris azulado |

* El amarillo marca **lo que está elegido o es de este mes**: la forma de pago, la vista activa, la cuota actual. No se usa para decorar ni para botones de acción.
* Verde y rojo se reservan para estados (conectado, sin conexión).
* `frontend/src/styles/tokens.test.ts` comprueba el contraste de los dos temas.

## Tipografía

| Familia | Clase | Uso |
|---|---|---|
| Bricolage Grotesque | `font-display` | Títulos (800) y texto de la Home |
| Spline Sans Mono | `font-ticket` | Solo lo que está impreso en un ticket |

Los títulos van apretados (`-0.035em` o menos) y sin punto final. No se resalta una palabra suelta dentro de un título.

## El ticket

* **Papel:** esquinas rectas, sin sombra ni borde. El final se corta en zigzag con `.ticket-tear`.
* **Cortes:** línea punteada entre bloques y línea llena solo sobre el total.
* **Renglones:** concepto a la izquierda, valor a la derecha. Lo que no aplica se tacha, no se oculta.
* **Escritorio:** los tramos se tocan y forman un único ticket. **Celular:** cada tramo es un ticket propio debajo de su texto.
* Las piezas están en `frontend/src/features/home/TicketParts.tsx`.

## Movimiento

* Cada tramo se imprime de arriba hacia abajo: el primero al cargar y los demás al entrar en pantalla.
* El total del primer ticket rueda desde cero cuando termina de imprimirse y está a la vista. Los importes ruedan al cambiar la forma de pago.
* El resto no se anima al bajar. Con `prefers-reduced-motion`, todo aparece quieto y completo.

## Voz

* Español rioplatense, de vos, con verbos simples: «Cargás la compra como está hoy».
* Se nombra lo que la persona reconoce, no cómo está hecho el sistema.
* Las cifras de ejemplo se identifican como ejemplo.

## Lo que no hacemos

* Grillas de tarjetas iguales con ícono, título y texto.
* Etiquetas chicas arriba de cada título.
* Brillos, degradados o cuadrículas de fondo.
* Colores literales en componentes: todo sale de tokens.
