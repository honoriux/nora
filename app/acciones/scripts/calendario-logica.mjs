// Lógica de la sincronización de Nora con Google Calendar (sin dependencias ni red, para poder probarla aparte).
//  - Nora → Google: los días libres y las tareas con fecha pendientes, como eventos de día completo en un calendario propio («Nora»).
//    Solo títulos y fechas, nunca notas. Ese calendario lo gestiona Nora: lo que se cambie allí a mano se sobrescribe.
//  - Google → Nora: los eventos que se repiten cada año (cumpleaños apuntados a mano) pasan a tareas periódicas anuales.
//    Su id es "gc" + resumen del id del evento, sin "_": la app crea la siguiente repetición como "<id>_<fecha>" (misma serie).
//  - Google → Nora: los eventos de tu calendario principal con el color por defecto (los que crea Gmail, como las
//    invitaciones a reuniones) pasan a tareas personales con su hora. Id "ge" + resumen del id del evento.

import { fechaVigente } from './avisos-logica.mjs';

const DIA = 864e5;
const aUTC = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const deUTC = t => new Date(t).toISOString().slice(0, 10);
export const masDias = (s, n) => deUTC(aUTC(s) + n * DIA);

const TIPOS_AUS = { vacaciones: ['🏖️', 'Vacaciones'], asuntos_propios: ['🗓️', 'Libre disposición'], festivo: ['🎉', 'Festivo'], otro: ['📄', 'Otro'] };
const ESTADO = { por_pedir: ' (planificado)', pedido: ' (pedido)' };
const ICONO_TAREA = { vehiculo: '🚗', documento: '🪪', seguro: '🛡️', impuesto: '🧾', garantia: '📦', suscripcion: '📺', otro: '📄', cumple: '🎂' };
export const esDeGoogle = id => /^gc[0-9a-f]+(_|$)/.test(id || '');
export const esEvento = id => /^ge[0-9a-f]+$/.test(id || '');

// Lo que tiene que haber en el calendario «Nora»: { [clave]: evento }. La clave es el id del registro de Nora.
export function eventosDeseados(datos, hoy) {
  const out = {};
  for (const a of datos.trabajo?.ausencias || []) {
    const hasta = a.hasta || a.desde;
    if (!a.desde || hasta < hoy) continue; // lo pasado no sale
    const [ic, tipo] = TIPOS_AUS[a.tipo] || TIPOS_AUS.otro;
    const nombre = a.tipo === 'otro' ? (a.nombre || tipo) : tipo + (a.nombre ? `: ${a.nombre}` : '');
    out[a.id] = {
      summary: `${ic} ${nombre}${a.medio && hasta === a.desde ? ' · medio día' : ''}${a.tipo === 'festivo' || a.tipo === 'otro' ? '' : ESTADO[a.estado] || ''}`, // «Otro» y los festivos no tienen estado
      start: { date: a.desde }, end: { date: masDias(hasta, 1) }, // en Google el día final no se incluye
      transparency: 'opaque', description: 'Días libres · desde Nora',
    };
  }
  for (const t of datos.tareas || []) {
    if (t.estado === 'hecha' || !t.fecha || esDeGoogle(t.id) || esEvento(t.id) || t.tipo === 'cumple') continue; // los cumpleaños van a su calendario de Google; los eventos ya están en el principal
    out[t.id] = {
      summary: `${t.icono || ICONO_TAREA[t.tipo] || '☑️'} ${t.titulo}`, // icono = emoji elegido en la app; tipo = el antiguo
      start: { date: fechaVigente(t, hoy) }, end: { date: masDias(fechaVigente(t, hoy), 1) }, // las que pasan solas a la siguiente, en la próxima
      transparency: 'transparent', description: 'Tarea · desde Nora',
    };
  }
  // Fiestas nacionales y días de empresa (24 y 31 de diciembre), de hoy a final del año que viene. Las mismas que la app.
  // Turnos (si en Nora está activada la gestión de turnos): eventos con su hora, de hoy a final del año que viene.
  // Si el turno acaba al día siguiente (fin <= inicio), el evento termina ese día siguiente.
  if (datos.trabajo?.cal?.turnos) for (const x of datos.turnos || []) {
    if (!x.fecha || x.fecha < hoy || +x.fecha.slice(0, 4) > +hoy.slice(0, 4) + 1 || !x.inicio || !x.fin) continue;
    out[x.id] = {
      summary: `🕒 ${x.nombre} ${x.inicio}–${x.fin}`,
      start: { dateTime: `${x.fecha}T${x.inicio}:00`, timeZone: 'Europe/Madrid' },
      end: { dateTime: `${x.fin <= x.inicio ? masDias(x.fecha, 1) : x.fecha}T${x.fin}:00`, timeZone: 'Europe/Madrid' },
      transparency: 'opaque', description: 'Turno · desde Nora',
    };
  }
  // La lista la calcula y guarda Nora (trabajo.noLab: nacionales, empresa y autonómicos/locales de su sitio, sin los
  // quitados), así sale lo mismo que en la app; si los datos aún no la traen, las reglas de siempre (nacionales y 24/31).
  const y0 = +hoy.slice(0, 4);
  const PONER = { empresa: ['🏢', ' (empresa)', 'No laborable · lo da la empresa'], nacional: ['🇪🇸', '', 'Fiesta nacional'], 'autonómico': ['📍', '', 'Fiesta autonómica'], local: ['📍', '', 'Fiesta local'] };
  for (const y of [y0, y0 + 1]) for (const [f, n, k] of datos.trabajo?.noLab?.[y] || fiestas(y)) {
    if (f < hoy || (!datos.trabajo?.noLab?.[y] && datos.trabajo?.quitados?.[f])) continue; // los que quitaste en Nora (ese día se trabaja) no salen
    const [ic, extra, desc] = PONER[k] || PONER.nacional;
    out[`fiesta-${f}`] = { summary: `${ic} ${n}${extra}`, start: { date: f }, end: { date: masDias(f, 1) }, transparency: 'transparent', description: `${desc} · desde Nora` };
  }
  return out;
}

