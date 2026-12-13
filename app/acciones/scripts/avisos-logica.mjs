// Lógica de los avisos diarios de Nora (antes Panel) (sin dependencias ni acceso a red o ficheros, para poder probarla aparte).
// Recibe el datos.json de Panel y el día de hoy (AAAA-MM-DD, hora de España) y devuelve el texto del WhatsApp,
// o null si no hay nada que avisar. Solo usa títulos y fechas: nunca las notas.

const DIA = 864e5;
const aUTC = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const diasEntre = (desde, hasta) => Math.round((aUTC(hasta) - aUTC(desde)) / DIA);
const fmt = s => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
const fmtCorto = s => fmt(s).slice(0, 5);
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const diaSemana = s => DIAS_SEMANA[new Date(aUTC(s)).getUTCDay()];

// Repeticiones, como en la app (sumarRepeticion en app.js): la k-ésima fecha después de «fecha»
const aTexto = ms => new Date(ms).toISOString().slice(0, 10);
export function sumarRepeticion(fecha, r, k = 1) {
  const [y, m, d] = fecha.split('-').map(Number), n = Math.max(1, r.cada | 0) * k;
  if (r.unidad === 'dias' || r.unidad === 'semanas') return aTexto(Date.UTC(y, m - 1, d + n * (r.unidad === 'semanas' ? 7 : 1)));
  const meses = (m - 1) + (r.unidad === 'meses' ? n : n * 12), ny = y + Math.floor(meses / 12), nm = meses % 12;
  return aTexto(Date.UTC(ny, nm, Math.min(r.dia || d, new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate())));
}
// La fecha que le toca hoy a una tarea: las que «pasan solas a la siguiente» (sola) no se quedan vencidas, aunque Nora no
// se haya abierto desde entonces
export function fechaVigente(t, hoy) {
  if (!t.sola || !t.repite || !t.fecha || t.estado === 'hecha' || t.fecha >= hoy) return t.fecha;
  let k = 1, f = sumarRepeticion(t.fecha, t.repite);
  while (f < hoy && k < 20000) f = sumarRepeticion(t.fecha, t.repite, ++k);
  return f;
}

// Reglas de cada modo (las mismas que explica la app en Configuración → Avisos por WhatsApp)
// Las tareas sin fecha van aparte, igual en todos los modos: avisos.sinFecha = lunes (por defecto), diario o nunca.
export function reglas(avisos = {}) {
  const modo = avisos.modo || 'diario', sinFecha = ['diario', 'lunes', 'nunca'].includes(avisos.sinFecha) ? avisos.sinFecha : 'lunes';
  if (modo === 'hitos') return { modo, todosLosDias: false, entrar: true, hitos: [7, 1], vencidas: 'lunes', sinFecha };
  if (modo === 'personalizado') return { modo, todosLosDias: false, entrar: avisos.entrar !== false, hitos: (avisos.hitos || []).map(Number), vencidas: avisos.vencidas || 'lunes', sinFecha };
  return { modo: 'diario', todosLosDias: true, entrar: true, hitos: [], vencidas: 'diario', sinFecha };
}

// Tareas pendientes con fecha. Incluye caducidades antiguas por si algún dispositivo aún no se ha actualizado.
function tareasConFecha(datos, hoy) {
  const t = (datos.tareas || []).filter(x => x.estado !== 'hecha' && x.fecha).map(x => ({ titulo: x.titulo, fecha: fechaVigente(x, hoy), avisoDias: x.avisoDias ?? null }));
  const ids = new Set((datos.tareas || []).map(x => x.id));
  for (const c of datos.caducidades || []) if (!c.hecho && c.fecha && !ids.has(c.id)) t.push({ titulo: c.nombre, fecha: c.fecha, avisoDias: c.avisoDias ?? 30 });
  return t;
}

