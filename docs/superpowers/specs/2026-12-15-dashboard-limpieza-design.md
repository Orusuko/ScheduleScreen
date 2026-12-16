# Dashboard de limpieza

Fecha: 15 de diciembre de 2026

## Propósito

Lo que importa es el estado de cada sala, no la hora en que alguien la marcó. El panel es aparte de Inicio y lo usan dos grupos con la misma vista:

- Quien opera se coordina: ve qué salas están libres de ir a limpiar y cómo repartirse el trabajo.
- Quien supervisa mira si el día va bien o si alguna sala pide ayuda.

La marca de limpia se sigue poniendo en Inicio. El Dashboard no la cambia. Ni el panel ni la tarjeta de Inicio muestran la hora de la limpieza. En Inicio, una sala marcada dice «Limpia».

## Ahorro de batería

La sincronización sigue el criterio que ya tienen los avisos. No pide salir del ahorro de batería, no crea alarmas y no mantiene el teléfono despierto.

Con la app abierta, si aparece internet, envía en ese momento las marcas guardadas y baja las de los demás. Mientras sigue abierta y en primer plano, repite el ciclo cada 60 segundos.

Con la app cerrada o en segundo plano, las marcas siguen en el teléfono. Un trabajo diferido de Android, con red y sin alarma exacta, las envía cuando el sistema permite usar la red. Puede esperar a que el teléfono despierte por su cuenta. No apaga el ahorro de batería. La siguiente vez que alguien abre la app, el envío ocurre enseguida si ya hay internet.

## Pantalla

La barra inferior queda: Inicio, Dashboard, Importar, Ajustes.

El Dashboard muestra el día operativo que ya usa Inicio (cambia a las 6:00). Hay una fila por cada sala que tenga funciones ese día, de la sala 1 hacia arriba. El eje horizontal va desde el Comienzo Película más temprano hasta el Finish más tardío. Se desliza de lado. Una raya marca la hora actual cuando cae dentro de ese eje.

Cada función es una barra desde Comienzo Película hasta Finish.

Al tocar una barra se abre el detalle: sala, título, Comienzo Película, Finish y el estado. El detalle no incluye la hora en que se limpió. No hay botón para marcar ni para quitar la marca.

Si el teléfono no tiene importado el PDF de ese día, el panel lo dice y no inventa funciones. Las marcas que existan en el servicio no alcanzan para dibujar el día.

El encabezado muestra la fecha operativa, cuántas salas piden ayuda y el estado de sincronización.

## Colores

El color se calcula al vuelo con el reloj y la marca. No se guarda.

1. Si la función está marcada limpia, la barra es verde y dice «Limpia». El verde gana aunque la película siga en curso o ya haya terminado.
2. Si la película todavía no llega a Comienzo Película, la barra es gris y dice «Por empezar».
3. Si la hora actual está entre Comienzo Película y Finish, y no está marcada, la barra es azul y dice «En curso».
4. Si Finish ya pasó y no está marcada, la barra es roja y dice «Sin limpiar».
5. La barra roja dice «Ayuda» cuando la siguiente función de la misma sala ya llegó a su hora de entrada (Start) y esta sigue sin marcar. El encabezado cuenta salas, no funciones: una sala con dos funciones en ese estado cuenta como una.

La última función de una sala puede quedar roja. No dice «Ayuda», porque no hay una siguiente hora de entrada.

## Qué se guarda en el teléfono

El archivo local sigue siendo la cartelera. Su versión pasa de 1 a 2.

Cada función gana `cleanUpdatedAt`. Sirve solo para decidir qué acción es más nueva cuando dos teléfonos discrepan. No se muestra. Queda vacío si nadie la ha tocado en ningún teléfono. `cleanedAt` se sigue guardando por compatibilidad con los datos ya instalados y tampoco se muestra.

La app guarda un `deviceId` creado una sola vez. Identifica el teléfono que hizo la última acción. No se muestra en el panel.

Al marcar o quitar la marca en Inicio se escriben `clean`, `cleanedAt` y `cleanUpdatedAt`. Si al reimportar un PDF la hora de entrada se mueve y la marca se conserva en la función nueva, `cleanUpdatedAt` viaja con ella. El identificador viejo puede quedar en el servicio; no se usa para dibujar.

Inicio y el Dashboard leen la misma copia local, ya mezclada con lo que haya bajado del servicio.

## Servicio de marcas

Es una API HTTP pequeña en este repositorio, con Postgres. La app no lleva la base de datos adentro.

La dirección y la clave del cine entran al construir el APK (`VITE_SYNC_URL` y `VITE_SYNC_KEY`). Si la dirección está vacía, no hay sincronización y el panel no muestra la pastilla de estado. Así funcionan el desarrollo y las pruebas.