// Fiestas nacionales comunes a toda España (fijas más Viernes Santo) y días de empresa: como noLaborables() de la app,
// pero también las que caen en fin de semana (en el calendario se ven igual).
const NACIONALES = [['01-01', 'Año Nuevo'], ['01-06', 'Epifanía del Señor'], ['05-01', 'Fiesta del Trabajo'], ['08-15', 'Asunción de la Virgen'], ['10-12', 'Fiesta Nacional de España'], ['11-01', 'Todos los Santos'], ['12-06', 'Día de la Constitución'], ['12-08', 'Inmaculada Concepción'], ['12-25', 'Navidad']];
const EMPRESA = [['12-24', 'Nochebuena'], ['12-31', 'Nochevieja']];
function pascua(y) { // Domingo de Resurrección (Meeus/Jones/Butcher), en AAAA-MM-DD
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}
export function fiestas(y) {
  return [...NACIONALES.map(([md, n]) => [`${y}-${md}`, n, 'nacional']), [masDias(pascua(y), -2), 'Viernes Santo', 'nacional'],
    ...EMPRESA.map(([md, n]) => [`${y}-${md}`, n, 'empresa'])].sort((a, b) => a[0].localeCompare(b[0]));
}

// Compara con lo que ya hay en Google (eventos con extendedProperties.private.nora = clave) y dice qué hacer.
const hora = x => x?.dateTime ? x.dateTime.slice(0, 16) : x?.date; // con hora: AAAA-MM-DDTHH:MM (Google añade la zona)
const igual = (e, d) => e.summary === d.summary && hora(e.start) === hora(d.start) && hora(e.end) === hora(d.end)
  && (e.transparency || 'opaque') === d.transparency && (e.description || '') === d.description;
export function cambiosCalendario(existentes, deseados) {
  const porClave = new Map(), sobran = [];
  for (const e of existentes) {
    const k = e.extendedProperties?.private?.nora;
    if (!k || porClave.has(k) || !deseados[k]) sobran.push(e.id); else porClave.set(k, e);
  }
  const crear = [], actualizar = [];
  for (const [k, d] of Object.entries(deseados)) {
    const e = porClave.get(k), ev = { ...d, extendedProperties: { private: { nora: k } } };
    if (!e) crear.push(ev); else if (!igual(e, d)) actualizar.push({ id: e.id, ...ev });
  }
  return { crear, actualizar, borrar: sobran };
}

