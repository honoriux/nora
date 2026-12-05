// Aviso diario de Nora como notificación de la app (scripts/push.mjs, a los dispositivos de notificaciones.json) y,
// si están sus Secrets, también por WhatsApp con CallMeBot. Lo lanza .github/workflows/avisos.yml cada hora.
// Cualquiera de los dos es opcional: sin Secrets de CallMeBot solo va la notificación (y no cuenta como error).
// Lee datos.json de este repositorio y, a partir de la hora elegida en la app (avisos.hora, hora de España),
// manda un único mensaje al día si hay algo que avisar. Si falla, lo vuelve a intentar en la siguiente hora.
// Cada intento que toca se apunta en avisos-estado.json, que la app lee para avisar si algo ha ido mal.
// Variables: CALLMEBOT_PHONE y CALLMEBOT_APIKEY (Secrets, opcionales), GITHUB_TOKEN y GITHUB_REPOSITORY (para guardar el estado),
// PRUEBA=1 (lanzado a mano: envía ya, aunque no haya nada) y SIN_ENVIAR=1 (solo muestra el mensaje en el registro).
import { readFileSync } from 'node:fs';
import { mensaje, notificacion } from './avisos-logica.mjs';
import { enviarPush } from './push.mjs';

const ZONA = 'Europe/Madrid', ESTADO = 'avisos-estado.json', NOTIF = 'notificaciones.json';
const ahora = new Date();
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
const horaEspaña = +new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', hourCycle: 'h23' }).format(ahora);
const prueba = process.env.PRUEBA === '1', sinEnviar = process.env.SIN_ENVIAR === '1';
const leer = f => { try { return JSON.parse(readFileSync(new URL('../' + f, import.meta.url), 'utf8')); } catch (e) { return null; } };

const datos = leer('datos.json');
const estado = leer(ESTADO) || {};
const hora = Number.isInteger(datos?.avisos?.hora) ? datos.avisos.hora : 7;
let pushHecho = null; // resultado de la notificación de hoy (se guarda con el estado)

if (!prueba) {
  // Se lanza cada hora: solo sigue desde la hora elegida y si hoy aún no se ha avisado bien.
  // Así, si GitHub se salta o retrasa una ejecución, o falla el envío, lo hace la siguiente.
  if (horaEspaña < hora) { console.log(`No toca: son las ${horaEspaña}:00 en España y el aviso es a las ${hora}:00.`); process.exit(0); }
  if (estado.programado?.fecha === hoy && estado.programado.ok) { console.log(`${hoy}: ya se avisó hoy.`); process.exit(0); }
}

