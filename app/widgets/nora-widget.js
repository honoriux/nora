// NORA_WIDGET · Widgets de Nora para el iPhone, con Scriptable (app gratuita).
// Lo descarga el cargador «Nora» de Scriptable (ver LEEME) y lo ejecuta: así se actualiza solo.
// Lee datos.json de panel-data con un token de SOLO LECTURA guardado en el llavero del iPhone (Keychain de Scriptable).
// Parámetro del widget: «tareas» (por defecto) o «mes» (calendario como la vista Mes de Trabajo); añade «claro» para el tema claro (por defecto, oscuro)
// y «google» para que al tocarlo se abra la app de Google Calendar (si no, abre la lista de tareas o el calendario de Nora).
// Tamaños: pequeño, mediano y grande; en la pantalla de bloqueo, rectangular, circular y en línea (tareas).
// Además, «Gasto rápido» (scriptable:///run/Nora?accion=gasto, desde Atajos): apunta un gasto en savey-data sin abrir Nora.
// Solo habla con la API de GitHub: lee panel-data y, en el gasto rápido, lee y escribe savey-data.

const URL_NORA = 'https://honoriux.github.io/nora/';
// Al tocar el widget de tareas (o el de la pantalla de bloqueo): la lista completa en Scriptable, solo para consultar
const URL_TAREAS = 'scriptable:///run/Nora?vista=tareas';
const CLAVE = 'nora.widget.config'; // { owner, repo, token } en el llavero

// ---------- Colores (los de Nora, claro y oscuro) ----------
// En la pantalla de inicio iOS no le dice al widget si el iPhone está en modo oscuro, así que el tema se elige en el
// parámetro: «mes», «tareas» (oscuro) o «mes claro», «tareas claro». Dentro de Scriptable sigue el modo del iPhone.
let TEMA = null; // null = seguir el iPhone (solo fiable dentro de la app); 'claro' | 'oscuro' = fijo
const C = (claro, oscuro) => TEMA === 'claro' ? new Color(claro) : TEMA === 'oscuro' ? new Color(oscuro) : Color.dynamic(new Color(claro), new Color(oscuro));
const hacerCOL = () => ({
  bg: C('#f2f1f7', '#15141f'), card: C('#fbfaff', '#1f1d2c'), text: C('#23213a', '#ecebf3'), muted: C('#8a879c', '#8e8ba3'),
  line: C('#e1dfec', '#2d2b3d'), accent: C('#6c63d9', '#7c74e6'), red: C('#e0605f', '#ef7d7d'), income: C('#3fae8c', '#3fae8c'),
  warn: C('#f2b84b', '#f2b84b'), nac: C('#e2555e', '#e2555e'), ok: C('#3fae8c', '#3fae8c'), pend: C('#f0c541', '#f0c541'),
  plan: C('#5b8def', '#5b8def'), planBg: C('#dbe6fb', '#24304a'), blanco: C('#ffffff', '#ffffff'), oscuro: C('#23213a', '#23213a'),
  otro: C('#a99ff0', '#a99ff0'), vencida: C('#e0161d', '#e0161d'), // vencida: más fuerte que el rojo de los festivos
});
let COL = hacerCOL();
function ponerTema(t) { TEMA = t; COL = hacerCOL(); }

// ---------- Fechas (día local, AAAA-MM-DD), como en la app ----------
const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDia = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const hoy = () => dayKey(new Date());
const diasHasta = s => Math.round((parseDia(s) - parseDia(hoy())) / 864e5);
const finSemana = () => { const d = new Date(); d.setDate(d.getDate() + (7 - d.getDay()) % 7); return dayKey(d); };
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
function cuando(f) {
  const n = diasHasta(f);
  if (n === 0) return 'hoy'; if (n === 1) return 'mañana'; if (n === -1) return 'ayer';
  if (n < 0) return `hace ${-n} d`;
  if (n < 7) return DIAS[parseDia(f).getDay()];
  return `${f.slice(8)}/${f.slice(5, 7)}`;
}

