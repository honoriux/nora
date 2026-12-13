# Nora

App para tener a mano las tareas (también lo que caduca o se renueva: ITV, DNI, seguros, garantías…), las notas y listas, el calendario laboral y los gastos. Es una *web app instalable* (PWA), funciona sin conexión y la puede usar cualquiera desde `https://honoriux.github.io/nora/`. Por dentro sigue llamándose `panel` (antes se llamaba así): la dirección y el repositorio de la app no cambian.

**Tus datos son tuyos.** Lo que se publica en internet es solo la app. Tus datos se guardan en tu dispositivo y, si conectas la sincronización, en un repositorio **privado** de tu GitHub. En esta guía lo llamamos *tu repositorio de datos*: la guía de Nora propone el nombre `nora-datos` (el de quien hizo Nora se llama `panel-data`; donde ponga `nora-datos`, usa el tuyo).

Casi todo lo que viene aquí lo explica también Nora, paso a paso y con enlaces: ⚙️ **Configuración → Avanzado → Guía de configuración** (con la sincronización ya conectada, desde **Configuración → Aviso diario y WhatsApp**).

## Carpetas

| Carpeta | Qué es | ¿Se publica? |
|---|---|---|
| `app/` | La app (HTML, CSS, JS, iconos) | **Sí**, solo esta |
| `app/widgets/` | El widget del iPhone (Scriptable) | Sí |
| `app/acciones/` | Las GitHub Actions de los avisos, que Nora copia a tu repositorio de datos | Sí (sin datos ni claves) |
| `android/` | La app de Android (Capacitor), con Nora dentro, para Google Play | No (se publica en Play) |
| `tools/` | Generador de iconos | No |
| `.github/workflows/pages.yml` | Publica `app/` en GitHub Pages en cada cambio | — |

## 1. Instalarla

- **iPhone:** abre la dirección en **Safari** → **Compartir** → **Añadir a pantalla de inicio**. Ábrela siempre desde el icono: el icono y Safari guardan los datos por separado, y Safari borra los datos de una web que no abres en 7 días (la app instalada, no).
- **Android, Windows o Mac:** en Chrome o Edge, el icono de instalar de la barra de direcciones (o menú **⋯ → Instalar**).

Sin hacer nada más, Nora funciona entera en ese dispositivo. Haz de vez en cuando una copia (apartado 8).

## 2. Sincronizar entre dispositivos

Los datos se guardan en un repositorio **privado** de tu GitHub (gratis) y todos los dispositivos conectados ven lo mismo. Cada cambio queda en el historial del repositorio, así que además es una copia de seguridad.

