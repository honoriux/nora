# Nora en Google Play: ficha y formularios

Todo lo que pide Play Console, listo para copiar. Paquete: `com.honoriux.nora`.

## Ficha de la tienda (Presencia en Google Play → Ficha principal)

**Nombre de la aplicación** (máx. 30):

> Nora: tareas, notas y gastos

**Descripción breve** (máx. 80):

> Tus tareas, notas, calendario y gastos en una sola app, con avisos y widgets.

**Descripción completa** (máx. 4000):

> Nora te ayuda a tener todo en un solo sitio y te avisa cuando algo se acerca. No hace falta mirarla a diario: ábrela cuando la necesites y ella te recuerda lo que toca.
>
> ✅ TAREAS
> • Con fecha o sin ella, y las que se repiten: ITV, DNI, seguros, recibos, suscripciones…
> • Elige con cuánta antelación quieres verlas.
> • Cumpleaños, que te avisan unos días antes.
>
> 📝 NOTAS Y LISTAS
> • Notas libres con título, como en un bloc.
> • Listas para la compra, regalos o lo que quieras, con lo tachado aparte.
>
> 📅 CALENDARIO
> • Festivos nacionales y de tu comunidad.
> • Tus días libres: cuántos tienes, cuántos has pedido y cuántos te quedan.
> • Turnos de trabajo, para quien trabaja por turnos.
>
> 💶 GASTOS
> • Apunta un gasto en segundos, también desde el widget o los ajustes rápidos.
> • Cuentas, categorías, gastos que se repiten y un gráfico de en qué se te va el dinero.
>
> 🔔 TE AVISO YO
> • Un aviso cada día, a la hora que elijas, con lo que toca. Si no hay nada, no te molesto.
>
> 📱 WIDGETS
> • Tus tareas, el calendario del mes y un botón para apuntar gastos, en la pantalla de inicio.
>
> 🔒 TUS DATOS SON TUYOS
> • Sin cuentas, sin anuncios y sin seguimiento.
> • Todo se guarda en tu móvil y, si quieres, en tu propio Google Drive, en una carpeta que solo ve Nora. Nadie más lo ve.

**Icono** (512 × 512): `app/icons/icon-512.png`.

**Gráfico de funciones** (1024 × 500): `android/play/grafico.png`.

**Capturas del teléfono** (entre 2 y 8; proporción de 2:1 como mucho): `android/play/captura-*.png`, en este orden: Inicio, Tareas, Calendario, Gastos, Gráfico y una lista (1080 × 1920, 9:16, el formato que pide Play para poder destacar la app; del Galaxy A25 sin barra de estado ni de navegación, con datos de ejemplo de «Lucía» que luego se quitaron). Para rehacerlas: cargar datos de ejemplo con ids `demo…` (y gastos `atdemo…`), capturar con `adb exec-out screencap -p`, recortar de y = 90 a 2200 (1080 × 2110), reducir a 983 × 1920 y centrarla en 1080 × 1920 con el fondo de la app, y borrar los datos (marcados en `deleted`, para que no vuelvan desde Drive). El gráfico es un HTML (icono, «Nora», la frase y dos capturas inclinadas) renderizado con Chrome sin ventana a 1024 × 500.

**Categoría:** Productividad. **Etiquetas:** Tareas, Calendario, Finanzas personales (si deja).

**Datos de contacto:** el correo de Álvaro (el mismo de «Escríbeme»). **Política de privacidad:** https://honoriux.github.io/nora/privacidad.html

## Contenido de la aplicación (Política → Contenido de la aplicación)

- **Política de privacidad:** https://honoriux.github.io/nora/privacidad.html
- **Anuncios:** No contiene anuncios.
- **Acceso a la aplicación:** Todas las funciones están disponibles sin restricciones (no hay inicio de sesión).
- **Clasificación de contenido:** cuestionario de IARC, categoría «Utilidad, productividad, comunicación u otro»; todo «No» (sin violencia, sexo, lenguaje, drogas, apuestas, compras ni interacción entre usuarios). Saldrá PEGI 3.
- **Público objetivo:** 18 años o más (no está pensada para niños; así no hacen falta las reglas de familias).
- **Aplicación de noticias:** No. **Aplicación de salud:** No. **Préstamos / financiera:** No (solo apunta gastos, no mueve dinero).
- **Seguridad de los datos:**
  - ¿Recoge o comparte datos? Los datos se quedan en el móvil y, si el usuario lo activa, van a su propio Google Drive con su cuenta; el desarrollador nunca los recibe. Lo más probable es que se pueda responder **No**. Si al rellenarlo Play lo pide de otra forma, la versión prudente es: **recoge** (no comparte) «Información financiera → Otra información financiera» (gastos) y «Otro contenido generado por el usuario» (tareas y notas), **opcional**, con la finalidad **Funcionalidad de la app**.
  - ¿Los datos se cifran en tránsito? **Sí** (HTTPS con Google Drive).
  - ¿El usuario puede pedir que se borren? **Sí**: Configuración → Tus datos → Borrar todos los datos, y la carpeta de Drive desde «Administrar aplicaciones» de Google Drive.
- **Permisos:** sin permisos especiales (no pide alarmas exactas ni ubicación).

## Firma

Play App Signing (lo que propone Play): Google guarda la clave con la que se firma la app y tú subes cada versión con tu **clave de subida**. Si la pierdes, Google te deja cambiarla.

Crear la clave de subida (una vez; elige tú las contraseñas y guárdalas en tu gestor de contraseñas):

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v -keystore D:\Documentos\Claves\nora-subida.jks -alias nora -keyalg RSA -keysize 2048 -validity 10000
```

Luego, `android/keystore.properties` (no se sube a git):

```properties
storeFile=D:/Documentos/Claves/nora-subida.jks
storePassword=…
keyAlias=nora
keyPassword=…
```

Haz una copia del `.jks` fuera del PC (por ejemplo, en tu Drive).

## Compilar una versión para Play

1. En `android/app/build.gradle`, sube `versionCode` en 1 (cada subida necesita uno nuevo). El nombre de la versión, lo que ve la gente, sale solo de `CACHE` en `app/sw.js`.
2. `npx cap sync android` y, en `android/`, `gradlew.bat bundleRelease` (con `JAVA_HOME` en el Java de Android Studio).
3. Sube `android/app/build/outputs/bundle/release/app-release.aab`.

## Después de la primera subida

- **Google Drive:** en Play Console → Prueba y lanzamiento → Configuración → Integridad de la aplicación → Firma de apps, copia la huella **SHA-1 de la clave de firma de la aplicación** y añádela como cliente Android (mismo paquete) en el proyecto de Google Cloud **Nora Android**. Sin eso, «Conectar Google Drive» falla en la versión de Play. Haz lo mismo con la SHA-1 de la clave de subida, para las pruebas internas.
- **Pantalla de permiso de Google:** en Google Cloud, pásala de «En pruebas» a «En producción» (con `drive.appdata`, que no es sensible, no hace falta la verificación larga). Mientras esté en pruebas, solo pueden conectar Drive los usuarios de prueba.
- **Prueba cerrada:** cuenta personal nueva = al menos 12 probadores con la prueba instalada durante 14 días seguidos antes de pedir el acceso a producción.
- **Cuando sea pública:** en `app/app.js`, `EN_PLAY = true`, para que el enlace de Nora abierto en el navegador de un Android lleve a Google Play.
