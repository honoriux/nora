// Sincroniza Nora con Google Calendar. Lo lanza cada hora .github/workflows/avisos.yml y, a mano, calendario.yml.
// 1) Google → Nora: los cumpleaños pasan a tareas periódicas (se guardan en datos.json). Si GCAL_CUMPLES es un calendario
//    creado aparte (…@group.calendar.google.com), todos sus eventos anuales; si es el principal (tu Gmail), solo los de tipo
//    «cumpleaños» (los que Google saca de Contactos), para no traer el resto de tu calendario.
// 2) Nora → Google: días libres y tareas con fecha, en el calendario «Nora» (solo títulos y fechas, nunca notas).
// Variables (Secrets): GOOGLE_SA_KEY (JSON de la cuenta de servicio), GCAL_NORA (id del calendario «Nora»),
// GCAL_CUMPLES (id del calendario con los cumpleaños, o tu Gmail para los de Contactos; opcional), GCAL_PRINCIPAL (tu calendario
// principal, normalmente tu Gmail, compartido con la cuenta de servicio con «Ver todos los detalles»; opcional: sus eventos del
// color por defecto pasan a tareas), y GITHUB_TOKEN / GITHUB_REPOSITORY (para guardar datos.json).
import { createSign, createHash } from 'node:crypto';
import { eventosDeseados, cambiosCalendario, esAnual, cambiosCumples, aplicarCumples, cumplesDeNora, aplicarCumplesDeNora, eventoATarea, cambiosEventos, masDias } from './calendario-logica.mjs';