// Guarda el resultado en avisos-estado.json con la API de GitHub (sin tocar datos.json)
async function guardarEstado(ok, detalle) {
  const clave = prueba ? 'prueba' : 'programado', previo = estado[clave];
  const intentos = !prueba && previo?.fecha === hoy && !previo.ok ? (previo.intentos || 1) + 1 : 1;
  const nuevo = { ...estado, [clave]: { fecha: hoy, hora: ahora.toISOString(), ok, detalle, intentos, ...(pushHecho ? { push: pushHecho } : previo?.fecha === hoy && previo.push ? { push: previo.push } : {}) } };
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  if (!token || !repo) return console.log('Sin GITHUB_TOKEN: el estado no se guarda.', nuevo[clave]);
  const api = `https://api.github.com/repos/${repo}/contents/${ESTADO}`;
  const cab = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  for (let i = 0; i < 4; i++) {
    const g = await fetch(api, { headers: cab });
    const sha = g.ok ? (await g.json()).sha : undefined;
    const r = await fetch(api, {
      method: 'PUT', headers: { ...cab, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Estado de los avisos: ${ok ? 'bien' : 'error'} (${hoy})`, content: Buffer.from(JSON.stringify(nuevo, null, 1) + '\n').toString('base64'), ...(sha ? { sha } : {}) }),
    });
    if (r.ok) return;
    if (r.status !== 409 && r.status !== 422) return console.error(`No se pudo guardar el estado (HTTP ${r.status}).`);
  }
}
// Quita de notificaciones.json las suscripciones que el servicio de push da por caducadas
async function quitarSuscripciones(ids) {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo } = process.env;
  if (!token || !repo) return;
  const api = `https://api.github.com/repos/${repo}/contents/${NOTIF}`;
  const cab = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  for (let i = 0; i < 4; i++) {
    const g = await fetch(api, { headers: cab });
    if (!g.ok) return;
    const j = await g.json(), d = JSON.parse(Buffer.from(j.content, 'base64').toString('utf8'));
    for (const id of ids) delete d.suscripciones?.[id];
    const r = await fetch(api, { method: 'PUT', headers: { ...cab, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Notificaciones: quitar dispositivos caducados', content: Buffer.from(JSON.stringify(d, null, 1) + '\n').toString('base64'), sha: j.sha }) });
    if (r.ok || (r.status !== 409 && r.status !== 422)) return;
  }
}
async function fallo(detalle) { console.error(detalle); await guardarEstado(false, detalle); process.exit(1); }

if (!datos) await fallo('No se ha podido leer datos.json.');
const texto = mensaje(datos, hoy, { prueba });
if (!texto) { console.log(`${hoy}: nada que avisar.`); await guardarEstado(true, 'Nada que avisar'); process.exit(0); }
if (sinEnviar) { console.log(texto); console.log(notificacion(datos, hoy, { prueba })); process.exit(0); }

// Notificación de la app, antes del WhatsApp y una sola vez al día (si el WhatsApp falla y se reintenta, no se repite).
// Si falla, no impide el WhatsApp: solo se apunta en el registro.
const notifs = leer(NOTIF);
if (!prueba && estado.programado?.fecha === hoy && estado.programado.push) console.log('La notificación de hoy ya se envió.');
else if (notifs?.vapid && Object.keys(notifs.suscripciones || {}).length) {
  const r = await enviarPush(notificacion(datos, hoy, { prueba }), notifs);
  console.log(`Notificaciones: ${r.enviados} enviadas${r.fallidos.length ? ', fallos: ' + r.fallidos.join(' | ') : ''}${r.caducadas.length ? `, ${r.caducadas.length} caducadas (se quitan)` : ''}.`);
  // Solo cuenta como hecha si ha llegado a algún dispositivo: si no, se reintenta con el resto del aviso
  if (r.enviados) pushHecho = { fecha: hoy, enviados: r.enviados, fallidos: r.fallidos.length };
  if (r.caducadas.length) await quitarSuscripciones(r.caducadas);
} else console.log('Notificaciones: ningún dispositivo las ha activado.');

const phone = process.env.CALLMEBOT_PHONE, apikey = process.env.CALLMEBOT_APIKEY;
if (!phone || !apikey) { // sin WhatsApp: el aviso es solo la notificación
  const yaHoy = !prueba && estado.programado?.fecha === hoy && estado.programado.push;
  if (pushHecho || yaHoy) { await guardarEstado(true, 'Notificación enviada'); process.exit(0); }
  if (notifs?.vapid && Object.keys(notifs.suscripciones || {}).length) await fallo('No se ha podido enviar la notificación a ningún dispositivo.');
  console.log('Sin WhatsApp (faltan los Secrets de CallMeBot) ni notificaciones activadas: no se envía nada.');
  await guardarEstado(true, 'Sin WhatsApp ni notificaciones activadas'); process.exit(0);
}
const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(texto)}&apikey=${encodeURIComponent(apikey)}`;
let res, plano;
try {
  res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  // CallMeBot responde con una página HTML y a veces da 200 aunque haya un error: se revisa el texto, sin etiquetas ni scripts
  plano = (await res.text()).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
} catch (e) { await fallo(`No se ha podido conectar con CallMeBot (${e.name === 'TimeoutError' ? 'no responde' : e.message}).`); }
if (!res.ok || /\berror\b|invalid|not valid/i.test(plano)) {
  await fallo(`CallMeBot no ha aceptado el mensaje (HTTP ${res.status}): ${plano.split(apikey).join('***').split(phone).join('***').slice(0, 200)}`);
}
console.log(`${hoy}: aviso enviado (${texto.split('\n').length} líneas).`);
await guardarEstado(true, 'Enviado');