export function clasificar(datos, hoy) {
  const r = reglas(datos.avisos), lunes = diaSemana(hoy) === 'lunes';
  const hastaDomingo = (7 - new Date(aUTC(hoy)).getUTCDay()) % 7; // días que quedan de esta semana (empieza en lunes)
  const deHoy = [], vencidas = [], seAcerca = [];
  for (const t of tareasConFecha(datos, hoy)) {
    const n = diasEntre(hoy, t.fecha);
    if (n === 0) deHoy.push(t);
    else if (n < 0) {
      const sale = r.vencidas === 'diario' || n === -1 || (r.vencidas === 'lunes' && lunes);
      if (sale) vencidas.push({ ...t, n });
    } else if (t.avisoDias != null && n <= t.avisoDias) {
      const sale = r.todosLosDias || (r.entrar && n === t.avisoDias) || r.hitos.includes(n);
      if (sale) seAcerca.push({ ...t, n });
    } else if (t.avisoDias == null && n <= hastaDomingo) {
      // «Solo la semana que toca»: su aviso empieza el lunes de la semana en que cae (como en Inicio)
      const sale = r.todosLosDias || (r.entrar && lunes) || r.hitos.includes(n);
      if (sale) seAcerca.push({ ...t, n });
    }
  }
  const porFecha = (a, b) => a.fecha.localeCompare(b.fecha) || a.titulo.localeCompare(b.titulo);
  const sinFecha = r.sinFecha === 'diario' || (r.sinFecha === 'lunes' && lunes)
    ? (datos.tareas || []).filter(x => x.estado !== 'hecha' && !x.fecha).map(x => ({ titulo: x.titulo })).sort((a, b) => a.titulo.localeCompare(b.titulo)) : [];
  return { deHoy: deHoy.sort(porFecha), vencidas: vencidas.sort(porFecha), seAcerca: seAcerca.sort(porFecha), sinFecha };
}

const cuando = n => n === 1 ? 'mañana' : `en ${n} días`;
const hace = n => n === -1 ? 'ayer' : `hace ${-n} días`;

export function mensaje(datos, hoy, { prueba = false } = {}) {
  const { deHoy, vencidas, seAcerca, sinFecha } = clasificar(datos, hoy);
  const partes = [];
  if (deHoy.length) partes.push(`*Hoy*\n${deHoy.map(t => `• ${t.titulo}`).join('\n')}`);
  if (vencidas.length) partes.push(`*Vencidas*\n${vencidas.map(t => `• ${t.titulo} (${fmtCorto(t.fecha)}, ${hace(t.n)})`).join('\n')}`);
  if (seAcerca.length) partes.push(`*Se acerca*\n${seAcerca.map(t => `• ${t.titulo} (${fmtCorto(t.fecha)}, ${cuando(t.n)})`).join('\n')}`);
  if (sinFecha.length) partes.push(`*Sin fecha*\n${sinFecha.map(t => `• ${t.titulo}`).join('\n')}`);
  if (!partes.length && !prueba) return null;
  // Sin cabecera: en WhatsApp ya se ve quién lo envía y qué día. Solo la prueba lo indica.
  // (la notificación de la app usa notificacion(), con el mismo contenido)
  const cuerpo = partes.length ? partes.join('\n\n') : 'Nada que avisar hoy.';
  return prueba ? `_(Prueba)_\n\n${cuerpo}` : cuerpo;
}

// El mismo aviso como notificación de la app, más compacta que el WhatsApp: título con el resumen y una línea por tarea
// con su cuándo al lado, sin líneas de sección (el iPhone ya añade «from Nora» debajo del título).
export function notificacion(datos, hoy, { prueba = false } = {}) {
  if (!mensaje(datos, hoy, { prueba })) return null;
  const { deHoy, vencidas, seAcerca, sinFecha } = clasificar(datos, hoy);
  // Título corto, para que quepa en una línea: cuántas tareas y, si las hay, cuántas vencidas
  const total = deHoy.length + vencidas.length + seAcerca.length + sinFecha.length;
  const title = total ? `${total} ${total === 1 ? 'tarea' : 'tareas'}${vencidas.length ? ` · ${vencidas.length} ${vencidas.length === 1 ? 'vencida' : 'vencidas'}` : ''}` : '';
  const lineas = [
    ...deHoy.map(t => `• ${t.titulo} — hoy`),
    ...vencidas.map(t => `• ${t.titulo} — ${hace(t.n)} (${fmtCorto(t.fecha)})`),
    ...seAcerca.map(t => `• ${t.titulo} — ${cuando(t.n)} (${fmtCorto(t.fecha)})`),
    ...sinFecha.map(t => `• ${t.titulo} — sin fecha`),
  ];
  return { title: prueba ? `Prueba${title ? ' · ' + title : ''}` : title || 'Nora', body: (lineas.length ? lineas.join('\n') : 'Nada que avisar hoy.').slice(0, 1500) }; // el push admite unos 4 KB
}