const { GOOGLE_SA_KEY, GCAL_NORA, GCAL_CUMPLES, GCAL_PRINCIPAL, GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
if (!GOOGLE_SA_KEY || !GCAL_NORA) { console.log('Google Calendar sin configurar (faltan los Secrets GOOGLE_SA_KEY y GCAL_NORA): no se hace nada.'); process.exit(0); }

const ZONA = 'Europe/Madrid';
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const ahora = Date.now();

// ---------- Acceso a Google con la cuenta de servicio (JWT firmado) ----------
const b64url = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
async function tokenGoogle() {
  const sa = JSON.parse(GOOGLE_SA_KEY), iat = Math.floor(ahora / 1000);
  const cab = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const cuerpo = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/calendar', aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 }));
  const firma = b64url(createSign('RSA-SHA256').update(`${cab}.${cuerpo}`).sign(sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cab}.${cuerpo}.${firma}` }) });
  if (!r.ok) throw new Error(`Google no ha aceptado la cuenta de servicio (HTTP ${r.status}): ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).access_token;
}
let token;
async function gcal(ruta, opts = {}) {
  const r = await fetch(`https://www.googleapis.com/calendar/v3${ruta}`, { ...opts, headers: { Authorization: `Bearer ${token}`, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (r.status === 204 || r.status === 410) return null; // borrado (o ya lo estaba)
  if (!r.ok) throw new Error(`Google Calendar ${opts.method || 'GET'} ${ruta.split('?')[0]}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
async function todosLosEventos(cal, extra = '') {
  const out = []; let page = '';
  do {
    const j = await gcal(`/calendars/${encodeURIComponent(cal)}/events?maxResults=2500&showDeleted=false${extra}${page ? '&pageToken=' + page : ''}`);
    out.push(...(j.items || [])); page = j.nextPageToken || '';
  } while (page);
  return out;
}

// ---------- datos.json de panel-data (con su sha, para no pisar cambios de la app) ----------
const api = `https://api.github.com/repos/${GITHUB_REPOSITORY}/contents/datos.json`;
const cabGH = { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
async function leerDatos() {
  const r = await fetch(api, { headers: cabGH });
  if (!r.ok) throw new Error(`No se ha podido leer datos.json (HTTP ${r.status})`);
  const j = await r.json(); return { sha: j.sha, datos: JSON.parse(Buffer.from(j.content, 'base64').toString('utf8')) };
}

token = await tokenGoogle();

// ---------- 1) Cumpleaños de Google → tareas de Nora ----------
let { sha, datos } = await leerDatos();
let fallo = null;
if (GCAL_CUMPLES) try {
  const principal = !/@group\.calendar\.google\.com$/.test(GCAL_CUMPLES);
  // 0) Cumpleaños creados en Nora → Google (necesita «Hacer cambios en eventos» en ese calendario)
  const calC = `/calendars/${encodeURIComponent(GCAL_CUMPLES)}/events`;
  const marcar = [], quitar = [];
  if (!principal) {
    const n = cumplesDeNora(datos, await todosLosEventos(GCAL_CUMPLES, '&singleEvents=false'), hoy);
    for (const x of n.crear) { await gcal(calC, { method: 'POST', body: JSON.stringify(x.evento) }); marcar.push(x.tarea); }
    for (const x of n.actualizar) await gcal(`${calC}/${encodeURIComponent(x.id)}`, { method: 'PUT', body: JSON.stringify(x.evento) });
    for (const id of n.borrarEventos) await gcal(`${calC}/${encodeURIComponent(id)}`, { method: 'DELETE' });
    quitar.push(...n.quitarTareas);
    console.log(`Cumpleaños de Nora: ${n.crear.length} creados en Google, ${n.actualizar.length} actualizados, ${n.borrarEventos.length} borrados; ${n.quitarTareas.length} quitados de Nora (borrados en Google).`);
  }
  const eventos = await todosLosEventos(GCAL_CUMPLES, '&singleEvents=false' + (principal ? '&eventTypes=birthday' : ''));
  // Los creados desde Nora son de su misma serie (id de Nora); los de Google, «gc» + resumen del id del evento
  const anuales = eventos.filter(e => e.status !== 'cancelled' && (principal ? e.eventType === 'birthday' : esAnual(e)))
    .map(e => ({ base: e.extendedProperties?.private?.nora || 'gc' + createHash('sha1').update(`${GCAL_CUMPLES}/${e.id}`).digest('hex').slice(0, 16), titulo: (e.summary || 'Cumpleaños').trim(), inicio: (e.start?.date || e.start?.dateTime || '').slice(0, 10) }))
    .filter(e => /^\d{4}-\d{2}-\d{2}$/.test(e.inicio));
  if (!anuales.length) console.log(principal ? 'Cumpleaños: Google no ha devuelto ninguno de Contactos en ese calendario.' : 'Cumpleaños: ese calendario no tiene eventos anuales.');
  for (let intento = 0; ; intento++) {
    if (marcar.length || quitar.length) datos = aplicarCumplesDeNora(datos, marcar, quitar, ahora);
    const c = cambiosCumples(datos, anuales, hoy, ahora);
    const n = c.nuevas.length + c.cambiadas.length + c.borrar.length + marcar.length + quitar.length;
    console.log(`Cumpleaños: ${anuales.length} en Google · ${c.nuevas.length} nuevos, ${c.cambiadas.length} cambiados, ${c.borrar.length} quitados.`);
    if (!n) break;
    datos = aplicarCumples(datos, c, ahora);
    const r = await fetch(api, { method: 'PUT', headers: { ...cabGH, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Cumpleaños desde Google Calendar', content: Buffer.from(JSON.stringify(datos)).toString('base64'), sha }) });
    if (r.ok) break;
    if ((r.status === 409 || r.status === 422) && intento < 3) { ({ sha, datos } = await leerDatos()); continue; } // la app guardó a la vez: se repite con lo nuevo
    throw new Error(`No se ha podido guardar datos.json (HTTP ${r.status})`);
  }
} catch (e) { fallo = e; console.error(`Cumpleaños: ${e.message}`); } // el calendario «Nora» se sincroniza igual

// ---------- 1b) Eventos del calendario principal → tareas ----------
if (GCAL_PRINCIPAL) try {
  const desde = new Date(`${masDias(hoy, -1)}T00:00:00Z`).toISOString(), hasta = new Date(`${masDias(hoy, 366)}T00:00:00Z`).toISOString();
  const eventos = (await todosLosEventos(GCAL_PRINCIPAL, `&singleEvents=true&timeZone=${ZONA}&timeMin=${encodeURIComponent(desde)}&timeMax=${encodeURIComponent(hasta)}`))
    .map(e => eventoATarea(e, 'ge' + createHash('sha1').update(`${GCAL_PRINCIPAL}/${e.id}`).digest('hex').slice(0, 16))).filter(e => e && e.fecha >= hoy); // desde ayer en UTC para no perder los de primera hora; solo cuentan de hoy en adelante
  for (let intento = 0; ; intento++) {
    const c = cambiosEventos(datos, eventos, hoy, ahora);
    console.log(`Calendario principal: ${eventos.length} eventos del color por defecto · ${c.nuevas.length} tareas nuevas, ${c.cambiadas.length} cambiadas, ${c.borrar.length} quitadas.`);
    if (!c.nuevas.length && !c.cambiadas.length && !c.borrar.length) break;
    datos = aplicarCumples(datos, c, ahora); // misma forma: nuevas, cambiadas y borrar
    const r = await fetch(api, { method: 'PUT', headers: { ...cabGH, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Eventos desde Google Calendar', content: Buffer.from(JSON.stringify(datos)).toString('base64'), sha }) });
    if (r.ok) { sha = (await r.json()).content.sha; break; }
    if ((r.status === 409 || r.status === 422) && intento < 3) { ({ sha, datos } = await leerDatos()); continue; }
    throw new Error(`No se ha podido guardar datos.json (HTTP ${r.status})`);
  }
} catch (e) { fallo = fallo || e; console.error(`Calendario principal: ${e.message}`); }

// ---------- 2) Nora → calendario «Nora» ----------
const deseados = eventosDeseados(datos, hoy);
const existentes = await todosLosEventos(GCAL_NORA, `&timeZone=${ZONA}`); // las horas de los turnos, en hora de España
const { crear, actualizar, borrar } = cambiosCalendario(existentes, deseados);
const cal = `/calendars/${encodeURIComponent(GCAL_NORA)}/events`;
for (const e of crear) await gcal(cal, { method: 'POST', body: JSON.stringify(e) });
for (const { id, ...e } of actualizar) await gcal(`${cal}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(e) });
for (const id of borrar) await gcal(`${cal}/${encodeURIComponent(id)}`, { method: 'DELETE' });
console.log(`Calendario «Nora»: ${Object.keys(deseados).length} eventos · ${crear.length} creados, ${actualizar.length} actualizados, ${borrar.length} borrados.`);
if (fallo) process.exit(1);