// Próxima vez (desde hoy) que toca un evento anual que empezó en "inicio" (AAAA-MM-DD). El 29 de febrero, en años normales, el 28.
export function proximaAnual(inicio, hoy) {
  const [, m, d] = inicio.split('-').map(Number);
  for (let y = +hoy.slice(0, 4); ; y++) {
    const bis = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const dd = m === 2 && d === 29 && !bis ? 28 : d;
    const f = `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    if (f >= hoy) return f;
  }
}
export const esAnual = e => e.status !== 'cancelled' && (e.recurrence || []).some(r => /^RRULE:.*FREQ=YEARLY/.test(r)) && !/INTERVAL=(?!1\b)\d+/.test((e.recurrence || []).join(';'));

// Cumpleaños de Google → tareas de Nora. "base" = id de serie ya calculado ("gc" + resumen del id del evento).
// Devuelve las tareas nuevas o cambiadas y los ids a borrar (series cuyo evento ya no está en Google).
export function cambiosCumples(datos, anuales, hoy, ahora, aviso = 3) { // aviso de los nuevos (el de los que ya están no se toca)
  const tareas = datos.tareas || [], borrados = datos.deleted || {};
  const serie = base => tareas.filter(t => t.id === base || t.id.startsWith(base + '_'));
  const nuevas = [], cambiadas = [], vistas = new Set();
  for (const { base, titulo, inicio } of anuales) {
    vistas.add(base);
    const fecha = proximaAnual(inicio, hoy), s = serie(base), pend = s.find(t => t.estado !== 'hecha');
    if (pend) {
      // Solo se cambia lo que viene de Google (título y día); la fecha que lleve la app (p. ej. ya hecha este año) se respeta si cae el mismo día del año
      const mismoDia = pend.fecha?.slice(5) === fecha.slice(5) || (fecha.slice(5) === '02-28' && pend.fecha?.slice(5) === '02-29');
      const nueva = { titulo, ...(mismoDia ? {} : { fecha }) };
      if (pend.titulo !== titulo || !mismoDia) cambiadas.push({ ...pend, ...nueva, u: ahora });
    } else if (!s.length) {
      if (borrados[base]) continue; // la borraste en Nora: no se vuelve a crear
      nuevas.push({ id: base, u: ahora, titulo, ambito: 'personal', fecha, prioridad: 'media', estado: 'pendiente', notas: '', creada: hoy,
        repite: { cada: 1, unidad: 'años' }, avisoDias: aviso, tipo: 'cumple' });
    }
    // Si todas las de la serie están hechas, la app ya habrá creado la siguiente al marcarla; si no existe, no se fuerza
  }
  const borrar = tareas.filter(t => esDeGoogle(t.id) && t.estado !== 'hecha' && !vistas.has(t.id.split('_')[0])).map(t => t.id);
  return { nuevas, cambiadas, borrar };
}

// Cumpleaños creados en Nora («Es un cumpleaños»: tipo 'cumple', id sin «gc») → evento anual en el calendario de cumpleaños.
// El evento lleva extendedProperties.private.nora = id base de la serie; al importar, ese evento cuenta como esa serie
// (no se duplica). Si se cambian en Nora después que en Google, se actualiza Google; si se borran en Nora, se borran en
// Google; si se borran en Google (ya estaban: enGoogle), se quitan de Nora.
// eventos = los del calendario de cumpleaños. Devuelve lo que hay que hacer en Google y en datos.json.
export function cumplesDeNora(datos, eventos, hoy) {
  const porNora = new Map(eventos.filter(e => e.extendedProperties?.private?.nora).map(e => [e.extendedProperties.private.nora, e]));
  const tareas = datos.tareas || [], series = new Map();
  for (const t of tareas) {
    if (t.tipo !== 'cumple' || esDeGoogle(t.id)) continue;
    const b = t.id.split('_')[0];
    if (!series.has(b)) series.set(b, []);
    series.get(b).push(t);
  }
  const crear = [], actualizar = [], borrarEventos = [], quitarTareas = [];
  const evento = (b, t) => ({ summary: t.titulo, start: { date: t.fecha }, end: { date: masDias(t.fecha, 1) }, recurrence: ['RRULE:FREQ=YEARLY'],
    transparency: 'transparent', description: 'Cumpleaños · desde Nora', extendedProperties: { private: { nora: b } } });
  for (const [b, l] of series) {
    const pend = l.filter(t => t.estado !== 'hecha' && t.fecha).sort((x, y) => x.fecha.localeCompare(y.fecha))[0];
    if (!pend) continue;
    const e = porNora.get(b);
    if (!e) {
      if (l.some(t => t.enGoogle)) quitarTareas.push(...l.filter(t => t.estado !== 'hecha').map(t => t.id)); // lo borraste en Google
      else crear.push({ base: b, tarea: pend.id, evento: evento(b, pend) });
    } else if ((pend.u || 0) > Date.parse(e.updated || 0) && (e.summary !== pend.titulo || (e.start?.date || '').slice(5) !== pend.fecha.slice(5))) {
      actualizar.push({ id: e.id, evento: evento(b, pend) });
    }
  }
  for (const [b, e] of porNora) if (!series.has(b) && (datos.deleted || {})[b]) borrarEventos.push(e.id); // lo borraste en Nora
  return { crear, actualizar, borrarEventos, quitarTareas };
}
// Marca en datos.json lo que ya está en Google y quita lo que se borró allí
export function aplicarCumplesDeNora(datos, marcar, quitar, ahora) {
  const m = new Set(marcar), q = new Set(quitar), deleted = { ...(datos.deleted || {}) };
  const tareas = (datos.tareas || []).filter(t => !q.has(t.id)).map(t => m.has(t.id) && !t.enGoogle ? { ...t, enGoogle: true, u: ahora } : t);
  for (const id of q) deleted[id] = ahora;
  return { ...datos, tareas, deleted };
}

export function aplicarCumples(datos, cambios, ahora) {
  const porId = new Map(cambios.cambiadas.map(t => [t.id, t])), quitar = new Set(cambios.borrar);
  const tareas = (datos.tareas || []).filter(t => !quitar.has(t.id)).map(t => porId.get(t.id) || t).concat(cambios.nuevas);
  const deleted = { ...(datos.deleted || {}) };
  for (const id of quitar) deleted[id] = ahora;
  return { ...datos, tareas, deleted };
}

// ---------- Eventos del calendario principal → tareas ----------
// Solo los del color por defecto (sin colorId: los que crea Gmail y los que apuntas sin cambiar el color; si no quieres uno
// en Nora, cámbiale el color), que no se repiten, no cancelados ni rechazados, de tipo normal o «de Gmail».
// eventos = los de hoy en adelante (singleEvents, con la hora en Europe/Madrid). base = "ge" + resumen del id.
export function eventoATarea(e, base) {
  if (e.status === 'cancelled' || e.colorId || e.recurringEventId || (e.recurrence || []).length) return null;
  if (e.eventType && !['default', 'fromGmail'].includes(e.eventType)) return null; // ni cumpleaños, ni «fuera de la oficina», ni «tiempo de concentración»…
  if ((e.attendees || []).some(a => a.self && a.responseStatus === 'declined')) return null;
  const dt = e.start?.dateTime || '', fecha = (e.start?.date || dt).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
  return { base, titulo: (e.summary || 'Evento').trim(), fecha, hora: dt ? dt.slice(11, 16) : null };
}
// Lo de Google manda (título, día y hora); el resto (hecha, aviso, prioridad, notas) es de Nora. Si lo borras en Nora, no
// vuelve; si desaparece de Google o le cambias el color, se quita de Nora (solo las pendientes de hoy en adelante: lo
// pasado ya no se le pide a Google).
export function cambiosEventos(datos, eventos, hoy, ahora, aviso = 7) {
  const tareas = datos.tareas || [], borrados = datos.deleted || {}, porId = new Map(tareas.map(t => [t.id, t]));
  const nuevas = [], cambiadas = [], vistas = new Set();
  for (const ev of eventos) {
    vistas.add(ev.base);
    const t = porId.get(ev.base);
    if (t) {
      if (t.estado !== 'hecha' && (t.titulo !== ev.titulo || t.fecha !== ev.fecha || (t.hora || null) !== ev.hora)) cambiadas.push({ ...t, titulo: ev.titulo, fecha: ev.fecha, hora: ev.hora, u: ahora });
    } else if (!borrados[ev.base]) {
      nuevas.push({ id: ev.base, u: ahora, titulo: ev.titulo, ambito: 'personal', fecha: ev.fecha, hora: ev.hora, prioridad: 'media', estado: 'pendiente',
        notas: '', creada: hoy, repite: null, avisoDias: aviso, tipo: 'evento' });
    }
  }
  const borrar = tareas.filter(t => esEvento(t.id) && t.estado !== 'hecha' && t.fecha >= hoy && !vistas.has(t.id)).map(t => t.id);
  return { nuevas, cambiadas, borrar };
}