**Una sola vez:**
1. **Cuenta:** si no tienes, [créala en GitHub](https://github.com/signup).
2. **Repositorio privado:** [este enlace](https://github.com/new?name=nora-datos&visibility=private&description=Datos+de+Nora) lo abre con el nombre `nora-datos` y marcado como **Private**: pulsa **Create repository**.
3. **Token** (la llave con la que Nora entra en tu repositorio): [este enlace](https://github.com/settings/personal-access-tokens/new?name=nora&description=Sincronizar+Nora&expires_in=none&contents=write&workflows=write&actions=write) lo abre sin caducidad y con todo lo que hace falta. En **Repository access**, elige **Only select repositories** → `nora-datos`. Pulsa **Generate token** y copia el `github_pat_…`: solo se ve una vez.
   - Si ya tenías un token, edítalo en GitHub (*Settings → Developer settings → Personal access tokens → Fine-grained tokens*) y añade los permisos que le falten; no hace falta cambiarlo en Nora.

**En cada dispositivo** (empieza por el que tenga los datos buenos):
1. ⚙️ **Configuración → Sincronizar entre dispositivos**.
2. Escribe tu usuario de GitHub, `nora-datos` y el token, y pulsa **Conectar**.
3. En el segundo dispositivo te preguntará si quieres usar los datos de GitHub: **Aceptar** para quedarte con los del primero, **Cancelar** para combinar ambos.

A partir de ahí, Nora sube los cambios unos segundos después de cada uno y descarga los de los otros dispositivos cada vez que la abres. Si cambias algo sin conexión, se sincroniza al recuperarla. Si cambias cosas en dos a la vez, se combinan sin perder nada: gana la modificación más reciente de cada registro.

Nora se niega a conectar si el repositorio es público o si su `datos.json` no es de Nora.

**Copias mensuales:** la primera sincronización de cada mes guarda una copia completa en `copias/AAAA-MM.json` de tu repositorio, que nunca se sobrescribe. Para volver a una: ⚙️ **Configuración → Copias mensuales en GitHub**. Reemplaza los datos en todos tus dispositivos.

El token se guarda solo en el dispositivo, nunca en las copias. Si deja de funcionar, verás un aviso en Inicio y en Configuración: crea otro y pégalo en el mismo sitio.

Tus notas también se guardan en el repositorio, sin cifrar: no apuntes contraseñas ni números de tarjeta.

## 3. Gastos

La pestaña **Gastos** abre en **Movimientos**, donde apuntas con el botón **+**. En el menú **☰** de arriba a la izquierda está el resto: Resumen, Gráfico, Recurrentes, Categorías y Cuentas.

Los gastos van con el resto de tus datos de Nora: se guardan en el dispositivo, se sincronizan en tu repositorio de datos (si tienes la sincronización conectada) y entran en la misma copia de seguridad. En **Configuración → Opciones de Gastos**: moneda, saldo, exportar a CSV y borrar todos los gastos.

(Para quien venía de SaveyCustom: desde diciembre de 2026 `savey-data` ya no se usa. La primera vez que se abrió esa versión, Nora hizo una última sincronización con él para no perder nada; queda como archivo.)

## 4. Aviso diario: notificación y WhatsApp

Nora no puede avisarte con la app cerrada, así que el aviso lo envía GitHub desde tu repositorio de datos con unos pequeños programas (GitHub Actions). Cada día a la hora que elijas (por defecto, las 7:00 de España) te llega un aviso con las tareas de hoy, las vencidas y las que se acercan, **solo si hay algo**: como notificación de Nora y, si lo configuras, también por WhatsApp.

**Una sola vez:**
1. ⚙️ **Configuración → Avisos → Avisos en tu repositorio → Instalar.** Nora copia las Actions a tu repositorio (`.github/workflows/` y `scripts/`). Si dice que falta un permiso, crea el token otra vez con el enlace del paso 3 de arriba. A partir de ahí, Nora las mantiene al día sola: si se publica una versión nueva, la instala al sincronizar.
2. Pruébalo con **Enviar un aviso de prueba** en esa misma pantalla: llega en un minuto o dos, marcado como «(prueba)», aunque no haya nada pendiente. En **Ver lo que ha hecho GitHub** tienes el registro de cada ejecución.

**La hora y qué lleva** se eligen en **Configuración → Aviso diario y WhatsApp**: *Todos los días*, *Hitos* (al entrar en su aviso, a 7 días y a 1 día; las vencidas, el día siguiente y cada lunes) o *Personalizado*. Las de hoy salen siempre. Las tareas sin fecha salen al final los lunes, y también se puede elegir cada día o nunca.

GitHub lo lanza cada hora con unos minutos de retraso (y, como a veces se salta alguna, también cada 15 minutos alrededor de las 7 de España); si un envío falla, lo reintenta cada hora ese mismo día. Si al final no se ha podido enviar (o no se ha llegado a ejecutar), Nora lo dice con un aviso ⚠️ en Inicio. Cada aviso guarda su resultado en `avisos-estado.json`, así que tu repositorio tiene un commit automático al día.

GitHub da 2.000 minutos gratis al mes para las Actions de un repositorio privado; los avisos gastan unos 1.100.

### Notificaciones

En cada dispositivo donde las quieras: **Configuración → Notificaciones → Activar en este dispositivo** y acepta el permiso. En el iPhone hace falta iOS 16.4 o posterior y abrir Nora desde su icono de la pantalla de inicio (en Safari no se puede). Al tocarla se abre Nora.

Van cifradas: Apple, Google o Microsoft solo las entregan, no pueden leerlas. No hace falta crear nada: la clave que firma los envíos se crea sola la primera vez y se guarda en `notificaciones.json` de tu repositorio (privado). Para dejar de recibirlas en un dispositivo, «Desactivar» ahí mismo.

### WhatsApp (opcional)

El mismo aviso, también por WhatsApp, con el servicio gratuito [CallMeBot](https://www.callmebot.com/blog/free-api-whatsapp-messages/). Solo lleva títulos y fechas, nunca notas, pero ese texto pasa por los servidores de CallMeBot.

1. Sigue las instrucciones de CallMeBot: guarda su número en tus contactos y mándale por WhatsApp el mensaje de activación que indican. Te contestará con tu `apikey`.
2. En GitHub, en tu repositorio de datos: **Settings → Secrets and variables → Actions → New repository secret**, y crea dos:
   - `CALLMEBOT_PHONE`: tu número con prefijo y sin espacios ni `+`, por ejemplo `34600000000`.
   - `CALLMEBOT_APIKEY`: tu `apikey`.
3. Pruébalo con **Enviar un aviso de prueba**.

Sin esos dos Secrets, el aviso va solo como notificación (no cuenta como error).

## 5. Widgets del iPhone (Scriptable)

Dos widgets para la pantalla de inicio, con los colores de Nora: **Tareas** (vencidas, hoy, esta semana, lo que se acerca y sin fecha) y **Mes** (como la vista Mes del Calendario: festivos en rojo, días libres por estado, hoy rodeado y un punto en los días con tareas). En la pantalla de bloqueo, el de tareas. Se actualizan cada 15 minutos más o menos (lo decide iOS) con lo que haya en tu repositorio de datos, así que necesitan la sincronización.

**Una sola vez:**
1. Instala [Scriptable](https://apps.apple.com/app/scriptable/id1405459188) (gratis) desde la App Store.
2. Crea un token de solo lectura: [este enlace](https://github.com/settings/personal-access-tokens/new?name=nora-widget&description=Widgets+de+Nora&expires_in=none&contents=read) lo abre ya rellenado; en **Repository access**, **Only select repositories** → `nora-datos`, y **Generate token**.
3. En Scriptable, **+** (script nuevo), llámalo **Nora** y pega esto (en la guía de Nora tiene un botón «Copiar»):
   ```js
   // Nora · widgets (cargador): descarga la última versión del widget y la ejecuta.
   // Desde Atajos usa la copia del iPhone (más rápido); los widgets la mantienen al día.
   const fm = FileManager.local(), ruta = fm.joinPath(fm.documentsDirectory(), 'nora-widget.js');
   if (!(args.shortcutParameter && fm.fileExists(ruta))) try {
     const r = new Request('https://honoriux.github.io/nora/widgets/nora-widget.js?v=' + Date.now());
     const code = await r.loadString();
     if (r.response.statusCode === 200 && code.includes('NORA_WIDGET')) fm.writeString(ruta, code);
   } catch (e) {}
   await importModule(ruta).run();
   ```
4. Ejecútalo (botón de reproducir) → **Configurar**: tu usuario de GitHub, `nora-datos` y el token de solo lectura. Se guarda solo en el llavero del iPhone. Desde ahí mismo puedes ver los widgets en cada tamaño.
5. En la pantalla de inicio: mantén pulsado → **+** → Scriptable → elige el tamaño → **Editar widget**: *Script* = **Nora** y *Parámetro* = `tareas` o `mes` (tema oscuro), o `tareas claro` / `mes claro` (tema claro). Añade `google` (por ejemplo `mes google`) para que al tocar el widget se abra la app de Google Calendar. En la pantalla de inicio iOS no le dice al widget si el iPhone está en modo oscuro, por eso el tema se elige aquí.

El cargador descarga siempre la última versión del widget: no hay que volver a pegarlo.

## 6. Atajo para apuntar gastos

Un gasto en dos toques desde la pantalla de bloqueo, el botón de acción o el Centro de control, sin abrir Nora: eliges la categoría, el importe y una nota. Solo necesita la app **Atajos** y la sincronización.

1. [Añade el atajo «Añadir gasto a Nora»](https://www.icloud.com/shortcuts/47e07544ec36477b8c508a74eda20a07).
2. Al añadirlo te pregunta tu token (sirve el mismo de Nora), tu usuario de GitHub y tu repositorio de datos (`nora-datos`).
3. Ponlo donde quieras: pantalla de bloqueo, botón de acción o Centro de control.

Cómo funciona: el atajo lee tus categorías de `categorias.txt` (Nora lo deja en tu repositorio, en el orden de **Gastos → ☰ → Categorías**, cada vez que sincroniza) y deja el gasto en un «buzón» (`entradas/`). Nora lo apunta en cuanto la abres, en la primera de tus cuentas de **Gastos → ☰ → Cuentas** (arrastra arriba la que quieras); si no la abres, una Action lo pasa a tus datos en menos de un minuto. Si un gasto no se entiende (por ejemplo, una categoría que ya no existe), no se pierde: queda en `entradas/errores/`.

El token queda guardado dentro del atajo: si se lo pasas a alguien, que añada el del enlace de arriba (pregunta los datos de cada uno), nunca el tuyo.

## 7. Google Calendar (avanzado)

Cada hora, en la misma ejecución que los avisos, tu repositorio de datos puede sincronizar con tu Google Calendar. Hace falta una cuenta de servicio de Google Cloud, así que es para quien se maneje con eso.
- **Nora → Google:** los días libres (con su estado: «(pedido)», «(planificado)»), los turnos y las tareas pendientes con fecha aparecen en un calendario propio llamado **Nora**. Lo pasado no sale. Solo títulos y fechas, nunca notas. Ese calendario lo lleva Nora: lo que cambies o crees allí a mano se sobrescribe o se borra. También salen las fiestas nacionales, el 24 y 31 de diciembre y los festivos que añadas en el Calendario.
- **Cumpleaños:** los eventos que se repiten **cada año** de un calendario aparte de cumpleaños pasan a Nora como tareas periódicas 🎂; y los que marques en Nora como «🎂 Es un cumpleaños» se crean allí. Si cambias el nombre o el día en Google, se actualiza; si lo quitas de un lado, se quita del otro.
- **Tu calendario principal → Nora** (opcional): los eventos con el **color por defecto** (los que crea Gmail y los que apuntas sin cambiar el color) pasan a Nora como tareas 📅 con su hora y aviso 7 días antes. Si no quieres uno en Nora, **cámbiale el color** en Google y se quita. No entran los que se repiten, los rechazados ni «Fuera de la oficina». Si la borras en Nora, no vuelve.

Los cambios tardan como mucho una hora en llegar. Si tienes prisa: **Configuración → Sincronizar ahora** (con el permiso *Actions* en el token) o, en GitHub, **Actions → Google Calendar → Run workflow**.

**Una sola vez (unos 15 minutos)** (antes, instala los avisos: apartado 4, paso 1):
1. **Proyecto de Google Cloud:** en [console.cloud.google.com](https://console.cloud.google.com) crea un proyecto (por ejemplo, `nora`).
2. **Activa la API:** *APIs y servicios → Biblioteca →* **Google Calendar API** → *Habilitar*.
3. **Cuenta de servicio** (el «usuario robot» de Nora): *IAM y administración → Cuentas de servicio → Crear cuenta de servicio*, nombre `nora`, sin roles → *Listo*. Ábrela → *Claves → Agregar clave → Crear clave nueva → JSON*: se descarga un archivo. Copia también su correo (`nora@….iam.gserviceaccount.com`).
4. **Calendario «Nora»:** en [Google Calendar](https://calendar.google.com) (en el ordenador) → *Otros calendarios → + → Crear calendario* → «Nora». En su *Configuración y uso compartido*: *Compartir con determinadas personas → Añadir* el correo de la cuenta de servicio con permiso **Hacer cambios en eventos**. Más abajo, en *Integrar el calendario*, copia el **ID del calendario**.
5. **Cumpleaños:** el calendario «Cumpleaños» de Google sale de Contactos y la cuenta de servicio no puede verlo. Crea otro calendario, por ejemplo «Cumples», compártelo con la cuenta de servicio con permiso **Hacer cambios y ver todos los detalles de los eventos**, copia su ID y apunta en él cada cumpleaños como evento de día completo que se repite **cada año**.
6. **Secrets** en tu repositorio de datos (*Settings → Secrets and variables → Actions → New repository secret*):
   - `GOOGLE_SA_KEY`: el **contenido entero** del archivo JSON descargado.
   - `GCAL_NORA`: el ID del calendario «Nora».
   - `GCAL_CUMPLES` (opcional): el ID del calendario de cumpleaños (acaba en `@group.calendar.google.com`).
   - `GCAL_PRINCIPAL` (opcional, para tus eventos → tareas): tu Gmail, que es el ID de tu calendario principal. Antes, en la *Configuración y uso compartido* de tu calendario principal, compártelo con el correo de la cuenta de servicio con permiso **Ver todos los detalles de los eventos** (solo ver).
7. Pruébalo: **Actions → Google Calendar → Run workflow**. En el registro verás cuántos eventos ha creado y cuántos cumpleaños ha traído. Después **borra el archivo JSON** de Descargas (la clave ya está en los Secrets).
8. En el iPhone, en el widget o la app de Google Calendar, comprueba que el calendario «Nora» está marcado para que se vea.

Si Google no te deja crear la clave en el paso 3 (aviso de una «política de la organización»), es que tu cuenta es de una empresa o un centro educativo: prueba con una cuenta personal.

## 8. No perder los datos

- Con la sincronización activada, GitHub ya guarda todo y su historial. Inicio solo te avisa si lleva más de una semana sin sincronizar.
- Sin sincronización (o cuando quieras una copia a mano): ⚙️ **Configuración → Hacer una copia de seguridad** genera un `nora-AAAA-MM-DD.json` con todo, también los gastos. Guárdalo en iCloud Drive o donde quieras. Si hace más de un mes de la última, Inicio te lo recuerda. Para pasarla a otro dispositivo: **Restaurar una copia**.
- **No borres la app de la pantalla de inicio** sin tener los datos sincronizados o una copia: al borrarla se borran sus datos.

## Qué hace

Las pestañas, de izquierda a derecha: Tareas, Notas, Inicio, Gastos y Calendario. Al abrir la app, Inicio. La primera vez, una presentación lo enseña todo (se puede volver a ver en **Configuración → Ayuda**, junto con unos cuantos trucos).

- **Inicio**: un saludo con lo más urgente, las tareas vencidas, las de hoy y los próximos 7 días, las que ya han entrado en su aviso y las que no tienen fecha; las listas marcadas para Inicio que tienen algo apuntado, y lo gastado este mes.
- **Tareas**: todas juntas, también las periódicas como renovaciones y caducidades. Cada una puede tener fecha, icono y notas, y si tiene fecha:
  - **Se repite** cada N días, semanas, meses o años: al marcarla como hecha se crea sola la siguiente. En el calendario se ven todas las veces que toca. Con **Pasar sola a la siguiente**, si no la marcas ese día cambia a la próxima fecha en vez de quedarse como vencida.
  - **Avisar** el mismo día o con N días de antelación: desde entonces aparece en Inicio y en el aviso diario. Al ponerle fecha, el aviso se ajusta solo a lo que falta (mañana → 1 día antes; más de una semana → 7).
  - **Es un cumpleaños**: cada año, con su icono, plegado al final de Periódicas hasta que se acerca.
  - Filtros: Todas y Periódicas (también deslizando). Las del mismo día se ordenan arrastrando las tres rayitas (como las notas, las listas, las cuentas y las categorías). Toca el círculo para completarla; las completadas quedan plegadas.
- **Notas**: dos apartados arriba.
  - **Notas**: texto libre, como las del iPhone. La primera línea es el título, en grande; se guardan solas, los enlaces se pueden tocar y cada una puede llevar un icono, fijarse arriba, duplicarse o convertirse en lista. Desde 4 notas, buscador.
  - **Listas**: para lo que no es una tarea (la compra, regalos, la maleta…). Con nombre, icono y **Mostrar en Inicio**. Dentro, escribe arriba y pulsa Intro para ir apuntando seguido; lo que tachas baja plegado y desaparece con **Quitar tachados**.
- **Calendario** (Lista, Mes y Año): el calendario laboral con colores y una sola bolsa de días libres por año (vacaciones, libre disposición, festivos que la empresa da como días y días extra), con lo disfrutado, pedido y restante. Cada petición dice para qué año cuenta y puede ser de medio día. Festivos de Sevilla, Madrid o Badajoz calculados para cualquier año (**Configuración → Calendario → Festivos**) y, para quien trabaja por turnos, áreas y turnos (**Configuración → Calendario → Turnos**). En el Mes, toca un día para ver sus tareas, pedirlo o añadir una tarea.
- **Gastos**: Savey (apartado 3).
- **Botón +**: crea lo que toca en cada pestaña (en el Calendario te pregunta qué).

## Actualizar la app (para quien la desarrolla)

Si cambias algo en `app/`, cambia la versión en `CACHE` de `app/sw.js` y en `APP_VERSION` de `app/app.js` (las dos iguales) al número siguiente (`panel-1.0.3`, `panel-1.0.4`…), y sube los cambios. La app se actualiza sola la siguiente vez que se abre con conexión. Los datos no se tocan.

Las Actions de los avisos se cambian en `app/acciones/` (no en el repositorio de datos): Nora las instala desde ahí y actualiza sola las de cada uno.

Para saber qué versión tienes: ⚙️ **Configuración → Acerca de**. Si ya hay una más nueva publicada, lo dice en rojo; cierra la app del todo y vuelve a abrirla.

Para regenerar los iconos: `python tools/generar_iconos.py`.

Para probarla en el ordenador: `python -m http.server 8766 --directory app` y abre `http://localhost:8766`.

### La app de Android (en preparación para Google Play)

Es la misma Nora de `app/`, metida en una app con [Capacitor](https://capacitorjs.com/) (paquete `com.honoriux.nora`). No necesita GitHub ni nada que configurar:

- **Datos**: en el Google Drive de cada uno, en una carpeta oculta que solo ve Nora (Configuración → Tus datos → Google Drive), con una copia cada mes.
- **Aviso diario**: notificaciones del propio móvil, a la hora que elijas (Configuración → Avisos).
- **Widgets**: Tareas y Calendario (el mes, con flechas para cambiar de mes), en tres tamaños, y «Apuntar gasto».
- **Gasto con el móvil bloqueado**: el botón «Apuntar gasto» de los ajustes rápidos (desliza desde arriba → lápiz → añádelo).
- **Atajos**: mantén pulsado el icono para crear una tarea, apuntar un gasto o ir al calendario.
- Además: el botón «atrás» del sistema, una vibración corta al marcar algo como hecho y las copias, el CSV y «Compartir Nora» con el menú de compartir.

Todo lo de Android en `app.js` va detrás de `NATIVO`, así que la web y el iPhone no cambian. Para compilarla hacen falta Node y Android Studio: `npm install`, `npx cap sync android` y, en `android/`, `gradlew assembleDebug`. Cada versión de Android se publica en Play aparte: los cambios de `app/` no llegan solos a los móviles con Android.