No hay cuentas personales. La clave va en el APK y la envía cada teléfono como `Authorization: Bearer`. Quien tenga el APK puede leerla, así que se trata como pública. El servicio solo acepta `GET /v1/marks` y `PUT /v1/marks`. Rechaza un identificador que no sea `AAAA-MM-DD|sala|inicio`, una fecha que no sea `AAAA-MM-DD`, más de tres fechas en la consulta y más de 100 marcas en una subida. Acepta como máximo 30 peticiones por minuto para el mismo `deviceId`.

Solo viajan marcas. No se suben el PDF, los títulos, el idioma, la clasificación ni los ajustes.

Una marca tiene:

- `id`: el identificador de función, `fecha|sala|inicio`
- `operationalDate`
- `screen`
- `start`
- `clean`
- `cleanedAt`
- `updatedAt`: el `cleanUpdatedAt` del teléfono
- `deviceId`

La tabla usa `id` como clave. El teléfono solo sube funciones cuyo `cleanUpdatedAt` tiene valor.

En cada petición que sí se autentica, el servicio borra las marcas cuya fecha operativa sea anterior en más de siete días al día operativo vigente en América/Ciudad de México. El teléfono solo conserva tres días, así que siete alcanza para sincronizarlos y la tabla no crece sin límite.

Rutas:

- `PUT /v1/marks` recibe `{ deviceId, marks }`. En cada marca manda el `deviceId` de esa acción, y ese es el que se guarda. La respuesta es `{ stored, rejected }`. `stored` son las filas que quedaron en la tabla. `rejected` son las que traían una hora más de cinco minutos en el futuro. El resto del lote sí se guarda. Una subida vacía es válida y cuenta como subida bien hecha.
- `GET /v1/marks?dates=2026-12-07,2026-12-06` devuelve `{ marks }` de esos días. El teléfono pide los días que tiene guardados (hoy conserva hasta tres).

## Fusión

Gana la acción con `updatedAt` más reciente.

Si las dos horas son iguales, se queda la que dice limpia.

El servicio no guarda una marca cuya hora esté más de cinco minutos adelante de su reloj. Esa marca sigue en el teléfono. Si el lote trae alguna así, el intento cuenta como fallido aunque el resto se haya guardado.

Una subida tardía con una hora más vieja no borra una marca más nueva.

Al bajar, el teléfono aplica la marca del servicio cuando su `updatedAt` es más reciente que el `cleanUpdatedAt` local, o cuando la función local todavía no tiene `cleanUpdatedAt`.

## Cuándo se sincroniza

Con dirección configurada:

- Al marcar o quitar la marca, si hay internet, sube en ese momento.
- Al abrir la app y al volver a primer plano, baja los días guardados y sube las marcas locales más nuevas.
- Mientras la app está abierta, en primer plano y con internet, repite ese ciclo cada 60 segundos.
- El teléfono no se queda despierto para sincronizar. Con la app cerrada, el trabajo diferido descrito arriba envía las marcas pendientes cuando Android deja usar la red. La tabla del servicio conserva el día, así que operación y supervisión ven el mismo estado en cuanto esa subida termina.

Si no hay red, o el último intento falla, la marca queda en el teléfono y se reintenta en el siguiente ciclo. El encabezado dice «Sin conexión». Dice «Al día» cuando la última bajada y la última subida salieron bien. Una marca rechazada por ir adelantada también deja «Sin conexión»: no hay un aviso aparte para el reloj.

## Pruebas

- Con un reloj fijo, una función pasa por gris, azul, rojo, «Ayuda» y verde según la marca y la siguiente hora de entrada.
- La fusión: la hora más nueva gana, una hora vieja no pisa, el empate se queda en limpia, y una hora más de cinco minutos en el futuro se rechaza.
- El servicio rechaza un lote de más de 100 marcas, más de tres fechas, un identificador mal formado, y borra las marcas de hace más de siete días operativos.
- El cliente de sincronización, contra un servicio falso: sube solo funciones tocadas, aplica una marca remota más nueva y conserva la local si es más nueva.
- El Dashboard arma una fila por sala del día importado y, sin PDF de ese día, no dibuja funciones. El detalle y la tarjeta de Inicio no muestran la hora de la limpieza.
- Con la app en segundo plano no se programa una alarma de sincronización. Las marcas pendientes se envían con un trabajo diferido que exige red.

## Fuera de alcance

- Marcar o quitar la marca desde el Dashboard.
- Subir el PDF o la cartelera para que un teléfono sin importar vea las salas.
- Cuentas por persona.
- Avisos nuevos.
- Pedir que se desactive el ahorro de batería, o usar una alarma para sincronizar.