// ---------- Tareas: lo mismo que Inicio ----------
const TIPOS = { vehiculo: '🚗', documento: '🪪', seguro: '🛡️', impuesto: '🧾', garantia: '📦', suscripcion: '📺', cumple: '🎂', otro: '📄' };
const icono = t => t.icono || TIPOS[t.tipo] || '';
const enAviso = t => !!t.fecha && t.avisoDias != null && diasHasta(t.fecha) <= t.avisoDias;
const porTarea = (a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999') || (a.orden ?? 1e9) - (b.orden ?? 1e9);
// Repeticiones, como en la app (sumarRepeticion, siguienteVez y repiteEn en app.js)
function sumarRepeticion(fecha, r, k = 1) {
  const [y, m, d] = fecha.split('-').map(Number), n = Math.max(1, r.cada | 0) * k;
  if (r.unidad === 'dias' || r.unidad === 'semanas') return dayKey(new Date(y, m - 1, d + n * (r.unidad === 'semanas' ? 7 : 1)));
  const meses = (m - 1) + (r.unidad === 'meses' ? n : n * 12), ny = y + Math.floor(meses / 12), nm = meses % 12;
  return dayKey(new Date(ny, nm, Math.min(r.dia || d, new Date(ny, nm + 1, 0).getDate())));
}
// Las que «pasan solas a la siguiente» (sola), con su próxima fecha aunque Nora no se haya abierto desde entonces
function alDia(datos) {
  for (const t of datos.tareas) {
    if (!t.sola || !t.repite || !t.fecha || t.estado === 'hecha' || t.fecha >= hoy()) continue;
    let k = 1, f = sumarRepeticion(t.fecha, t.repite);
    while (f < hoy() && k < 20000) f = sumarRepeticion(t.fecha, t.repite, ++k);
    t.fecha = f;
  }
  return datos;
}
// ¿Le toca también el día f (de hoy en adelante)? Sin contar su propia fecha. Estas veces solo se ven en el calendario
function repiteEn(t, f) {
  if (!t.repite || !t.fecha || t.estado === 'hecha' || f <= t.fecha || f < hoy()) return false;
  const n = Math.max(1, t.repite.cada | 0), u = t.repite.unidad;
  if (u === 'dias' || u === 'semanas') return Math.round((parseDia(f) - parseDia(t.fecha)) / 864e5) % (u === 'semanas' ? n * 7 : n) === 0;
  const [y, m, d] = t.fecha.split('-').map(Number), [y2, m2, d2] = f.split('-').map(Number), dif = (y2 - y) * 12 + m2 - m;
  return dif > 0 && dif % (u === 'meses' ? n : n * 12) === 0 && d2 === Math.min(t.repite.dia || d, new Date(y2, m2, 0).getDate());
}
// Para las listas del mes: [{ t, f }]. De las que se repiten cada pocos días solo sale la vigente, o las llenarían
function previstas(datos, y, m) {
  const ts = (datos.tareas || []).filter(t => t.repite && !(t.repite.unidad === 'dias' && t.repite.cada < 7)), out = [];
  for (let i = 1, n = new Date(y, m + 1, 0).getDate(); i <= n; i++) { const f = dayKey(new Date(y, m, i)); for (const t of ts) if (repiteEn(t, f)) out.push({ t, f }); }
  return out;
}
// En el widget, por fecha: vencidas, hoy, esta semana, lo que viene en los próximos DIAS_PROXIMAS días (o ya dentro de su
// aviso; lo que queda muy lejos, como una renovación dentro de dos años, no sale) y al final las sin fecha.
// Los cumpleaños solo cuando ya están dentro de su aviso.
const DIAS_PROXIMAS = 30;
function gruposTareas(datos) {
  const h = hoy(), fs = finSemana();
  const l = (datos.tareas || []).filter(t => t.estado !== 'hecha' && (t.tipo !== 'cumple' || enAviso(t))).sort(porTarea);
  return [
    ['Vencidas', COL.vencida, l.filter(t => t.fecha && t.fecha < h)],
    ['Hoy', COL.accent, l.filter(t => t.fecha === h)],
    ['Esta semana', COL.muted, l.filter(t => t.fecha && t.fecha > h && t.fecha <= fs)],
    ['Próximas', COL.muted, l.filter(t => t.fecha && t.fecha > fs && (diasHasta(t.fecha) <= DIAS_PROXIMAS || enAviso(t)))],
    ['Sin fecha', COL.muted, l.filter(t => !t.fecha)],
  ].filter(g => g[2].length);
}

// ---------- Calendario: lo mismo que la vista Mes de Trabajo ----------
function pascua(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
const NACIONALES = ['01-01', '01-06', '05-01', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25'], EMPRESA = ['12-24', '12-31'];
const _fiestas = {};
function fiestas(y) {
  if (_fiestas[y]) return _fiestas[y];
  const vs = pascua(y); vs.setDate(vs.getDate() - 2);
  return _fiestas[y] = new Set([...NACIONALES, ...EMPRESA].map(md => `${y}-${md}`).concat(dayKey(vs)));
}
const estadoReal = a => { const e = a.tipo === 'festivo' ? 'aprobado' : a.estado; return e === 'aprobado' && a.hasta < hoy() ? 'disfrutado' : e; };
const CLASE = { disfrutado: 'ok', aprobado: 'ok', pedido: 'pend', por_pedir: 'plan' };
// Turno de un día (si en Nora está activada la gestión de turnos): { nombre, color, inicio, fin }
const turnoDia = (datos, f) => datos.trabajo?.cal?.turnos ? (datos.turnos || []).find(x => x.fecha === f) || null : null;
const horasTurno = x => `${x.inicio}–${x.fin}${x.fin <= x.inicio ? ' (+1)' : ''}`;
function infoDia(datos, f) {
  const d = parseDia(f), finde = d.getDay() === 0 || d.getDay() === 6;
  const aus = (datos.trabajo?.ausencias || []).filter(a => a.desde <= f && (a.hasta || a.desde) >= f);
  let cls = '';
  // Los no laborables, de la lista que guarda Nora (trabajo.noLab: nacionales, empresa y autonómicos/locales, sin los
  // quitados); si los datos aún no la traen, las reglas de siempre (nacionales y 24/31)
  const lista = datos.trabajo?.noLab?.[d.getFullYear()];
  const esFiesta = lista ? lista.some(x => x[0] === f) : fiestas(d.getFullYear()).has(f) && !datos.trabajo?.quitados?.[f];
  // Con turnos, los días pedidos cuentan todos (también fines de semana y festivos) y se pintan como tales
  const conTurnos = datos.trabajo?.cal?.turnos && aus.some(a => a.tipo !== 'festivo');
  if (esFiesta && !finde && !conTurnos) cls = 'nac';
  else if (!finde && !conTurnos && aus.some(a => a.tipo === 'festivo')) cls = 'nac';
  else if (finde && !conTurnos) cls = 'fin';
  else if (aus.length) { const p = aus.find(a => a.tipo !== 'otro') || aus[0]; cls = p.tipo === 'otro' ? 'aotro' : CLASE[estadoReal(p)] || 'ok'; }
  const tareas = (datos.tareas || []).filter(t => t.estado !== 'hecha' && (t.fecha === f || repiteEn(t, f))).length;
  return { cls, medio: !!aus[0]?.medio && cls !== 'nac', tareas };
}

// ---------- Datos ----------
const fm = FileManager.local();
const cache = fm.joinPath(fm.documentsDirectory(), 'nora-datos.json');
function leerConfig() { try { return Keychain.contains(CLAVE) ? JSON.parse(Keychain.get(CLAVE)) : null; } catch (e) { return null; } }
async function configurar(previa) {
  const a = new Alert();
  a.title = 'Widget de Nora';
  a.message = 'Para leer tus tareas hace falta un token de GitHub de SOLO LECTURA de tu repositorio de datos de Nora (Contents: Read-only). Se guarda solo en el llavero de este iPhone.';
  a.addTextField('Usuario de GitHub', previa?.owner || '');
  a.addTextField('Repositorio', previa?.repo || 'nora-datos');
  a.addSecureTextField('Token (github_pat_…)', '');
  a.addAction('Guardar'); a.addCancelAction('Cancelar');
  if (await a.presentAlert() === -1) return previa;
  const cfg = { owner: a.textFieldValue(0).trim(), repo: a.textFieldValue(1).trim(), token: a.textFieldValue(2).trim() || previa?.token || '' };
  Keychain.set(CLAVE, JSON.stringify(cfg));
  return cfg;
}
async function cargarDatos(cfg) {
  try {
    const r = new Request(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/datos.json`);
    r.headers = { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' };
    r.timeoutInterval = 20;
    const txt = await r.loadString();
    if (r.response.statusCode !== 200) throw new Error(`GitHub ${r.response.statusCode}`);
    const datos = JSON.parse(txt);
    if (!Array.isArray(datos.tareas)) throw new Error('No es el datos.json de Nora');
    fm.writeString(cache, txt);
    return { datos: alDia(datos), viejo: false };
  } catch (e) {
    if (fm.fileExists(cache)) return { datos: alDia(JSON.parse(fm.readString(cache))), viejo: true, error: e.message };
    return { datos: null, error: e.message };
  }
}

// ---------- Dibujo ----------
// Tamaños en puntos (iPhone de 6,1"); en otros modelos, iOS ajusta un poco.
const TAM = { small: [158, 158], medium: [338, 158], large: [338, 354], extraLarge: [715, 354] };
function texto(st, s, { size = 13, peso = 'regular', color = COL.text, lineas = 1, escala = 0.8 } = {}) {
  const t = st.addText(String(s));
  t.font = peso === 'bold' ? Font.boldSystemFont(size) : peso === 'semibold' ? Font.semiboldSystemFont(size) : peso === 'medium' ? Font.mediumSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.lineLimit = lineas; t.minimumScaleFactor = escala;
  return t;
}
function punto(st, color, n = 7) { const p = st.addStack(); p.size = new Size(n, n); p.cornerRadius = n / 2; p.backgroundColor = color; return p; }
function cabecera(w, titulo, derecha) {
  const c = w.addStack(); c.centerAlignContent();
  texto(c, titulo, { size: 15, peso: 'bold' });
  c.addSpacer();
  if (derecha) texto(c, derecha, { size: 11, color: COL.muted });
  return c;
}

function widgetTareas(datos, fam) {
  const w = new ListWidget(); w.backgroundColor = COL.bg; w.url = URL_TAREAS;
  const grande = fam === 'large' || fam === 'extraLarge', peq = fam === 'small';
  w.setPadding(peq ? 12 : 13, 14, peq ? 10 : 11, 14);
  const grupos = gruposTareas(datos), total = grupos.reduce((s, g) => s + g[2].length, 0);
  const venc = grupos.find(g => g[0] === 'Vencidas')?.[2].length || 0, deHoy = grupos.find(g => g[0] === 'Hoy')?.[2].length || 0;
  // Cabecera: «Tareas» y, a la derecha, cuántas vencidas (en rojo) y para hoy
  const c = w.addStack(); c.centerAlignContent(); c.spacing = 5;
  texto(c, 'Tareas', { size: peq ? 14 : 15, peso: 'bold' });
  c.addSpacer();
  if (venc) etiqueta(c, peq ? String(venc) : `${venc} vencida${venc > 1 ? 's' : ''}`, COL.vencida);
  if (deHoy) etiqueta(c, peq ? String(deHoy) : `${deHoy} hoy`, COL.accent);
  w.addSpacer(peq ? 5 : 6);
  const mañana = (d => { d.setDate(d.getDate() + 1); return dayKey(d); })(new Date());
  const tHoy = turnoDia(datos, hoy()), tMañana = turnoDia(datos, mañana);
  // En el mediano, una línea (el de hoy o, si no hay, el de mañana); en el grande, los dos, uno por línea
  const lt = [['Hoy', tHoy], ['Mañana', tMañana]].filter(([, x]) => x).slice(0, grande ? 2 : 1);
  if (!peq && lt.length) {
    for (const [n, x] of lt) {
      const ft = w.addStack(); ft.centerAlignContent(); ft.spacing = 5;
      punto(ft, new Color(x.color), 7);
      texto(ft, `${n}: ${x.nombre} · ${horasTurno(x)}`, { size: grande ? 12 : 11, color: COL.muted });
      w.addSpacer(2);
    }
    w.addSpacer(3);
  }
  if (!total) { w.addSpacer(); texto(w, 'Nada pendiente.', { size: 13, color: COL.muted, lineas: 2 }); w.addSpacer(); return w; }
  const max = { small: 5, medium: 5, large: 13, extraLarge: 13 }[fam] || 5, size = peq ? 11.5 : grande ? 13 : 12;
  let puestas = 0;
  for (const [nombre, color, l] of grupos) {
    if (puestas >= max) break;
    if (grande) { texto(w, nombre.toUpperCase(), { size: 10, peso: 'semibold', color }); w.addSpacer(2); }
    for (const t of l) {
      if (puestas >= max) break;
      const fila = w.addStack(); fila.centerAlignContent(); fila.spacing = peq ? 5 : 6;
      // Marca de color a la izquierda: rojo vencida, índigo hoy; si no, gris
      const barra = fila.addStack(); barra.size = new Size(3, size + 3); barra.cornerRadius = 1.5;
      barra.backgroundColor = t.fecha && t.fecha < hoy() ? COL.vencida : t.fecha === hoy() ? COL.accent : COL.muted;
      texto(fila, `${icono(t) ? icono(t) + ' ' : ''}${t.titulo}`, { size });
      fila.addSpacer();
      if (t.fecha) texto(fila, cuando(t.fecha), { size: size - 1.5, peso: t.fecha <= hoy() ? 'semibold' : 'regular', color: t.fecha < hoy() ? COL.vencida : t.fecha === hoy() ? COL.accent : COL.muted });
      w.addSpacer(grande ? 4 : 3);
      puestas++;
    }
    if (grande) w.addSpacer(4);
  }
  if (total > puestas) texto(w, `y ${total - puestas} más`, { size: 10.5, color: COL.muted });
  w.addSpacer();
  return w;
}
// Pastilla de color con texto (cabecera del widget de tareas)
function etiqueta(st, s, color) {
  const e = st.addStack(); e.backgroundColor = color; e.cornerRadius = 8; e.setPadding(2, 7, 2, 7);
  texto(e, s, { size: 11, peso: 'semibold', color: COL.blanco });
  return e;
}

// La rejilla del mes se dibuja como imagen (DrawContext): así los números se ven siempre, en cualquier tamaño.
// Colores fijos según el modo (claro u oscuro) del iPhone al dibujarla; el widget se redibuja cada 15 min.
const HEX = {
  claro: { card: '#fbfaff', text: '#23213a', muted: '#8a879c', line: '#e1dfec', accent: '#6c63d9', planBg: '#dbe6fb' },
  oscuro: { card: '#1f1d2c', text: '#ecebf3', muted: '#8e8ba3', line: '#2d2b3d', accent: '#7c74e6', planBg: '#24304a' },
  fijo: { nac: '#e2555e', ok: '#3fae8c', pend: '#f0c541', plan: '#5b8def', otro: '#a99ff0', blanco: '#ffffff', oscuro: '#23213a' },
};
const esOscuro = () => { if (TEMA) return TEMA === 'oscuro'; try { return Device.isUsingDarkAppearance(); } catch (e) { return false; } };
function imagenMes(datos, y, m, ancho, alto) {
  const P = { ...(esOscuro() ? HEX.oscuro : HEX.claro), ...HEX.fijo };
  const col = (hex, a = 1) => new Color(hex, a);
  const first = new Date(y, m, 1), pad = (first.getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate();
  const filas = Math.ceil((pad + n) / 7), h = hoy();
  const cabH = Math.max(9, Math.round(alto * 0.07)), gap = Math.max(2, Math.round(Math.min(ancho, alto) / 70));
  const lado = Math.floor(Math.min((ancho - gap * 6) / 7, (alto - cabH - gap * filas) / filas));
  const x0 = Math.floor((ancho - (lado * 7 + gap * 6)) / 2), r = Math.round(lado * 0.26);
  const ctx = new DrawContext(); ctx.size = new Size(ancho, alto); ctx.opaque = false; ctx.respectScreenScale = true;
  // Letras de los días
  ctx.setFont(Font.mediumSystemFont(Math.max(7, Math.round(cabH * 0.85)))); ctx.setTextColor(col(P.muted)); ctx.setTextAlignedCenter();
  ['L', 'M', 'X', 'J', 'V', 'S', 'D'].forEach((x, i) => ctx.drawTextInRect(x, new Rect(x0 + i * (lado + gap), 0, lado, cabH + 2)));
  const fs = Math.max(7, Math.round(lado * 0.45));
  for (let f = 0; f < filas; f++) for (let c = 0; c < 7; c++) {
    const d = new Date(y, m, f * 7 + c - pad + 1), k = dayKey(d), otro = d.getMonth() !== m; // días del mes anterior y siguiente, apagados
    const info = infoDia(datos, k), a = otro ? 0.35 : 1;
    const rx = x0 + c * (lado + gap), ry = cabH + gap + f * (lado + gap), rect = new Rect(rx, ry, lado, lado);
    const fondo = { nac: P.nac, ok: P.ok, pend: P.pend, plan: P.planBg, fin: P.line, aotro: P.otro }[info.cls] || P.card;
    const caja = new Path(); caja.addRoundedRect(rect, r, r);
    ctx.addPath(caja); ctx.setFillColor(col(info.medio ? P.card : fondo, a)); ctx.fillPath();
    if (info.medio) { // medio día: media celda en diagonal, como en la app
      const tri = new Path(); tri.move(new Point(rx, ry)); tri.addLine(new Point(rx + lado, ry)); tri.addLine(new Point(rx, ry + lado)); tri.closeSubpath();
      ctx.addPath(tri); ctx.setFillColor(col(fondo, a)); ctx.fillPath();
    }
    if (info.cls === 'plan') { ctx.addPath(caja); ctx.setStrokeColor(col(P.plan, a)); ctx.setLineWidth(1.5); ctx.strokePath(); }
    const texto = info.medio ? P.text : info.cls === 'nac' || info.cls === 'ok' ? P.blanco : info.cls === 'pend' || info.cls === 'aotro' ? P.oscuro : info.cls === 'fin' ? P.muted : P.text;
    ctx.setFont(k === h ? Font.boldSystemFont(fs) : Font.mediumSystemFont(fs)); ctx.setTextColor(col(texto, a)); ctx.setTextAlignedCenter();
    const tu = turnoDia(datos, k); // franja abajo del color del área del turno
    if (tu) { const bh = Math.max(2, lado * 0.12), bar = new Path(); bar.addRoundedRect(new Rect(rx + lado * 0.15, ry + lado - bh - lado * 0.06, lado * 0.7, bh), bh / 2, bh / 2); ctx.addPath(bar); ctx.setFillColor(col(tu.color, a)); ctx.fillPath(); }
    const conPunto = info.tareas && lado >= 15;
    ctx.drawTextInRect(String(d.getDate()), new Rect(rx, ry + (lado - fs * 1.25) / 2 - (conPunto ? lado * 0.08 : 0), lado, fs * 1.3));
    if (conPunto) { const p = Math.max(3, lado * 0.13); ctx.setFillColor(col(info.cls === 'nac' || info.cls === 'ok' ? P.blanco : P.accent, a)); ctx.fillEllipse(new Rect(rx + (lado - p) / 2, ry + lado * 0.74, p, p)); }
    if (k === h) { const i = Math.max(1.5, lado * 0.06); ctx.setStrokeColor(col(P.text)); ctx.setLineWidth(Math.max(1.5, lado * 0.06)); ctx.strokeEllipse(new Rect(rx + i, ry + i, lado - 2 * i, lado - 2 * i)); }
  }
  return ctx.getImage();
}
function rejillaMes(st, datos, y, m, ancho, alto) {
  const img = st.addImage(imagenMes(datos, y, m, Math.round(ancho), Math.round(alto)));
  img.imageSize = new Size(Math.round(ancho), Math.round(alto));
  return img;
}
// Clase del día de una tarea para el color de su punto: la de la celda, salvo días normales y fines de semana ('tarea')
const claseTarea = (datos, f) => { const c = infoDia(datos, f).cls; return ['nac', 'ok', 'pend', 'plan', 'aotro'].includes(c) ? c : 'tarea'; };
const COL_DIA = () => ({ nac: COL.nac, ok: COL.ok, pend: COL.pend, plan: COL.plan, aotro: COL.otro });
// Lo que hay en ese mes para el lado del calendario: las tareas con fecha desde hoy (los días libres y festivos ya se ven por su color)
function proximos(datos, y, m) {
  const h = hoy(), ini = dayKey(new Date(y, m, 1)), fin = dayKey(new Date(y, m + 1, 0)), desde = h > ini ? h : ini, out = [];
  // El punto lleva el color del día (pedido, aprobado, festivo…); en un día normal o fin de semana, el de Nora
  for (const t of datos.tareas || []) if (t.estado !== 'hecha' && t.fecha && t.fecha >= desde && t.fecha <= fin) { const k = claseTarea(datos, t.fecha); out.push({ f: t.fecha, t: `${icono(t) ? icono(t) + ' ' : ''}${t.titulo}`, c: COL_DIA()[k] || COL.accent, k }); }
  for (const { t, f } of previstas(datos, y, m)) { const k = claseTarea(datos, f); out.push({ f, t: `${icono(t) ? icono(t) + ' ' : ''}${t.titulo}`, c: COL_DIA()[k] || COL.accent, k }); }
  // Las vencidas, aunque sean de otro mes: primero y en rojo fuerte
  for (const t of datos.tareas || []) if (t.estado !== 'hecha' && t.fecha && t.fecha < h) out.push({ f: t.fecha, t: `${icono(t) ? icono(t) + ' ' : ''}${t.titulo}`, c: COL.vencida, k: 'vencida', venc: true });
  return out.sort((a, b) => a.f.localeCompare(b.f));
}
// Una línea de la lista: punto, día (aparte y en gris; en rojo si está vencida) y el nombre
function filaProximo(st, x, size, conMes) {
  const r = st.addStack(); r.centerAlignContent(); r.spacing = 6;
  punto(r, x.c, size < 12 ? 6 : 7);
  const f = r.addStack(); f.size = new Size(conMes || x.f.slice(0, 7) !== hoy().slice(0, 7) ? size * 3 : size * 1.5, 0);
  texto(f, conMes || x.f.slice(0, 7) !== hoy().slice(0, 7) ? `${x.f.slice(8)}/${x.f.slice(5, 7)}` : x.f.slice(8), { size, peso: 'semibold', color: x.venc ? COL.vencida : COL.muted });
  texto(r, x.t, { size });
  r.addSpacer();
  return r;
}
// Al tocarlo se abre Scriptable con el calendario a pantalla completa, donde se puede cambiar de mes
const URL_MES = 'scriptable:///run/Nora?vista=mes';
function widgetMes(datos, fam) {
  const w = new ListWidget(); w.backgroundColor = COL.bg; w.url = URL_MES;
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const [W, H] = TAM[fam] || TAM.medium;
  if (fam === 'small') {
    w.setPadding(9, 9, 9, 9);
    const t = w.addStack(); texto(t, MESES[m], { size: 12, peso: 'bold', color: COL.accent }); t.addSpacer();
    w.addSpacer(3);
    rejillaMes(w, datos, y, m, W - 18, H - 18 - 18);
    return w;
  }
  if (fam === 'medium') {
    w.setPadding(11, 12, 11, 12);
    const fila = w.addStack(); fila.spacing = 12;
    rejillaMes(fila, datos, y, m, 168, H - 22);
    const der = fila.addStack(); der.layoutVertically();
    const t = der.addStack(); texto(t, MESES[m], { size: 15, peso: 'bold' }); t.addSpacer(4); texto(t, String(y), { size: 15, peso: 'bold', color: COL.accent });
    der.addSpacer(6);
    const l = proximos(datos, y, m);
    if (!l.length) texto(der, 'Nada más este mes.', { size: 12, color: COL.muted });
    for (const x of l.slice(0, 5)) { filaProximo(der, x, 11, false); der.addSpacer(3); }
    if (l.length > 5) texto(der, `y ${l.length - 5} más`, { size: 10, color: COL.muted });
    der.addSpacer();
    return w;
  }
  w.setPadding(14, 14, 12, 14);
  const t = w.addStack(); t.centerAlignContent(); texto(t, MESES[m], { size: 18, peso: 'bold' }); t.addSpacer(5); texto(t, String(y), { size: 18, peso: 'bold', color: COL.accent });
  w.addSpacer(8);
  rejillaMes(w, datos, y, m, W - 28, 250);
  w.addSpacer(8);
  const l = proximos(datos, y, m);
  for (const x of l.slice(0, 3)) { filaProximo(w, x, 12, true); w.addSpacer(3); }
  if (!l.length) texto(w, 'Nada más este mes.', { size: 12, color: COL.muted });
  w.addSpacer();
  return w;
}

// Calendario a pantalla completa en Scriptable (al tocar el widget del mes): ‹ › cambian de mes, deslizar también.
function htmlCalendario(datos) {
  const meses = {};
  const d0 = new Date(); d0.setDate(1);
  for (let i = -12; i <= 24; i++) {
    const d = new Date(d0.getFullYear(), d0.getMonth() + i, 1), y = d.getFullYear(), m = d.getMonth();
    const pad = (d.getDay() + 6) % 7, filas = Math.ceil((pad + new Date(y, m + 1, 0).getDate()) / 7), dias = [];
    for (let j = 0; j < filas * 7; j++) { const x = new Date(y, m, j - pad + 1), k = dayKey(x), inf = infoDia(datos, k); dias.push([x.getDate(), x.getMonth() !== m ? 1 : 0, inf.cls, inf.medio ? 1 : 0, inf.tareas, k, turnoDia(datos, k)?.color || 0]); }
    meses[`${y}-${m}`] = { t: `${MESES[m]} <b>${y}</b>`, dias, l: proximosTodo(datos, y, m) };
  }
  const json = JSON.stringify({ meses, hoy: hoy(), y: d0.getFullYear(), m: d0.getMonth() }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>
:root{--bg:#f2f1f7;--card:#fbfaff;--text:#23213a;--muted:#8a879c;--line:#e1dfec;--accent:#6c63d9;--planbg:#dbe6fb}
@media(prefers-color-scheme:dark){:root{--bg:#15141f;--card:#1f1d2c;--text:#ecebf3;--muted:#8e8ba3;--line:#2d2b3d;--accent:#7c74e6;--planbg:#24304a}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}body{margin:0;padding:18px 16px 40px;background:var(--bg);color:var(--text);font:15px -apple-system,system-ui,sans-serif}
.nav{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.nav button{background:var(--card);border:1px solid var(--line);color:var(--text);width:44px;height:44px;border-radius:12px;font-size:22px}
h1{font:600 22px Georgia,serif;margin:0}h1 b{color:var(--accent);font-weight:600}
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}.h{font-size:11px;color:var(--muted);text-align:center}
.d{aspect-ratio:1;border-radius:10px;display:grid;place-items:center;font-size:15px;position:relative;background:var(--card);border:1px solid var(--line)}
.d.o{opacity:.35}.fin{background:var(--line);border-color:transparent;color:var(--muted)}.nac{background:#e2555e;border-color:transparent;color:#fff}
.ok{background:#3fae8c;border-color:transparent;color:#fff}.pend{background:#f0c541;border-color:transparent;color:#23213a}.plan{background:var(--planbg);border:2px dashed #5b8def}
.aotro{background:#a99ff0;border-color:transparent;color:#23213a}.medio.ok{background:linear-gradient(135deg,#3fae8c 50%,var(--card) 50%);color:var(--text)}.medio.pend{background:linear-gradient(135deg,#f0c541 50%,var(--card) 50%);color:var(--text)}
.hoy::after{content:"";position:absolute;inset:3px;border:2px solid var(--text);border-radius:50%}.t::before{content:"";position:absolute;bottom:4px;width:5px;height:5px;border-radius:50%;background:var(--accent)}
.nac.t::before,.ok.t::before{background:#fff}
.l{margin-top:18px}.r{display:flex;gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid var(--line)}.p{width:9px;height:9px;border-radius:50%;flex:none}.f{color:var(--muted);font-size:13px;width:44px;flex:none}
.vacio{color:var(--muted);font-size:14px;padding:10px 0}
</style></head><body>
<div class="nav"><button id="a">‹</button><h1 id="t"></h1><button id="s">›</button></div>
<div class="cal" id="c"></div><div class="l" id="l"></div>
<script>
const D=${json};let y=D.y,m=D.m;const C={nac:'#e2555e',ok:'#3fae8c',pend:'#f0c541',plan:'#5b8def',aotro:'#a99ff0',tarea:'var(--accent)',vencida:'#e0161d'};
function pinta(){const k=y+'-'+m,M=D.meses[k];if(!M)return;document.getElementById('t').innerHTML=M.t;
document.getElementById('c').innerHTML=['L','M','X','J','V','S','D'].map(x=>'<div class="h">'+x+'</div>').join('')+M.dias.map(([n,o,c,me,ta,f,tc])=>'<div class="d '+c+(me?' medio':'')+(o?' o':'')+(f===D.hoy?' hoy':'')+(ta?' t':'')+'"'+(tc?' style="box-shadow:inset 0 -4px 0 '+tc+'"':'')+'>'+n+'</div>').join('');
document.getElementById('l').innerHTML=M.l.length?M.l.map(x=>'<div class="r"><span class="p" style="background:'+C[x.k]+'"></span><span class="f">'+x.f.slice(8)+'/'+x.f.slice(5,7)+'</span><span>'+x.t.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</span></div>').join(''):'<div class="vacio">Nada este mes.</div>';}
function mover(n){const d=new Date(y,m+n,1);if(!D.meses[d.getFullYear()+'-'+d.getMonth()])return;y=d.getFullYear();m=d.getMonth();pinta();}
document.getElementById('a').onclick=()=>mover(-1);document.getElementById('s').onclick=()=>mover(1);document.getElementById('t').onclick=()=>{y=D.y;m=D.m;pinta();};
let sx=null;addEventListener('touchstart',e=>sx=e.touches[0].clientX,{passive:true});addEventListener('touchend',e=>{if(sx===null)return;const dx=e.changedTouches[0].clientX-sx;sx=null;if(Math.abs(dx)>60)mover(dx<0?1:-1);},{passive:true});
pinta();
</script></body></html>`;
}
// Para el calendario a pantalla completa: todo lo del mes (no solo desde hoy)
function proximosTodo(datos, y, m) {
  const ini = dayKey(new Date(y, m, 1)), fin = dayKey(new Date(y, m + 1, 0)), out = [];
  for (const a of datos.trabajo?.ausencias || []) {
    const hasta = a.hasta || a.desde;
    if (hasta < ini || a.desde > fin) continue;
    out.push({ f: a.desde < ini ? ini : a.desde, t: a.tipo === 'festivo' ? (a.nombre || 'Festivo') : (a.nombre || { vacaciones: 'Vacaciones', asuntos_propios: 'Libre disposición' }[a.tipo] || 'Otro'), k: a.tipo === 'festivo' ? 'nac' : CLASE[estadoReal(a)] || 'ok' });
  }
  for (const t of datos.tareas || []) if (t.estado !== 'hecha' && t.fecha && t.fecha >= ini && t.fecha <= fin) out.push({ f: t.fecha, t: `${icono(t) ? icono(t) + ' ' : ''}${t.titulo}`, k: t.fecha < hoy() ? 'vencida' : claseTarea(datos, t.fecha) });
  for (const { t, f } of previstas(datos, y, m)) out.push({ f, t: `${icono(t) ? icono(t) + ' ' : ''}${t.titulo}`, k: claseTarea(datos, f) });
  return out.sort((a, b) => a.f.localeCompare(b.f));
}

// Pantalla de bloqueo (solo tareas): rectangular (3 líneas), circular (número) y en línea
function widgetBloqueo(datos, fam) {
  const w = new ListWidget(); w.url = URL_TAREAS;
  const grupos = gruposTareas(datos), l = grupos.flatMap(g => g[2]);
  const venc = grupos.find(g => g[0] === 'Vencidas')?.[2].length || 0, deHoy = grupos.find(g => g[0] === 'Hoy')?.[2].length || 0;
  if (fam === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
    const a = s.addStack(); a.addSpacer(); texto(a, String(deHoy + venc), { size: 22, peso: 'bold', color: Color.white() }); a.addSpacer();
    const b = s.addStack(); b.addSpacer(); texto(b, 'Nora', { size: 9, color: Color.white() }); b.addSpacer();
    return w;
  }
  if (fam === 'accessoryInline') { texto(w, l.length ? `${deHoy} hoy${venc ? ` · ${venc} vencida${venc > 1 ? 's' : ''}` : ''} · ${l[0].titulo}` : 'Nora: nada para hoy', { color: Color.white() }); return w; }
  texto(w, `Nora · ${deHoy} hoy${venc ? ` · ${venc} venc.` : ''}`, { size: 12, peso: 'semibold', color: Color.white() });
  for (const t of l.slice(0, 2)) texto(w, `• ${t.titulo}`, { size: 12, color: Color.white() });
  if (!l.length) texto(w, 'Nada para esta semana.', { size: 12, color: Color.white() });
  return w;
}

function widgetAviso(msg) {
  const w = new ListWidget(); w.backgroundColor = COL.bg; w.setPadding(14, 14, 14, 14);
  texto(w, 'Nora', { size: 15, peso: 'bold' }); w.addSpacer(6);
  texto(w, msg, { size: 12, color: COL.muted, lineas: 4 });
  return w;
}

// ---------- Gasto rápido (desde Atajos o la pantalla de bloqueo) ----------
// scriptable:///run/Nora?accion=gasto → importe y nota, categoría y (si hay varias) cuenta, y lo apunta directamente
// en savey-data (datos.json), como un gasto más: Nora (Gastos) lo recibe al sincronizar.
// Usa otro token (savey-data, Contents: lectura y escritura), también solo en el llavero del iPhone.
const CLAVE_SAVEY = 'nora.savey.config';
const leerSavey = () => { try { return Keychain.contains(CLAVE_SAVEY) ? JSON.parse(Keychain.get(CLAVE_SAVEY)) : null; } catch (e) { return null; } };
async function configurarSavey(previa) {
  const a = new Alert();
  a.title = 'Gasto rápido';
  a.message = 'Para apuntar gastos hace falta un token de GitHub de savey-data con Contents: Read and write. Se guarda solo en el llavero de este iPhone.';
  a.addTextField('Usuario de GitHub', previa?.owner || leerConfig()?.owner || 'honoriux');
  a.addTextField('Repositorio', previa?.repo || 'savey-data');
  a.addSecureTextField('Token (github_pat_…)', '');
  a.addAction('Guardar'); a.addCancelAction('Cancelar');
  if (await a.presentAlert() === -1) return previa;
  const cfg = { owner: a.textFieldValue(0).trim(), repo: a.textFieldValue(1).trim(), token: a.textFieldValue(2).trim() || previa?.token || '' };
  Keychain.set(CLAVE_SAVEY, JSON.stringify(cfg));
  return cfg;
}
async function aviso(titulo, msg) { const a = new Alert(); a.title = titulo; a.message = msg; a.addAction('Vale'); await a.presentAlert(); }
const uidGasto = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const euros = c => (c / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
async function gastoRapido() {
  let cfg = leerSavey();
  if (!cfg) cfg = await configurarSavey(null);
  if (!cfg?.token) return;
  const { leer, guardar } = saveyApi(cfg);
  let actual;
  try { actual = await leer(); } catch (e) { return aviso('No se ha podido leer Savey', e.message); }

  // 1) Importe y nota
  const a = new Alert(); a.title = 'Nuevo gasto';
  const imp = a.addTextField('Importe (€)', ''); imp.setDecimalPadKeyboard();
  a.addTextField('Nota (opcional)', '');
  a.addAction('Siguiente'); a.addCancelAction('Cancelar');
  if (await a.presentAlert() === -1) return;
  const cents = Math.round(parseFloat(a.textFieldValue(0).replace(/\s/g, '').replace(',', '.')) * 100);
  if (!(cents > 0)) return aviso('Importe no válido', 'Escribe el importe, por ejemplo 12,50.');
  const nota = a.textFieldValue(1).trim();

  // 2) Categoría (las de gasto, en el orden de Savey, sin las ocultas)
  const cats = actual.d.categories.map((c, i) => [c, i]).filter(([c]) => c.type === 'expense' && !c.hidden).sort((a, b) => (a[0].orden ?? 1000 + a[1]) - (b[0].orden ?? 1000 + b[1])).map(([c]) => c); // el orden de Nora
  const s = new Alert(); s.title = euros(cents); s.message = '¿En qué?';
  cats.forEach(c => s.addAction(`${c.icon || '❔'} ${c.name}`)); s.addCancelAction('Cancelar');
  const ic = await s.presentSheet();
  if (ic === -1) return;
  const cat = cats[ic];

  // 3) Cuenta: si solo hay una tuya, esa; si no, se elige (la última usada, primero)
  const mias = actual.d.accounts.map((a, i) => [a, i]).filter(([a]) => a.personal !== false).sort((x, y) => (x[0].orden ?? 1000 + x[1]) - (y[0].orden ?? 1000 + y[1])).map(([a]) => a); // el orden de Nora
  let ultima = null; try { ultima = Keychain.contains('nora.savey.cuenta') ? Keychain.get('nora.savey.cuenta') : null; } catch (e) { }
  let acc = mias.length === 1 ? mias[0] : null;
  if (!acc) {
    const orden = [...mias].sort((x, y) => (y.id === ultima) - (x.id === ultima));
    const c = new Alert(); c.title = `${euros(cents)} · ${cat.icon || ''} ${cat.name}`; c.message = '¿Con qué cuenta?';
    orden.forEach(x => c.addAction(`${x.icon || '💳'} ${x.name}`)); c.addCancelAction('Cancelar');
    const i = await c.presentSheet();
    if (i === -1) return;
    acc = orden[i];
  }

  // 4) Guardar en savey-data
  guardarCategorias(actual.d);
  const res = await guardar(actual, { id: uidGasto(), type: 'expense', amount: cents, cat: cat.id, acc: acc.id, to: null, note: nota, date: new Date().toISOString(), u: Date.now() });
  if (res === true) return aviso('Apuntado ✓', `${euros(cents)} · ${cat.icon || ''} ${cat.name}${nota ? ` · ${nota}` : ''}\n${acc.icon || ''} ${acc.name}`);
  return aviso('No se ha podido guardar', res);
}

// ---------- Gasto rápido con las ventanas de Atajos (sin abrir Scriptable) ----------
// En Atajos, acción «Ejecutar script» de Scriptable (script Nora, sin «Ejecutar en la app»):
//  - parámetro «categorias» → todas las categorías de gasto en el orden de Savey (se cambia en Gastos → ☰ → Categorías),
//    una por línea («🛒 Supermercado»…), para «Dividir texto» + «Elegir de la lista»; «frecuentes» → las 8 más usadas. Salen al momento de la copia del iPhone (se refresca en
//    cada gasto); la primera vez, de GitHub.
//  - parámetro = diccionario { importe, categoria, nota } → apunta el gasto (cuenta: la última usada o la tuya única)
//    y devuelve el texto «Apuntado ✓ …» para mostrarlo en una notificación.
const cacheCats = fm.joinPath(fm.documentsDirectory(), 'nora-categorias.json');
const nombreCat = c => `${c.icon || '❔'} ${c.name}`;
// Se guardan todas (en el orden de Savey) y las más usadas en gastos de los últimos 6 meses (MAX_FRECUENTES; si hay
// pocas usadas, se completa con las primeras de Savey)
const MAX_FRECUENTES = 8;
function guardarCategorias(d) {
  try {
    const todas = d.categories.map((c, i) => [c, i]).filter(([c]) => c.type === 'expense' && !c.hidden).sort((a, b) => (a[0].orden ?? 1000 + a[1]) - (b[0].orden ?? 1000 + b[1])).map(([c]) => c); // el orden de Nora
    const desde = new Date(Date.now() - 183 * 864e5).toISOString(), usos = {};
    for (const x of d.transactions) if (x.type === 'expense' && x.date >= desde && x.cat) usos[x.cat] = (usos[x.cat] || 0) + 1;
    const frec = todas.filter(c => usos[c.id]).sort((a, b) => usos[b.id] - usos[a.id]).slice(0, MAX_FRECUENTES);
    for (const c of todas) if (frec.length < MAX_FRECUENTES && !frec.includes(c)) frec.push(c);
    fm.writeString(cacheCats, JSON.stringify({ todas: todas.map(nombreCat), frecuentes: frec.map(nombreCat) }));
  } catch (e) { }
}
// Para «Elegir de la lista» de Atajos: una categoría por línea (con «Dividir texto» en el atajo); así se ve el nombre
// y no un número delante (una lista devuelta tal cual le llega a Atajos como diccionario 0, 1, 2…)
function listaCategorias(cual) {
  const c = JSON.parse(fm.readString(cacheCats));
  return (Array.isArray(c) ? c.map(x => x.n) : c[cual === 'frecuentes' ? 'frecuentes' : 'todas']).join('\n');
}
async function gastoAtajo(param) {
  const cfg = leerSavey();
  if (!cfg?.token) return 'Falta configurar el gasto rápido: abre Scriptable, ejecuta Nora → Configurar el gasto rápido.';
  const api = saveyApi(cfg);
  if (param === 'categorias' || param === 'todas' || param === 'frecuentes') {
    // Al momento, de la copia del iPhone (se refresca cada vez que se apunta un gasto); la primera vez, de GitHub
    if (fm.fileExists(cacheCats)) { try { const c = JSON.parse(fm.readString(cacheCats)); if (!Array.isArray(c)) return listaCategorias(param); } catch (e) { } }
    try { const { d } = await api.leer(6); guardarCategorias(d); return listaCategorias(param); }
    catch (e) { if (fm.fileExists(cacheCats)) { const c = JSON.parse(fm.readString(cacheCats)); if (!Array.isArray(c)) return listaCategorias(param); } return `Error: ${e.message}`; }
  }
  const p = typeof param === 'string' ? (() => { try { return JSON.parse(param); } catch (e) { return {}; } })() : param || {};
  const cents = Math.round(parseFloat(String(p.importe ?? '').replace(/\s/g, '').replace(',', '.')) * 100);
  if (!(cents > 0)) return 'No apuntado: falta el importe.';
  let actual;
  try { actual = await api.leer(); } catch (e) { return `No apuntado: ${e.message}`; }
  guardarCategorias(actual.d);
  const nombre = String(p.categoria || '').trim();
  const cat = actual.d.categories.find(c => c.type === 'expense' && (nombreCat(c) === nombre || c.name === nombre)) ;
  if (!cat) return `No apuntado: no encuentro la categoría «${nombre}».`;
  const mias = actual.d.accounts.filter(x => x.personal !== false);
  let ultima = null; try { ultima = Keychain.contains('nora.savey.cuenta') ? Keychain.get('nora.savey.cuenta') : null; } catch (e) { }
  const acc = mias.find(x => x.id === ultima) || mias[0];
  if (!acc) return 'No apuntado: no hay ninguna cuenta.';
  const nota = String(p.nota || '').trim();
  const r = await api.guardar(actual, { id: uidGasto(), type: 'expense', amount: cents, cat: cat.id, acc: acc.id, to: null, note: nota, date: new Date().toISOString(), u: Date.now() });
  return r === true ? `Apuntado ✓ ${euros(cents)} · ${nombreCat(cat)}${nota ? ' · ' + nota : ''} (${acc.name})` : `No apuntado: ${r}`;
}
// Lectura y escritura de datos.json de savey-data (con su sha; si otro dispositivo guardó a la vez, se repite)
function saveyApi(cfg) {
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/datos.json`;
  const cab = accept => ({ Authorization: `Bearer ${cfg.token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' });
  async function leer(espera = 20) { // segundos como mucho por petición
    const m = new Request(url); m.headers = cab('application/vnd.github+json'); m.timeoutInterval = espera;
    const meta = await m.loadJSON();
    if (m.response.statusCode !== 200) throw new Error(m.response.statusCode === 404 ? 'No se encuentra savey-data (revisa usuario, repositorio y token).' : `GitHub ${m.response.statusCode}: revisa el token.`);
    // Una sola petición: hasta 1 MB, GitHub manda el contenido en base64 junto al sha; si no viene, se pide aparte
    let texto = null;
    if (meta.encoding === 'base64' && meta.content) {
      try { // solo si vuelve a dar exactamente los mismos bytes (así un fallo de codificación no estropea nada al guardar)
        const b64 = meta.content.replace(/\s/g, ''), s = Data.fromBase64String(b64).toRawString();
        if (s && Data.fromString(s).toBase64String() === b64) texto = s;
      } catch (e) { }
    }
    if (!texto) { const q = new Request(url); q.headers = cab('application/vnd.github.raw+json'); q.timeoutInterval = espera; texto = await q.loadString(); }
    const d = JSON.parse(texto);
    if (!Array.isArray(d.transactions) || !Array.isArray(d.categories)) throw new Error('Ese datos.json no es de Savey.');
    return { sha: meta.sha, d };
  }
  async function guardar(actual, tx) {
    for (let intento = 0; intento < 4; intento++) {
      if (intento) { try { actual = await leer(); } catch (e) { return e.message; } }
      const d = { ...actual.d, transactions: [...actual.d.transactions, tx] };
      const p = new Request(url); p.method = 'PUT';
      p.headers = { ...cab('application/vnd.github+json'), 'Content-Type': 'application/json' };
      p.body = JSON.stringify({ message: 'Gasto rápido desde el iPhone (Scriptable)', content: Data.fromString(JSON.stringify(d)).toBase64String(), sha: actual.sha });
      await p.loadString();
      const st = p.response.statusCode;
      if (st === 200 || st === 201) { try { Keychain.set('nora.savey.cuenta', tx.acc); } catch (e) { } return true; }
      if (st !== 409 && st !== 422) return `GitHub ${st}. Revisa que el token tenga permiso de escritura en savey-data.`;
    }
    return 'otro dispositivo estaba guardando a la vez; inténtalo otra vez.';
  }
  return { leer, guardar };
}

// Lista completa de tareas pendientes a pantalla completa, por fecha como en Nora
// (sin fecha arriba; cumpleaños lejanos plegados al final). Solo lectura: para cambiar algo, en Nora.
function htmlTareas(datos) {
  const h = hoy(), fs = finSemana(), esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const pend = (datos.tareas || []).filter(t => t.estado !== 'hecha').sort(porTarea);
  const fila = t => ({ c: t.tipo === 'cumple' && !enAviso(t),
    h: `<span class="tit">${esc(`${icono(t) ? icono(t) + ' ' : ''}${t.titulo}`)}</span>${t.fecha ? `<span class="f ${t.fecha < h ? 'v' : t.fecha === h ? 'h' : ''}">${t.fecha < h ? cuando(t.fecha) : t.fecha === h ? 'hoy' : cuando(t.fecha) + (diasHasta(t.fecha) >= 7 && t.fecha.slice(0, 4) !== h.slice(0, 4) ? '/' + t.fecha.slice(2, 4) : '')}</span>` : ''}` });
  const grupos = [['Sin fecha', l => l.filter(t => !t.fecha)], ['Vencidas', l => l.filter(t => t.fecha && t.fecha < h)], ['Hoy', l => l.filter(t => t.fecha === h)],
    ['Esta semana', l => l.filter(t => t.fecha && t.fecha > h && t.fecha <= fs)], ['Más adelante', l => l.filter(t => t.fecha && t.fecha > fs)]]
    .map(([n, f]) => [n, f(pend.filter(t => t.tipo !== 'cumple' || enAviso(t))).map(fila)]).concat([['🎂 Cumpleaños', pend.filter(t => t.tipo === 'cumple' && !enAviso(t)).map(fila)]]);
  const json = JSON.stringify(grupos).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>
:root{--bg:#f2f1f7;--card:#fbfaff;--text:#23213a;--muted:#8a879c;--line:#e1dfec;--accent:#6c63d9;--red:#e0605f;--warn:#f2b84b;--venc:#e0161d}
@media(prefers-color-scheme:dark){:root{--bg:#15141f;--card:#1f1d2c;--text:#ecebf3;--muted:#8e8ba3;--line:#2d2b3d;--accent:#7c74e6;--red:#ef7d7d}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}body{margin:0;padding:18px 16px 40px;background:var(--bg);color:var(--text);font:16px -apple-system,system-ui,sans-serif}
h1{font:600 24px Georgia,serif;margin:0 0 12px}.seg{display:flex;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:3px;margin-bottom:10px}
.seg button{flex:1;border:0;background:none;color:var(--text);padding:8px 0;border-radius:9px;font-size:14px}.seg button.on{background:var(--accent);color:#fff}
.g{color:var(--muted);font-size:13px;margin:16px 0 4px}.r{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}
.b{width:4px;align-self:stretch;border-radius:2px;flex:none}.tit{flex:1;min-width:0}.f{color:var(--muted);font-size:13px;flex:none}.f.v{color:var(--venc);font-weight:600}.f.h{color:var(--accent);font-weight:600}
.pl{background:none;border:0;color:var(--muted);font-size:14px;padding:14px 0 4px}.vacio{color:var(--muted);padding:20px 0}
</style></head><body><h1>Tareas</h1>
<div id="l"></div>
<script>
const G=${json};let cumples=false;
function pinta(){let h='';for(const [n,l] of G){const x=l.filter(t=>!t.c||n.startsWith('🎂'));if(!x.length)continue;
 if(n.startsWith('🎂')){h+='<button class="pl" id="cu">'+(cumples?'▾':'▸')+' '+n+' ('+x.length+')</button>';if(!cumples)continue;}else h+='<div class="g">'+n+'</div>';
 h+=x.map(t=>'<div class="r"><span class="b" style="background:'+(t.h.includes('f v')?'var(--venc)':t.h.includes('f h')?'var(--accent)':'var(--muted)')+'"></span>'+t.h+'</div>').join('');}
 document.getElementById('l').innerHTML=h||'<div class="vacio">Nada pendiente.</div>';const cu=document.getElementById('cu');if(cu)cu.onclick=()=>{cumples=!cumples;pinta();};}
pinta();
</script></body></html>`;
}
async function verTareas(cfg) {
  const { datos, error } = await cargarDatos(cfg);
  if (!datos) { const e = new Alert(); e.title = 'No se ha podido leer'; e.message = error; e.addAction('Vale'); await e.presentAlert(); return; }
  const wv = new WebView(); await wv.loadHTML(htmlTareas(datos)); await wv.present(true);
}
async function verCalendario(cfg) {
  const { datos, error } = await cargarDatos(cfg);
  if (!datos) { const e = new Alert(); e.title = 'No se ha podido leer'; e.message = error; e.addAction('Vale'); await e.presentAlert(); return; }
  const wv = new WebView(); await wv.loadHTML(htmlCalendario(datos)); await wv.present(true);
}
// Desde diciembre de 2026 los gastos van dentro de datos.json de Nora (panel-data) y savey-data ya no se usa: el gasto rápido
// de Scriptable (que escribía en savey-data) se retira; lo sustituye el atajo de Atajos que deja el gasto en el buzón de panel-data.
const GASTO_RETIRADO = 'El gasto rápido de Scriptable ya no se usa: ahora los gastos van con el resto de Nora. Usa el atajo «Añadir gasto» actualizado (lo explica el LEEME).';
async function run() {
  // Gasto rápido con las ventanas de Atajos: el atajo pide los datos y aquí solo se guardan (no se abre Scriptable)
  // (Atajos puede mandar el texto como lista de un elemento: «Text Input» con un ítem)
  let sp = args.shortcutParameter;
  if (Array.isArray(sp) && sp.length === 1) sp = sp[0];
  if (typeof sp === 'string') sp = sp.trim();
  if (sp === 'categorias' || sp === 'todas' || sp === 'frecuentes' || (sp && typeof sp === 'object') || (typeof sp === 'string' && sp.trim().startsWith('{'))) {
    Script.setShortcutOutput(GASTO_RETIRADO); return Script.complete(); // los gastos ya no van en savey-data
  }
  // Gasto rápido con ventanas de Scriptable: scriptable:///run/Nora?accion=gasto, o el parámetro «gasto»
  if (args.queryParameters?.accion === 'gasto' || sp === 'gasto') { await aviso('Gasto rápido', GASTO_RETIRADO); return Script.complete(); }
  let cfg = leerConfig();
  // Al tocar el widget del mes: calendario a pantalla completa, con flechas para cambiar de mes
  if (config.runsInApp && cfg && args.queryParameters?.vista === 'mes') { await verCalendario(cfg); return Script.complete(); }
  if (config.runsInApp && cfg && args.queryParameters?.vista === 'tareas') { await verTareas(cfg); return Script.complete(); }
  if (config.runsInApp) {
    const a = new Alert(); a.title = 'Nora';
    a.addAction('Ver widget de tareas'); a.addAction('Ver widget del mes'); a.addAction(cfg ? 'Cambiar el token' : 'Configurar'); a.addAction('Calendario');
    a.addCancelAction('Cerrar');
    const op = await a.presentSheet();
    if (op === 2 || (!cfg && op >= 0)) cfg = await configurar(cfg);
    if (op === -1 || !cfg) return Script.complete();
    if (op === 3) { await verCalendario(cfg); return Script.complete(); }
    const { datos, error } = await cargarDatos(cfg);
    if (!datos) { const e = new Alert(); e.title = 'No se ha podido leer'; e.message = error; e.addAction('Vale'); await e.presentAlert(); return Script.complete(); }
    const size = new Alert(); size.title = 'Tamaño'; ['Pequeño', 'Mediano', 'Grande'].forEach(x => size.addAction(x)); const s = await size.presentSheet();
    const fam = ['small', 'medium', 'large'][s] || 'medium';
    const w = op === 1 ? widgetMes(datos, fam) : widgetTareas(datos, fam);
    await w[`present${fam[0].toUpperCase()}${fam.slice(1)}`]();
    return Script.complete();
  }
  const fam = config.widgetFamily || 'medium';
  const param = (args.widgetParameter || '').toLowerCase();
  ponerTema(/claro|light/.test(param) ? 'claro' : 'oscuro'); // en la pantalla de inicio el tema va fijo (ver arriba)
  let w;
  if (!cfg) w = widgetAviso('Abre Scriptable y ejecuta «Nora» para poner el token de lectura.');
  else {
    const { datos, error, viejo } = await cargarDatos(cfg);
    if (!datos) w = widgetAviso(`No se ha podido leer panel-data: ${error}`);
    else if (fam.startsWith('accessory')) w = widgetBloqueo(datos, fam);
    else w = param.startsWith('mes') ? widgetMes(datos, fam) : widgetTareas(datos, fam);
    if (viejo) console.log('Sin conexión: datos de la última vez. ' + error);
  }
  if (/google/.test(param)) w.url = 'googlecalendar://'; // «… google»: al tocarlo se abre la app de Google Calendar
  w.refreshAfterDate = new Date(Date.now() + 15 * 60e3);
  Script.setWidget(w);
  Script.complete();
}

module.exports = { run, widgetTareas, widgetMes, widgetBloqueo, htmlCalendario, htmlTareas, ponerTema };
