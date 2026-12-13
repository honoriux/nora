'use strict';
/* Nora (antes Panel) — tareas (incluidas las periódicas y renovaciones), listas, trabajo y gastos (Savey, en savey.js).
   Hermana de SaveyCustom: misma estructura, mismas piezas (hojas, toast, tema, seguimiento de cambios).
   Los datos viven en el dispositivo (localStorage); la sincronización con GitHub llega en la fase 3. */

// Versión de la app ('panel-1.0.3'; se ve sin «panel-»). Sube en cada publicación, sea de la web o de Android, y es la misma en todas.
// Tiene que coincidir siempre con CACHE de sw.js: se cambian las dos juntas. El versionName de Android se lee de sw.js.
const APP_VERSION = 'panel-1.0.4';
/* NATIVO = Nora dentro de la app de Android (Capacitor, carpeta android/). En la web y el iPhone es siempre false y nada de lo
   que depende de él cambia: todo lo de Android va detrás de esta comprobación. */
const NATIVO = !!window.Capacitor?.isNativePlatform?.();
const Nativo = NATIVO ? window.Capacitor.Plugins : {};
// Una vibración corta al marcar algo como hecho y al empezar a arrastrar (fuerte). En Android, la del sistema (Haptics);
// en el navegador, la que haya (el iPhone no vibra desde la web).
function vibrar(fuerte = false) {
  if (NATIVO) Nativo.Haptics?.impact({ style: fuerte ? 'MEDIUM' : 'LIGHT' }).catch(() => { });
  else navigator.vibrate?.(fuerte ? 15 : 8);
}
/* Teclado de Android: encoge la pantalla (en el iPhone se pone encima y tapa la barra de pestañas). Mientras está
   abierto, en cualquier sitio, la barra de pestañas y el + se esconden (html.teclado-abierto): si no, suben con él.
   Se compara con el alto sin teclado de ese mismo ancho (al girar el móvil cambia el ancho, con el teclado no). */
const altosSinTeclado = {};
function tecladoAndroid() {
  if (!NATIVO) return false;
  const a = altosSinTeclado[innerWidth] = Math.max(altosSinTeclado[innerWidth] || 0, innerHeight);
  return innerHeight < a - 150;
}
if (NATIVO) addEventListener('resize', () => document.documentElement.classList.toggle('teclado-abierto', tecladoAndroid()));
const fmtVersion = v => String(v).replace('panel-', '');
const KEY = 'panel.db.v1';
const $ = (s, r = document) => r.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- Datos ---------------- */
function defaultDB() {
  return {
    version: 1,
    caducidades: [],
    tareas: [],
    // Listas sueltas (compra, AliExpress, regalos…) y lo apuntado en ellas
    listas: [],
    elementos: [],
    notas: [],
    // Turnos (Configuración → Calendario → Gestión de turnos): áreas con sus turnos y el turno apuntado de cada día
    areas: [],
    turnos: [],
    // Perfil: el nombre con el que Nora saluda (Configuración → Perfil y presentación)
    perfil: { u: 0, nombre: '' },
    trabajo: { u: 0, 'año': new Date().getFullYear(), vacacionesTotales: 22, ausencias: [] }, // los 22 laborables de vacaciones del Estatuto (Álvaro tiene 24: 22 + 2 de libre disposición)
    // Configuración de los avisos por WhatsApp: la lee la Action diaria de panel-data (scripts/avisos.mjs)
    avisos: { u: 0, modo: 'diario', hitos: [7, 1], entrar: true, vencidas: 'lunes', hora: 7, sinFecha: 'lunes' },
    deleted: {},
    // Ajustes locales del dispositivo: no se sincronizan
    settings: { theme: 'auto', paleta: 'indigo', lastBackup: null },
  };
}
const SETTINGS_DEFAULT = defaultDB().settings;

let db;
function load() {
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
  if (!db || !Array.isArray(db.tareas)) db = defaultDB();
  normalize();
  takeSnap();
  if (actualizarNoLab()) save(); // año nuevo o datos de una versión anterior
  ponerAlDia();
}
function normalize() {
  const d = defaultDB();
  db.settings = Object.assign(db.settings || {}, { ...SETTINGS_DEFAULT, ...db.settings }); // el mismo objeto, completado
  db.caducidades = db.caducidades || [];
  db.tareas = db.tareas || [];
  // Tareas y caducidades están unificadas: las caducidades (de copias antiguas u otro dispositivo sin actualizar) pasan a tareas
  migrarCaducidades(db);
  for (const t of db.tareas) { if (t.repite === undefined) t.repite = null; if (t.avisoDias === undefined) t.avisoDias = null; if (t.tipo === undefined) t.tipo = null; }
  db.listas = db.listas || [];
  db.elementos = db.elementos || [];
  db.notas = db.notas || [];
  db.areas = db.areas || [];
  db.turnos = db.turnos || [];
  db.trabajo = Object.assign(d.trabajo, db.trabajo || {});
  db.trabajo.ausencias = db.trabajo.ausencias || [];
  // Los festivos ya no son fechas sino un número por año (trabajo.festivos). Los antiguos se eliminan
  // marcándolos como borrados, para que la sincronización también los quite del resto de dispositivos.
  for (const a of db.trabajo.ausencias) if (a.tipo === 'festivo_local' || a.tipo === 'festivo_autonomico') db.deleted = { ...(db.deleted || {}), [a.id]: Math.max(Date.now(), (a.u || 0) + 1) };
  db.trabajo.ausencias = db.trabajo.ausencias.filter(a => a.tipo !== 'festivo_local' && a.tipo !== 'festivo_autonomico');
  // Los días pedidos cuentan para un año ("año"); si falta, el de su fecha de inicio
  for (const a of db.trabajo.ausencias) if (!a['año']) a['año'] = +a.desde.slice(0, 4);
  db.avisos = Object.assign(d.avisos, db.avisos || {});
  db.perfil = Object.assign({ u: 0, nombre: '' }, db.perfil || {});
  db.deleted = db.deleted || {};
  // Ajustes del calendario: si no hay, los de antes (Sevilla, como días de vacaciones) a quien ya tenía días pedidos o
  // festivos puestos; si no, España y en su fecha. Sin tocar «u»: no cuenta como cambio y no pisa los de otro dispositivo.
  if (!db.trabajo.cal) db.trabajo.cal = db.trabajo.ausencias.length || Object.keys(db.trabajo.festivos || {}).length
    ? { nacionales: true, autonomicos: true, sitio: 'sevilla', modo: 'bolsa' } : { nacionales: true, autonomicos: false, sitio: 'badajoz', modo: 'fecha', empresa: false };
}
// Guarda un cambio hecho en este dispositivo: marca qué registros cambiaron (para sincronizar) y guarda.
function save() { stamp(); saveRaw(); scheduleSync(); reprogramarAvisos(); }
function saveRaw() {
  try { localStorage.setItem(KEY, JSON.stringify({ ...db, gastos: undefined })); } // los gastos los guarda Savey
  catch (e) { alert('No se han podido guardar los datos: ' + e.message); }
  takeSnap();
}

/* Seguimiento de cambios por registro (como en Savey): cada registro lleva "u" (última modificación)
   y los borrados quedan en db.deleted. Así, cuando llegue la sincronización, no hará falta migrar nada. */
const LISTS = [d => d.caducidades, d => d.tareas, d => d.trabajo.ausencias, d => d.listas, d => d.elementos, d => d.notas, d => d.areas, d => d.turnos];
const trabajoCab = () => { const { u, ausencias, ...rest } = db.trabajo; return JSON.stringify(rest); };
const avisosCab = () => { const { u, ...rest } = db.avisos || {}; return JSON.stringify(rest); };
const perfilCab = () => { const { u, ...rest } = db.perfil || {}; return JSON.stringify(rest); };
let snap = new Map();
const stripU = r => { const { u, ...rest } = r; return JSON.stringify(rest); };
function takeSnap() {
  snap = new Map();
  for (const get of LISTS) for (const r of get(db)) snap.set(r.id, stripU(r));
  snap.set('__trabajo', trabajoCab());
  snap.set('__avisos', avisosCab());
  snap.set('__perfil', perfilCab());
}
function stamp() {
  actualizarNoLab(); // si cambian los ajustes o los quitados, la lista guardada cambia y «trabajo» cuenta como cambiado
  const now = Date.now(), seen = new Set();
  for (const get of LISTS) for (const r of get(db)) {
    seen.add(r.id);
    if (snap.get(r.id) !== stripU(r)) r.u = now;
  }
  for (const id of snap.keys()) if (!id.startsWith('__') && !seen.has(id)) db.deleted[id] = now;
  if (snap.get('__trabajo') !== trabajoCab()) db.trabajo.u = now;
  if (snap.get('__avisos') !== avisosCab()) db.avisos.u = now;
  if (snap.get('__perfil') !== perfilCab()) db.perfil.u = now;
}

/* ---------------- Utilidades ---------------- */
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const longDate = d => `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`;
const soft = (hex, a = .2) => hex + Math.round(a * 255).toString(16).padStart(2, '0');
const ico = (item, cls = '') => `<span class="ico ${cls}" style="background:${soft(item?.color || '#7a7f8c', .22)}">${item?.icon || '❔'}</span>`;

/* Fechas: siempre "AAAA-MM-DD" de día local, sin hora. Nunca se pasan por new Date('AAAA-MM-DD'),
   que las interpreta en UTC y puede mover el día. */
const hoy = () => dayKey(new Date());
const parseDia = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDia = s => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
// Días enteros de hoy a la fecha (negativo si ya pasó). Math.round absorbe los cambios de hora.
const diasHasta = s => Math.round((parseDia(s) - parseDia(hoy())) / 864e5);
function textoDias(n) {
  if (n === 0) return 'hoy';
  if (n === 1) return 'mañana';
  if (n === -1) return 'ayer';
  if (n < 0) return `hace ${-n} días`;
  if (n <= 60) return `en ${n} días`;
  if (n < 335) { const m = Math.round(n / 30.4); return `en ${m} ${m === 1 ? 'mes' : 'meses'}`; }
  const a = Math.max(1, Math.round(n / 365)); return `en ${a} ${a === 1 ? 'año' : 'años'}`;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
}

/* ---------------- Estado de la interfaz ---------------- */
const UI_KEY = 'panel.ui';
const ui = { tab: 'home' };
/* Como las demás apps del móvil: al abrirla de nuevo (o tras REINICIO_MIN sin usarla) empieza en Inicio, Tareas en Todas,
   Listas en el resumen, Trabajo en el mes actual y Gastos en Línea temporal. Solo se conserva dónde estabas si la recarga
   es una actualización automática (marca en sessionStorage) o si vuelves antes de ese tiempo. */
const REINICIO_MIN = 15;
let mantenerUi = false;
try { mantenerUi = sessionStorage.getItem('panel.mantenerUi') === '1'; sessionStorage.removeItem('panel.mantenerUi'); } catch (e) { }
try {
  const saved = JSON.parse(localStorage.getItem(UI_KEY)) || {};
  if (mantenerUi) for (const k of ['tab', 'filtroTareas', 'vistaTrabajo', 'lista', 'añoLista']) if (saved[k]) ui[k] = saved[k];
  ui.seccion = saved.seccion === 'listas' ? 'listas' : 'notas'; // pestaña Notas: el apartado de la última vez
} catch (e) { }
function reiniciarUi() {
  Object.assign(ui, { tab: 'home', filtroTareas: 'todas', lista: null, vistaTrabajo: 'mes', calY: null, añoLista: null, verCompletadas: false, verCumples: false });
  Savey.reiniciar(); saveUi(); window.scrollTo(0, 0);
}
let ocultaDesde = 0;
function saveUi() { try { localStorage.setItem(UI_KEY, JSON.stringify({ tab: ui.tab, seccion: ui.seccion, filtroTareas: ui.filtroTareas, vistaTrabajo: ui.vistaTrabajo, lista: ui.lista, añoLista: ui.añoLista })); } catch (e) { } }

/* ---------------- Iconos SVG ---------------- */
const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const I = {
  down: svg('<path d="M6 9l6 6 6-6"/>'),
  left: svg('<path d="M15 5l-7 7 7 7"/>'),
  right: svg('<path d="M9 5l7 7-7 7"/>'),
  gear: (() => {
    // Engranaje de 8 dientes generado como polígono (el mismo de Savey)
    const pts = []; const N = 8;
    for (let i = 0; i < N * 4; i++) {
      const a = (i / (N * 4)) * Math.PI * 2 - Math.PI / 2 + Math.PI / (N * 4);
      const r = (i % 4 === 0 || i % 4 === 1) ? 10 : 7.6;
      pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12 + r * Math.sin(a)).toFixed(2)}`);
    }
    return `<svg viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M${pts.join('L')}Z M12 8.6a3.4 3.4 0 1 0 0.001 0Z"/></svg>`;
  })(),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  home: svg('<path d="M3.5 11L12 4l8.5 7"/><path d="M6 9.5V20h4.5v-5h3v5H18V9.5"/>'),
  tick: svg('<path d="M5 12.5l4.5 4.5L19 7"/>'),
  check: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 12.5l3 3 5-6"/>'),
  chart: svg('<path d="M3 17l5-6 4 3 6-8 3 3"/><path d="M3 21h18"/>'),
  nota: svg('<path d="M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/><path d="M14.5 3.5v4h4M8.5 12h7M8.5 15.5h7M8.5 8.5h3"/>'),
  list: svg('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>'),
  calendario: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01"/>'),
  briefcase: svg('<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M3 12.5h18"/>'),
};

// Iconos de línea de Configuración y de los menús: todos del mismo estilo (nada de emojis aquí; los emojis son los que
// elige cada uno en tareas, listas, cuentas y categorías). savey.js los usa también (IC es global).
const IC = {
  perfil: svg('<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.8 4-5.6 7.5-5.6s6.3 1.8 7.5 5.6"/>'),
  tema: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17A8.5 8.5 0 0 0 12 3.5z" fill="currentColor" stroke="none"/>'),
  sync: svg('<path d="M4 9a8 8 0 0 1 14-3l2 2M20 15a8 8 0 0 1-14 3l-2-2"/><path d="M20 4v4h-4M4 20v-4h4"/>'),
  ahora: svg('<path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.5"/><path d="M20 3.5v5h-5"/>'),
  copias: svg('<rect x="3.5" y="4" width="17" height="5" rx="1.5"/><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9M10 13h4"/>'),
  festivos: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M12 12.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z"/>'),
  turnos: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  notif: svg('<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>'),
  whatsapp: svg('<path d="M4 11.5a8 8 0 1 1 3.6 6.7L4 19.5l1.3-3.4A8 8 0 0 1 4 11.5z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5"/>'),
  euro: svg('<circle cx="12" cy="12" r="8.5"/><path d="M15 8.6a4 4 0 1 0 0 6.8M7.5 11h6M7.5 13.5h5"/>'),
  exportar: svg('<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5"/><path d="M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>'),
  importar: svg('<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/>'),
  borrar: svg('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>'),
  presentacion: svg('<circle cx="12" cy="12" r="8.5"/><path d="M10 8.5v7l5.5-3.5z"/>'),
  trucos: svg('<path d="M9 17.5h6M10 20.5h4"/><path d="M12 3.5a5.5 5.5 0 0 0-3.3 9.9c.8.6 1.3 1.5 1.3 2.6h4c0-1.1.5-2 1.3-2.6A5.5 5.5 0 0 0 12 3.5z"/>'),
  pistas: svg('<path d="M10 11V5.5a1.5 1.5 0 0 1 3 0v5l3.5.6A2 2 0 0 1 18 13.2l-.7 4.3A3 3 0 0 1 14.3 20H11a3 3 0 0 1-2.4-1.2L6 15.4a1.4 1.4 0 0 1 2.1-1.8L10 15"/>'),
  correo: svg('<rect x="3.5" y="5.5" width="17" height="13" rx="2.5"/><path d="M4.5 7.5l7.5 5.5 7.5-5.5"/>'),
  info: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/>'),
  color: svg('<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.3 0 2-.8 2-1.8 0-1.3-1.2-1.6-1.2-2.7 0-.9.7-1.5 1.7-1.5h2.3a3.7 3.7 0 0 0 3.7-3.7C20.5 7 16.7 3.5 12 3.5z"/><circle cx="8" cy="10" r="1.1"/><circle cx="11.5" cy="7.3" r="1.1"/><circle cx="15.5" cy="8.6" r="1.1"/>'),
  compartir: svg('<path d="M12 14.5V4M8 7.5L12 3.5l4 4"/><path d="M8.5 10.5H7a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5.5a2 2 0 0 0-2-2h-1.5"/>'),
  mas: svg('<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>'),
  emojiMas: svg('<circle cx="10.5" cy="13" r="7.5"/><path d="M8 11.3h.01M13 11.3h.01M7.8 15.2c1.5 1.5 3.9 1.5 5.4 0"/><path d="M19.5 2.5v5M17 5h5"/>'),
  duplicar: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>'),
  fijar: svg('<path d="M9 4h6l-1 5 3 3.5H7L10 9z"/><path d="M12 12.5V20"/>'),
  guia: svg('<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13"/>'),
  neto: svg('<path d="M12 4v16M6 20h12M4 8h16"/><path d="M6.5 8l-2.5 6a3 3 0 0 0 5 0zM17.5 8l-2.5 6a3 3 0 0 0 5 0z"/>'),
  decimales: svg('<path d="M4 17.5h.01"/><rect x="7.5" y="6.5" width="5" height="11" rx="2.5"/><rect x="15" y="6.5" width="5" height="11" rx="2.5"/>'),
  contar: svg('<path d="M9.5 4l-2 16M16.5 4l-2 16M4.5 9h15M3.5 15h15"/>'),
  tarea: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M8 12.5l3 3 5-6"/>'),
  vacaciones: svg('<path d="M12 4.5a8 8 0 0 1 8 7.5H4a8 8 0 0 1 8-7.5z"/><path d="M12 4.5V3M12 12v7.5M7.5 19.5h9"/>'),
};

// Las tres rayitas de las filas que se pueden ordenar (también en savey.js): arrastrando de ellas, al momento; del resto
// de la fila, manteniendo pulsado. Solo salen si hay más de una cosa que ordenar.
const ASA = `<span class="asa" aria-hidden="true">${svg('<path d="M5 8h14M5 12h14M5 16h14"/>')}</span>`;

/* ---------------- Pestañas ----------------
   "fab" es lo que hace el botón + en esa pestaña. Gastos es Savey (savey.js): pone su propia barra de arriba ("top"). */
const TABS = [
  { k: 'tareas', label: 'Tareas', icon: I.check, title: 'Tareas', view: viewTareas, fab: () => openTareaForm(null, ambitosOn() && ui.filtroTareas === 'trabajo' ? { ambito: 'trabajo' } : {}) },
  // «Notas» (por dentro sigue siendo 'listas'): dos apartados, Notas y Listas (ui.seccion)
  { k: 'listas', label: 'Notas', icon: I.nota, get title() { const l = ui.lista && lista(ui.lista); return l ? esc(l.nombre) : 'Notas'; }, view: viewListas, fab: () => ui.seccion === 'notas' && !ui.lista ? openNota(null) : fabListas() },
  { k: 'home', label: 'Inicio', icon: I.home, title: 'Inicio', view: viewHome, fab: () => openTareaForm(null) },
  { k: 'gastos', label: 'Gastos', icon: I.chart, title: 'Gastos', top: () => Savey.top(), view: () => Savey.view(), fab: () => Savey.nuevo() },
  // «Calendario» (antes «Trabajo»; por dentro sigue siendo 'trabajo'): días libres, festivos y las tareas con fecha
  { k: 'trabajo', label: 'Calendario', icon: I.calendario, title: 'Calendario', view: viewTrabajo, fab: () => pickList('Añadir', [...(cal().turnos ? [['turno', `${IC.turnos}Turno`]] : []), ['aus', `${IC.vacaciones}${vacOn() ? 'Pedir días' : 'Añadir día'}`], ['tarea', `${IC.tarea}Tarea`]], null, v => v === 'tarea' ? openTareaForm(null) : v === 'turno' ? openTurnoForm() : openAusForm(null)) },
];
const tabOf = k => TABS.find(t => t.k === (k === 'cad' ? 'tareas' : k)) || TABS[0]; // 'cad' era la antigua pestaña Caducidades

/* Barra de pestañas: se dibuja una vez y luego solo cambia la activa, para que la pastilla se deslice de una a otra */
function pintarTabbar(k) {
  const nav = $('#tabbar'), nueva = !nav.querySelector('.pildora');
  if (nueva) nav.innerHTML = '<span class="pildora" aria-hidden="true"></span>' + TABS.map(t => `<button data-act="tab" data-tab="${t.k}">${t.icon}<span>${t.label}</span></button>`).join('');
  nav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === k));
  moverPildora(nueva);
}
function moverPildora(sinAnimar) {
  const nav = $('#tabbar'), p = nav?.querySelector('.pildora'), svg = nav?.querySelector('button.on svg');
  if (!p || !svg || !svg.getBoundingClientRect().width) return; // oculta (teclado de Android): se coloca al volver
  const r = svg.getBoundingClientRect(), n = nav.getBoundingClientRect();
  sinAnimar = sinAnimar || !p.dataset.puesta; p.dataset.puesta = '1'; // la primera vez, sin venir de la esquina
  if (sinAnimar) p.style.transition = 'none';
  Object.assign(p.style, { width: r.width + 'px', height: r.height + 'px', transform: `translate(${r.left - n.left - nav.clientLeft}px, ${r.top - n.top - nav.clientTop}px)` });
  if (sinAnimar) { p.getBoundingClientRect(); p.style.transition = ''; }
}
addEventListener('resize', () => moverPildora(true));

/* ---------------- Render principal ---------------- */
function render() {
  const tab = tabOf(ui.tab); ui.tab = tab.k;
  saveUi();
  applyTheme();
  $('#topbar').innerHTML = tab.top ? tab.top() : `<span></span><div class="pagetitle">${tab.title}</div><button class="iconbtn" data-act="settings" aria-label="Configuración">${I.gear}</button>`;
  pintarTabbar(tab.k);
  $('#fab').hidden = !tab.fab || (tab.k === 'listas' && !!ui.lista); // dentro de una lista se apunta en el campo de arriba
  $('#view').innerHTML = tab.view();
  sheets.forEach(s => s.live && s.refreshLive());
  setTimeout(mostrarPista, 400); // la primera vez en una pantalla con gestos ocultos
}

/* ---------------- Tareas (incluidas las periódicas: renovaciones, caducidades…) ----------------
   Una caducidad es una tarea con fecha, aviso y repetición. Todo vive en db.tareas:
   - repite: null o { cada: N, unidad: 'dias' | 'semanas' | 'meses' | 'años' } (necesita fecha)
   - avisoDias: días de antelación con que aparece en Inicio y en los avisos (null = solo la semana que toca; en Inicio, además, siempre 7 días antes)
   - sola: si pasa su día sin marcarla, cambia sola a la próxima fecha (avanzarSolas) en vez de quedarse vencida
   - icono: emoji opcional, elegido del catálogo ICONOS_TAREA o escrito a mano
   - tipo: antiguo icono por categoría (vehículo, documento…); se sigue mostrando si no hay icono. 'cumple' = viene de Google Calendar */
const TIPOS = {
  vehiculo: { n: 'Vehículo', icon: '🚗', color: '#43b5c9' },
  documento: { n: 'Documento', icon: '🪪', color: '#8e6ce0' },
  seguro: { n: 'Seguro', icon: '🛡️', color: '#5b9cf0' },
  impuesto: { n: 'Impuesto', icon: '🧾', color: '#f08a3c' },
  garantia: { n: 'Garantía', icon: '📦', color: '#9c6b4e' },
  suscripcion: { n: 'Suscripción', icon: '📺', color: '#7c84e8' },
  cumple: { n: 'Cumpleaños', icon: '🎂', color: '#e6619a' }, // los que vienen de Google Calendar llevan este tipo
  evento: { n: 'Evento', icon: '📅', color: '#5b8def' }, // eventos de tu calendario principal de Google (id «ge…», con su hora)
  otro: { n: 'Otro', icon: '📄', color: '#7a7f8c' },
};
const ICONOS_TAREA = ['🚗', '⛽', '🔧', '🪪', '🛡️', '🧾', '💳', '🏦', '💶', '📦', '📺', '📱', '💻', '🏠', '🔑', '🧹', '🛒', '🎁', '🎂', '🎉',
  '💊', '🩺', '🦷', '💇', '🏋️', '⚽', '🐶', '🐱', '🌱', '📚', '🎓', '💼', '📞', '✉️', '✈️', '🏖️', '🎬', '🎵', '🍽️', '👕', '🚲', '📅'];
// Iconos de tareas, notas, listas y, en Gastos, cuentas y categorías: todos igual, un cuadrado a la izquierda del título o
// del nombre que abre la hoja común (openIcono). En ella, solo 5 sugeridos, los últimos usados en
// ese tipo de cosa (por su «u»: lo último tocado, primero) y, mientras no haya tantos, los primeros de su catálogo (para
// quien empieza); cualquier otro se escribe o pega en «Otro icono». Los sugeridos se calculan al abrir la hoja (no se
// mueven mientras se elige) y el elegido siempre se ve marcado: si no está entre ellos, ocupa el último hueco.
const SUGERIDOS = 5;
const usadosEn = registros => [...registros].filter(r => r.icono || r.icon).sort((a, b) => (b.u || 0) - (a.u || 0)).map(r => r.icono || r.icon);
const sugeridos = (usados, catalogo) => [...new Set([...usados, ...catalogo])].slice(0, SUGERIDOS);
const primerEmoji = txt => { const g = [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment((txt || '').trim())][0]?.segment; return g && /\p{Extended_Pictographic}/u.test(g) ? g : null; };
const conPropio = (sug, actual) => actual && !sug.includes(actual) ? [...sug.slice(0, SUGERIDOS - 1), actual] : sug;
// «Otro icono»: un recuadro más al final de la fila de sugeridos (va dentro de .iconos), con la carita con +; al tocarlo se
// abre el teclado para escribir o pegar cualquier emoji
const campoEmoji = accion => `<span class="ico-otro" title="Otro icono">${IC.emojiMas}<input data-input="${accion}" aria-label="Otro icono: escribe o pega cualquier emoji" value="" autocomplete="off" autocorrect="off" spellcheck="false"></span>`;const iconoTarea = t => t.icono || TIPOS[t.tipo]?.icon || '';
const UNIDADES = { dias: ['día', 'días'], semanas: ['semana', 'semanas'], meses: ['mes', 'meses'], 'años': ['año', 'años'] };
const CADA_UNO = { dias: 'Cada día', semanas: 'Cada semana', meses: 'Cada mes', 'años': 'Cada año' };
const AVISOS = [0, 1, 3, 7, 15, 30]; // 0 = «El mismo día» (solo avisa ese día); y «X días antes», con el número que se quiera
const diasAntes = n => n === 0 ? 'El mismo día' : n === 1 ? '1 día antes' : `${n} días antes`;
// La prioridad se quitó el 06/12/2026: «prioridad» sigue en los datos (las nuevas, «media») pero ni se elige, ni se ve, ni ordena
// Personal/Trabajo, solo con Configuración → General → «Separar personal y trabajo» (db.perfil.ambitos; por defecto, no):
// entonces hay filtro en Tareas, campo «Ámbito» en el formulario y «Trabajo» en las de trabajo. Sin él, «ambito» se conserva pero no se ve
const AMBITOS = { personal: 'Personal', trabajo: 'Trabajo' };
const ambitosOn = () => !!db.perfil?.ambitos;
const filtros = () => ambitosOn() ? [['todas', 'Todas'], ['personal', 'Personal'], ['trabajo', 'Trabajo'], ['repite', 'Periódicas']] : [['todas', 'Todas'], ['repite', 'Periódicas']];
const tarea = id => db.tareas.find(t => t.id === id);
// Domingo de esta semana (la semana empieza en lunes); con 1, el de la semana que viene
const finSemana = (mas = 0) => { const d = new Date(); d.setDate(d.getDate() + (7 - d.getDay()) % 7 + 7 * mas); return dayKey(d); };
// Por fecha; dentro del mismo día (o sin fecha), el orden puesto a mano (mantener pulsado y arrastrar) y luego la creación
const porTarea = (a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999') || (a.orden ?? 1e9) - (b.orden ?? 1e9) || (a.creada || '').localeCompare(b.creada || '');
// Los cumpleaños (de Google Calendar) van en Periódicas, en su sección; en «Todas» solo cuando ya están dentro de su aviso, y nunca en Personal
const esCumple = t => t.tipo === 'cumple';
const cumpleFiltro = (t, f) => !f || (f === 'todas' ? !esCumple(t) || enAviso(t) : f === 'repite' ? !!t.repite : t.ambito === f && !esCumple(t));
const pendientes = filtro => db.tareas.filter(t => t.estado !== 'hecha' && cumpleFiltro(t, filtro)).sort(porTarea);
const textoRepite = r => !r ? '' : r.cada === 1 ? CADA_UNO[r.unidad] : `Cada ${r.cada} ${UNIDADES[r.unidad]?.[1] || ''}`;
// Ya dentro de su ventana de aviso (o vencida)
const enAviso = t => t.estado !== 'hecha' && !!t.fecha && t.avisoDias != null && diasHasta(t.fecha) <= t.avisoDias;

/* Repeticiones. Solo existe la tarea vigente; las siguientes se calculan (previstas) para verlas en el calendario y los
   widgets. La misma cuenta está en acciones/scripts/avisos-logica.mjs y en widgets/nora-widget.js: cambiarla en las tres. */
// La k-ésima fecha después de «fecha». En meses y años, si el día no existe (31, 29 de febrero) se usa el último del mes;
// r.dia guarda entonces el día de verdad, para que el mes siguiente vuelva al suyo.
function sumarRepeticion(fecha, r, k = 1) {
  const [y, m, d] = fecha.split('-').map(Number), n = Math.max(1, r.cada | 0) * k;
  if (r.unidad === 'dias' || r.unidad === 'semanas') return dayKey(new Date(y, m - 1, d + n * (r.unidad === 'semanas' ? 7 : 1)));
  const meses = (m - 1) + (r.unidad === 'meses' ? n : n * 12), ny = y + Math.floor(meses / 12), nm = meses % 12;
  return dayKey(new Date(ny, nm, Math.min(r.dia || d, new Date(ny, nm + 1, 0).getDate())));
}
// La siguiente vez de una tarea que se repite: la primera fecha posterior a la suya que no haya pasado
function siguienteVez(t) {
  let k = 1, fecha = sumarRepeticion(t.fecha, t.repite);
  while (fecha < hoy() && k < 20000) fecha = sumarRepeticion(t.fecha, t.repite, ++k);
  const dia = t.repite.dia || +t.fecha.slice(8), porMes = t.repite.unidad === 'meses' || t.repite.unidad === 'años';
  return { fecha, repite: porMes && +fecha.slice(8) !== dia ? { ...t.repite, dia } : t.repite };
}
// ¿Le toca también el día f (de hoy en adelante) a una tarea que se repite? Sin contar su propia fecha
function repiteEn(t, f) {
  if (!t.repite || !t.fecha || t.estado === 'hecha' || f <= t.fecha || f < hoy()) return false;
  const n = Math.max(1, t.repite.cada | 0), u = t.repite.unidad;
  if (u === 'dias' || u === 'semanas') return Math.round((parseDia(f) - parseDia(t.fecha)) / 864e5) % (u === 'semanas' ? n * 7 : n) === 0;
  const [y, m, d] = t.fecha.split('-').map(Number), [y2, m2, d2] = f.split('-').map(Number), dif = (y2 - y) * 12 + m2 - m;
  return dif > 0 && dif % (u === 'meses' ? n : n * 12) === 0 && d2 === Math.min(t.repite.dia || d, new Date(y2, m2, 0).getDate());
}
// Cada pocos días: en la lista del widget del mes solo sale la vigente, o la llenaría (los puntos del mes sí salen)
const muySeguida = t => t.repite?.unidad === 'dias' && t.repite.cada < 7;
const textoProxima = f => f === hoy() ? 'hoy' : f < hoy() ? `vencida el ${fmtDia(f)}` : `el ${fmtDia(f)}`;
const previstas = f => db.tareas.filter(t => repiteEn(t, f)).sort((a, b) => a.titulo.localeCompare(b.titulo));
/* «Pasar sola a la siguiente» (t.sola): si pasa su día sin marcarla, cambia a la próxima fecha en vez de quedarse vencida
   (una clase, frente a una renovación). Es la misma tarea con otra fecha. No cuenta como un cambio hecho a mano: «u» sube
   solo 1, así que si en otro dispositivo se marcó como hecha o se cambió, gana aquello. Si ya hay otra pendiente de la
   misma serie (se desmarcó una pasada), esta queda como hecha. Devuelve si ha cambiado algo; guarda quien la llama. */
function avanzarSolas() {
  let cambios = false;
  for (const t of db.tareas) {
    if (!t.sola || !t.repite || !t.fecha || t.estado === 'hecha' || t.fecha >= hoy()) continue;
    const serie = t.id.split('_')[0];
    if (db.tareas.some(x => x !== t && x.estado !== 'hecha' && x.id.split('_')[0] === serie)) t.estado = 'hecha';
    else Object.assign(t, siguienteVez(t));
    t.u = (t.u || 0) + 1; cambios = true;
  }
  return cambios;
}
// Al abrir, al volver a Nora y al guardar una tarea con la fecha ya pasada
function ponerAlDia() { if (avanzarSolas()) { saveRaw(); scheduleSync(); reprogramarAvisos(); } }
// Marca una tarea como hecha; si se repite, crea la siguiente (la primera fecha que no haya pasado).
// Id determinista (como los recurrentes de Savey): si dos dispositivos la completan a la vez, no se duplica.
function completar(t) {
  t.estado = 'hecha';
  if (!t.repite || !t.fecha) return null;
  const { fecha, repite } = siguienteVez(t);
  const id = `${t.id.split('_')[0]}_${fecha}`;
  if (!tarea(id) && !db.deleted[id]) db.tareas.push({ ...t, id, fecha, repite, estado: 'pendiente', creada: hoy(), u: undefined });
  return fecha;
}
function toggleTarea(t) {
  if (t.estado === 'hecha') { t.estado = 'pendiente'; save(); render(); return toast('Pendiente otra vez'); }
  const next = completar(t);
  vibrar(); save(); render(); toast(next ? `Hecha · la siguiente, el ${fmtDia(next)}` : 'Hecha');
}
// Convierte las caducidades antiguas en tareas (mismo id, para que la sincronización no las duplique)
function migrarCaducidades(d) {
  for (const c of d.caducidades || []) {
    if (d.tareas.some(t => t.id === c.id)) continue;
    const años = ({ anual: 1, bienal: 2, 'cada_n_años': c.cadaN || 0 })[c.repite] || 0;
    d.tareas.push({ id: c.id, u: c.u, titulo: c.nombre || '', ambito: 'personal', fecha: c.fecha || null, prioridad: 'media', estado: c.hecho ? 'hecha' : 'pendiente', notas: c.notas || '', creada: '',
      repite: años ? { cada: años, unidad: 'años' } : null, avisoDias: c.avisoDias ?? 30, tipo: c.tipo || null });
  }
  d.caducidades = [];
}

// ord: si se puede reordenar, el grupo dentro del que se mueve (la fecha, o 'sin' sin fecha)
function tareaRow(t, ord = null) {
  const hecha = t.estado === 'hecha', n = t.fecha ? diasHasta(t.fecha) : null, conAviso = !hecha && t.fecha && t.avisoDias != null;
  const dia = t.fecha ? fmtDia(t.fecha) + (t.hora ? ` · ${t.hora}` : '') : ''; // hora: solo los eventos que vienen de Google
  const fechaTxt = t.fecha ? (conAviso ? dia : `<span class="${!hecha && n < 0 ? 'red' : ''}">${dia} · ${n < 0 ? 'vencida ' : ''}${textoDias(n)}</span>`) : '';
  const sub = [fechaTxt, t.repite ? '🔁 ' + textoRepite(t.repite) : '', ambitosOn() && t.ambito === 'trabajo' ? 'Trabajo' : '', t.notas ? esc(t.notas) : ''].filter(Boolean).join(' · ');
  const tag = conAviso ? `<span class="tag ${enAviso(t) ? 'red' : ''}">${n < 0 ? 'vencida ' : ''}${textoDias(n)}</span>` : '';
  const ic = iconoTarea(t) ? `<span class="tico">${esc(iconoTarea(t))}</span>` : '';
  return `<div class="row ${hecha ? 'done' : ''}" ${ord ? `data-oid="${t.id}" data-ogrp="${ord}"` : ''}><button class="check ${hecha ? 'on' : ''}" data-act="toggleTarea" data-id="${t.id}" aria-label="${hecha ? 'Marcar como pendiente' : 'Marcar como hecha'}"></button>
    <button class="rowmain" data-act="editTarea" data-id="${t.id}"><div class="main"><div class="name">${ic}${esc(t.titulo)}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${tag}</button>${ord ? ASA : ''}</div>`;
}
function gruposTareas(list, sinFechaArriba = false, ordenable = false) {
  const h = hoy(), fs = finSemana();
  // Se pueden reordenar las sin fecha y las que comparten día (si hay más de una)
  const n = {}; for (const t of list) n[t.fecha || 'sin'] = (n[t.fecha || 'sin'] || 0) + 1;
  const ord = t => ordenable && n[t.fecha || 'sin'] > 1 ? t.fecha || 'sin' : null;
  // Los grupos van solo por fecha (no por el aviso de cada una): dos del mismo día están siempre en el mismo grupo.
  // En Inicio lo posterior al domingo es solo lo que ya está dentro de su aviso: «Se acerca»
  const ps = finSemana(1);
  const g = [...(sinFechaArriba ? [['Sin fecha', t => !t.fecha]] : []), ['Vencidas', t => t.fecha && t.fecha < h], ['Hoy', t => t.fecha === h], ['Esta semana', t => t.fecha && t.fecha > h && t.fecha <= fs],
    ...(sinFechaArriba ? [['La semana que viene', t => t.fecha && t.fecha > fs && t.fecha <= ps], ['Más adelante', t => t.fecha && t.fecha > ps]] : [['Se acerca', t => t.fecha && t.fecha > fs], ['Sin fecha', t => !t.fecha]])];
  return g.map(([titulo, f]) => { const l = list.filter(f); return l.length ? `<div class="grp">${titulo}</div>${l.map(t => tareaRow(t, ord(t))).join('')}` : ''; }).join('');
}
function viewTareas() {
  const filtro = filtros().some(([k]) => k === ui.filtroTareas) ? ui.filtroTareas : 'todas';
  const seg = `<div class="seg" style="margin:6px 0 4px">${filtros().map(([k, l]) => `<button class="${filtro === k ? 'on' : ''}" data-act="filtroTareas" data-f="${k}">${l}</button>`).join('')}</div>`;
  const pend = pendientes(filtro);
  const hechas = db.tareas.filter(t => t.estado === 'hecha' && cumpleFiltro(t, filtro)).sort((a, b) => (b.u || 0) - (a.u || 0));
  const vacio = { repite: 'No tienes tareas periódicas.', personal: 'No tienes tareas personales pendientes.', trabajo: 'No tienes tareas de trabajo pendientes.' }[filtro] || 'No tienes tareas pendientes.';
  // En Periódicas, los cumpleaños lejanos van plegados al final (por fecha); los que ya están dentro de su aviso salen con las demás
  const lejos = t => esCumple(t) && !enAviso(t);
  const cumples = filtro === 'repite' ? pend.filter(lejos) : [], resto = filtro === 'repite' ? pend.filter(t => !lejos(t)) : pend;
  const secCumples = cumples.length ? `<button class="fold" data-act="toggleCumples">${ui.verCumples ? '▾' : '▸'} 🎂 Cumpleaños (${cumples.length})</button>${ui.verCumples ? cumples.map(t => tareaRow(t)).join('') : ''}` : '';
  return `${seg}${pend.length ? gruposTareas(resto, true, true) + secCumples : `<div class="empty-state">${vacio}<br>Pulsa <b>+</b> para añadir una tarea.</div>`}
    ${hechas.length ? `<button class="fold" data-act="toggleCompletadas">${ui.verCompletadas ? '▾' : '▸'} Completadas (${hechas.length})</button>${ui.verCompletadas ? hechas.map(t => tareaRow(t)).join('') : ''}` : ''}`;
}

// Configuración → Gastos → «Gastos en Inicio» (db.perfil.gastosInicio, se sincroniza; si falta, sí)
const gastosEnInicio = () => db.perfil?.gastosInicio !== false;
function viewHome() {
  // Tareas vencidas, las de los próximos 7 días (y siempre las de esta semana), las que ya están dentro de su aviso
  // y las que no tienen fecha, que hay que tener en mente. Los cumpleaños, los de esta semana o dentro de su aviso.
  // El resto aparecerá cuando le llegue el momento. La misma regla, en WidgetTareas.java (Android).
  const fs = finSemana(), lista = pendientes().filter(t => !t.fecha || t.fecha <= fs || enAviso(t) || (!esCumple(t) && diasHasta(t.fecha) <= 7));
  const avisos = lista.filter(enAviso).length;
  const pend = `<h2 class="sec">Tareas${avisos ? ` <span class="tag red" style="vertical-align:middle">${plural(avisos, 'con aviso', 'con aviso')}</span>` : ''}</h2>
    ${lista.length ? gruposTareas(lista) : `<div class="empty-state" style="padding:18px 10px">${pendientes().length ? 'No tienes tareas para estos días.' : 'No tienes tareas pendientes.'}<br>Pulsa <b>+</b> para añadir una tarea.</div>`}`;
  // Al final, lo gastado este mes con su balance y el botón para apuntar un gasto sin ir a Gastos (los días libres, solo en Trabajo)
  const g = Savey.resumenMes(), pctG = g.inc ? Math.min(100, g.exp / g.inc * 100) : g.exp ? 100 : 0;
  const gasto = !gastosEnInicio() ? '' : `<h2 class="sec">Gastos</h2><div class="bcard gcard" data-act="irGastos" role="button">
      <div class="gmain"><div class="small">Gastado en ${g.mes}</div><div class="serif red gtot">${g.gastado}</div>
        <div class="bar gbar"><div style="width:${pctG}%;background:var(--red)"></div><div style="flex:1;background:${g.inc ? 'var(--income)' : 'transparent'}"></div></div>
        <div class="small" style="margin-top:6px">Balance <b class="${g.bal < 0 ? 'red' : 'green'}" style="font-weight:600">${g.balance}</b></div></div>
      <button class="gbtn" data-act="nuevoGasto">+ Gasto</button></div>`;
  // Listas marcadas para Inicio que tienen algo apuntado
  const enInicio = listasOrden().filter(l => l.inicio && quedan(l.id));
  const listas = enInicio.length ? `<h2 class="sec">Listas</h2>${enInicio.map(l => listaRow(l, true)).join('')}` : '';
  // Notas con «Mostrar en Inicio» (menú de la nota): icono, título y las dos líneas siguientes
  const nIni = notasOrden().filter(n => n.inicio && n.texto.trim());
  const notas = nIni.length ? `<h2 class="sec">Notas</h2>${nIni.map(notaInicioRow).join('')}` : '';
  return `${saludoInicio(lista)}${actualizarBanner()}${instalarBanner()}${backupBanner()}${avisosBanner()}${pend}${listas}${notas}${gasto}`;
}

// Aviso con que empieza una tarea nueva al ponerle fecha (mientras no se elija otro): según lo que falte, para no
// proponer «7 días antes» en una tarea de mañana. Hoy o ya pasada: solo la semana que toca; 1–2 días: 1; 3–6: 3; más: 7.
const avisoPorDefecto = fecha => { const n = diasHasta(fecha); return n <= 0 ? null : n <= 2 ? 1 : n <= 6 ? 3 : 7; };
function openTareaForm(existing, preset = {}) {
  const isEdit = !!existing;
  const f = existing ? { ...existing, repite: existing.repite ? { ...existing.repite } : null }
    : { titulo: '', ambito: 'personal', fecha: null, prioridad: 'media', notas: '', repite: null, avisoDias: null, tipo: null, ...preset };
  f.icono = iconoTarea(f) || null; // las antiguas con «tipo» pasan a llevar su emoji
  let avisoElegido = isEdit; // en una tarea nueva, el aviso se ajusta a la fecha (avisoPorDefecto) hasta que se elige uno
  if (!isEdit && f.fecha && f.avisoDias == null && !f.tipo) f.avisoDias = avisoPorDefecto(f.fecha); // p. ej. desde un día del calendario
  let antesCumple = null; // lo que había antes de marcar «Es un cumpleaños»
  let cadaTxt = String(f.repite?.cada || 1);
  // «X días antes»: un número que no está en la lista (también el de una tarea que ya lo tenía)
  let avisoX = f.avisoDias != null && !AVISOS.includes(f.avisoDias), avisoTxt = avisoX ? String(f.avisoDias) : '';
  // Con «X días antes», el desplegable cerrado ya dice el número («45 días antes»), como «Se repite» con «Cada 5 años»
  const textoAvisoX = () => { const n = parseInt(avisoTxt, 10); return n >= 1 && n <= 365 ? diasAntes(n) : 'X días antes'; };
  const seg = (key, opts) => `<div class="seg lg" style="margin:4px 0">${Object.entries(opts).map(([k, l]) => `<button class="${f[key] === k ? 'on' : ''}" data-act="set" data-k="${key}" data-v="${k}">${l}</button>`).join('')}</div>`;
  const opt = (v, l, cur) => `<option value="${v}" ${String(cur ?? '') === String(v) ? 'selected' : ''}>${l}</option>`;
  openSheet({
    cls: 'full',
    render: () => {
      return `${head(isEdit ? 'Editar tarea' : 'Nueva tarea')}
      <div class="field"><label>Tarea</label><div class="tarea-tit"><button class="nota-ico ${f.icono ? '' : 'vacio'}" data-act="elegirIcono" aria-label="Icono de la tarea">${f.icono ? esc(f.icono) : IC.emojiMas}</button><input data-input="titulo" value="${esc(f.titulo)}"></div></div>
      <div class="frow"><span>Fecha</span><span class="v ${f.fecha ? '' : 'ph'}">${f.fecha ? `${fmtDia(f.fecha)} <span class="muted">· ${textoDias(diasHasta(f.fecha))}</span>` : 'Sin fecha ›'}</span><input type="date" data-valor="${f.fecha || ''}" data-on="fecha"></div>
      ${f.fecha ? `<button class="link" data-act="sinFecha">Quitar fecha</button>
        <div class="frow"><span>Se repite</span><span class="v">${f.repite ? textoRepite(f.repite) : 'No'} ›</span><select class="overlay" data-on="unidad">${opt('', 'No se repite', f.repite?.unidad)}${Object.entries(UNIDADES).map(([k, [, pl]]) => opt(k, 'Cada X ' + pl, f.repite?.unidad)).join('')}</select></div>
        ${f.repite ? `<div class="field"><label>Cada ${f.repite.unidad === 'semanas' ? 'cuántas' : 'cuántos'} ${UNIDADES[f.repite.unidad][1]}</label><input data-input="cada" inputmode="numeric" value="${esc(cadaTxt)}"></div>` : ''}
        ${f.repite && f.tipo !== 'cumple' ? `<button class="set-row" data-act="sola"><span class="t">Pasar sola a la siguiente<div class="small">${f.sola ? 'Si no la marcas ese día, cambia a la próxima fecha' : 'Si no la marcas ese día, se queda como vencida'}</div></span><span class="switch ${f.sola ? 'on' : ''}"></span></button>` : ''}
        <button class="set-row" data-act="cumple"><span class="t">🎂 Es un cumpleaños</span><span class="switch ${f.tipo === 'cumple' ? 'on' : ''}"></span></button>
        <div class="frow"><span>Avisar</span><span class="v" data-aviso-v>${avisoX ? textoAvisoX() : f.avisoDias == null ? 'Solo la semana que toca' : diasAntes(f.avisoDias)} ›</span><select class="overlay" data-on="aviso">${opt('', 'Solo la semana que toca', avisoX ? 'x' : f.avisoDias)}${AVISOS.map(n => opt(n, diasAntes(n), avisoX ? 'x' : f.avisoDias)).join('')}${opt('x', 'X días antes', avisoX ? 'x' : f.avisoDias)}</select></div>
        ${avisoX ? `<div class="field"><label>Cuántos días antes</label><input data-input="avisoTxt" inputmode="numeric" value="${esc(avisoTxt)}"></div>` : ''}`
        : `<div class="small" style="padding:6px 0">Ponle fecha si quieres que se repita o ${avisaYa() ? 'que te avise' : 'verla en Inicio'} con antelación.</div>`}
      ${ambitosOn() && f.tipo !== 'cumple' ? `<div class="field"><label>Ámbito</label>${seg('ambito', AMBITOS)}</div>` : ''}
      <textarea class="note" rows="2" placeholder="Nota (opcional)" data-input="notas">${esc(f.notas)}</textarea>
      ${isEdit ? (existing.estado === 'hecha' ? '<button class="btn ghost" style="width:100%" data-act="toggle">Volver a marcar como pendiente</button>'
        : `<button class="btn green" style="width:100%" data-act="toggle">Marcar como hecha</button>${existing.repite ? '<div class="small" style="text-align:center;margin-top:6px">Se creará la siguiente con la nueva fecha.</div>' : ''}`) : ''}
      <div class="form-foot">${isEdit ? '<button class="btn ghost" data-act="del">Eliminar</button>' : ''}<button class="btn navy" data-act="save">Guardar</button></div>`;
    },
    actions: {
      titulo: t => f.titulo = t.value, notas: t => f.notas = t.value, cada: t => cadaTxt = t.value, avisoTxt: (t, s) => { avisoTxt = t.value; const v = s.el.querySelector('[data-aviso-v]'); if (v) v.textContent = textoAvisoX() + ' ›'; },
      set: (t, s) => { f[t.dataset.k] = t.dataset.v; s.refresh(); },
      fecha: (t, s) => {
        f.fecha = t.value || null;
        if (!f.fecha) { f.repite = null; f.avisoDias = null; } // sin fecha no hay repetición ni aviso
        else if (!avisoElegido && f.tipo !== 'cumple') {
          f.avisoDias = avisoPorDefecto(f.fecha);
          // Sin redibujar (en el iPhone el selector de fecha tiene el foco): solo el texto y el valor de «Avisar»
          const v = s.el.querySelector('[data-aviso-v]'), sel = s.el.querySelector('select[data-on="aviso"]');
          if (v) v.textContent = (f.avisoDias == null ? 'Solo la semana que toca' : diasAntes(f.avisoDias)) + ' ›';
          if (sel) sel.value = f.avisoDias == null ? '' : String(f.avisoDias);
        }
        fechaEnSitio(t, s, t.value, 'Sin fecha ›');
      },
      sinFecha: (t, s) => { f.fecha = null; f.repite = null; f.avisoDias = null; s.refresh(); },
      unidad: (t, s) => { f.repite = t.value ? { cada: parseInt(cadaTxt, 10) || 1, unidad: t.value } : null; s.refresh(); },
      sola: (t, s) => { f.sola = !f.sola; s.refresh(); },
      aviso: (t, s) => {
        avisoElegido = true; avisoX = t.value === 'x';
        if (!avisoX) f.avisoDias = t.value === '' ? null : +t.value;
        else if (!avisoTxt && f.avisoDias != null) avisoTxt = String(f.avisoDias);
        s.refresh();
      },
      // Cumpleaños: cada año, aviso 3 días antes, personal y con 🎂; el workflow de panel-data lo pasa a Google (calendario de cumpleaños)
      // Al desmarcarlo vuelve lo que había antes de marcarlo (por si fue sin querer); si ya era cumpleaños al abrir, los valores por defecto
      cumple: (t, s) => {
        if (f.tipo === 'cumple') {
          f.tipo = null;
          ({ repite: f.repite, cadaTxt, avisoDias: f.avisoDias, avisoX, avisoTxt, icono: f.icono, ambito: f.ambito } = antesCumple
            || { repite: null, cadaTxt: '1', avisoDias: f.fecha ? avisoPorDefecto(f.fecha) : null, avisoX: false, avisoTxt: '', icono: f.icono === '🎂' ? null : f.icono, ambito: f.ambito });
          antesCumple = null;
        } else {
          antesCumple = { repite: f.repite ? { ...f.repite } : null, cadaTxt, avisoDias: f.avisoDias, avisoX, avisoTxt, icono: f.icono, ambito: f.ambito };
          f.tipo = 'cumple'; f.repite = { cada: 1, unidad: 'años' }; cadaTxt = '1'; if (f.avisoDias == null) f.avisoDias = 3; f.icono = f.icono || '🎂'; f.ambito = 'personal';
        }
        s.refresh();
      },
      elegirIcono: (t, s) => openIcono(f.icono, sugeridos(usadosEn(db.tareas), ICONOS_TAREA), e => { f.icono = e; s.refresh(); }),
      save: (t, s) => {
        if (!f.titulo.trim()) return toast('Escribe la tarea');
        let repite = null;
        if (f.fecha && f.repite) {
          const cada = parseInt(cadaTxt, 10);
          if (!(cada >= 1 && cada <= 99)) return toast(`Escribe cada ${f.repite.unidad === 'semanas' ? 'cuántas' : 'cuántos'} ${UNIDADES[f.repite.unidad][1]}`);
          repite = { cada, unidad: f.repite.unidad };
          if (f.repite.dia && f.fecha === existing?.fecha) repite.dia = f.repite.dia; // el 31 de una que ahora cae en 30 o 28
        }
        if (f.fecha && avisoX) {
          const n = parseInt(avisoTxt, 10);
          if (!(n >= 1 && n <= 365)) return toast('Escribe cuántos días antes avisar (de 1 a 365)');
          f.avisoDias = n;
        }
        const d = { titulo: f.titulo.trim(), ambito: f.ambito, fecha: f.fecha || null, prioridad: f.prioridad || 'media', notas: f.notas.trim(), repite, avisoDias: f.fecha ? f.avisoDias : null,
          icono: f.icono || null, tipo: f.tipo === 'cumple' ? 'cumple' : null, // el «tipo» antiguo queda en su icono
          sola: !!(repite && f.sola && f.tipo !== 'cumple') };
        if (isEdit) Object.assign(existing, d);
        else db.tareas.push({ id: uid(), ...d, estado: 'pendiente', creada: hoy() });
        save(); ponerAlDia(); s.close(); render(); toast(isEdit ? 'Tarea guardada' : 'Tarea creada');
      },
      toggle: (t, s) => { s.close(); toggleTarea(existing); },
      del: (t, s) => {
        if (!confirm(`¿Eliminar la tarea «${existing.titulo}»?`)) return;
        db.tareas = db.tareas.filter(x => x.id !== existing.id);
        save(); s.close(); render(); toast('Tarea eliminada');
      },
    },
    // Cursor en «Tarea» solo al crear una nueva (no en cada redibujado: en iPhone sacaría el teclado una y otra vez)
    onRender: s => { if (!isEdit && !s.enfocado) { s.enfocado = true; setTimeout(() => s.el.querySelector('[data-input=titulo]')?.focus(), 300); } },
  });
}

/* ---------------- Listas (compra, AliExpress, regalos…) ----------------
   No son tareas: cosas sueltas que se apuntan para no olvidarlas. Dos colecciones, sincronizadas registro a registro:
   - db.listas: { id, u, nombre, icono, inicio (mostrar en Inicio), creada (ms), orden }
   - db.elementos: { id, u, lista, texto, nota, hecho, creado (ms), orden }
   Orden: «orden» si se ha reordenado (mantener pulsado y arrastrar) y, si no, la fecha de creación: lo nuevo va al final.
   Lo tachado se queda plegado al final hasta que se quita con «Quitar tachados». */
const ICONOS_LISTA = ['🛒', '📦', '🎁', '🎅', '🏠', '💊', '🧰', '👕', '📚', '✈️', '🍽️', '📝'];
const lista = id => db.listas.find(l => l.id === id);
const elemento = id => db.elementos.find(e => e.id === id);
const ordenDe = x => x.orden ?? x.creada ?? x.creado ?? 0;
const listasOrden = () => [...db.listas].sort((a, b) => ordenDe(a) - ordenDe(b));
const quedan = id => db.elementos.filter(e => e.lista === id && !e.hecho).length;
const cosasTxt = n => n ? plural(n, 'cosa', 'cosas') : 'Vacía';
const listaRow = (l, enInicio = false, ord = false) => `<button class="row" data-act="abrirLista" data-id="${l.id}" ${ord ? `data-oid="${l.id}"` : ''}><span class="ico" style="background:var(--line)">${l.icono || I.list}</span><div class="main"><div class="name">${esc(l.nombre)}</div><div class="sub">${cosasTxt(quedan(l.id))}${!enInicio && l.inicio ? ' · en Inicio' : ''}</div></div>${ord ? ASA : '<span class="chev">›</span>'}</button>`;
const elementoRow = (e, ord = false) => `<div class="row ${e.hecho ? 'done' : ''}" ${ord ? `data-oid="${e.id}"` : ''}><button class="check ${e.hecho ? 'on' : ''}" data-act="toggleElemento" data-id="${e.id}" aria-label="${e.hecho ? 'Quitar el tachado' : 'Tachar'}"></button>
  <button class="rowmain" data-act="editElemento" data-id="${e.id}"><div class="main"><div class="name">${esc(e.texto)}</div>${e.nota ? `<div class="sub">${esc(e.nota)}</div>` : ''}</div></button>${ord ? ASA : ''}</div>`;

function viewListas() {
  const l = ui.lista && lista(ui.lista);
  if (!l) {
    ui.lista = null;
    const seg = `<div class="seg" style="margin:6px 0 4px">${[['notas', 'Notas'], ['listas', 'Listas']].map(([k, n]) => `<button class="${ui.seccion === k ? 'on' : ''}" data-act="seccion" data-s="${k}">${n}</button>`).join('')}</div>`;
    if (ui.seccion !== 'listas') return seg + viewNotas();
    const ls = listasOrden();
    return seg + (ls.length ? `${ls.map(x => listaRow(x, false, ls.length > 1)).join('')}<button class="fold" data-act="nuevaLista" style="margin-top:6px">+ Añadir lista</button>`
      : `<div class="empty-state">No tienes listas.<br>Pulsa <b>+</b> para añadir una lista.</div>`);
  }
  const items = db.elementos.filter(e => e.lista === l.id);
  const pend = items.filter(e => !e.hecho).sort((a, b) => ordenDe(a) - ordenDe(b));
  const hechos = items.filter(e => e.hecho).sort((a, b) => (b.u || 0) - (a.u || 0));
  const borrador = ui.borrador?.lista === l.id ? ui.borrador.texto : '';
  return `<div class="lista-cab"><button class="link" data-act="cerrarLista">‹ Listas</button><button class="link" data-act="editLista">Editar lista</button></div>
    <div class="field lista-add"><input id="addItem" data-lista="${l.id}" value="${esc(borrador)}" placeholder="Añadir a ${esc(l.nombre)}…" enterkeyhint="done" autocomplete="off" autocapitalize="sentences"><button class="add-ok" data-act="añadirItem" aria-label="Añadir">${I.tick}</button></div>
    ${pend.length ? pend.map(e => elementoRow(e, pend.length > 1)).join('') : `<div class="empty-state" style="padding:22px 10px">${hechos.length ? 'Todo tachado.' : 'No tienes nada apuntado.'}<br>Escribe arriba y pulsa Intro o ✓ para añadir.</div>`}
    ${hechos.length ? `<button class="fold" data-act="toggleTachados">${ui.verTachados ? '▾' : '▸'} Tachados (${hechos.length})</button>${ui.verTachados ? hechos.map(e => elementoRow(e)).join('') : ''}
      <button class="link" data-act="quitarTachados">Quitar tachados</button>` : ''}`;
}
// Apunta lo escrito en el campo de arriba y deja el cursor ahí para seguir apuntando
// (con el botón ✓ y el teclado cerrado, no se vuelve a abrir el teclado)
function añadirElemento(inp, enfocar = true) {
  const texto = inp.value.trim(), l = lista(inp.dataset.lista);
  if (!texto || !l) return;
  db.elementos.push({ id: uid(), lista: l.id, texto, nota: '', hecho: false, creado: Date.now() });
  ui.borrador = null; save(); render();
  if (enfocar) $('#addItem')?.focus();
}
function abrirLista(id, enfocar = false) {
  ui.tab = 'listas'; ui.seccion = 'listas'; ui.lista = id; ui.verTachados = false; render(); window.scrollTo(0, 0);
  if (enfocar) $('#addItem')?.focus();
}
function fabListas() {
  const ls = listasOrden();
  if (!ls.length) return openListaForm(null);
  pickList('Apuntar en…', [...ls.map(l => [l.id, `${l.icono ? l.icono + ' ' : I.list}${esc(l.nombre)}`]), ['__nueva', '+ Añadir lista']], null, v => v === '__nueva' ? openListaForm(null) : abrirLista(v, true));
}

function openListaForm(existing) {
  const isEdit = !!existing;
  const f = existing ? { nombre: existing.nombre, icono: existing.icono || null, inicio: !!existing.inicio } : { nombre: '', icono: null, inicio: false };
  const sug = sugeridos(usadosEn(db.listas), ICONOS_LISTA);
  openSheet({
    cls: 'full',
    render: () => `${head(isEdit ? 'Editar lista' : 'Nueva lista')}
      <div class="field"><label>Nombre</label><div class="tarea-tit"><button class="nota-ico ${f.icono ? '' : 'vacio'}" data-act="elegirIcono" aria-label="Icono de la lista">${f.icono ? esc(f.icono) : IC.emojiMas}</button><input data-input="nombre" value="${esc(f.nombre)}"></div></div>
      <button class="set-row" data-act="inicio"><span class="t">Mostrar en Inicio<div class="small">Mientras tenga algo apuntado</div></span><span class="switch ${f.inicio ? 'on' : ''}"></span></button>
      <div class="form-foot">${isEdit ? '<button class="btn ghost" data-act="del">Eliminar</button>' : ''}<button class="btn navy" data-act="save">Guardar</button></div>`,
    actions: {
      nombre: t => f.nombre = t.value,
      elegirIcono: (t, s) => openIcono(f.icono, sug, e => { f.icono = e; s.refresh(); }),
      inicio: (t, s) => { f.inicio = !f.inicio; s.refresh(); },
      save: (t, s) => {
        if (!f.nombre.trim()) return toast('Ponle un nombre a la lista');
        const d = { nombre: f.nombre.trim(), icono: f.icono, inicio: f.inicio };
        if (isEdit) { Object.assign(existing, d); save(); s.close(); render(); return toast('Lista guardada'); }
        const id = uid();
        db.listas.push({ id, ...d, creada: Date.now() });
        save(); s.close(); abrirLista(id, true); toast('Lista creada');
      },
      del: (t, s) => {
        const n = db.elementos.filter(e => e.lista === existing.id).length;
        if (!confirm(`¿Eliminar la lista «${existing.nombre}»${n ? ` y ${plural(n, 'cosa apuntada', 'cosas apuntadas')}` : ''}?`)) return;
        db.listas = db.listas.filter(x => x.id !== existing.id);
        db.elementos = db.elementos.filter(e => e.lista !== existing.id);
        ui.lista = null; save(); s.close(); render(); toast('Lista eliminada');
      },
    },
    onRender: s => { if (!isEdit && !s.enfocado) { s.enfocado = true; setTimeout(() => s.el.querySelector('[data-input=nombre]')?.focus(), 300); } },
  });
}

function openElementoForm(e) {
  const f = { texto: e.texto, nota: e.nota || '', lista: e.lista };
  openSheet({
    render: () => `${head('Editar')}
      <div class="field"><label>Qué</label><input data-input="texto" value="${esc(f.texto)}"></div>
      ${db.listas.length > 1 ? `<div class="frow"><span>Lista</span><span class="v">${esc(lista(f.lista)?.nombre || '')} ›</span><select class="overlay" data-on="lista">${listasOrden().map(l => `<option value="${l.id}" ${l.id === f.lista ? 'selected' : ''}>${l.icono ? l.icono + ' ' : ''}${esc(l.nombre)}</option>`).join('')}</select></div>` : ''}
      <textarea class="note" rows="2" placeholder="Nota (opcional)" data-input="nota">${esc(f.nota)}</textarea>
      <div class="form-foot"><button class="btn ghost" data-act="del">Eliminar</button><button class="btn navy" data-act="save">Guardar</button></div>`,
    actions: {
      texto: t => f.texto = t.value, nota: t => f.nota = t.value,
      lista: (t, s) => { f.lista = t.value; s.refresh(); },
      save: (t, s) => {
        if (!f.texto.trim()) return toast('Escribe qué es');
        Object.assign(e, { texto: f.texto.trim(), nota: f.nota.trim(), lista: f.lista });
        save(); s.close(); render(); toast(f.lista !== ui.lista ? `Movido a ${lista(f.lista)?.nombre}` : 'Guardado');
      },
      del: (t, s) => { db.elementos = db.elementos.filter(x => x.id !== e.id); save(); s.close(); render(); toast('Eliminado'); },
    },
  });
}

/* ---------------- Notas (en la pestaña Notas, junto a las Listas) ----------------
   Texto libre, como las notas del iPhone: db.notas = [{ id, u, texto, icono, fijada, creada (ms) }]. La primera línea es el
   título. Se guardan solas mientras se escribe (sin botón Guardar) y una nota que se queda vacía se borra al cerrarla.
   Resumen: las fijadas arriba y luego las demás, por la última modificación (u); buscador a partir de 4 notas.
   Se sincronizan registro a registro como las tareas (gana la versión más reciente de cada nota) y van en las copias. */
const ICONOS_NOTA = ['📝', '💡', '📌', '🍳', '📞', '🔑', '🏠', '✈️', '🎁', '📚', '🎬', '🎵', '💼', '💰', '🩺', '🐶', '🌱', '⭐', '❤️', '🛠️'];
const nota = id => db.notas.find(n => n.id === id);
const lineasNota = txt => (txt || '').split('\n').map(x => x.trim()).filter(Boolean);
const tituloNota = n => lineasNota(n.texto)[0] || 'Nota sin título';
const sinTildes = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Orden: las que no se han movido nunca, arriba y de la más nueva a la más antigua; luego las ordenadas a mano («orden»)
const porOrdenNota = (a, b) => a.orden == null && b.orden == null ? (b.creada || 0) - (a.creada || 0) : a.orden == null ? -1 : b.orden == null ? 1 : a.orden - b.orden;
const notasOrden = () => [...db.notas].sort((a, b) => (b.fijada ? 1 : 0) - (a.fijada ? 1 : 0) || porOrdenNota(a, b));
function fechaNota(ms) {
  if (!ms) return '';
  const d = new Date(ms), k = dayKey(d), hoy = new Date(), ayer = new Date(); ayer.setDate(ayer.getDate() - 1);
  if (k === dayKey(hoy)) return `hoy, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (k === dayKey(ayer)) return 'ayer';
  return fmtDia(k);
}
const notaRow = (n, grp) => `<button class="row" data-act="abrirNota" data-id="${n.id}" ${grp ? `data-oid="${n.id}" data-ogrp="${grp}"` : ''}><span class="ico nota-ic">${n.icono || I.nota}</span><div class="main"><div class="name">${esc(tituloNota(n))}</div>${lineasNota(n.texto)[1] ? `<div class="sub">${esc(lineasNota(n.texto)[1])}</div>` : ''}</div>${grp ? ASA : '<span class="chev">›</span>'}</button>`;
const notaInicioRow = n => { const [, ...r] = lineasNota(n.texto), sub = r.slice(0, 2).join('\n');
  return `<button class="row" data-act="abrirNota" data-id="${n.id}"><span class="ico nota-ic">${n.icono || I.nota}</span><div class="main"><div class="name">${esc(tituloNota(n))}</div>${sub ? `<div class="sub dos">${esc(sub)}</div>` : ''}</div><span class="chev">›</span></button>`; };
function notasRes() {
  const q = sinTildes(ui.buscaNota || '').trim(), todas = notasOrden();
  if (q) { const ns = todas.filter(n => sinTildes(n.texto).includes(q)); return ns.length ? ns.map(n => notaRow(n)).join('') : '<div class="empty-state" style="padding:22px 10px">No tienes notas con ese texto.</div>'; }
  const fij = todas.filter(n => n.fijada), resto = todas.filter(n => !n.fijada);
  const filas = (l, grp) => l.map(n => notaRow(n, l.length > 1 && grp)).join('');
  return fij.length ? `<h2 class="sec">Fijadas</h2>${filas(fij, 'fij')}${resto.length ? `<h2 class="sec">Notas</h2>${filas(resto, 'res')}` : ''}` : filas(resto, 'res');
}
function viewNotas() {
  if (!db.notas.length) { ui.buscaNota = ''; return `<div class="empty-state">No tienes notas.<br>Pulsa <b>+</b> para añadir una nota.</div>`; }
  return `${db.notas.length >= 4 ? `<div class="field busca"><input id="buscaNota" type="search" value="${esc(ui.buscaNota || '')}" placeholder="Buscar en tus notas" autocomplete="off" enterkeyhint="search"></div>` : ''}
    <div id="notasRes">${notasRes()}</div>
    ${sync?.token ? '<p class="small" style="margin-top:18px">Tus notas se guardan también en tu repositorio privado de GitHub, sin cifrar: no apuntes contraseñas ni números de tarjeta.</p>' : ''}`;
}
// Texto de la nota para leer: los enlaces en azul y se pueden tocar. El texto que se ve es exactamente el escrito, así
// la posición donde se toca es la misma en el campo al pasar a escribir.
const RE_ENLACE = /\b(?:https?:\/\/|www\.)[^\s<>"]+[^\s<>".,;:!?)»”']/gi;
const conEnlaces = txt => { let h = '', k = 0; for (const m of (txt || '').matchAll(RE_ENLACE)) { h += esc(txt.slice(k, m.index)) + `<a href="${esc(/^www\./i.test(m[0]) ? 'https://' + m[0] : m[0])}" target="_blank" rel="noopener">${esc(m[0])}</a>`; k = m.index + m[0].length; } return h + esc((txt || '').slice(k)); };
// Altura (en px, desde arriba del contenido) del carácter «pos» de un textarea: un clon invisible con el mismo estilo
function caretY(c, pos) {
  let m = document.getElementById('caretMedida');
  if (!m) { m = document.createElement('div'); m.id = 'caretMedida'; document.body.appendChild(m); }
  const cs = getComputedStyle(c);
  Object.assign(m.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', whiteSpace: 'pre-wrap', overflowWrap: cs.overflowWrap, wordBreak: cs.wordBreak, boxSizing: cs.boxSizing,
    width: c.clientWidth + 'px', font: cs.font, lineHeight: cs.lineHeight, padding: cs.padding, letterSpacing: cs.letterSpacing });
  m.textContent = c.value.slice(0, pos); const sp = document.createElement('span'); sp.textContent = '\u200b'; m.appendChild(sp);
  return sp.offsetTop;
}
const crecer = el => { if (!el) return; el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; };

/* Editor. Título (la primera línea, en grande) y texto en campos aparte; se guarda como un solo texto. El texto se ve con
   los enlaces tocables y, al tocar fuera de un enlace, se pasa a escribir justo ahí. Los campos crecen con lo escrito y
   es la hoja la que hace scroll (con margen abajo): así, con el teclado abierto, se llega al principio y al final.
   Se guarda sola (save() 0,6 s después de dejar de escribir) y se busca siempre por id (una sincronización puede
   sustituir los objetos de db mientras está abierta). La hoja no es «live»: nunca se redibuja mientras se escribe. */
function openNota(id) {
  let nid = id, timer = null;
  const n = () => nid && nota(nid);
  const asegura = () => { let x = n(); if (!x) { x = { id: uid(), texto: '', icono: null, fijada: false, creada: Date.now() }; db.notas.push(x); nid = x.id; } return x; };
  // Mientras se escribe solo se guarda: redibujar la vista de detrás cambia la altura de la página y, en el iPhone,
  // Safari recoloca el cursor (saltaba al título o se quedaba bajo el teclado). La vista se redibuja al cerrar.
  const guardar = (vista = false) => { clearTimeout(timer); timer = null; save(); if (vista) render(); };
  const partes = () => { const tx = n()?.texto || '', k = tx.indexOf('\n'); return k < 0 ? [tx, ''] : [tx.slice(0, k), tx.slice(k + 1)]; };
  const s = openSheet({
    cls: 'full nota-ed',
    render: () => { const x = n(), [tit, cuerpo] = partes(); return `${head('', x?.u ? 'Editada ' + fechaNota(x.u) : 'Nueva nota', `<button class="iconbtn" data-act="menu" aria-label="Más opciones">${IC.mas}</button>`)}
      <div class="nota-tit"><button class="nota-ico ${x?.icono ? '' : 'vacio'}" data-act="icono" aria-label="Icono de la nota">${x?.icono || IC.emojiMas}</button>
        <textarea id="notaTit" rows="1" data-input="titulo" placeholder="Título" autocapitalize="sentences" enterkeyhint="next">${esc(tit)}</textarea></div>
      <div id="notaVer" class="nota-ver ${cuerpo ? '' : 'ph'}">${cuerpo ? conEnlaces(cuerpo) : 'Escribe aquí…'}</div>
      <textarea id="notaCuerpo" data-input="cuerpo" placeholder="Escribe aquí…" autocapitalize="sentences" hidden>${esc(cuerpo)}</textarea>`; },
    actions: {
      titulo: (t, s) => {
        const c = s.el.querySelector('#notaCuerpo');
        if (t.value.includes('\n')) { const k = t.value.indexOf('\n'); c.value = t.value.slice(k + 1) + (c.value ? '\n' + c.value : ''); t.value = t.value.slice(0, k); verTexto(s); } // pegado con varias líneas
        cambia(s); crecer(t);
      },
      cuerpo: (t, s) => cambia(s),
      icono: (t, s) => openIcono(n()?.icono || null, sugeridos(usadosEn(db.notas), ICONOS_NOTA), e => { asegura().icono = e; guardar(true); s.refresh(); }),
      menu: (t, s) => menuNota(s),
    },
    onRender: s => {
      if (id && !s.pistaVista) { s.pistaVista = true; setTimeout(() => sheets.includes(s) && pistaEnHoja('nota'), 700); }
      crecer(s.el.querySelector('#notaTit'));
      if (!id && !s.enfocado) { s.enfocado = true; setTimeout(() => s.el.querySelector('#notaTit')?.focus(), 300); }
    },
    onClose: () => {
      clearTimeout(timer);
      const x = n();
      if (x && !x.texto.trim()) db.notas = db.notas.filter(y => y.id !== x.id); // vacía: no se queda
      save(); render();
      visualViewport?.removeEventListener('resize', ajustar); visualViewport?.removeEventListener('scroll', ajustar);
      soltarPagina();
      if ($('#pista.en-hoja')) $('#pista').remove();
    },
  });
  s.live = false;
  s.wrap.classList.add('nota-wrap');
  /* La página de detrás no se mueve mientras la nota está abierta (fija en su sitio): si no, el iPhone la desplaza al
     abrirse el teclado y la hoja salta. Al cerrar, vuelve a donde estaba. La barra de pestañas se ve debajo de la nota
     (como una página más) y tocar una pestaña cierra la nota. */
  const yPagina = window.scrollY, B = document.body.style;
  Object.assign(B, { position: 'fixed', top: -yPagina + 'px', left: '0', right: '0' });
  document.documentElement.classList.add('con-nota');
  document.documentElement.style.setProperty('--tabbar-h', ($('#tabbar')?.offsetHeight || 0) + 'px');
  function soltarPagina() {
    Object.assign(B, { position: '', top: '', left: '', right: '' }); window.scrollTo(0, yPagina);    if (!sheets.some(x => x.wrap.classList.contains('nota-wrap'))) document.documentElement.classList.remove('con-nota');
  }
  /* Teclado del iPhone: no encoge la pantalla, se pone encima. La hoja se ajusta al trozo visible (visualViewport) y,
     escribiendo el texto, el campo ocupa justo ese espacio y hace scroll por dentro (el iPhone mantiene el cursor a la
     vista); el título queda arriba. Solo se recoloca la hoja: el scroll del texto lo lleva el propio campo (tocarlo
     aquí en cada movimiento del teclado era lo que hacía saltar la vista). Una sola vez, al abrirse el teclado, se
     comprueba que el cursor no haya quedado tapado. */
  let conTeclado = false;
  function ajustar() {
    const vv = window.visualViewport, w = s.wrap; if (!vv) return;
    let teclado;
    // En Android el teclado encoge la pantalla: la hoja ya acaba encima de él y solo tiene que llegar hasta abajo
    if (NATIVO) teclado = tecladoAndroid();
    else {
      teclado = innerHeight - vv.height > 80;
      w.style.top = teclado ? vv.offsetTop + 'px' : ''; w.style.height = teclado ? vv.height + 'px' : ''; w.style.bottom = teclado ? 'auto' : '';
    }
    w.classList.toggle('teclado', teclado);
    if (s.el.classList.contains('escribiendo')) s.el.scrollTop = 0;
    if (teclado && !conTeclado) setTimeout(alaVista, 50);
    conTeclado = teclado;
  }
  visualViewport?.addEventListener('resize', ajustar); visualViewport?.addEventListener('scroll', ajustar);
  // Escribiendo, la hoja no hace scroll (el iPhone a veces la desplaza para enseñar el cursor y tapaba el título)
  s.el.addEventListener('scroll', () => { if (s.el.classList.contains('escribiendo') && s.el.scrollTop) s.el.scrollTop = 0; });
  // Si el cursor del texto queda fuera de lo visible del campo (por ejemplo, al abrirse el teclado), se lleva a la vista
  function alaVista() {
    const c = s.el.querySelector('#notaCuerpo'); if (!c || c.hidden || document.activeElement !== c) return;
    const y = caretY(c, c.selectionStart), h = parseFloat(getComputedStyle(c).lineHeight) || 24;
    if (y - c.scrollTop > c.clientHeight - h * 1.5) c.scrollTop = y - c.clientHeight + h * 2;
    else if (y - c.scrollTop < 0) c.scrollTop = Math.max(0, y - h);
  }
  function cambia(s) {
    const tit = s.el.querySelector('#notaTit').value, cuerpo = s.el.querySelector('#notaCuerpo').value, tx = cuerpo ? tit + '\n' + cuerpo : tit;
    if (!n() && !tx.trim()) return;
    asegura().texto = tx;
    clearTimeout(timer); timer = setTimeout(guardar, 600);
  }
  // Pasar del texto para leer al campo para escribir, con el cursor en la posición tocada
  function escribir(s, pos, yToque = null) {
    const v = s.el.querySelector('#notaVer'), c = s.el.querySelector('#notaCuerpo');
    const dentro = yToque != null ? yToque - v.getBoundingClientRect().top : null; // altura de la línea tocada dentro del texto
    s.el.classList.add('escribiendo'); s.el.scrollTop = 0;
    v.hidden = true; c.hidden = false; c.style.height = ''; c.focus({ preventScroll: true });
    const p = Math.min(pos ?? c.value.length, c.value.length); c.setSelectionRange(p, p);
    // La línea tocada se queda a la misma altura de la pantalla, pero nunca en la parte que va a tapar el teclado (así
    // el iPhone no tiene que desplazar la pantalla para enseñar el cursor); luego, que el cursor quede a la vista
    if (dentro != null) c.scrollTop = Math.max(0, dentro - (Math.min(yToque, innerHeight * .35) - c.getBoundingClientRect().top));
    alaVista(); setTimeout(ajustar, 350);
  }
  function verTexto(s) {
    const v = s.el.querySelector('#notaVer'), c = s.el.querySelector('#notaCuerpo');
    v.innerHTML = c.value ? conEnlaces(c.value) : 'Escribe aquí…'; v.classList.toggle('ph', !c.value);
  }
  s.el.addEventListener('click', ev => {
    const v = ev.target.closest('#notaVer'); if (!v || ev.target.closest('a')) return;
    let pos = null;
    if (!v.classList.contains('ph')) {
      const rg = document.caretRangeFromPoint?.(ev.clientX, ev.clientY), cp = !rg && document.caretPositionFromPoint?.(ev.clientX, ev.clientY);
      const nodo = rg ? rg.startContainer : cp?.offsetNode, off = rg ? rg.startOffset : cp?.offset;
      if (nodo && v.contains(nodo)) { pos = 0; const w = document.createTreeWalker(v, NodeFilter.SHOW_TEXT); while (w.nextNode() && w.currentNode !== nodo) pos += w.currentNode.length; pos += off || 0; }
    }
    escribir(s, pos ?? (v.classList.contains('ph') ? 0 : null), ev.clientY);
  });
  s.el.addEventListener('keydown', ev => { // Intro en el título: a escribir el texto, al principio
    if (ev.target.id === 'notaTit' && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); escribir(s, 0); }
  });
  s.el.addEventListener('focusout', ev => { if (ev.target.id === 'notaCuerpo') setTimeout(() => {
    const c = s.el.querySelector('#notaCuerpo'); if (!c || document.activeElement === c) return;
    // Vuelve a la vista para leer, más o menos en el mismo sitio del texto
    const arriba = c.scrollTop; verTexto(s); c.hidden = true; s.el.querySelector('#notaVer').hidden = false; s.el.classList.remove('escribiendo');
    s.el.scrollTop = arriba; setTimeout(ajustar, 350);
  }, 0); });

  // Menú de los tres puntos
  function menuNota(s) {
    const x = n();
    if (!x || !x.texto.trim()) return toast('Escribe algo primero');
    pickList('Nota', [['fijar', `${IC.fijar}${x.fijada ? 'Dejar de fijar' : 'Fijar'}`], ['inicio', `${I.home}${x.inicio ? 'Quitar de Inicio' : 'Mostrar en Inicio'}`], ['duplicar', `${IC.duplicar}Duplicar`], ['lista', `${I.list}Convertir en lista`], ['borrar', `${IC.borrar}Eliminar`]], null, v => {
      const y = n(); if (!y) return;
      if (v === 'fijar') { y.fijada = !y.fijada; y.orden = null; guardar(true); s.refresh(); toast(y.fijada ? 'Nota fijada' : 'Ya no está fijada'); }
      if (v === 'inicio') { y.inicio = !y.inicio; guardar(true); s.refresh(); toast(y.inicio ? 'Ahora sale en Inicio' : 'Ya no sale en Inicio'); }
      if (v === 'duplicar') {
        const [tit, ...resto] = y.texto.split('\n'), copia = { id: uid(), texto: [`${tit} (copia)`, ...resto].join('\n'), icono: y.icono || null, fijada: false, creada: Date.now() };
        db.notas.push(copia); s.close(); openNota(copia.id); toast('Nota duplicada');
      }
      if (v === 'lista') {
        const [nombre, ...lineas] = lineasNota(y.texto), cosas = lineas.map(l => l.replace(/^([-*•·–]|\[[ xX]?\]|\d+[.)])\s*/, '').trim()).filter(Boolean);
        if (!cosas.length) return toast('Escribe debajo del título lo que irá en la lista, una cosa por línea');
        if (!confirm(`Se creará la lista «${nombre}» con ${plural(cosas.length, 'cosa', 'cosas')} y se borrará esta nota. ¿Continuar?`)) return;
        const lid = uid(), ahora = Date.now();
        db.listas.push({ id: lid, nombre: nombre.slice(0, 60), icono: y.icono || null, inicio: false, creada: ahora });
        cosas.forEach((c, i) => db.elementos.push({ id: uid(), lista: lid, texto: c, nota: '', hecho: false, creado: ahora + i }));
        db.notas = db.notas.filter(z => z.id !== y.id); nid = null; s.close(); abrirLista(lid); toast('Lista creada');
      }
      if (v === 'borrar') {
        if (!confirm(`¿Eliminar la nota «${tituloNota(y)}»?`)) return;
        db.notas = db.notas.filter(z => z.id !== y.id); nid = null; s.close(); toast('Nota eliminada');
      }
    });
  }
}
// Hoja para elegir el icono (emoji), común a tareas, notas, listas, cuentas y categorías (desde savey.js): los sugeridos,
// «Otro icono» y, si ya hay uno, «Sin icono». Se abre desde el cuadrado a la izquierda del título o del nombre (botón
// .nota-ico dentro de .tarea-tit), que sin icono enseña la carita con + (IC.emojiMas): nada sale elegido al crear.
function openIcono(actual, sug, alElegir) {
  const poner = (e, s) => { alElegir(e); s.close(); };
  $('#pista.en-hoja')?.remove(); // la pista de la hoja de debajo taparía esta
  openSheet({
    render: () => `${head('Icono')}
      <div class="iconos">${conPropio(sug, actual).map(ic => `<button class="${actual === ic ? 'on' : ''}" data-act="icono" data-v="${ic}">${ic}</button>`).join('')}${campoEmoji('iconoLibre')}</div>
      ${actual ?'<div class="form-foot"><button class="btn ghost" data-act="quitar">Sin icono</button></div>' : ''}`,
    actions: {
      icono: (t, s) => poner(t.dataset.v, s),
      iconoLibre: (t, s) => { const e = primerEmoji(t.value); if (e) poner(e, s); },
      quitar: (t, s) => poner(null, s),
    },
  });
}

/* ---------------- Trabajo: días libres y no laborables ----------------
   Una sola bolsa de días libres por año: vacaciones + libre disposición (vacacionesTotales, igual cada año)
   más los festivos locales y autonómicos que la empresa da ese año como días a pedir (trabajo.festivos[año]).
   Para la empresa los festivos son una cantidad de días, no fechas: se gastan el día que se quiera.
   Cada día pedido cuenta para un año ("año" de la ausencia), que puede no ser el de su fecha
   (por ejemplo, días de enero de 2027 que son de las vacaciones de 2026). Un día suelto puede ser medio día ("medio").
   «Festivo»: un día no laborable que no sale solo (como las fiestas nacionales o el 24 y 31 de diciembre). No descuenta
   de nada ni cuenta para ningún año: se ve en rojo en el calendario, va con los no laborables y no cuenta como
   laborable para las demás peticiones. */
const TIPOS_AUS = {
  vacaciones: { n: 'Vacaciones', icon: '🏖️', color: '#e8659b' },
  asuntos_propios: { n: 'Libre disposición', icon: '🗓️', color: '#5b9cf0' }, // ya no se ofrece al pedir días (cuenta igual que vacaciones); se conserva para las antiguas
  festivo: { n: 'Festivo', icon: '🎉', color: '#e0605f' },
  otro: { n: 'Otro (no descuenta)', icon: '📄', color: '#7a7f8c' },
};
const esFestivo = a => a.tipo === 'festivo';
// Fechas de los festivos fijados por la empresa (para no contarlas como laborables en otras peticiones)
const fechasFestivos = () => { const s = new Set(); for (const a of db.trabajo.ausencias) if (esFestivo(a)) for (let d = parseDia(a.desde); dayKey(d) <= a.hasta; d.setDate(d.getDate() + 1)) s.add(dayKey(d)); return s; };
const ESTADOS = { por_pedir: 'Planificado', pedido: 'Pedido', aprobado: 'Aprobado', disfrutado: 'Disfrutado' };
// Lo que se elige: «Disfrutado» no, porque un aprobado ya pasado se muestra solo como disfrutado (estadoReal)
const ESTADOS_ELEGIR = { por_pedir: 'Planificado', pedido: 'Pedido', aprobado: 'Aprobado' };
const descuenta = a => a.tipo === 'vacaciones' || a.tipo === 'asuntos_propios';
const añoDe = a => (!esFestivo(a) && a['año']) || +a.desde.slice(0, 4); // un festivo es del año en que cae
const aus = id => db.trabajo.ausencias.find(a => a.id === id);
// Aprobada y ya pasada cuenta sola como disfrutada (sin tocar el dato guardado)
const estadoReal = a => { const e = esFestivo(a) ? 'aprobado' : a.estado; return e === 'aprobado' && a.hasta < hoy() ? 'disfrutado' : e; }; // un festivo siempre está concedido

// Domingo de Pascua (algoritmo de Meeus/Jones/Butcher), para el Viernes Santo
function pascua(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, mes - 1, dia);
}
// Días no laborables fijos de un año que caen entre semana: fiestas nacionales comunes a toda España (no se piden)
// y los días que da la empresa (24 y 31 de diciembre). No cuentan como días libres.
const NACIONALES = [['01-01', 'Año Nuevo'], ['01-06', 'Epifanía del Señor'], ['05-01', 'Fiesta del Trabajo'], ['08-15', 'Asunción de la Virgen'], ['10-12', 'Fiesta Nacional de España'], ['11-01', 'Todos los Santos'], ['12-06', 'Día de la Constitución'], ['12-08', 'Inmaculada Concepción'], ['12-25', 'Navidad']];
const EMPRESA = [['12-24', 'Nochebuena'], ['12-31', 'Nochevieja']];
// Ajustes del calendario (Configuración → Calendario), en trabajo.cal (se sincroniza con el resto de «trabajo»):
//  - nacionales: añadir solas las fiestas nacionales de España; autonomicos + sitio: las autonómicas y locales de ese sitio;
//  - empresa: el 24 y el 31 de diciembre libres (si falta, sí: así estaba antes; a quien empieza, no);
//  - modo: 'fecha' (se libran en su fecha: van con los no laborables) o 'bolsa' (la empresa las da como días que se piden
//    cuando se quiera: se suman a los días libres del año; es el caso de Álvaro).
const SITIOS = { badajoz: 'Badajoz', madrid: 'Madrid', sevilla: 'Sevilla' }; // por orden alfabético (así salen en el desplegable)
const cal = () => db.trabajo.cal || {};
// «Gestión de vacaciones» (Configuración → Calendario): sin ella, ni tarjeta de días libres ni «Pedir días» (para quien no trabaja
// por cuenta ajena); los festivos y los días «Otro» se siguen pudiendo añadir. Si falta, sí.
const vacOn = () => cal().vacaciones !== false;
const tipoDescuenta = k => k === 'vacaciones' || k === 'asuntos_propios';
const _noLab = {};
// Los que se pueden quitar a mano (Calendario → Lista → No laborables → Quitar), por si ese año se trabaja o la empresa
// deja de darlo: trabajo.quitados = { 'AAAA-MM-DD': true }. Por fecha, así el año siguiente vuelve a salir.
const quitado = f => !!db.trabajo.quitados?.[f];
const noLaborables = y => noLaborablesTodos(y).filter(([f]) => !quitado(f));
// Todos los fijos de un año según los ajustes, también los que caen en fin de semana (sin repetir fecha)
function noLabBase(y) {
  const c = cal(), k = `${y}|${c.nacionales !== false}|${c.empresa !== false}|${c.modo}|${c.autonomicos ? c.sitio : ''}`;
  if (_noLab[k]) return _noLab[k];
  const vs = pascua(y); vs.setDate(vs.getDate() - 2);
  const l = [...(c.nacionales !== false ? [...NACIONALES.map(([md, n]) => [`${y}-${md}`, n, 'nacional']), [dayKey(vs), 'Viernes Santo', 'nacional']] : []),
    ...(c.empresa !== false ? EMPRESA.map(([md, n]) => [`${y}-${md}`, n, 'empresa']) : []),
    ...(c.modo === 'fecha' && c.autonomicos && SITIOS[c.sitio] ? festivosSitio(c.sitio, y) : [])];
  const vistos = new Set();
  return _noLab[k] = l.filter(([f]) => !vistos.has(f) && vistos.add(f)).sort((a, b) => a[0].localeCompare(b[0]));
}
// Los que caen entre semana (los que cuentan): con los quitados, para la lista de No laborables
const noLaborablesTodos = y => noLabBase(y).filter(([f]) => { const d = parseDia(f).getDay(); return d !== 0 && d !== 6; });
// La lista ya calculada se guarda en los datos (trabajo.noLab = { AAAA: [[fecha, nombre, tipo]…] }, del año pasado al
// siguiente, también en fin de semana y sin los quitados) para que el widget y Google Calendar pinten exactamente lo mismo
// que Nora sin repetir sus reglas. Se pone al día al guardar (stamp), al abrir y al recibir datos de otro dispositivo.
function actualizarNoLab() {
  const y = new Date().getFullYear(), l = {};
  for (const a of [y - 1, y, y + 1]) l[a] = noLabBase(a).filter(([f]) => !quitado(f));
  if (JSON.stringify(l) === JSON.stringify(db.trabajo.noLab)) return false;
  db.trabajo.noLab = l; return true;
}
const TIPO_NOLAB = { nacional: ['📅', 'Fiesta nacional'], empresa: ['🏢', 'Lo da la empresa'], 'autonómico': ['📍', 'Fiesta autonómica'], local: ['📍', 'Fiesta local'] };
const esNoLaborable = f => noLaborables(+f.slice(0, 4)).some(([x]) => x === f);
// Pascua + n días, en AAAA-MM-DD
const dePascua = (y, n) => { const d = pascua(y); d.setDate(d.getDate() + n); return dayKey(d); };
// El lunes siguiente a cada fiesta nacional que cae en domingo (lo que hacen las comunidades casi siempre)
const trasladosLunes = y => NACIONALES.map(([md, n]) => [parseDia(`${y}-${md}`), n]).filter(([d]) => d.getDay() === 0)
  .map(([d, n]) => { d.setDate(d.getDate() + 1); return [dayKey(d), `${n} (traslado)`, 'autonómico']; });
// Festivos autonómicos y locales (los que no son fiesta nacional) de cada sitio, con sus reglas fijas. Lo que una comunidad
// o un ayuntamiento decide solo para un año va en FESTIVOS_EXCEPCIONES; si aun así algo no cuadra, se arregla a mano en
// Calendario → Lista → No laborables (Quitar, o + → Pedir días → Festivo).
// Sevilla (Andalucía): Jueves Santo, Día de Andalucía (28/2; domingo → lunes; sábado se pierde), miércoles de Feria
// (Pascua + 17) y Corpus (Pascua + 60), y los traslados. Comprobado con el BOJA y el calendario de la empresa: 2026 y 2027.
function festivosSevilla(y) {
  const l = [[dePascua(y, -3), 'Jueves Santo', 'autonómico'], [dePascua(y, 17), 'Miércoles de Feria', 'local'], [dePascua(y, 60), 'Corpus Christi', 'local'], ...trasladosLunes(y)];
  const and = new Date(y, 1, 28);
  if (and.getDay() === 0) l.push([dayKey(new Date(y, 2, 1)), 'Día de Andalucía (traslado)', 'autonómico']);
  else if (and.getDay() !== 6) l.push([dayKey(and), 'Día de Andalucía', 'autonómico']);
  return l.sort((a, b) => a[0].localeCompare(b[0]));
}
// Madrid (Comunidad y ciudad): Jueves Santo, Fiesta de la Comunidad (2/5; no se traslada), San Isidro (15/5) y la
// Almudena (9/11), y los traslados. Comprobado con el BOCM: 2026 (y 2027, con San José como excepción).
const festivosMadrid = y => [[dePascua(y, -3), 'Jueves Santo', 'autonómico'], [`${y}-05-02`, 'Fiesta de la Comunidad de Madrid', 'autonómico'],
  [`${y}-05-15`, 'San Isidro', 'local'], [`${y}-11-09`, 'Nuestra Señora de la Almudena', 'local'], ...trasladosLunes(y)];
// Badajoz (Extremadura y ciudad): Jueves Santo, Día de Extremadura (8/9), Martes de Carnaval (Pascua − 47) y San Juan
// (24/6), y los traslados. Comprobado con el DOE: 2026 y 2027 (en 2027 el 15 de agosto pasa al 11 de octubre).
const festivosBadajoz = y => [[dePascua(y, -3), 'Jueves Santo', 'autonómico'], [`${y}-09-08`, 'Día de Extremadura', 'autonómico'],
  [dePascua(y, -47), 'Martes de Carnaval', 'local'], [`${y}-06-24`, 'San Juan', 'local'], ...trasladosLunes(y)];
const FESTIVOS_EXCEPCIONES = {
  madrid: { 2027: { mas: [['2027-03-19', 'San José', 'autonómico']] } },
  badajoz: { 2027: { mas: [['2027-10-11', 'Asunción de la Virgen (traslado)', 'autonómico']], menos: ['2027-08-16'] } },
};
function festivosSitio(sitio, y) {
  const base = { sevilla: festivosSevilla, madrid: festivosMadrid, badajoz: festivosBadajoz }[sitio]?.(y) || [], ex = FESTIVOS_EXCEPCIONES[sitio]?.[y] || {};
  return [...base.filter(([f]) => !(ex.menos || []).includes(f)), ...(ex.mas || [])].filter(([f]) => { const d = parseDia(f).getDay(); return d !== 0 && d !== 6; })
    .sort((a, b) => a[0].localeCompare(b[0]));
}
// Días de festivos que se suman a la bolsa (modo 'bolsa'). Excepción de la empresa de Álvaro: en 2026, año del cambio de
// sede de Madrid a Sevilla, dio 1 local + 2 autonómicos.
const FESTIVOS_DEFECTO = { 2026: 3 };
const enBolsa = () => cal().modo === 'bolsa';
const festivosCalculo = y => !enBolsa() || !cal().autonomicos || !SITIOS[cal().sitio] ? 0
  : cal().sitio === 'sevilla' && FESTIVOS_DEFECTO[y] != null ? FESTIVOS_DEFECTO[y] : festivosSitio(cal().sitio, y).length;
// Lo que se usa: el número puesto a mano en la app para ese año o, si no hay, el calculado (en su fecha: ninguno)
const festivosAño = y => enBolsa() ? db.trabajo.festivos?.[y] ?? festivosCalculo(y) : 0;

// Días laborables de un periodo: de lunes a viernes, sin fiestas nacionales, días de empresa ni festivos fijados
// (salvo para contar el propio festivo: conFestivos).
function diasLaborables(desde, hasta, conFestivos = false) {
  if (!desde || !hasta || hasta < desde) return 0;
  if (cal().turnos && !conFestivos) return Math.round((parseDia(hasta) - parseDia(desde)) / 864e5) + 1; // con turnos cuentan todos los días
  const fest = conFestivos ? new Set() : fechasFestivos();
  let n = 0;
  for (let d = parseDia(desde), g = 0; dayKey(d) <= hasta && g < 800; d.setDate(d.getDate() + 1), g++) {
    if (d.getDay() !== 0 && d.getDay() !== 6 && !esNoLaborable(dayKey(d)) && !fest.has(dayKey(d))) n++;
  }
  return n;
}
// Días que gasta una petición (medio día = 0,5)
const diasDe = a => diasLaborables(a.desde, a.hasta, esFestivo(a)) * (a.medio ? .5 : 1);
// Año elegido en Calendario → Lista: es estado de la pantalla (vuelve al actual al reiniciar), no un dato sincronizado
const añoLista = () => ui.añoLista || new Date().getFullYear();
function contadorDias(y = añoLista()) {
  const fest = festivosAño(y), base = db.trabajo.vacacionesTotales || 0, extra = +db.trabajo.extra?.[y] || 0; // extra: días de ese año (horas extra…)
  const l = db.trabajo.ausencias.filter(a => descuenta(a) && añoDe(a) === y);
  const suma = est => l.filter(a => est.includes(estadoReal(a))).reduce((s, a) => s + diasDe(a), 0);
  const total = base + fest + extra, disfrutados = suma(['disfrutado']), pedidos = suma(['pedido', 'aprobado']), planificados = suma(['por_pedir']);
  return { base, fest, extra, total, disfrutados, pedidos, planificados, restantes: total - disfrutados - pedidos };
}
const rangoTxt = a => a.desde === a.hasta ? `${DAYS[parseDia(a.desde).getDay()]}, ${fmtDia(a.desde)}` : `${fmtDia(a.desde).slice(0, 5)} – ${fmtDia(a.hasta)}`;
const num = n => String(n).replace('.', ',');
const plural = (n, s, p) => `${num(n)} ${n === 1 ? s : p}`;
const diasTxt = n => n === .5 ? 'medio día' : plural(n, 'día', 'días');
// Selector de estado dentro de una fila de la vista principal (cambia sin abrir el formulario)
const estadoChip = a => { const e = estadoReal(a); return `<label class="tag chip st-${e}">${ESTADOS[e]} ▾<select data-change="estadoAus" data-id="${a.id}">${Object.entries(ESTADOS_ELEGIR).map(([k, l]) => `<option value="${k}" ${k === (e === 'disfrutado' ? 'aprobado' : e) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`; };
// Sin «de AAAA»: el apartado ya dice para qué año cuentan
function ausRow(a) {
  const t = TIPOS_AUS[a.tipo] || TIPOS_AUS.otro;
  const sub = [rangoTxt(a), descuenta(a) ? diasTxt(diasDe(a)) : 'no descuenta'].join(' · ');
  return `<div class="row ${estadoReal(a) === 'disfrutado' ? 'done' : ''}"><button class="rowmain" data-act="editAus" data-id="${a.id}">${ico(t)}
    <div class="main"><div class="name">${esc(a.nombre || t.n)}</div><div class="sub">${sub}</div></div></button>${esFestivo(a) ? '<span class="tag red">Festivo</span>' : a.tipo === 'otro' ? '' : estadoChip(a)}</div>`;
}
function tarjetaDias(y, compacta = false) {
  const c = contadorDias(y), pct = v => c.total ? Math.min(100, v / c.total * 100) : 0;
  return `<div class="bcard" ${compacta ? `data-act="verDias" data-y="${y}" role="button" style="cursor:pointer"` : ''}>
      <div style="display:flex;justify-content:space-between;align-items:center"><span class="serif" style="font-size:19px">Días libres ${y}</span>${compacta ? '<span class="small">›</span>' : `<button class="small" data-act="editTotales" style="color:var(--accent)">Editar</button>`}</div>
      <div class="bar"><div style="width:${pct(c.disfrutados)}%"></div><div class="b2" style="width:${pct(c.pedidos)}%"></div></div>
      <div class="stats4"><div><b>${num(c.total)}</b><span>Totales</span></div><div><b class="green">${num(c.disfrutados)}</b><span>Disfrutados</span></div><div><b style="color:var(--warn)">${num(c.pedidos)}</b><span>Pedidos</span></div><div><b class="${c.restantes < 0 ? 'red' : ''}">${num(c.restantes)}</b><span>Restantes</span></div></div>
      ${compacta || (!enBolsa() && !c.extra) ? '' : `<div class="small" style="margin-top:8px">${num(c.base)} de vacaciones y libre disposición${enBolsa() ? ` + ${plural(c.fest, 'festivo', 'festivos')} de la empresa` : ''}${c.extra ? ` + ${num(c.extra)} extra` : ''}.</div>`}
      ${c.planificados ? `<div class="small" style="margin-top:4px">Además tienes ${plural(c.planificados, 'día planificado', 'días planificados')} sin pedir.</div>` : ''}
    </div>`;
}

function viewTrabajo() {
  const vista = ui.vistaTrabajo || 'mes';
  const seg = `<div class="seg" style="margin:6px 0 10px">${[['lista', 'Lista'], ['mes', 'Mes'], ['año', 'Año']].map(([k, l]) => `<button class="${vista === k ? 'on' : ''}" data-act="vistaTrabajo" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (vista === 'mes') return seg + viewMes();
  if (vista === 'año') return seg + viewAñoCal();
  const y = añoLista();
  const ausencias = db.trabajo.ausencias.filter(a => añoDe(a) === y && !esFestivo(a)).sort((a, b) => a.desde.localeCompare(b.desde));
  // Días que caen en este año pero cuentan para uno anterior (p. ej. enero con días del año pasado), si aún no han pasado
  const deAntes = db.trabajo.ausencias.filter(a => !esFestivo(a) && añoDe(a) < y && (a.hasta || a.desde) >= hoy() && ((a.hasta || a.desde).startsWith(y + '-') || a.desde.startsWith(y + '-')))
    .sort((a, b) => a.desde.localeCompare(b.desde));
  // No laborables: los fijos (nacionales y de empresa) y los festivos añadidos a mano, que se pueden editar
  const festivos = db.trabajo.ausencias.filter(a => esFestivo(a) && añoDe(a) === y);
  const noLab = [...noLaborablesTodos(y).map(x => ({ f: x[0], x })), ...festivos.map(a => ({ f: a.desde, a }))].sort((p, q) => p.f.localeCompare(q.f));
  // Tareas pendientes con fecha de ese año, por meses; los cumpleaños, plegados al final (como en Periódicas)
  const delAño = db.tareas.filter(t => t.estado !== 'hecha' && t.fecha && t.fecha.startsWith(y + '-')).sort(porTarea);
  const sinCumples = delAño.filter(t => !esCumple(t)), cumplesAño = delAño.filter(esCumple);
  const porMes = sinCumples.reduce((g, t) => { const m = +t.fecha.slice(5, 7) - 1; (g[m] ||= []).push(t); return g; }, {});
  const tareasAño = `<h2 class="sec">Tareas de ${y}</h2>
    ${sinCumples.length ? Object.entries(porMes).map(([m, l]) => `<div class="grp">${mesNombre(+m)}</div>${l.map(t => tareaRow(t)).join('')}`).join('')
      : `<div class="small" style="padding:4px 2px 8px">No tienes tareas con fecha en ${y}.</div>`}
    ${cumplesAño.length ? `<button class="fold" data-act="toggleCumplesAño">${ui.verCumplesAño ? '▾' : '▸'} 🎂 Cumpleaños de ${y} (${cumplesAño.length})</button>${ui.verCumplesAño ? cumplesAño.map(t => tareaRow(t)).join('') : ''}` : ''}`;
  let turnosAño = '';
  if (cal().turnos) {
    const tramos = tramosTurnos(y), mesHoy = hoy().slice(0, 7), mesDe = b => b.desde.slice(0, 7);
    const pasados = tramos.filter(b => mesDe(b) < mesHoy), resto = tramos.filter(b => mesDe(b) >= mesHoy);
    const porMesT = l => Object.entries(l.reduce((g, b) => { (g[mesDe(b)] ||= []).push(b); return g; }, {})).map(([m, l]) => `<div class="grp">${mesNombre(+m.slice(5) - 1)}</div>${l.map(tramoRow).join('')}`).join('');
    turnosAño = `<h2 class="sec">Turnos de ${y}</h2>
      ${pasados.length ? `<button class="fold" data-act="toggleTurnosPasados">${ui.verTurnosPasados ? '▾' : '▸'} Meses pasados (${pasados.reduce((n, b) => n + b.dias.length, 0)} días)</button>${ui.verTurnosPasados ? porMesT(pasados) : ''}` : ''}
      ${resto.length ? porMesT(resto) : `<div class="small" style="padding:4px 2px 8px">No tienes ${pasados.length ? 'más ' : ''}turnos en ${y}.</div>`}`;
  }
  return `${seg}<div class="accrow"><button class="accsel" data-act="pickAño"><span>${y}</span>${I.down}</button></div>
    ${vacOn() ? tarjetaDias(y) : ''}
    ${turnosAño}
    ${vacOn() ? `<h2 class="sec">Días pedidos</h2>
    <div class="small" style="${ausencias.length ? 'margin:-4px 0 6px' : 'padding:4px 2px 8px'}">${ausencias.length ? `Los que cuentan para ${y}` : `No tienes días pedidos para ${y}.`}</div>` : ausencias.length || deAntes.length ? '<h2 class="sec">Días marcados</h2>' : ''}
    ${ausencias.map(a => ausRow(a)).join('')}
    ${deAntes.length ? `<div class="grp">En ${y}, del año anterior</div>${deAntes.map(a => ausRow(a)).join('')}` : ''}
    <button class="fold" data-act="toggleNoLab">${ui.verNoLab ? '▾' : '▸'} No laborables de ${y} (${noLab.filter(({ x }) => !x || !quitado(x[0])).length})</button>
    ${ui.verNoLab ? noLab.map(({ x, a }) => a
      ? `<button class="row done" data-act="editAus" data-id="${a.id}"><span class="ico" style="background:var(--line)">🎉</span><div class="main"><div class="name">${esc(a.nombre || 'Festivo')}</div><div class="sub">${rangoTxt(a)} · Festivo añadido</div></div><span class="chev">›</span></button>`
      : quitado(x[0])
      ? `<div class="row done quitado"><span class="ico" style="background:var(--line)">${TIPO_NOLAB[x[2]][0]}</span><div class="main"><div class="name">${x[1]}</div><div class="sub">${DAYS[parseDia(x[0]).getDay()]}, ${fmtDia(x[0])} · Quitado (se trabaja)</div></div><button class="tag" data-act="recuperarNoLab" data-f="${x[0]}">Recuperar</button></div>`
      : `<div class="row done"><span class="ico" style="background:var(--line)">${TIPO_NOLAB[x[2]][0]}</span><div class="main"><div class="name">${x[1]}</div><div class="sub">${DAYS[parseDia(x[0]).getDay()]}, ${fmtDia(x[0])} · ${TIPO_NOLAB[x[2]][1]}</div></div><button class="tag" data-act="quitarNoLab" data-f="${x[0]}">Quitar</button></div>`).join('') : ''}
    ${tareasAño}`;
}

function openAusForm(existing, preset = {}) {
  const isEdit = !!existing, y0 = añoLista();
  const f = existing ? { ...existing, 'año': añoDe(existing), medio: !!existing.medio } : { tipo: 'vacaciones', nombre: '', desde: '', hasta: '', estado: 'pedido', 'año': y0, medio: false, ...preset };
  // «Cuenta para» se elige solo (al crear y mientras no se toque): los días del año anterior si aún quedan (y ese año
  // tiene algo apuntado: si no, es que no se llevaba en Nora); si no, los del año de la fecha
  let añoTocado = isEdit;
  const añoAuto = () => {
    if (añoTocado || !f.desde) return;
    const y = +f.desde.slice(0, 4), c = contadorDias(y - 1);
    const llevado = db.trabajo.ausencias.some(a => descuenta(a) && añoDe(a) === y - 1);
    f['año'] = llevado && c.restantes - c.planificados > 0 ? y - 1 : y;
  };
  añoAuto();
  if (!TIPOS_AUS[f.tipo]) f.tipo = 'vacaciones';
  if (!existing && !vacOn() && tipoDescuenta(f.tipo)) f.tipo = 'festivo';
  if (f.estado === 'disfrutado') f.estado = 'aprobado'; // los antiguos «Disfrutado»: aprobado y ya pasado, que se ve igual
  // «Hasta» vacío lleva dentro la fecha de «Desde» (sin mostrarla): así su calendario se abre en ese día y no en hoy
  const dateRow = (k, label) => `<div class="frow"><span>${label}</span><span class="v ${f[k] ? '' : 'ph'}">${f[k] ? `${DAYS[parseDia(f[k]).getDay()]}, ${fmtDia(f[k])}` : 'Seleccionar ›'}</span><input type="date" data-valor="${f[k] || (k === 'hasta' ? f.desde : '') || ''}" data-on="${k}"></div>`;
  // Medio día solo tiene sentido si es un único día
  const unDia = () => f.desde && (!f.hasta || f.hasta === f.desde);
  const avisoTxt = (a, v) => a.tipo === 'festivo' ? 'Festivo ' + v : (a.hasta || a.desde) === a.desde ? 'Día ' + v : `Días ${v}s`; // «Días añadidos»
  openSheet({
    cls: 'full',
    render: () => {
      const t = TIPOS_AUS[f.tipo], fes = f.tipo === 'festivo', otro = f.tipo === 'otro', n = diasLaborables(f.desde, f.hasta || f.desde) * (unDia() && f.medio ? .5 : 1);
      const años = [...new Set([y0 - 1, y0, y0 + 1, f['año']])].sort();
      return `${head(isEdit ? (fes ? 'Editar festivo' : 'Editar días') : fes ? 'Nuevo festivo' : vacOn() ? 'Pedir días' : 'Añadir día')}
      <div class="frow"><span>Tipo</span><span class="v">${ico(t)} ${t.n} ›</span><select class="overlay" data-on="tipo">${Object.entries(TIPOS_AUS).filter(([k]) => (k !== 'asuntos_propios' && (vacOn() || !tipoDescuenta(k))) || k === f.tipo).map(([k, v]) => `<option value="${k}" ${k === f.tipo ? 'selected' : ''}>${v.icon} ${v.n}</option>`).join('')}</select></div>
      <div class="field"><label>Nombre (opcional)</label><input data-input="nombre" value="${esc(f.nombre)}"></div>
      ${dateRow('desde', 'Desde')}
      ${dateRow('hasta', 'Hasta')}
      ${unDia() && !fes ? `<button class="set-row" data-act="medio"><span class="t">Medio día</span><span class="switch ${f.medio ? 'on' : ''}"></span></button>` : ''}
      ${f.desde && !fes ? `<div class="small" style="padding:8px 0">${f.hasta && f.hasta < f.desde ? '<span class="red">La fecha final es anterior a la inicial.</span>'
        : cal().turnos ? `${f.hasta ? '' : 'Sin «Hasta», será solo ese día: '}${n === .5 ? 'medio día' : plural(n, 'día', 'días')} (con turnos cuentan todos los días).`
        : `${f.hasta ? '' : 'Sin «Hasta», será solo ese día: '}${n === .5 ? 'medio día laborable' : plural(n, 'día laborable', 'días laborables')} (sin fines de semana ni días no laborables).`}</div>` : ''}
      ${fes || otro ? '' : `<div class="frow"><span>Cuenta para</span><span class="v">Días de ${f['año']} ›</span><select class="overlay" data-on="año">${años.map(a => `<option value="${a}" ${a === f['año'] ? 'selected' : ''}>Días de ${a}</option>`).join('')}</select></div>`}
      ${fes ? '<div class="small" style="padding:6px 0">Un día no laborable que no sale solo. No descuenta de tus días libres.</div>'
        : otro ? '<div class="small" style="padding:6px 0">En el calendario se ve en su propio color. No descuenta de tus días libres.</div>'
        : `<div class="frow"><span>Estado</span><span class="v">${ESTADOS[f.estado]} ›</span><select class="overlay" data-on="estado">${Object.entries(ESTADOS_ELEGIR).map(([k, l]) => `<option value="${k}" ${k === f.estado ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`}
      <div class="form-foot">${isEdit ? '<button class="btn ghost" data-act="del">Eliminar</button>' : ''}<button class="btn navy" data-act="save">Guardar</button></div>`;
    },
    actions: {
      nombre: t => f.nombre = t.value,
      tipo: (t, s) => { f.tipo = t.value; s.refresh(); },
      estado: (t, s) => { f.estado = t.value; s.refresh(); },
      'año': (t, s) => { f['año'] = +t.value; añoTocado = true; s.refresh(); },
      medio: (t, s) => { f.medio = !f.medio; s.refresh(); },
      // «Hasta» no se rellena solo: si se guarda vacío, es un único día. Si queda antes de «Desde», se vacía.
      // Restablecer cualquiera de los dos los vacía ambos.
      desde: (t, s) => {
        f.desde = t.value; fechaEnSitio(t, s); añoAuto();
        const ya = s.el.querySelector('[data-on="año"]'); // «Cuenta para» en su sitio, sin redibujar la hoja (como la fecha)
        if (ya) { ya.value = f['año']; ya.closest('.frow').querySelector('.v').textContent = `Días de ${f['año']} ›`; }
        if (f.hasta && (!f.desde || f.hasta < f.desde)) { f.hasta = ''; const h = s.el.querySelector('[data-on=hasta]'); if (h) fechaEnSitio(h, s, ''); }
        const h = s.el.querySelector('[data-on=hasta]'); if (h && !f.hasta) h.value = f.desde || ''; // «Hasta» se abrirá en este día
      },
      hasta: (t, s) => {
        f.hasta = t.value; fechaEnSitio(t, s);
        if (!f.hasta && f.desde) { f.desde = ''; const d = s.el.querySelector('[data-on=desde]'); if (d) fechaEnSitio(d, s, ''); }
      },
      save: (t, s) => {
        if (!f.desde) return toast('Elige la fecha');
        const hasta = f.hasta || f.desde;
        if (hasta < f.desde) return toast('La fecha final es anterior a la inicial');
        const fes = f.tipo === 'festivo', sinBolsa = fes || f.tipo === 'otro'; // ni estado ni «Cuenta para»
        const d = { tipo: f.tipo, nombre: f.nombre.trim(), desde: f.desde, hasta, estado: sinBolsa ? 'aprobado' : f.estado, 'año': sinBolsa ? +f.desde.slice(0, 4) : f['año'], medio: !fes && hasta === f.desde && !!f.medio };
        if (isEdit) Object.assign(existing, d);
        else db.trabajo.ausencias.push({ id: uid(), ...d });
        save(); s.close(); render(); toast(avisoTxt(d, isEdit ? 'guardado' : 'añadido'));
      },
      del: (t, s) => {
        if (!confirm(`¿Eliminar «${existing.nombre || TIPOS_AUS[existing.tipo]?.n}»?`)) return;
        db.trabajo.ausencias = db.trabajo.ausencias.filter(a => a.id !== existing.id);
        save(); s.close(); render(); toast(avisoTxt(existing, 'eliminado'));
      },
    },
  });
}
// Días libres: vacaciones + libre disposición (igual todos los años) y, si los festivos van «como días de vacaciones»
// (modo 'bolsa'), los que da la empresa el año que se está viendo. Si ese número coincide con el calculado para el sitio
// elegido, no se guarda a mano: así sigue calculándose solo. La lista de cuáles son va plegada: es solo informativa.
// Desde Calendario → Lista (Editar, el año que se ve) o desde Configuración → Calendario → «Gestión de vacaciones»
// (ajustes: el año actual, con el interruptor arriba y los días debajo, como Turnos)
function openTotales(y = añoLista(), ajustes = false) {
  const c = cal(), bolsa = enBolsa(), auto = c.autonomicos && SITIOS[c.sitio], calc = festivosCalculo(y), lista = auto ? festivosSitio(c.sitio, y) : [];
  let v = String(db.trabajo.vacacionesTotales ?? ''), fv = String(festivosAño(y)), ver = false, ex = db.trabajo.extra?.[y] ? num(db.trabajo.extra[y]) : '';
  const explica = () => !auto ? 'Pon cuántos te da tu empresa ese año (lo ves en su resumen de vacaciones).'
    : c.sitio === 'sevilla' && FESTIVOS_DEFECTO[y] != null ? `En ${y} la empresa dio ${calc} por el cambio de sede (en Sevilla serían ${lista.length}).`
    : `Calculados para ${SITIOS[c.sitio]} en ${y}: <b>${lista.length}</b>. Cámbialo solo si tu empresa da otro número.`;
  openSheet({
    cls: 'full',
    render: () => `${ajustes ? `${head('Vacaciones')}
      <button class="set-row" data-act="vac"><span class="t">Gestión de vacaciones<div class="small">Pedir días y ver cuántos te quedan</div></span><span class="switch ${vacOn() ? 'on' : ''}"></span></button>
      ${vacOn() ? `<div class="set-h">Días libres de ${y}</div>` : ''}` : head('Días libres', String(y))}
      ${ajustes && !vacOn() ? '' : `<div class="field"><label>Vacaciones + libre disposición (cada año)</label><input data-input="v" inputmode="numeric" value="${esc(v)}"></div>
      ${bolsa ? `<div class="field"><label>Festivos autonómicos y locales que se suman en ${y}</label><input data-input="fv" inputmode="numeric" value="${esc(fv)}"></div>
        <p class="small">${explica()}</p>
        ${lista.length ? `<button class="fold" data-act="ver">${ver ? '▾' : '▸'} Cuáles son (${lista.length})</button>
          ${ver ? lista.map(([f, n, k]) => `<div class="row"><div class="main"><div class="name">${esc(n)}</div><div class="sub">${DAYS[parseDia(f).getDay()]}, ${fmtDia(f)} · ${k}</div></div></div>`).join('') : ''}` : ''}`
      : `<p class="small">Los festivos se libran en su fecha: los ves en «No laborables».</p>`}
      <div class="field"><label>Días extra en ${y}</label><input data-input="ex" inputmode="decimal" value="${esc(ex)}" placeholder="0"></div>
      <p class="small">Solo cuentan para ${y}. Admite medios días (5,5).</p>
      <div class="form-foot"><button class="btn navy" data-act="save">Guardar</button></div>`}`,
    actions: {
      vac: (t, s) => { db.trabajo.cal = { ...cal(), vacaciones: !vacOn() }; save(); s.refresh(); render(); },
      v: t => v = t.value, fv: t => fv = t.value, ex: t => ex = t.value,
      ver: (t, s) => { ver = !ver; s.refresh(); },
      save: (t, s) => {
        const n = parseInt(v, 10), nf = bolsa ? parseInt(fv, 10) : 0;
        const ne = ex.trim() ? Math.round(parseFloat(ex.replace(',', '.')) * 100) / 100 : 0;
        if (!(n >= 0 && n <= 99) || !(nf >= 0 && nf <= 20)) return toast('Número no válido');
        if (!(ne >= 0 && ne <= 99) || ne * 2 !== Math.round(ne * 2)) return toast('Días extra: un número entero o con ,5 (por ejemplo 5 o 5,5)');
        db.trabajo.vacacionesTotales = n;
        const extra = { ...(db.trabajo.extra || {}) };
        if (ne) extra[y] = ne; else delete extra[y];
        db.trabajo.extra = extra;
        if (bolsa) {
          const fest = { ...(db.trabajo.festivos || {}) };
          if (nf === calc) delete fest[y]; else fest[y] = nf;
          db.trabajo.festivos = fest;
        }
        save(); s.close(); render(); toast('Días libres guardados');
      },
    },
  });
}

// Configuración → Calendario: qué festivos salen solos y cómo cuentan (trabajo.cal). Se guarda al tocar cada opción.
function openAjustesCal() {
  const cambia = (s, cambios) => { db.trabajo.cal = { ...cal(), ...cambios }; save(); s.refresh(); render(); };
  openSheet({
    cls: 'full',
    render: () => { const c = cal(); return `${head('Festivos')}
      <button class="set-row" data-act="nac"><span class="t">Fiestas nacionales<div class="small">Las de toda España, solas cada año</div></span><span class="switch ${c.nacionales !== false ? 'on' : ''}"></span></button>
      <button class="set-row" data-act="emp"><span class="t">Nochebuena y Nochevieja<div class="small">El 24 y el 31 de diciembre libres, como dan muchas empresas</div></span><span class="switch ${c.empresa !== false ? 'on' : ''}"></span></button>
      <button class="set-row" data-act="aut"><span class="t">Festivos autonómicos y locales<div class="small">Los de tu comunidad y tu ciudad, solos cada año</div></span><span class="switch ${c.autonomicos ? 'on' : ''}"></span></button>
      ${c.autonomicos ? `<div class="frow"><span>Dónde</span><span class="v">${SITIOS[c.sitio] || 'Seleccionar'} ›</span><select class="overlay" data-on="sitio">${Object.entries(SITIOS).map(([k, l]) => `<option value="${k}" ${k === c.sitio ? 'selected' : ''}>${l}</option>`).join('')}</select></div>`
        : `<p class="small">Si tu ciudad no está, déjalo desactivado y añade cada festivo en Calendario con + → ${vacOn() ? 'Pedir días' : 'Añadir día'} → Tipo → Festivo${c.modo === 'bolsa' ? ', o pon cuántos son en Calendario → Lista → Días libres → Editar' : ''}.</p>`}
      <div class="small" style="margin:18px 2px 0"><b>Cómo cuentan los autonómicos y locales</b></div>
      <div class="seg lg" style="margin:6px 0">${[['fecha', 'En su fecha'], ['bolsa', 'Como días de vacaciones']].map(([k, l]) => `<button class="${c.modo === k ? 'on' : ''}" data-act="modo" data-m="${k}">${l}</button>`).join('')}</div>
      <p class="small">${c.modo === 'bolsa' ? 'Tu empresa te los da como días que pides cuando quieras: se suman a tus días libres del año y en su fecha se trabaja.' : 'Se libran el día que caen: salen en rojo en el calendario, con los no laborables.'}</p>
      <p class="small">Cualquier día que no cuadre (porque ese año se trabaja o la regla no acierta) se quita en Calendario → Lista → No laborables.</p>`; },
    actions: {
      nac: (t, s) => cambia(s, { nacionales: cal().nacionales === false }),
      emp: (t, s) => cambia(s, { empresa: cal().empresa === false }),
      aut: (t, s) => cambia(s, { autonomicos: !cal().autonomicos, sitio: cal().sitio || 'badajoz' }),
      sitio: (t, s) => cambia(s, { sitio: t.value }),
      modo: (t, s) => cambia(s, { modo: t.dataset.m }),
    },
  });
}

// Configuración → Calendario → Turnos: activarlos y, si lo están, las áreas con sus turnos
function openAjustesTurnos() {
  openSheet({
    cls: 'full',
    render: () => `${head('Turnos')}
      <button class="set-row" data-act="tur"><span class="t">Gestión de turnos<div class="small">Para quien trabaja por turnos: se apuntan en el calendario y las vacaciones cuentan todos los días</div></span><span class="switch ${cal().turnos ? 'on' : ''}"></span></button>
      ${cal().turnos ? `<button class="set-row" data-act="areas"><span class="t">Áreas y turnos<div class="small">${textoAreas()}</div></span>›</button>` : ''}`,
    actions: {
      tur: (t, s) => { db.trabajo.cal = { ...cal(), turnos: !cal().turnos }; save(); s.refresh(); render(); sheets.forEach(x => x.live && x.refreshLive()); },
      areas: () => openAreas(),
    },
  });
}
const textoAreas = () => db.areas.length ? plural(db.areas.length, 'área', 'áreas') + ' · ' + plural(db.areas.reduce((n, a) => n + a.turnos.length, 0), 'turno', 'turnos') : 'Sin áreas';

/* ---------------- Turnos (Configuración → Calendario → Turnos) ----------------
   Para quien trabaja por turnos: áreas (Urgencias, Anestesia…) con su color y sus turnos (inicio y fin, HH:MM), en
   db.areas = [{ id, u, nombre, color, orden, turnos: [{ id, inicio, fin }] }]. El turno de cada día va en
   db.turnos = [{ id: 'tu' + fecha, u, fecha, area, turno, nombre, color, inicio, fin }]: uno por día (el id sale de la
   fecha, así dos dispositivos no lo duplican) y con copia del nombre, el color y las horas, para que cambiar un área
   el año que viene no cambie los ya apuntados. Con turnos, las vacaciones cuentan todos los días del tramo. */
// Colores que se eligen (áreas de turnos y, en Gastos, cuentas y categorías): una sola paleta y un solo selector en toda la
// app, en una fila (selectorColor, también desde savey.js). Si un registro tiene un color de antes que no está aquí, se
// añade al final para que se vea marcado (sin cambiar el dato).
const COLORES = ['#e5585a', '#f08a3c', '#f0b341', '#5daa62', '#43b5c9', '#5b9cf0', '#6b7cf0', '#8e6ce0', '#e6619a', '#7a7f8c'];
const selectorColor = actual => {
  const l = !actual || COLORES.includes(actual) ? COLORES : [...COLORES, actual];
  return `<div class="colores" style="grid-template-columns:repeat(${l.length},1fr)">${l.map(c => `<button class="${c === actual ? 'on' : ''}" style="background:${c}" data-act="color" data-c="${c}" aria-label="Color"></button>`).join('')}</div>`;
};
const areasOrden = () => [...db.areas].sort((a, b) => (a.orden ?? 1e9) - (b.orden ?? 1e9) || a.nombre.localeCompare(b.nombre));
const turnoDe = f => db.turnos.find(x => x.fecha === f) || null;
// Tramos de un año: días seguidos con el mismo turno, para la lista (como los días pedidos) → [{ desde, hasta, dias: [fechas], x }]
function tramosTurnos(y) {
  const l = db.turnos.filter(x => x.fecha.startsWith(y + '-')).sort((a, b) => a.fecha.localeCompare(b.fecha)), out = [];
  for (const x of l) {
    const u = out[out.length - 1], sig = u && dayKey(new Date(parseDia(u.hasta).getTime() + 864e5 + 3600e3)); // +1 h por el cambio de hora
    if (u && sig === x.fecha && u.x.area === x.area && u.x.turno === x.turno && u.x.inicio === x.inicio && u.x.fin === x.fin) { u.hasta = x.fecha; u.dias.push(x.fecha); }
    else out.push({ desde: x.fecha, hasta: x.fecha, dias: [x.fecha], x });
  }
  return out;
}
const tramoRow = b => `<button class="row" data-act="tramo" data-d="${b.desde}"><i class="d sw" style="background:${b.x.color}"></i><div class="main"><div class="name">${esc(b.x.nombre)} · ${horasTurno(b.x)}</div><div class="sub">${rangoTxt(b)} · ${plural(b.dias.length, 'día', 'días')}</div></div><span class="chev">›</span></button>`;
// Hoja de un tramo: cambiarlo (área, turno o fechas) o eliminarlo entero
function openTramo(b) {
  openSheet({
    render: () => `${head(esc(b.x.nombre), horasTurno(b.x))}
      <div class="row"><i class="d sw" style="background:${b.x.color}"></i><div class="main"><div class="name">${rangoTxt(b)}</div><div class="sub">${plural(b.dias.length, 'día', 'días')}</div></div></div>
      <div class="form-foot"><button class="btn ghost" style="flex:1 1 0" data-act="del">Eliminar</button><button class="btn navy" style="flex:1 1 0" data-act="cambiar">Cambiar</button></div>`,
    actions: {
      del: (t, s, ev) => {
        ev?.stopPropagation();
        if (!confirm(`¿Eliminar el turno de ${plural(b.dias.length, 'día', 'días')} (${rangoTxt(b)})?`)) return;
        const q = new Set(b.dias); db.turnos = db.turnos.filter(x => !q.has(x.fecha));
        save(); s.close(); render(); toast('Turno eliminado');
      },
      cambiar: (t, s, ev) => { ev?.stopPropagation(); s.close(); openTurnoForm({ desde: b.desde, hasta: b.hasta, area: b.x.area, turno: b.x.turno, reemplaza: b.dias }); },
    },
  });
}
// «14:00–23:00»; si acaba al día siguiente (noche), «22:00–08:00 (+1)»
const horasTurno = x => `${x.inicio}–${x.fin}${x.fin <= x.inicio ? ' (+1)' : ''}`;

function openAreas() {
  openSheet({
    cls: 'full',
    render: () => `${head('Áreas y turnos')}
      <p class="small">Cada área tiene su color y sus turnos.</p>
      ${areasOrden().map(a => `<button class="row" data-act="editar" data-id="${a.id}"><span class="ico" style="background:${a.color}"></span><div class="main"><div class="name">${esc(a.nombre)}</div><div class="sub">${a.turnos.map(horasTurno).join(' · ') || 'Sin turnos'}</div></div><span class="chev">›</span></button>`).join('')
        || '<div class="empty-state">No tienes áreas.</div>'}
      <div class="form-foot"><button class="btn navy" data-act="nueva">+ Añadir área</button></div>`,
    actions: {
      editar: t => openAreaForm(db.areas.find(a => a.id === t.dataset.id)),
      nueva: () => openAreaForm(null),
    },
  });
}

function openAreaForm(existing) {
  const isEdit = !!existing;
  const f = { nombre: existing?.nombre || '', color: existing?.color || COLORES[[8, 5, 3, 1, 7, 4, 2, 6][db.areas.length % 8]] /* ni rojo (festivos) ni gris para empezar */, turnos: (existing?.turnos || [{ id: uid(), inicio: '', fin: '' }]).map(x => ({ ...x })) };
  openSheet({
    cls: 'full',
    render: () => `${head(isEdit ? 'Editar área' : 'Nueva área')}
      <div class="field"><label>Nombre</label><input data-input="nombre" value="${esc(f.nombre)}"></div>
      <div class="field"><label>Color</label>${selectorColor(f.color)}</div>
      <div class="field"><label>Turnos</label>
        ${f.turnos.map((x, i) => `<div class="turno-fila"><span>De</span><input type="time" data-input="ini" data-i="${i}" value="${esc(x.inicio)}"><span>a</span><input type="time" data-input="fin" data-i="${i}" value="${esc(x.fin)}"><button class="tag" data-act="quitar" data-i="${i}" aria-label="Quitar turno">✕</button></div>`).join('')}
        <button class="link" data-act="otro">+ Añadir turno</button></div>
      <p class="small">Si un turno acaba al día siguiente (de noche), pon la hora de fin tal cual: se entiende que es del día siguiente.</p>
      <div class="form-foot">${isEdit ? '<button class="btn ghost" data-act="del">Eliminar</button>' : ''}<button class="btn navy" data-act="save">Guardar</button></div>`,
    actions: {
      nombre: t => f.nombre = t.value,
      ini: t => f.turnos[+t.dataset.i].inicio = t.value,
      fin: t => f.turnos[+t.dataset.i].fin = t.value,
      color: (t, s) => { f.color = t.dataset.c; s.refresh(); },
      otro: (t, s) => { f.turnos.push({ id: uid(), inicio: '', fin: '' }); s.refresh(); },
      quitar: (t, s) => { f.turnos.splice(+t.dataset.i, 1); s.refresh(); },
      save: (t, s) => {
        if (!f.nombre.trim()) return toast('Ponle un nombre al área');
        const turnos = f.turnos.filter(x => x.inicio || x.fin);
        if (!turnos.length) return toast('Añade al menos un turno');
        if (turnos.some(x => !x.inicio || !x.fin || x.inicio === x.fin)) return toast('Cada turno necesita hora de inicio y de fin');
        const d = { nombre: f.nombre.trim(), color: f.color, turnos: turnos.sort((a, b) => a.inicio.localeCompare(b.inicio)) };
        if (isEdit) Object.assign(existing, d);
        else db.areas.push({ id: uid(), ...d, orden: db.areas.reduce((m, a) => Math.max(m, a.orden ?? 0), 0) + 1 });
        save(); s.close(); render(); sheets.forEach(x => x.live && x.refreshLive()); toast(isEdit ? 'Área guardada' : 'Área creada');
      },
      del: (t, s) => {
        if (!confirm(`¿Eliminar el área «${existing.nombre}»? Los turnos ya apuntados se quedan como están.`)) return;
        db.areas = db.areas.filter(a => a.id !== existing.id);
        save(); s.close(); render(); sheets.forEach(x => x.live && x.refreshLive()); toast('Área eliminada');
      },
    },
  });
}

// Apuntar un turno de «Desde» a «Hasta» (cada día lleva el mismo). Si algún día ya tenía turno, se cambia.
function openTurnoForm(preset = {}) {
  const areas = areasOrden().filter(a => a.turnos.length);
  if (!areas.length) { toast('Primero crea tus áreas y turnos'); return openAreas(); }
  const f = { area: areas.some(a => a.id === preset.area) ? preset.area : areas.length === 1 ? areas[0].id : '', turno: preset.turno || '', desde: preset.desde || '', hasta: preset.hasta || '' };
  const area = () => areas.find(a => a.id === f.area);
  const ajustaTurno = () => { const a = area(); if (!a) f.turno = ''; else if (!a.turnos.some(x => x.id === f.turno)) f.turno = a.turnos.length === 1 ? a.turnos[0].id : ''; };
  ajustaTurno();
  const dateRow = (k, label) => `<div class="frow"><span>${label}</span><span class="v ${f[k] ? '' : 'ph'}">${f[k] ? `${DAYS[parseDia(f[k]).getDay()]}, ${fmtDia(f[k])}` : 'Seleccionar ›'}</span><input type="date" data-valor="${f[k] || (k === 'hasta' ? f.desde : '') || ''}" data-on="${k}"></div>`;
  openSheet({
    cls: 'full',
    render: () => {
      const a = area(), tu = a?.turnos.find(x => x.id === f.turno), hasta = f.hasta || f.desde;
      const n = f.desde && hasta >= f.desde ? Math.round((parseDia(hasta) - parseDia(f.desde)) / 864e5) + 1 : 0;
      const ya = n ? db.turnos.filter(x => x.fecha >= f.desde && x.fecha <= hasta).length : 0;
      return `${head(preset.reemplaza || preset.turno ? 'Editar turno' : 'Nuevo turno')}
      ${areas.length > 1 ? `<div class="frow"><span>Área</span><span class="v ${a ? '' : 'ph'}">${a ? `<i class="punto" style="background:${a.color}"></i>${esc(a.nombre)}` : 'Seleccionar'} ›</span><select class="overlay" data-on="area"><option value="" disabled ${a ? '' : 'selected'}>Elige el área</option>${areas.map(x => `<option value="${x.id}" ${x.id === f.area ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select></div>`
        : `<div class="frow"><span>Área</span><span class="v"><i class="punto" style="background:${a.color}"></i>${esc(a.nombre)}</span></div>`}
      ${a ? (a.turnos.length > 1 ? `<div class="frow"><span>Turno</span><span class="v ${tu ? '' : 'ph'}">${tu ? horasTurno(tu) : 'Seleccionar'} ›</span><select class="overlay" data-on="turno"><option value="" disabled ${tu ? '' : 'selected'}>Elige el turno</option>${a.turnos.map(x => `<option value="${x.id}" ${x.id === f.turno ? 'selected' : ''}>${horasTurno(x)}</option>`).join('')}</select></div>`
        : `<div class="frow"><span>Turno</span><span class="v">${horasTurno(tu)}</span></div>`) : ''}
      ${dateRow('desde', 'Desde')}
      ${dateRow('hasta', 'Hasta')}
      ${f.desde ? `<div class="small" style="padding:8px 0">${hasta < f.desde ? '<span class="red">La fecha final es anterior a la inicial.</span>' : `${f.hasta ? '' : 'Sin «Hasta», será solo ese día: '}${plural(n, 'día', 'días')}${ya ? ` · ${ya === 1 ? 'uno ya tenía turno y se cambia' : `${ya} ya tenían turno y se cambian`}` : ''}.${n > 1 ? ' Los días libres de en medio se quitan luego tocándolos en el calendario.' : ''}`}</div>` : ''}
      <div class="form-foot"><button class="btn navy" data-act="save">Guardar</button></div>`;
    },
    actions: {
      area: (t, s) => { f.area = t.value; ajustaTurno(); s.refresh(); },
      turno: (t, s) => { f.turno = t.value; s.refresh(); },
      desde: (t, s) => {
        f.desde = t.value; fechaEnSitio(t, s);
        if (f.hasta && (!f.desde || f.hasta < f.desde)) { f.hasta = ''; const h = s.el.querySelector('[data-on=hasta]'); if (h) fechaEnSitio(h, s, ''); }
        const h = s.el.querySelector('[data-on=hasta]'); if (h && !f.hasta) h.value = f.desde || '';
      },
      hasta: (t, s) => {
        f.hasta = t.value; fechaEnSitio(t, s);
        if (!f.hasta && f.desde) { f.desde = ''; const d = s.el.querySelector('[data-on=desde]'); if (d) fechaEnSitio(d, s, ''); }
      },
      save: (t, s) => {
        const a = area(), tu = a?.turnos.find(x => x.id === f.turno);
        if (!a) return toast('Elige el área');
        if (!tu) return toast('Elige el turno');
        if (!f.desde) return toast('Elige la fecha');
        const hasta = f.hasta || f.desde;
        if (hasta < f.desde) return toast('La fecha final es anterior a la inicial');
        let n = 0;
        if (preset.reemplaza) { const q = new Set(preset.reemplaza.filter(x => x < f.desde || x > hasta)); db.turnos = db.turnos.filter(x => !q.has(x.fecha)); }
        for (let d = parseDia(f.desde), g = 0; dayKey(d) <= hasta && g < 400; d.setDate(d.getDate() + 1), g++) {
          const fecha = dayKey(d), rec = { fecha, area: a.id, turno: tu.id, nombre: a.nombre, color: a.color, inicio: tu.inicio, fin: tu.fin }, x = turnoDe(fecha);
          if (x) Object.assign(x, rec); else db.turnos.push({ id: 'tu' + fecha, ...rec });
          n++;
        }
        save(); s.close(); render(); toast(n === 1 ? 'Turno apuntado' : `Turno apuntado en ${n} días`);
      },
    },
  });
}

/* ---------------- Calendario laboral (mes y año) ----------------
   Cada día se clasifica por orden: no laborable nacional o de empresa > fin de semana > días pedidos (según su estado)
   > laborable. Los festivos de Sevilla no se distinguen: son días libres más de la bolsa, que se piden como cualquier otro. */
const MONTHS_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesNombre = m => MONTHS_L[m][0].toUpperCase() + MONTHS_L[m].slice(1);
const CLASE_ESTADO = { disfrutado: 'ok', aprobado: 'ok', pedido: 'pend', por_pedir: 'plan' };
const LEYENDA = [['fin', 'Fin de semana'], ['nac', 'Festivo'], ['ok', 'Aprobado'], ['pend', 'Pedido'], ['plan', 'Planificado'], ['aotro', 'Otro'], ['ok medio', 'Medio día'], ['conTareas', 'Con tareas']];
function infoDia(f) {
  const d = parseDia(f), finde = d.getDay() === 0 || d.getDay() === 6;
  const nl = noLaborables(d.getFullYear()).find(([x]) => x === f);
  const pedidos = db.trabajo.ausencias.filter(a => a.desde <= f && a.hasta >= f);
  const tareas = db.tareas.filter(t => t.estado !== 'hecha' && t.fecha === f).sort(porTarea);
  let cls = '', medio = false;
  // Con turnos, los días pedidos cuentan todos (también fines de semana y festivos), así que se pintan como tales
  const conTurnos = cal().turnos && pedidos.some(a => !esFestivo(a));
  if (!conTurnos && (nl || (!finde && pedidos.some(esFestivo)))) cls = 'nac';
  else if (finde && !conTurnos) cls = 'fin';
  else if (pedidos.length) { const p = pedidos.find(a => a.tipo !== 'otro') || pedidos[0]; cls = p.tipo === 'otro' ? 'aotro' : CLASE_ESTADO[estadoReal(p)] || 'ok'; medio = !!p.medio; }
  return { f, d, finde, nl, pedidos, tareas, previstas: previstas(f), cls: cls + (medio ? ' medio' : ''), medio };
}
// En la vista mensual, los huecos de la primera y la última semana se rellenan con los días del mes anterior
// y del siguiente, en tono apagado (como el calendario de Windows). En la anual se dejan en blanco.
function gridMes(y, m, mini = false) {
  const first = new Date(y, m, 1), pad = (first.getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate(), h = hoy();
  const resto = (7 - (pad + n) % 7) % 7;
  const celda = (d, otro) => {
    const info = infoDia(dayKey(d));
    const tu = cal().turnos ? turnoDe(info.f) : null; // franja abajo del color de su área
    return `<${mini ? 'div' : 'button'} class="d ${info.cls} ${info.f === h ? 'hoy' : ''} ${otro ? 'otro' : ''} ${!mini && (info.tareas.length || info.previstas.length) ? 'conTareas' : ''}" ${tu ? `style="box-shadow:inset 0 ${mini ? -2 : -4}px 0 ${tu.color}"` : ''} ${mini ? '' : `data-act="dia" data-f="${info.f}"`}>${d.getDate()}</${mini ? 'div' : 'button'}>`;
  };
  let cells = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(x => `<div class="h">${x}</div>`).join('');
  for (let i = pad; i > 0; i--) cells += mini ? '<div></div>' : celda(new Date(y, m, 1 - i), true);
  for (let i = 1; i <= n; i++) cells += celda(new Date(y, m, i), false);
  for (let i = 1; i <= resto; i++) cells += mini ? '' : celda(new Date(y, m + 1, i), true);
  return `<div class="cal ${mini ? 'mini' : ''}">${cells}</div>`;
}
const leyenda = () => `<div class="leyenda">${LEYENDA.filter(([c]) => vacOn() || !['ok', 'pend', 'plan', 'ok medio'].includes(c)).map(([c, l]) => `<span><i class="d ${c}"></i>${l}</span>`).join('')}<span><i class="d hoy"></i>Hoy</span>${cal().turnos ? areasOrden().map(a => `<span><i class="d" style="box-shadow:inset 0 -4px 0 ${a.color}"></i>${esc(a.nombre)}</span>`).join('') : ''}</div>`;
function calCursor() {
  if (ui.calY == null) { const t = new Date(); ui.calY = t.getFullYear(); ui.calM = t.getMonth(); }
  return { y: ui.calY, m: ui.calM };
}
function viewMes() {
  const { y, m } = calCursor();
  // Resumen del mes: días laborables libres (pedidos o planificados) que caen en él
  let ok = 0, pend = 0, plan = 0;
  for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) {
    const info = infoDia(dayKey(new Date(y, m, i))), c = info.cls.split(' ')[0], v = info.medio ? .5 : 1;
    if (c === 'ok') ok += v; else if (c === 'pend') pend += v; else if (c === 'plan') plan += v;
  }
  const resumen = [ok && plural(ok, 'día libre', 'días libres'), pend && plural(pend, 'pedido', 'pedidos'), plan && plural(plan, 'planificado', 'planificados')].filter(Boolean).join(' · ');
  return `<div class="calnav"><button class="iconbtn" data-act="calPrev" aria-label="Mes anterior">${I.left}</button>
      <button class="serif" data-act="calHoy" style="font-size:21px">${mesNombre(m)} <span style="color:var(--accent)">${y}</span></button>
      <button class="iconbtn" data-act="calNext" aria-label="Mes siguiente">${I.right}</button></div>
    ${gridMes(y, m)}
    ${resumen || vacOn() ? `<div class="small" style="text-align:center;margin:8px 0 4px">${resumen || 'Sin días libres este mes'}</div>` : ''}
    ${leyenda()}`;
}
function viewAñoCal() {
  const { y } = calCursor();
  return `<div class="calnav"><button class="iconbtn" data-act="calPrevY" aria-label="Año anterior">${I.left}</button>
      <button class="serif" data-act="calHoy" style="font-size:21px">${y}</button>
      <button class="iconbtn" data-act="calNextY" aria-label="Año siguiente">${I.right}</button></div>
    <div class="year">${MONTHS_L.map((_, m) => `<button class="mes" data-act="abrirMes" data-m="${m}"><div class="mt">${mesNombre(m)}</div>${gridMes(y, m, true)}</button>`).join('')}</div>
    ${leyenda()}`;
}
function openDia(f) {
  const info = infoDia(f);
  const lineas = [];
  if (info.nl) lineas.push(`<div class="row"><i class="d nac sw"></i><div class="main"><div class="name">${info.nl[1]}</div><div class="sub">${TIPO_NOLAB[info.nl[2]][1]} · no se pide</div></div></div>`);
  else if (info.finde) lineas.push(`<div class="row"><i class="d fin sw"></i><div class="main"><div class="name">Fin de semana</div></div></div>`);
  for (const a of info.pedidos) {
    const e = estadoReal(a);
    lineas.push(`<button class="row" data-act="edit" data-id="${a.id}"><i class="d ${esFestivo(a) ? 'nac' : a.tipo === 'otro' ? 'aotro' : CLASE_ESTADO[e]}${a.medio ? ' medio' : ''} sw"></i><div class="main"><div class="name">${esc(a.nombre || TIPOS_AUS[a.tipo]?.n)}</div><div class="sub">${esFestivo(a) ? 'Festivo · no se pide' : a.tipo === 'otro' ? `${rangoTxt(a)}${a.medio ? ' · medio día' : ''} · no descuenta` : `${rangoTxt(a)}${a.medio ? ' · medio día' : ''} · ${ESTADOS[e]}${descuenta(a) ? ` · días de ${añoDe(a)}` : ''}`}</div></div><span class="chev">›</span></button>`);
  }
  if (!lineas.length && !cal().turnos) lineas.push(`<div class="row"><i class="d sw"></i><div class="main"><div class="name">Día laborable</div></div></div>`);
  const puedePedir = vacOn() && !info.pedidos.length && (cal().turnos || (!info.nl && !info.finde)); // con turnos se puede pedir cualquier día
  openSheet({
    render: () => {
      const tareas = db.tareas.filter(t => t.estado !== 'hecha' && t.fecha === f).sort(porTarea);
      const tu = cal().turnos ? turnoDe(f) : null;
      // Las que se repiten y también tocan ese día: aún no existen, así que no se marcan; al tocarlas se abre la vigente
      const prev = previstas(f).map(t => `<button class="row" data-act="editTarea" data-id="${t.id}"><div class="main"><div class="name">${iconoTarea(t) ? `<span class="tico">${esc(iconoTarea(t))}</span>` : ''}${esc(t.titulo)}</div><div class="sub">🔁 ${textoRepite(t.repite)} · la próxima, ${textoProxima(t.fecha)}</div></div><span class="chev">›</span></button>`).join('');
      return `${head(longDate(info.d), fmtDia(f))}${tu ? `<div class="row"><i class="d sw" style="background:${tu.color}"></i><div class="main"><div class="name">${esc(tu.nombre)}</div><div class="sub">${horasTurno(tu)}</div></div><button class="tag" data-act="cambiarTurno">Cambiar</button><button class="tag" data-act="quitarTurno">Quitar</button></div>`
        : cal().turnos ? `<button class="set-row" data-act="ponerTurno"><span class="ic">${IC.turnos}</span><span class="t">Poner turno</span>›</button>` : ''}${lineas.join('')}
      ${tareas.length || prev ? `<h2 class="sec" style="margin-top:14px">Tareas</h2>${tareas.map(t => tareaRow(t)).join('')}${prev}` : ''}
      <div class="form-foot">${puedePedir ? '<button class="btn ghost" style="flex:1 1 0;padding:15px 8px" data-act="pedir">Pedir este día</button>' : ''}<button class="btn navy" style="flex:1 1 0;padding:15px 8px" data-act="nuevaTarea">Añadir tarea</button></div>`;
    },
    actions: {
      edit: (t, s) => { s.close(); const a = aus(t.dataset.id); if (a) openAusForm(a); },
      pedir: (t, s) => { s.close(); openAusForm(null, { desde: f, hasta: f }); },
      ponerTurno: (t, s, ev) => { ev?.stopPropagation(); s.close(); openTurnoForm({ desde: f, hasta: f }); },
      cambiarTurno: (t, s, ev) => { ev?.stopPropagation(); const tu = turnoDe(f); s.close(); openTurnoForm({ desde: f, hasta: f, area: tu?.area, turno: tu?.turno }); },
      quitarTurno: (t, s, ev) => { ev?.stopPropagation(); db.turnos = db.turnos.filter(x => x.fecha !== f); save(); render(); s.refresh(); toast('Turno quitado'); },
      nuevaTarea: (t, s) => { s.close(); openTareaForm(null, { fecha: f }); },
      // las tareas del día se abren o se marcan aquí mismo (y el clic no sigue hasta las acciones de la vista, que lo repetirían)
      editTarea: (t, s, ev) => { ev?.stopPropagation(); s.close(); const x = tarea(t.dataset.id); if (x) openTareaForm(x); },
      toggleTarea: (t, s, ev) => { ev?.stopPropagation(); const x = tarea(t.dataset.id); if (x) { toggleTarea(x); s.refresh(); } },
    },
  });
}

/* ---------------- Hojas (sheets) — igual que en Savey ---------------- */
const sheets = [];
function openSheet({ render, actions = {}, cls = '', onRender, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="backdrop"></div><div class="sheet ${cls}"></div>`;
  document.body.appendChild(wrap);
  const s = { wrap, el: wrap.querySelector('.sheet'), actions, render, onRender, onClose, live: cls === 'full' };
  s.refresh = () => {
    const st = s.el.scrollTop; s.el.innerHTML = s.render(s); s.el.scrollTop = st;
    // Las fechas se ponen como propiedad y no como atributo value: así su valor «inicial» queda vacío y el botón
    // «Restablecer» del selector del iPhone (que vuelve al valor inicial) deja el campo vacío de verdad.
    s.el.querySelectorAll('input[type=date][data-valor]').forEach(i => { i.value = i.dataset.valor; });
    s.onRender?.(s);
  };
  s.close = () => closeSheet(s);
  wrap.querySelector('.backdrop').addEventListener('click', () => closeSheet(s));
  const handle = ev => {
    const t = ev.target.closest(ev.type === 'click' ? '[data-act]' : '[data-on]');
    if (!t || !s.el.contains(t)) return;
    const name = ev.type === 'click' ? t.dataset.act : t.dataset.on;
    if (name === 'close') return closeSheet(s);
    s.actions[name]?.(t, s, ev);
  };
  s.el.addEventListener('click', handle);
  // En el ordenador, el calendario de un campo de fecha solo se abre pulsando su icono (invisible aquí): se abre al pulsar cualquier parte de la fila.
  // Solo con ratón: en el iPhone el selector ya se abre solo al tocar. En la app de Android, también al tocar: su
  // WebView no lo abre sola (ni la fecha ni la hora).
  let tipoPuntero = '';
  s.el.addEventListener('pointerdown', ev => { tipoPuntero = ev.pointerType; }, true);
  s.el.addEventListener('click', ev => {
    const d = ev.target.closest('input[type=date], input[type=time]');
    if (d && (tipoPuntero === 'mouse' || NATIVO) && d.showPicker) try { d.showPicker(); } catch (e) { }
  });
  s.el.addEventListener('change', handle);
  /* Al elegir un día, el calendario se cierra solo (quitando el foco al campo), sin tener que pulsar el ✓ ni fuera.
     Se ignora lo que llega justo al abrirlo: en iPhone Safari pone ya la fecha de hoy en un campo vacío. */
  let focoFecha = 0;
  s.el.addEventListener('focusin', ev => { if (ev.target.matches?.('input[type=date]')) focoFecha = Date.now(); });
  const cerrarFecha = ev => {
    const d = ev.target.closest?.('input[type=date]');
    if (d && d.value && Date.now() - focoFecha > 500) setTimeout(() => { if (document.activeElement === d) d.blur(); }, 0);
  };
  s.el.addEventListener('change', cerrarFecha);
  s.el.addEventListener('input', cerrarFecha);
  s.el.addEventListener('input', ev => {
    const t = ev.target.closest('[data-input]'); if (t) return s.actions[t.dataset.input]?.(t, s, ev);
    // Algunos selectores de fecha (como «Restablecer» en iPhone) solo avisan con "input": se trata igual que "change"
    const d = ev.target.closest('input[type=date][data-on]'); if (d) s.actions[d.dataset.on]?.(d, s, ev);
  });
  /* Redibujado diferido. En iPhone, al abrir el selector de un campo de fecha vacío Safari pone ya la fecha de hoy
     (y lanza "change"): si la hoja se redibujase en ese momento, el selector se cerraría solo. s.later() deja el
     redibujado para cuando el campo pierde el foco y no se está tocando la hoja (para no perder el toque en Guardar). */
  s.needsRefresh = false; s.pointer = false;
  const tryRefresh = () => setTimeout(() => {
    const a = document.activeElement;
    if (!s.needsRefresh || s.pointer || (a && s.el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    s.needsRefresh = false; if (sheets.includes(s)) s.refresh();
  }, 60);
  s.later = () => { s.needsRefresh = true; };
  /* Redibujado pedido desde fuera de la hoja (al terminar una sincronización, al redibujar la vista…): si hay un campo
     con el foco o se está tocando la hoja, espera como s.later(). Así una sincronización que acaba mientras se elige
     una fecha en iPhone no cierra el selector ni pone el día de hoy. */
  s.refreshLive = () => {
    const a = document.activeElement;
    if (s.pointer || (a && s.el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return s.later();
    s.refresh();
  };
  s.el.addEventListener('focusout', tryRefresh);
  s.el.addEventListener('pointerdown', () => { s.pointer = true; });
  s.el.addEventListener('click', () => { s.pointer = false; tryRefresh(); });
  s.onUp = () => { if (s.pointer) setTimeout(() => { s.pointer = false; tryRefresh(); }, 300); };
  window.addEventListener('pointerup', s.onUp);
  sheets.push(s);
  s.refresh();
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  return s;
}
function closeSheet(s = sheets[sheets.length - 1]) {
  if (!s) return;
  if (!sheets.includes(s)) return;
  sheets.splice(sheets.indexOf(s), 1);
  s.onClose?.();
  if (s.onUp) window.removeEventListener('pointerup', s.onUp);
  s.wrap.classList.remove('open');
  setTimeout(() => s.wrap.remove(), 280);
  if (recargarPendiente) setTimeout(recargarSiSePuede, 300);
}
// Cambio en un campo de fecha de una hoja: actualiza solo el texto visible de su fila y deja el resto para después
// Si el valor queda vacío (botón «Restablecer» del selector), muestra el texto de campo vacío.
function fechaEnSitio(input, s, valor = input.value, vacio = 'Seleccionar ›') {
  if (input.value !== valor) input.value = valor;
  const v = input.closest('.frow')?.querySelector('.v');
  if (v) {
    v.classList.toggle('ph', !valor);
    v.textContent = valor ? `${DAYS[parseDia(valor).getDay()]}, ${fmtDia(valor)}` : vacio;
  }
  s.later();
  // «Restablecer» en iPhone vacía el campo pero deja el calendario abierto: quitarle el foco lo cierra
  if (!valor && document.activeElement === input) setTimeout(() => input.blur(), 50);
}
const head = (title, sub = '', right = '') => `<div class="grab"></div><div class="shead"><button class="iconbtn" data-act="close">${I.close}</button><div><h3>${title}</h3>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div>${right}</div></div>`;

function pickList(title, items, current, onPick) {
  openSheet({
    render: () => `${head(title)}<div class="picklist">${items.map(([v, l]) => `<button class="${v === current ? 'on' : ''}" data-act="pick" data-v="${esc(v)}">${l}</button>`).join('')}</div>`,
    actions: { pick: (t, s) => { s.close(); onPick(t.dataset.v); } },
  });
}

/* ---------------- Configuración ---------------- */
// Versión publicada en la web (null mientras se comprueba, '' si no se puede). "?fresh" hace que el service worker no la sirva de caché.
let nuevaVersion = null;
const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.honoriux.nora';
/* Android: aviso en Inicio cuando hay una versión nueva en Google Play (en la web y el iPhone, Nora se actualiza sola). Se
   pregunta al abrir y al volver a Nora, como mucho una vez por hora; el aviso se queda hasta que se actualiza. */
let hayEnPlay = false, miradoPlay = 0;
function mirarPlay() {
  if (!NATIVO || Date.now() - miradoPlay < 36e5) return;
  miradoPlay = Date.now();
  const antes = hayEnPlay;
  comprobarVersion().then(() => { if (hayEnPlay !== antes) render(); });
}
const actualizarBanner = () => hayEnPlay ? `<a class="banner nueva" href="${PLAY_URL}" target="_blank" rel="noopener">${IC.importar}<span>Hay una versión nueva de Nora. <b>Toca para actualizarla.</b></span></a>` : '';
async function comprobarVersion() {
  // Android: se pregunta a Google Play ('play' = hay una más nueva; '' = no se sabe, por ejemplo en las versiones de prueba)
  if (NATIVO) { try { hayEnPlay = (await Nativo.NoraPlay.hayActualizacion()).hay; nuevaVersion = hayEnPlay ? 'play' : APP_VERSION; } catch (e) { nuevaVersion = ''; } return; }
  try {
    navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => { }); // que descargue ya la nueva si la hay
    const txt = await (await fetch('sw.js?fresh=1', { cache: 'no-store' })).text();
    nuevaVersion = txt.match(/const CACHE = '([^']+)'/)?.[1] || '';
  } catch (e) { nuevaVersion = ''; }
}
// Resumen de Configuración → Calendario para su fila en Configuración
const textoCal = () => { const c = cal(); return [c.nacionales !== false ? 'España' : 'Sin nacionales', c.autonomicos && SITIOS[c.sitio] ? SITIOS[c.sitio] : 'autonómicos a mano', c.modo === 'bolsa' ? 'como días de vacaciones' : 'en su fecha'].join(' · '); };
function openSettings(apartado = null) { // apartado: la cabecera a la que ir (el engranaje de Calendario abre en «Calendario»)
  // db.settings se lee siempre de nuevo: una sincronización puede sustituir el objeto mientras la hoja está abierta
  // (antes se guardaba aquí y, tras sincronizar, los cambios de tema iban a un objeto viejo y no se aplicaban).
  const st = new Proxy({}, { get: (o, k) => db.settings[k], set: (o, k, v) => { db.settings[k] = v; return true; } });
  nuevaVersion = null;
  if (notifActiva === null) comprobarNotif().then(() => sheets.forEach(x => x.live && x.refreshLive()));
  if (sync?.token && (!acciones || acciones.error)) revisarAcciones().then(() => sheets.forEach(x => x.live && x.refreshLive()));
  comprobarVersion().then(() => sheets.forEach(x => x.live && x.refreshLive()));
  // Sincronización y avisos: a la vista si ya hay sincronización; si no, plegados al final en «Avanzado» (para quien
  // usa Nora solo en su dispositivo no hacen falta, y sin GitHub los avisos no pueden funcionar)
  let verAvanzado = false;
  const avanzado = () => `      <div class="set-h">Sincronización</div>
      <button class="set-row" data-act="syncSetup"><span class="ic">${IC.sync}</span><span class="t">${sync?.token ? 'GitHub: ' + esc(sync.owner + '/' + sync.repo) : 'Sincronizar entre dispositivos'}<div class="small">${esc(syncStatus())}</div></span>›</button>
      ${sync?.token ? `<button class="set-row" data-act="syncNow"><span class="ic">${IC.ahora}</span><span class="t">Sincronizar ahora</span></button>
        <button class="set-row" data-act="monthly"><span class="ic">${IC.copias}</span><span class="t">Copias mensuales en GitHub<div class="small">${sync.lastSnapshot ? 'Última: ' + esc(sync.lastSnapshot) : 'Se hará en la próxima sincronización'}</div></span>›</button>` : ''}
      <div class="set-h">Avisos</div>
      ${sync?.token ? `<button class="set-row" data-act="accionesSetup"><span class="ic">${IC.sync}</span><span class="t">Avisos en tu repositorio<div class="small">${esc(textoAcciones())}</div></span>›</button>` : ''}
      <button class="set-row" data-act="notifSetup"><span class="ic">${IC.notif}</span><span class="t">Notificaciones<div class="small">${esc(textoNotif())}</div></span>›</button>
      <button class="set-row" data-act="avisosSetup"><span class="ic">${IC.whatsapp}</span><span class="t">Aviso diario y WhatsApp<div class="small">${esc(MODOS_AVISO[db.avisos.modo]?.n || '')} · a las ${horaTxt(db.avisos.hora)}${(e => e ? `<br><span class="${e.nivel === 'ok' ? '' : 'red'}">${esc(e.texto)}</span>` : '')(estadoAvisos())}</div></span>›</button>
      <div class="set-h">iPhone</div>
      <button class="set-row" data-act="atajoGasto"><span class="ic">${IC.euro}</span><span class="t">Atajo para apuntar gastos<div class="small">Un gasto en dos toques, sin abrir Nora</div></span>›</button>
      <button class="set-row" data-act="widgets"><span class="ic">${IC.tarea}</span><span class="t">Widgets<div class="small">Tus tareas y el calendario en la pantalla de inicio</div></span>›</button>
      ${sync?.token ? `<div class="set-h">Avanzado</div>
      <button class="set-row" data-act="guia"><span class="ic">${IC.guia}</span><span class="t">Guía de configuración<div class="small">Nube, avisos, WhatsApp, widgets y atajo, paso a paso</div></span>›</button>` : ''}
`;
  const sel = (key, opts) => `<select data-on="set" data-k="${key}">${Object.entries(opts).map(([k, l]) => `<option value="${k}" ${st[key] === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const s = openSheet({
    cls: 'full',
    render: () => `${head('Configuración')}
      <div class="set-h">General</div>
      <button class="set-row" data-act="perfil"><span class="ic">${IC.perfil}</span><span class="t">Tu nombre<div class="small">${db.perfil.nombre ? esc(db.perfil.nombre) : 'Sin poner'}</div></span>›</button>
      <div class="set-row"><span class="ic">${IC.tema}</span><span class="t">Tema</span><span class="v">${{ light: 'Claro', dark: 'Oscuro', auto: 'Automático' }[st.theme]} ${I.down.replace('<svg', '<svg width="12" height="12"')}</span>${sel('theme', { auto: 'Automático', light: 'Claro', dark: 'Oscuro' })}</div>
      <div class="set-row"><span class="ic">${IC.color}</span><span class="t">Color<div class="small">${PALETAS[st.paleta]?.[0] || 'Índigo'}</div></span><span class="paletas">${Object.entries(PALETAS).map(([k, [n, c]]) => `<button class="${(PALETAS[st.paleta] ? st.paleta : 'indigo') === k ? 'on' : ''}" style="background:${c}" data-act="paleta" data-v="${k}" aria-label="${n}"></button>`).join('')}</span></div>
      <div class="set-h">Tareas</div>
      <button class="set-row" data-act="ambitos"><span class="ic">${IC.tarea}</span><span class="t">Separar tareas<div class="small">Distinguir qué tareas son personales y cuáles son de trabajo</div></span><span class="switch ${ambitosOn() ? 'on' : ''}"></span></button>
      <div class="set-h">Gastos</div>
      <button class="set-row" data-act="gastosInicio"><span class="ic">${I.home}</span><span class="t">Gastos en Inicio<div class="small">Ver lo gastado este mes al final de Inicio</div></span><span class="switch ${gastosEnInicio() ? 'on' : ''}"></span></button>
      <button class="set-row" data-act="saveySetup"><span class="ic">${IC.euro}</span><span class="t">Opciones de Gastos<div class="small">Categorías, moneda, exportar…</div></span>›</button>
      <div class="set-h">Calendario</div>
      <button class="set-row" data-act="calSetup"><span class="ic">${IC.festivos}</span><span class="t">Festivos<div class="small">${esc(textoCal())}</div></span>›</button>
      <button class="set-row" data-act="vacSetup"><span class="ic">${IC.vacaciones}</span><span class="t">Gestión de vacaciones<div class="small">${vacOn() ? `${plural(contadorDias(new Date().getFullYear()).total, 'día libre', 'días libres')} en ${new Date().getFullYear()}` : 'Desactivada'}</div></span>›</button>
      <button class="set-row" data-act="turnosSetup"><span class="ic">${IC.turnos}</span><span class="t">Turnos<div class="small">${cal().turnos ? esc(textoAreas()) : 'Desactivados'}</div></span>›</button>
      ${sync?.token && !NATIVO ? avanzado() : ''}
      ${NATIVO ? `<div class="set-h">Avisos</div>
      <button class="set-row" data-act="avisosSetup"><span class="ic">${IC.notif}</span><span class="t">Aviso diario<div class="small">${avisosNativos() ? `Cada día a las ${horaTxt(db.avisos.hora)}` : 'Desactivado'}</div></span>›</button>` : ''}
      <div class="set-h">Tus datos</div>
      ${NATIVO ? `<button class="set-row" data-act="driveSetup"><span class="ic">${IC.sync}</span><span class="t">Google Drive<div class="small">${esc(driveStatus())}</div></span>›</button>` : ''}
      <button class="set-row" data-act="backup"><span class="ic">${IC.exportar}</span><span class="t">Hacer una copia de seguridad<div class="small">Un archivo con todo${st.lastBackup ? ' · la última, ' + longDate(new Date(st.lastBackup)) : ''}</div></span>›</button>
      <button class="set-row" data-act="restore"><span class="ic">${IC.importar}</span><span class="t">Restaurar una copia</span>›</button>
      <button class="set-row" data-act="reset"><span class="ic">${IC.borrar}</span><span class="t">Borrar todos los datos</span>›</button>
      <div class="set-h">Ayuda</div>
      <button class="set-row" data-act="presentacion"><span class="ic">${IC.presentacion}</span><span class="t">Ver la presentación</span>›</button>
      <button class="set-row" data-act="trucos"><span class="ic">${IC.trucos}</span><span class="t">Trucos<div class="small">Lo que no se ve a simple vista</div></span>›</button>
      <button class="set-row" data-act="pistas"><span class="ic">${IC.pistas}</span><span class="t">Volver a ver las pistas<div class="small">Salen de nuevo al entrar en cada pantalla</div></span></button>
      ${sync?.token || NATIVO ? '' : `<button class="set-h set-fold ${verAvanzado ? 'open' : ''}" data-act="verAvanzado">Avanzado${I.down}</button>
        ${verAvanzado ? `<p class="small" style="margin:0 2px 6px">Para guardar tus datos en la nube, usarlos en varios dispositivos y recibir avisos hace falta una cuenta gratis de GitHub. Sin ella, Nora funciona igual en este dispositivo.</p>
          <button class="set-row" data-act="guia"><span class="ic">${IC.guia}</span><span class="t">Guía de configuración<div class="small">Paso a paso, desde cero</div></span>›</button>${avanzado()}`
          : '<p class="small" style="margin:0 2px">Nube, varios dispositivos y avisos.</p>'}`}
      <div class="set-h">Acerca de</div>
      <div class="set-row"><span class="ic">${IC.info}</span><span class="t">Versión de la app<div class="small">${NATIVO ? (nuevaVersion === null ? 'Comprobando…' : nuevaVersion === 'play' ? `<a href="${PLAY_URL}" target="_blank" rel="noopener">Actualización</a> disponible` : nuevaVersion ? 'Es la última versión' : '') : nuevaVersion === null ? 'Comprobando si hay una más nueva…' : nuevaVersion && nuevaVersion !== APP_VERSION
        ? `<span class="red">Hay una versión nueva (${esc(fmtVersion(nuevaVersion))}). Cierra la app del todo y vuelve a abrirla.</span>` : nuevaVersion ? 'Es la última publicada' : 'Sin conexión: no se puede comprobar'}</div></span><span class="v">${fmtVersion(APP_VERSION)}</span></div>
      <button class="set-row" data-act="compartir"><span class="ic">${IC.compartir}</span><span class="t">Compartir Nora<div class="small">Lleva Nora a más personas</div></span>›</button>
      <a class="set-row" href="mailto:alvarohn2037@gmail.com?subject=Nora"><span class="ic">${IC.correo}</span><span class="t">¿Algún problema o una idea?<div class="small">Escríbeme</div></span>›</a>
      <p class="small" style="margin:14px 2px 0">Nora no tiene servidor ni cuentas: lo que apuntas se queda en tu dispositivo${sync?.token ? ' y en tu propio GitHub' : drive?.activa ? ' y en tu propio Google Drive' : ''}. Nadie más lo ve, tampoco yo. <a href="https://honoriux.github.io/nora/privacidad.html" target="_blank" rel="noopener">Privacidad</a></p>
      <p class="small creditos">Creada por <a href="https://www.linkedin.com/in/%C3%A1lvaro-honorio-nieto-aa8344238" target="_blank" rel="noopener">honoriux</a></p>
`,
    actions: {
      set: (t, s) => { st[t.dataset.k] = t.value; save(); s.refresh(); render(); },
      paleta: (t, s) => { st.paleta = t.dataset.v; save(); s.refresh(); render(); },
      verAvanzado: (t, s) => { verAvanzado = !verAvanzado; s.refresh(); },
      guia: () => openGuia(),
      accionesSetup: () => openAcciones(),
      atajoGasto: () => openGuia('7.'),
      widgets: () => openGuia('6.'),
      syncSetup: () => openSyncSetup(),
      driveSetup: () => openDrive(),
      avisosSetup: () => openAvisos(),
      calSetup: () => openAjustesCal(),
      perfil: () => openPerfil(),
      presentacion: (t, s) => { s.close(); openPresentacion(true); },
      trucos: () => openTrucos(),
      pistas: () => { try { localStorage.removeItem('panel.pistas'); localStorage.removeItem('panel.pistas.veces'); } catch (e) { } toast('Las pistas volverán a salir'); },
      turnosSetup: () => openAjustesTurnos(),
      compartir: async () => {
        const url = 'https://honoriux.github.io/nora/';
        if (NATIVO) { try { await Nativo.Share.share({ title: 'Nora', text: 'Nora: tus tareas, notas, calendario y gastos en una sola app.', url }); } catch (e) { } return; }
        if (navigator.share) { try { await navigator.share({ title: 'Nora', text: 'Nora: tus tareas, notas, calendario y gastos en una sola app.', url }); } catch (e) { } return; }
        try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch (e) { prompt('Copia el enlace:', url); }
      },
      ambitos: (t, s) => { db.perfil.ambitos = !ambitosOn(); if (!db.perfil.ambitos && AMBITOS[ui.filtroTareas]) ui.filtroTareas = 'todas'; save(); s.refresh(); render(); },
      gastosInicio: (t, s) => { db.perfil.gastosInicio = !gastosEnInicio(); save(); s.refresh(); render(); },
      vacSetup: () => openTotales(new Date().getFullYear(), true),
      notifSetup: () => openNotificaciones(),
      saveySetup: () => Savey.ajustes(),
      syncNow: (t, s) => {
        const p = syncNow(); s.refresh();
        p.then(async () => {
          if (sync?.lastError) return toast('No se ha podido sincronizar');
          toast((await lanzarCalendario()) ? 'Sincronizado · Google Calendar, en un par de minutos' : 'Sincronizado (Google Calendar no: el token necesita el permiso Actions)');
        });
      },
      monthly: () => openMonthlyBackups(),
      backup: (t, s) => exportBackup().then(() => s.refresh()),
      restore: () => pickFile('.json,application/json', restoreBackup),
      reset: (t, s) => {
        if (!confirm(sync?.token || drive?.activa ? `Se borrarán TODOS los datos, también en ${drive?.activa ? 'Google Drive' : 'GitHub'} y en el resto de dispositivos sincronizados. ¿Continuar?` : 'Se borrarán TODOS los datos de este dispositivo. ¿Continuar?')) return;
        if (!confirm('Última confirmación: ¿has hecho una copia de seguridad? Esta acción no se puede deshacer.')) return;
        db = { ...defaultDB(), settings: db.settings }; save(); Savey.restablecer(); s.close(); render(); toast('Datos borrados');
      },
    },
  });
  if (apartado) irApartado(s, apartado);
}

// Lleva una hoja ya abierta a la cabecera (.set-h) que empieza por «prefijo», antes de que suba (así se abre ya ahí). Si está
// tan abajo que no llegaría arriba, se añade espacio al final: en iPhone, dejar el scroll justo en el tope la dejaba bloqueada
function irApartado(s, prefijo) {
  const h = [...s.el.querySelectorAll('.set-h')].find(x => x.textContent.trim().startsWith(prefijo));
  if (!h) return;
  const destino = h.offsetTop - 60, falta = destino - (s.el.scrollHeight - s.el.clientHeight) + 40;
  if (falta > 0) s.el.insertAdjacentHTML('beforeend', `<div style="height:${Math.ceil(falta)}px"></div>`);
  s.el.scrollTop = Math.max(0, destino);
}

/* ---------------- Avisos por WhatsApp ----------------
   Los envía cada día, a la hora elegida (avisos.hora), una GitHub Action en panel-data (scripts/avisos.mjs) con CallMeBot.
   Aquí solo se elige cuándo salen las tareas con aviso y las vencidas; las de hoy salen siempre. */
const MODOS_AVISO = {
  diario: { n: 'Todos los días', d: 'Las vencidas, las que están dentro de su aviso y las de esta semana («Solo la semana que toca») salen en el aviso de cada día.' },
  hitos: { n: 'Hitos', d: 'Las que se acercan salen el día que entran en su aviso (las de «Solo la semana que toca», el lunes de esa semana), 7 días antes y 1 día antes. Las vencidas, el día siguiente y luego cada lunes.' },
  personalizado: { n: 'Personalizado', d: 'Tú eliges en qué días antes avisar y cada cuánto recordar las vencidas.' },
};
const VENCIDAS_AVISO = { diario: 'Cada día', lunes: 'El día siguiente y cada lunes', primer_dia: 'Solo el día siguiente' };
const SIN_FECHA_AVISO = { lunes: 'Cada lunes', diario: 'Cada día', nunca: 'Nunca' };
function openAvisos() {
  const a = db.avisos, f = { modo: a.modo, hitosTxt: (a.hitos || []).join(', '), entrar: a.entrar !== false, vencidas: a.vencidas || 'lunes', hora: a.hora ?? 7, sinFecha: SIN_FECHA_AVISO[a.sinFecha] ? a.sinFecha : 'lunes' };
  const estado = () => {
    const e = estadoAvisos();
    if (!e) return '';
    const actions = sync?.token ? `https://github.com/${encodeURIComponent(sync.owner)}/${encodeURIComponent(sync.repo)}/actions` : '';
    return `<div class="${e.nivel === 'ok' ? 'small' : 'banner'}" style="margin:10px 0">${e.nivel === 'ok' ? '' : '⚠️ '}<span>${esc(e.texto)}${e.nivel !== 'ok' && actions ? ` Mira el registro en <a href="${actions}" target="_blank" rel="noopener">Actions de ${esc(sync.repo)}</a>.` : ''}</span></div>`;
  };
  const s = openSheet({
    cls: 'full',
    render: () => `${head('Aviso diario')}
      <p class="small">${NATIVO ? 'Cada día, a la hora que elijas, te aviso con una notificación de lo que toca. Si no hay nada, no te molesto.' : 'Cada día, a la hora que elijas, te llega un aviso con lo que toca: como notificación y, si lo configuras, también por WhatsApp.'}</p>
      ${NATIVO ? `<button class="set-row" data-act="notifNativo"><span class="ic">${IC.notif}</span><span class="t">Notificaciones<div class="small">${permisoNotif === 'denied' ? '<span class="red">Bloqueadas: dales permiso en Ajustes del móvil → Aplicaciones → Nora → Notificaciones</span>' : avisosNativos() ? 'Activadas en este móvil' : 'Desactivadas'}</div></span><span class="switch ${avisosNativos() && permisoNotif === 'granted' ? 'on' : ''}"></span></button>
        ${avisosNativos() && permisoNotif === 'granted' ? `<button class="set-row" data-act="sonidoNativo"><span class="t">Con sonido<div class="small">${avisosConSonido() ? 'Suena al llegar' : 'Llega sin sonido ni vibración'}</div></span><span class="switch ${avisosConSonido() ? 'on' : ''}"></span></button>` : ''}
        ${avisosNativos() && permisoNotif === 'granted' ? '<button class="set-row" data-act="probarNativo"><span class="t">Ver cómo se ve<div class="small">Te llega ahora el aviso de hoy</div></span>›</button>' : ''}` : estado()}
      <div class="frow"><span>Hora</span><span class="v">${horaTxt(f.hora)} ›</span><select class="overlay" data-on="hora">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === f.hora ? 'selected' : ''}>${horaTxt(h)}</option>`).join('')}</select></div>
      <p class="small">${NATIVO ? 'Puede llegar con unos minutos de margen.' : 'GitHub suele lanzarlo con unos minutos de retraso. Si un intento falla, lo repite cada hora ese mismo día.'}</p>
      <div class="seg lg" style="margin:10px 0">${Object.entries(MODOS_AVISO).map(([k, m]) => `<button class="${f.modo === k ? 'on' : ''}" data-act="modo" data-m="${k}">${m.n}</button>`).join('')}</div>
      <p class="small">${MODOS_AVISO[f.modo].d}</p>
      ${f.modo === 'personalizado' ? `
        <div class="field"><label>Días antes en que avisar (separados por comas)</label><input data-input="hitos" inputmode="numeric" value="${esc(f.hitosTxt)}" placeholder="Ej. 30, 15, 7, 1"></div>
        <button class="set-row" data-act="entrar"><span class="t">Avisar también el día que entra en su aviso</span><span class="switch ${f.entrar ? 'on' : ''}"></span></button>
        <div class="frow"><span>Vencidas</span><span class="v">${VENCIDAS_AVISO[f.vencidas]} ›</span><select class="overlay" data-on="vencidas">${Object.entries(VENCIDAS_AVISO).map(([k, l]) => `<option value="${k}" ${k === f.vencidas ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}
      <div class="frow" style="margin-top:14px"><span>Tareas sin fecha</span><span class="v">${SIN_FECHA_AVISO[f.sinFecha]} ›</span><select class="overlay" data-on="sinFecha">${Object.entries(SIN_FECHA_AVISO).map(([k, l]) => `<option value="${k}" ${k === f.sinFecha ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <p class="small">${f.sinFecha === 'nunca' ? 'Las tareas sin fecha no salen en el aviso.' : `Al final del aviso, ${f.sinFecha === 'lunes' ? 'los lunes' : 'cada día'}, para que no se te olviden. Si las hay, ese día llega el aviso aunque no haya nada más.`}</p>
      <div class="form-foot"><button class="btn navy" data-act="save">Guardar</button></div>`,
    actions: {
      notifNativo: async (t, s) => {
        try { if (avisosNativos() && permisoNotif === 'granted') { await desactivarAvisosNativos(); toast('Avisos desactivados'); } else { await activarAvisosNativos(); toast('Avisos activados'); } }
        catch (e) { alert(e.message || String(e)); }
        s.refresh(); render(); sheets.forEach(x => x.live && x.refreshLive());
      },
      sonidoNativo: async (t, s) => {
        const on = !avisosConSonido();
        localStorage.setItem(AVISOS_SONIDO_KEY, on ? 'si' : 'no');
        s.refresh(); await programarAvisos(); // los ya programados llevan el canal de antes
        toast(on ? 'Avisos con sonido' : 'Avisos sin sonido');
      },
      probarNativo: () => probarAvisoNativo().catch(e => alert(e.message || String(e))),
      modo: (t, s) => { f.modo = t.dataset.m; s.refresh(); },
      sinFecha: (t, s) => { f.sinFecha = t.value; s.refresh(); },
      hitos: t => f.hitosTxt = t.value,
      entrar: (t, s) => { f.entrar = !f.entrar; s.refresh(); },
      vencidas: (t, s) => { f.vencidas = t.value; s.refresh(); },
      hora: (t, s) => { f.hora = +t.value; s.refresh(); },
      save: (t, s) => {
        const hitos = [...new Set(f.hitosTxt.split(/[^0-9]+/).filter(Boolean).map(Number).filter(n => n >= 1 && n <= 365))].sort((x, y) => y - x);
        if (f.modo === 'personalizado' && !hitos.length && !f.entrar) return toast('Pon algún día o activa el aviso al entrar');
        Object.assign(db.avisos, f.modo === 'personalizado' ? { modo: f.modo, hitos, entrar: f.entrar, vencidas: f.vencidas } : { modo: f.modo }, { hora: f.hora, sinFecha: f.sinFecha });
        save(); s.close(); render(); sheets.forEach(x => x.live && x.refreshLive()); toast('Avisos guardados');
      },
    },
  });
  if (NATIVO) leerPermisoNotif().then(() => sheets.includes(s) && s.refresh());
}

/* ---------------- Notificaciones (Web Push) ----------------
   El mismo aviso diario del WhatsApp llega también como notificación de Nora, a la vez. Lo manda la Action de avisos
   de panel-data (scripts/push.mjs), cifrado de extremo a extremo: Apple (o el navegador) solo lo entrega.
   En iPhone solo funciona con Nora instalada en la pantalla de inicio (iOS 16.4 o posterior).
   notificaciones.json en panel-data: { vapid: { publicKey, privateJwk }, suscripciones: { [idDispositivo]: { endpoint, keys, dispositivo, creada } } }.
   La clave VAPID (la que firma los envíos) se crea aquí la primera vez y se guarda en el repositorio privado. */
const NOTIF_FILE = 'notificaciones.json';
const idDispositivo = () => {
  let id = localStorage.getItem('panel.dispositivo');
  if (!id) { id = uid(); try { localStorage.setItem('panel.dispositivo', id); } catch (e) { } }
  return id;
};
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
const pushPosible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const esInstalada = () => NATIVO || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const esIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/* Instalar Nora. En iPhone y iPad, Safari borra lo guardado por una web si pasan 7 días sin abrirla; instalada en la
   pantalla de inicio, no. Por eso en iOS sin instalar sale un aviso en Inicio (se puede posponer una semana). En Chrome
   y Edge el navegador ofrece su propio botón (beforeinstallprompt), que se usa en la hoja de instalar si está. */
let pedirInstalar = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedirInstalar = e; });
addEventListener('appinstalled', () => { pedirInstalar = null; render(); });
const INSTALAR_KEY = 'panel.instalar.pospuesto';
function pasosInstalar() {
  const p = esIOS() ? ['Toca <b>Compartir</b> en el navegador (el cuadrado con la flecha)', 'Elige <b>«Añadir a pantalla de inicio»</b>', 'Ábreme desde mi icono']
    : /Android/.test(navigator.userAgent) ? ['Abre el menú <b>⋮</b> del navegador', 'Elige <b>«Instalar aplicación»</b> o «Añadir a pantalla de inicio»', 'Ábreme desde mi icono']
      : ['Pulsa el icono de <b>instalar</b> de la barra de direcciones (o el menú del navegador)', 'Elige <b>«Instalar Nora»</b>', 'Ábreme desde mi icono o el menú de inicio'];
  return `<div class="in-pasos">${p.map((x, i) => `<div><span>${i + 1}</span><span class="tx">${x}</span></div>`).join('')}</div>`;
}
function instalarBanner() {
  if (esInstalada() || !esIOS() || Date.now() < +(localStorage.getItem(INSTALAR_KEY) || 0)) return '';
  return `<button class="banner" data-act="instalar">📲 <span>Instálame en la pantalla de inicio para no perder lo que apuntas. <b>Toca para ver cómo.</b></span></button>`;
}
function openInstalar() {
  openSheet({
    render: () => `${head('Instálame')}
      <p class="small" style="margin-bottom:14px">${esIOS() ? 'Abierta en el navegador, si pasas una semana sin entrar, el navegador puede borrar lo que hayas apuntado. Desde la pantalla de inicio funciono como una app y tus datos se quedan guardados.' : 'Instalada, me abres desde mi icono como cualquier app, sin las barras del navegador.'}${sync?.token ? ' Y así puedo mandarte notificaciones.' : ''}</p>
      ${pedirInstalar ? '' : pasosInstalar()}
      <div class="form-foot">${pedirInstalar ? '<button class="btn navy" data-act="ya">Instalar ahora</button>' : ''}${esIOS() ? '<button class="btn ghost" data-act="luego">Recuérdamelo en una semana</button>' : ''}</div>`,
    actions: {
      ya: async (t, s) => { const e = pedirInstalar; if (!e) return; e.prompt(); const r = await e.userChoice.catch(() => null); if (r?.outcome === 'accepted') { pedirInstalar = null; s.close(); } },
      luego: (t, s) => { localStorage.setItem(INSTALAR_KEY, String(Date.now() + 7 * 864e5)); s.close(); render(); },
    },
  });
}
let notifActiva = null; // null = sin comprobar
async function comprobarNotif() {
  try { notifActiva = pushPosible() && Notification.permission === 'granted' && !!(await (await navigator.serviceWorker.ready).pushManager.getSubscription()); }
  catch (e) { notifActiva = false; }
  return notifActiva;
}
function textoNotif() {
  if (!pushPosible()) return /iPhone|iPad/.test(navigator.userAgent) && !esInstalada() ? 'Solo con Nora instalada en la pantalla de inicio' : 'Este navegador no las admite';
  if (Notification.permission === 'denied') return 'Bloqueadas en los ajustes del dispositivo';
  return notifActiva ? 'Activadas en este dispositivo' : notifActiva === false ? 'Desactivadas en este dispositivo' : 'Comprobando…';
}
async function leerNotif() { const { sha, text } = await getFile(NOTIF_FILE); return { sha, d: text ? JSON.parse(text) : {} }; }
async function escribirNotif(cambiar, mensaje) {
  for (let i = 0; i < 4; i++) {
    const { sha, d } = await leerNotif();
    await cambiar(d);
    const r = await gh(`/contents/${NOTIF_FILE}`, { method: 'PUT', body: JSON.stringify({ message: mensaje, content: b64enc(JSON.stringify(d, null, 1) + '\n'), ...(sha ? { sha } : {}) }) });
    if (r.ok) return d;
    if (r.status !== 409 && r.status !== 422) throw new Error(ghError(r));
  }
  throw new Error('GitHub no ha dejado guardarlo; inténtalo otra vez');
}
async function activarNotif() {
  if (!sync?.token) throw new Error('Primero conecta la sincronización (Configuración → Sincronización).');
  // El permiso se pide lo primero, en el mismo toque (el iPhone lo exige)
  if (await Notification.requestPermission() !== 'granted') throw new Error('No has dado permiso. Puedes darlo en ' + (esIOS() ? 'Ajustes del iPhone → Notificaciones → Nora.' : 'los ajustes de notificaciones del navegador.'));
  const reg = await navigator.serviceWorker.ready;
  await escribirNotif(async d => {
    if (!d.vapid) {
      const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
      d.vapid = { publicKey: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), privateJwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
    }
    let sub = await reg.pushManager.getSubscription();
    if (sub && sub.options?.applicationServerKey && b64u(sub.options.applicationServerKey) !== d.vapid.publicKey) { await sub.unsubscribe(); sub = null; }
    sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64u(d.vapid.publicKey) });
    const j = sub.toJSON();
    d.suscripciones = { ...(d.suscripciones || {}), [idDispositivo()]: { endpoint: j.endpoint, keys: j.keys, dispositivo: deviceName, creada: new Date().toISOString() } };
  }, `Notificaciones activadas en ${deviceName}`);
  notifActiva = true;
}
async function desactivarNotif() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (sub) await sub.unsubscribe();
  if (sync?.token) await escribirNotif(d => { if (d.suscripciones) delete d.suscripciones[idDispositivo()]; }, `Notificaciones desactivadas en ${deviceName}`);
  notifActiva = false;
}
function openNotificaciones() {
  let ocupado = false;
  const s = openSheet({
    cls: 'full',
    render: () => `${head('Notificaciones')}
      <p class="small">El aviso diario te llega como notificación, a la hora que elijas en Aviso diario. Al tocarla se abre Nora.</p>
      <div class="set-row"><span class="t">En este dispositivo<div class="small">${esc(textoNotif())}</div></span></div>
      ${!pushPosible() ? `<p class="small">${/iPhone|iPad/.test(navigator.userAgent) ? 'En el iPhone, las notificaciones solo funcionan abriendo Nora desde su icono de la pantalla de inicio (en el navegador, Compartir → Añadir a pantalla de inicio), con iOS 16.4 o posterior.' : 'Prueba con Edge o Chrome, o con Nora instalada como app.'}</p>` : ''}
      ${pushPosible() && notifActiva ? '<button class="set-row" data-act="probar"><span class="t">Ver cómo se ve<div class="small">Muestra una notificación de ejemplo en este dispositivo</div></span>›</button>' : ''}
      ${acciones && !acciones.error && !acciones.instalados ? '<p class="small red">Primero instala los avisos en tu repositorio: Configuración → Avisos en tu repositorio.</p>' : ''}
      <p class="small">Para probarlo: Avisos en tu repositorio → Enviar un aviso de prueba.</p>
      <div class="form-foot">${pushPosible() && Notification.permission !== 'denied' ? (notifActiva
        ? `<button class="btn ghost" data-act="off" ${ocupado ? 'disabled' : ''}>Desactivar</button>`
        : `<button class="btn navy" data-act="on" ${ocupado ? 'disabled' : ''}>${ocupado ? 'Activando…' : 'Activar en este dispositivo'}</button>`) : ''}</div>`,
    actions: {
      on: async (t, s) => {
        ocupado = true; s.refresh();
        try { await activarNotif(); toast('Notificaciones activadas'); } catch (e) { alert(e.message || String(e)); }
        ocupado = false; s.refresh(); render();
      },
      off: async (t, s) => {
        ocupado = true; s.refresh();
        try { await desactivarNotif(); toast('Notificaciones desactivadas'); } catch (e) { alert(e.message || String(e)); }
        ocupado = false; s.refresh(); render();
      },
      probar: async () => {
        const reg = await navigator.serviceWorker.ready;
        reg.showNotification('3 tareas · 1 vencida', { body: '• Llamar al dentista — hoy\n• Pagar el seguro del coche — hace 2 días (02/12)\n• Pasar la ITV — en 6 días (10/12)', icon: 'icons/icon-192.png', tag: 'nora-ejemplo' });
      },
    },
  });
  comprobarNotif().then(() => sheets.includes(s) && s.refreshLive());
}

/* ---------------- Copias de seguridad (como en Savey) ---------------- */
function pickFile(accept, cb) {
  const inp = $('#filepick'); inp.value = ''; inp.accept = accept;
  inp.onchange = () => { const f = inp.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => cb(String(r.result), f.name); r.readAsText(f, 'utf-8'); };
  inp.click();
}
// Android no tiene descargas: el archivo se guarda un momento en la app y se abre el menú de compartir (Drive, Archivos,
// correo…). También lo usa savey.js (CSV y copias de Gastos).
async function guardarArchivoNativo(text, name) {
  try {
    const { uri } = await Nativo.Filesystem.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    await Nativo.Share.share({ title: name, files: [uri] });
    return true;
  } catch (e) { if (/cancel/i.test(e?.message || '')) return false; alert('No se ha podido guardar: ' + (e?.message || e)); return false; }
}
async function shareOrDownload(text, name, mime) {
  if (NATIVO) return guardarArchivoNativo(text, name);
  const file = new File([text], name, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  return true;
}
const backupJson = () => JSON.stringify({ app: 'panel', exportedAt: new Date().toISOString(), ...conGastos() }, null, 1);
async function exportBackup() {
  const ok = await shareOrDownload(backupJson(), `nora-${hoy()}.json`, 'application/json');
  if (ok) { db.settings.lastBackup = new Date().toISOString(); save(); render(); toast('Copia de seguridad creada'); }
}
function restoreBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return alert('El archivo no es una copia válida.'); }
  if (data.app !== 'panel' || !Array.isArray(data.tareas)) return alert('El archivo no es una copia de Nora.');
  data.caducidades = data.caducidades || [];
  const g = data.gastos && Array.isArray(data.gastos.transactions) ? data.gastos : null;
  if (!confirm(`La copia tiene ${data.tareas.length + data.caducidades.length} tareas${g ? ` y ${g.transactions.length} movimientos de gastos` : ''}. Se REEMPLAZARÁN los datos actuales${g ? '' : ' (los gastos se quedan como están: esta copia no los lleva)'}. ¿Continuar?`)) return;
  delete data.app; delete data.exportedAt;
  if (g) Savey.aplicar(g);
  const settings = db.settings;
  db = data; normalize(); db.settings = { ...db.settings, theme: settings.theme, paleta: settings.paleta }; save();
  sheets.slice().forEach(closeSheet); render(); toast('Copia restaurada');
}
function backupBanner() {
  // Con algo apuntado en cualquier sección (también quien solo usa Gastos o Listas)
  if (!db.tareas.length && !db.trabajo.ausencias.length && !db.elementos.length && !db.notas.length && !(db.turnos || []).length && Savey.sinMovimientos()) return '';
  if (sync?.token) {
    // Con sincronización, GitHub ya guarda una copia de todo (y su historial): solo avisar si lleva días sin sincronizar
    const ls = sync.lastSync ? new Date(sync.lastSync) : null;
    if (ls && Date.now() - ls.getTime() < 7 * 864e5) return '';
    if (!ls && !sync.lastError) return '';
    return `<button class="banner" data-act="settings">⚠️ <span>${ls ? 'No se sincroniza con GitHub desde el ' + longDate(ls).toLowerCase() + '.' : 'No se ha podido sincronizar con GitHub.'}${sync.lastError ? ' ' + esc(sync.lastError) + '.' : ''} <b>Toca para revisarlo.</b></span></button>`;
  }
  if (drive?.activa) { // Android con Google Drive: igual que con GitHub, solo si lleva días sin guardar
    const ls = drive.lastSync ? new Date(drive.lastSync) : null;
    if ((ls && Date.now() - ls.getTime() < 7 * 864e5) || (!ls && !drive.lastError)) return '';
    return `<button class="banner" data-act="settings">⚠️ <span>${ls ? 'No se guarda en Google Drive desde el ' + longDate(ls).toLowerCase() + '.' : 'No se ha podido guardar en Google Drive.'}${drive.lastError ? ' ' + esc(drive.lastError.replace(/[.:]$/, '')) + '.' : ''} <b>Toca para revisarlo.</b></span></button>`;
  }
  const lb = db.settings.lastBackup ? new Date(db.settings.lastBackup) : null;
  if (lb && Date.now() - lb.getTime() < 30 * 864e5) return '';
  if (NATIVO) return `<button class="banner" data-act="driveSetup">💾 <span>Lo que apuntas solo está en este móvil. <b>Toca para guardarlo en tu Google Drive.</b></span></button>`;
  return `<button class="banner" data-act="backup">💾 <span>${lb ? 'Hace más de un mes de tu última copia de seguridad.' : 'Aún no has hecho ninguna copia de seguridad.'} <b>Toca para hacerla ahora.</b></span></button>`;
}

/* ---------------- Acciones de la vista principal ---------------- */
const mainActions = {
  // Volver a pulsar la pestaña en la que estás la lleva a su inicio: Listas al resumen, Tareas a Todas, Trabajo al mes actual
  // y Gastos a Línea temporal del mes actual
  tab: t => {
    const k = t.dataset.tab;
    while (sheets.length) closeSheet(); // con una nota abierta, la barra de pestañas se ve: tocar una pestaña la cierra
    if (k === ui.tab) {
      if (k === 'listas') { ui.lista = null; ui.buscaNota = ''; }
      if (k === 'tareas') ui.filtroTareas = 'todas';
      if (k === 'trabajo') { ui.vistaTrabajo = 'mes'; ui.calY = null; ui.añoLista = null; }
      if (k === 'gastos') Savey.reiniciar();
    }
    ui.tab = k; render(); window.scrollTo(0, 0);
  },
  avisosSetup: () => openAvisos(),
  settings: () => openSettings({ tareas: 'Tareas', trabajo: 'Calendario', gastos: 'Gastos' }[ui.tab] || null), // el engranaje abre en el apartado de la pestaña
  backup: () => exportBackup(),
  driveSetup: () => openDrive(),
  instalar: () => openInstalar(),
  filtroTareas: t => { ui.filtroTareas = t.dataset.f; render(); },
  nuevoGasto: () => Savey.nuevo(),
  irGastos: () => { Savey.irAlMes(); ui.tab = 'gastos'; render(); window.scrollTo(0, 0); },
  toggleCompletadas: () => { ui.verCompletadas = !ui.verCompletadas; render(); },
  añadirItem: () => { const i = $('#addItem'); if (i) añadirElemento(i, document.activeElement === i); },
  toggleCumples: () => { ui.verCumples = !ui.verCumples; render(); },
  toggleTarea: t => { const x = tarea(t.dataset.id); if (x) toggleTarea(x); },
  editTarea: t => { const x = tarea(t.dataset.id); if (x) openTareaForm(x); },
  editAus: t => { const a = aus(t.dataset.id); if (a) openAusForm(a); },
  abrirLista: t => abrirLista(t.dataset.id),
  abrirNota: t => openNota(t.dataset.id),
  seccion: t => { ui.seccion = t.dataset.s; render(); window.scrollTo(0, 0); },
  cerrarLista: () => { ui.lista = null; render(); window.scrollTo(0, 0); },
  nuevaLista: () => openListaForm(null),
  editLista: () => { const l = lista(ui.lista); if (l) openListaForm(l); },
  toggleElemento: t => { const e = elemento(t.dataset.id); if (!e) return; e.hecho = !e.hecho; if (e.hecho) vibrar(); save(); render(); },
  editElemento: t => { const e = elemento(t.dataset.id); if (e) openElementoForm(e); },
  toggleTachados: () => { ui.verTachados = !ui.verTachados; render(); },
  quitarTachados: () => {
    const n = db.elementos.filter(e => e.lista === ui.lista && e.hecho).length;
    if (!n || !confirm(`¿Quitar ${plural(n, 'cosa tachada', 'cosas tachadas')} de la lista?`)) return;
    db.elementos = db.elementos.filter(e => !(e.lista === ui.lista && e.hecho)); save(); render(); toast('Tachados quitados');
  },
  newAus: () => openAusForm(null),
  toggleNoLab: () => { ui.verNoLab = !ui.verNoLab; render(); },
  toggleTurnosPasados: () => { ui.verTurnosPasados = !ui.verTurnosPasados; render(); },
  tramo: t => { const b = tramosTurnos(añoLista()).find(x => x.desde === t.dataset.d); if (b) openTramo(b); },
  quitarNoLab: t => { db.trabajo.quitados = { ...(db.trabajo.quitados || {}), [t.dataset.f]: true }; save(); render(); toast(`Quitado: el ${fmtDia(t.dataset.f)} cuenta como laborable`); },
  recuperarNoLab: t => { const q = { ...(db.trabajo.quitados || {}) }; delete q[t.dataset.f]; db.trabajo.quitados = q; save(); render(); toast('Recuperado'); },
  toggleCumplesAño: () => { ui.verCumplesAño = !ui.verCumplesAño; render(); },
  vistaTrabajo: t => { ui.vistaTrabajo = t.dataset.v; render(); },
  calPrev: () => { calCursor(); if (--ui.calM < 0) { ui.calM = 11; ui.calY--; } render(); },
  calNext: () => { calCursor(); if (++ui.calM > 11) { ui.calM = 0; ui.calY++; } render(); },
  calPrevY: () => { calCursor(); ui.calY--; render(); },
  calNextY: () => { calCursor(); ui.calY++; render(); },
  calHoy: () => { const d = new Date(); ui.calY = d.getFullYear(); ui.calM = d.getMonth(); render(); },
  abrirMes: t => { ui.calM = +t.dataset.m; ui.vistaTrabajo = 'mes'; render(); window.scrollTo(0, 0); },
  dia: t => openDia(t.dataset.f),
  verDias: t => { ui.añoLista = +t.dataset.y; ui.tab = 'trabajo'; ui.vistaTrabajo = 'lista'; saveUi(); render(); window.scrollTo(0, 0); },
  editTotales: () => openTotales(),
  pickAño: () => {
    const y = new Date().getFullYear(), cur = añoLista();
    const años = [...new Set([y - 1, y, y + 1, cur])].sort();
    pickList('Año', años.map(a => [String(a), String(a)]), String(cur), v => { ui.añoLista = +v; saveUi(); render(); });
  },
};
const changeActions = {
  estadoAus: t => { const a = aus(t.dataset.id); if (!a) return; a.estado = t.value; save(); render(); toast(ESTADOS[t.value]); },
};
document.addEventListener('click', ev => {
  // Si la hoja se redibujó al tratar el clic, el botón ya no está en la página: ese clic era de la hoja, no de la vista
  if (!ev.target.isConnected || ev.target.closest('.sheet-wrap')) return;
  if (ev.target.closest('#fab')) return tabOf(ui.tab).fab?.();
  const t = ev.target.closest('[data-act]');
  if (!t) return;
  // En Gastos, las acciones son las de Savey (salvo la barra de pestañas y las que solo tiene Panel, como la rueda)
  if (ui.tab === 'gastos' && !t.closest('#tabbar') && Savey.actions[t.dataset.act]) return Savey.actions[t.dataset.act](t, ev);
  mainActions[t.dataset.act]?.(t, ev);
});
// Campo para apuntar en una lista: Intro añade; lo escrito se guarda como borrador por si se redibuja la vista
document.addEventListener('keydown', ev => {
  if (ev.target.id === 'addItem' && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); añadirElemento(ev.target); }
});
// El ✓ no quita el foco al campo: si el teclado está abierto, sigue abierto
document.addEventListener('pointerdown', ev => { if (ev.target.closest('.add-ok')) ev.preventDefault(); });
document.addEventListener('input', ev => {
  if (ev.target.id === 'addItem') ui.borrador = { lista: ev.target.dataset.lista, texto: ev.target.value };
  if (ev.target.id === 'buscaNota') { ui.buscaNota = ev.target.value; $('#notasRes').innerHTML = notasRes(); } // sin redibujar: el campo no pierde el foco
});
document.addEventListener('change', ev => {
  if (ev.target.closest('.sheet-wrap')) return;
  const t = ev.target.closest('[data-change]');
  if (t) changeActions[t.dataset.change]?.(t, ev);
});

// Deslizar a izquierda/derecha, como en una app nativa:
// - Calendario: cambia de mes (vista de mes) o de año (vista de año), como en Savey.
// - Tareas: pasa al filtro siguiente o anterior (Todas, [Personal, Trabajo,] Periódicas).
// - Dentro de una lista: hacia la derecha vuelve al resumen de Listas (como «‹ Listas»).
// - Gastos: cambia de mes, como en Savey (salvo en Cuentas).
let sx = null, sy = null;
$('#view').addEventListener('touchstart', e => { if (reordenando) { sx = null; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
$('#view').addEventListener('touchend', e => {
  if (sx === null || reordenando) return;
  const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
  if (sheets.length || !(Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5)) return;
  if (ui.tab === 'trabajo' && ui.vistaTrabajo === 'mes') (dx < 0 ? mainActions.calNext : mainActions.calPrev)();
  else if (ui.tab === 'trabajo' && ui.vistaTrabajo === 'año') (dx < 0 ? mainActions.calNextY : mainActions.calPrevY)();
  else if (ui.tab === 'tareas') {
    const F = filtros(), i = Math.max(0, F.findIndex(([k]) => k === ui.filtroTareas)), j = i + (dx < 0 ? 1 : -1);
    if (j >= 0 && j < F.length) { ui.filtroTareas = F[j][0]; render(); }
  } else if (ui.tab === 'listas' && ui.lista && dx > 0) mainActions.cerrarLista();
  else if (ui.tab === 'listas' && !ui.lista && (ui.seccion === 'listas') !== (dx < 0)) { ui.seccion = dx < 0 ? 'listas' : 'notas'; render(); } // Notas ⇄ Listas
  else if (ui.tab === 'gastos') Savey.swipe(dx);
}, { passive: true });

/* Reordenar listas (en el resumen), lo apuntado dentro de una lista y, en Tareas, las sin fecha o del mismo día: arrastrar de las rayitas (ASA) o mantener pulsado
   medio segundo y arrastrar, como en las apps del móvil. Si el dedo se mueve antes, es un desplazamiento normal. Al soltar se guarda el nuevo
   orden («orden» = posición) de todo el grupo. */
let reordenando = null;
// (también en hojas: filas con data-ocol, como las categorías de Savey)
document.addEventListener('pointerdown', ev => {
  const row = ev.target.closest?.('[data-oid]');
  if (!row || ev.button > 0) return;
  if (!row.dataset.ocol && !($('#view').contains(row) && ['listas', 'tareas'].includes(ui.tab))) return;
  const x0 = ev.clientX, y0 = ev.clientY;
  if (reordenando) return;
  if (ev.target.closest('.asa')) return empezarArrastre(row, y0); // de las rayitas, sin esperar
  const cancelar = () => { clearTimeout(timer); window.removeEventListener('pointermove', previo); window.removeEventListener('pointerup', cancelar); window.removeEventListener('pointercancel', cancelar); };
  const previo = e => { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancelar(); };
  const timer = setTimeout(() => { cancelar(); empezarArrastre(row, y0); }, 450);
  window.addEventListener('pointermove', previo); window.addEventListener('pointerup', cancelar); window.addEventListener('pointercancel', cancelar);
});
function empezarArrastre(row, y0) {
  const filas = () => [...row.parentNode.children].filter(n => n.dataset?.oid && n.dataset.ogrp === row.dataset.ogrp);
  const antes = filas().map(n => n.dataset.oid).join();
  reordenando = { row, y: y0 }; sx = null;
  row.classList.add('arrastrando'); vibrar(true);
  const mover = e => {
    const dy = e.clientY - reordenando.y;
    row.style.transform = `translateY(${dy}px)`;
    // si pasa la mitad de la fila de al lado, se cambia de sitio con ella
    const l = filas(), i = l.indexOf(row), sig = l[i + 1], ant = l[i - 1];
    if (sig && dy > sig.offsetHeight / 2) { sig.after(row); reordenando.y += sig.offsetHeight; row.style.transform = `translateY(${e.clientY - reordenando.y}px)`; }
    else if (ant && dy < -ant.offsetHeight / 2) { ant.before(row); reordenando.y -= ant.offsetHeight; row.style.transform = `translateY(${e.clientY - reordenando.y}px)`; }
  };
  const soltar = () => {
    window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar); window.removeEventListener('pointercancel', soltar);
    const ids = filas().map(n => n.dataset.oid);
    row.classList.remove('arrastrando'); row.style.transform = '';
    if (ids.join() === antes) { /* se soltó donde estaba: nada que guardar */ }
    else if (row.dataset.ocol === 'cats') Savey.reordenarCats(ids);
    else if (row.dataset.ocol === 'accs') Savey.reordenarAccs(ids);
    else {
      const coleccion = ui.tab === 'tareas' ? db.tareas : ui.lista ? db.elementos : ui.seccion === 'notas' ? db.notas : db.listas;
      ids.forEach((id, i) => { const x = coleccion.find(c => c.id === id); if (x) x.orden = i; });
      save(); render();
    }
    setTimeout(() => { reordenando = null; }, 0); // el clic que llega al soltar no abre nada
  };
  window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar); window.addEventListener('pointercancel', soltar);
}
// Mientras se arrastra, la página no se desplaza; y el clic de después de soltar no cuenta
document.addEventListener('touchmove', e => { if (reordenando) e.preventDefault(); }, { passive: false });
document.addEventListener('click', e => { if (reordenando) { e.stopPropagation(); e.preventDefault(); } }, true);
document.addEventListener('contextmenu', e => { if (e.target.closest?.('[data-oid]')) e.preventDefault(); });

// Paletas de color (Configuración → General → Color), en este dispositivo como el tema. Los colores, en styles.css
// (data-paleta en <html>); aquí solo el nombre y el color de la muestra
const PALETAS = { indigo: ['Índigo', '#6c63d9'], violeta: ['Violeta', '#8b4fd8'], ciruela: ['Ciruela', '#7d3f77'], medianoche: ['Medianoche', '#2c3f94'], grafito: ['Grafito', '#3d4451'] };
const oscuroAhora = () => db.settings.theme === 'dark' || (db.settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
function applyTheme() {
  const th = db.settings.theme, pal = PALETAS[db.settings.paleta] ? db.settings.paleta : 'indigo', html = document.documentElement;
  if (th === 'auto') delete html.dataset.theme; else html.dataset.theme = th;
  if (pal === 'indigo') delete html.dataset.paleta; else html.dataset.paleta = pal;
  // La barra del navegador / del iPhone, del color de fondo de la paleta
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(html).getPropertyValue('--bg').trim() || '#f2f1f7';
  // Android: los iconos de la barra de estado y de navegación, claros sobre el tema oscuro y oscuros sobre el claro
  if (NATIVO) { const osc = oscuroAhora(); Nativo.SystemBars?.setStyle({ style: osc ? 'DARK' : 'LIGHT' }).catch(() => { }); }
}

/* ---------------- Sincronización con un repositorio privado de GitHub (copiado y adaptado de Savey) ----------------
   La configuración (con el token) se guarda aparte y nunca entra en las copias de seguridad.
   Nunca se escribe en el repositorio de Savey: se rechaza "savey-data" y cualquier datos.json que no sea de Panel. */
const SYNC_KEY = 'panel.sync';
const SYNC_FILE = 'datos.json';
const BACKUP_DIR = 'copias';
let sync = null;
const noraSincronizada = () => !!sync?.token; // para savey.js, que tiene su propio «sync»
const gastosEnNube = () => !!(sync?.token || drive?.activa); // ídem, también con Google Drive (Android)
try { sync = JSON.parse(localStorage.getItem(SYNC_KEY)); } catch (e) { }
// En Android, Google Drive en vez de GitHub (más abajo, «Google Drive»): { activa, email, fileId, lastSync, lastError, lastSnapshot, gastosUnidos }
const DRIVE_KEY = 'panel.drive';
let drive = null;
if (NATIVO) try { drive = JSON.parse(localStorage.getItem(DRIVE_KEY)); } catch (e) { }
let syncing = false, syncAgain = false, syncTimer = null;
const saveSyncCfg = () => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(sync)); } catch (e) { } };
const deviceName = /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Windows/.test(navigator.userAgent) ? 'Windows' : 'navegador';

const b64enc = s => {
  const bytes = new TextEncoder().encode(s); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const b64dec = b => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\s/g, '')), c => c.charCodeAt(0)));

// Lo que se sube a GitHub: los datos, sin los ajustes locales del dispositivo
// Gastos dentro de datos.json (desde diciembre de 2026; antes iban en savey-data). db.gastos se rellena desde Savey
// justo antes de sincronizar o copiar (conGastos) y no se guarda en el almacén de Nora (Savey guarda los suyos).
const conGastos = () => { db.gastos = Savey.datos(); return db; };
const syncPayload = d => ({ version: 1, gastos: d.gastos || null, caducidades: d.caducidades, tareas: d.tareas, listas: d.listas || [], elementos: d.elementos || [], notas: d.notas || [], areas: d.areas || [], turnos: d.turnos || [], trabajo: d.trabajo, avisos: d.avisos, perfil: d.perfil || { u: 0, nombre: '' }, deleted: d.deleted || {} });
const esDePanel = d => d && Array.isArray(d.caducidades) && Array.isArray(d.tareas) && d.trabajo && Array.isArray(d.trabajo.ausencias);
// Representación ordenada por id, para comparar contenidos sin que importe el orden
function canon(d) {
  const p = syncPayload(d), byId = l => [...(l || [])].sort((a, b) => a.id < b.id ? -1 : 1);
  const { ausencias, ...cab } = p.trabajo || {};
  return JSON.stringify({ c: byId(p.caducidades), t: byId(p.tareas), l: byId(p.listas), e: byId(p.elementos), n: byId(p.notas), ar: byId(p.areas), tu: byId(p.turnos), w: cab, a: byId(ausencias), v: p.avisos || null, pf: p.perfil || null, g: p.gastos ? Savey.canonDe(p.gastos) : null, d: Object.keys(p.deleted).sort().map(k => [k, p.deleted[k]]) });
}
// Combina registro a registro: gana la versión modificada más recientemente; los borrados se respetan.
// La cabecera de Trabajo (año, días totales) y la configuración de avisos ganan enteras según su "u".
function mergeData(L, R) {
  const del = { ...(R.deleted || {}) };
  for (const [id, t] of Object.entries(L.deleted || {})) del[id] = Math.max(del[id] || 0, t);
  const dead = r => del[r.id] && del[r.id] >= (r.u || 0);
  const mergeList = (ll = [], rl = []) => {
    const rm = new Map(rl.map(r => [r.id, r])), seen = new Set(), res = [];
    for (const l of ll) {
      const r = rm.get(l.id); seen.add(l.id);
      const pick = r && (r.u || 0) > (l.u || 0) ? r : l;
      if (!dead(pick)) res.push(pick);
    }
    for (const r of rl) if (!seen.has(r.id) && !dead(r)) res.push(r);
    return res;
  };
  const Lt = L.trabajo || {}, Rt = R.trabajo || {};
  const { ausencias: _a, ...cab } = (Rt.u || 0) > (Lt.u || 0) ? Rt : Lt;
  const avisos = (R.avisos?.u || 0) > (L.avisos?.u || 0) ? R.avisos : L.avisos;
  const perfil = (R.perfil?.u || 0) > (L.perfil?.u || 0) ? R.perfil : L.perfil;
  // Gastos: registro a registro como en Savey; un dispositivo sin movimientos toma los de la nube tal cual (así no se
  // duplican la cuenta y las categorías por defecto)
  const gastos = !R.gastos ? L.gastos || null : !L.gastos || (Savey.sinMovimientos() && !(NATIVO ? drive : sync)?.gastosUnidos) ? R.gastos : Savey.combinar(L.gastos, R.gastos);
  return { ...L, caducidades: mergeList(L.caducidades, R.caducidades), tareas: mergeList(L.tareas, R.tareas), listas: mergeList(L.listas, R.listas), elementos: mergeList(L.elementos, R.elementos), notas: mergeList(L.notas, R.notas), areas: mergeList(L.areas, R.areas), turnos: mergeList(L.turnos, R.turnos), trabajo: { ...cab, ausencias: mergeList(Lt.ausencias, Rt.ausencias) }, avisos, perfil, gastos, deleted: del };
}

async function gh(path, opts = {}, cfg = sync) {
  return fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${path}`, {
    ...opts, cache: 'no-store',
    headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
  });
}
function ghError(res) {
  if (res.status === 401) return 'El token no es válido o ha caducado';
  if (res.status === 403) return 'El token no tiene permiso de escritura en el repositorio';
  if (res.status === 404) return 'No se encuentra el repositorio (revisa usuario, nombre y permisos del token)';
  return 'Error de GitHub ' + res.status;
}
async function getFile(path, cfg = sync) {
  const r = await gh(`/contents/${path}`, {}, cfg);
  if (r.status === 404) return { sha: null, text: null };
  if (!r.ok) throw new Error(ghError(r));
  const j = await r.json();
  let b64 = j.content;
  if (!b64 || j.encoding === 'none') { // archivos de más de 1 MB
    const b = await gh(`/git/blobs/${j.sha}`, {}, cfg);
    if (!b.ok) throw new Error(ghError(b));
    b64 = (await b.json()).content;
  }
  return { sha: j.sha, text: b64dec(b64) };
}
async function pullRemote(cfg = sync) {
  const { sha, text } = await getFile(SYNC_FILE, cfg);
  if (text === null) return { sha, data: null };
  const data = JSON.parse(text);
  if (!esDePanel(data)) throw new Error('El datos.json del repositorio no es de Nora. Revisa que sea el repositorio de datos de Nora');
  return { sha, data };
}

/* Copia mensual: la primera sincronización de cada mes guarda en copias/AAAA-MM.json
   una copia completa (como la de "Copia de seguridad"). Nunca se sobrescribe. */
async function monthlySnapshot() {
  const d = new Date(), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  if (sync.lastSnapshot === key) return;
  const res = await gh(`/contents/${BACKUP_DIR}/${key}.json`, {
    method: 'PUT',
    body: JSON.stringify({ message: `Copia mensual ${key} (desde ${deviceName})`, content: b64enc(backupJson()) }),
  });
  // 422 = ya existe (la hizo otro dispositivo este mes): también vale
  if (res.ok || res.status === 422) sync.lastSnapshot = key;
  else throw new Error('No se ha podido guardar la copia mensual: ' + ghError(res));
}
function openMonthlyBackups() {
  let files = null, error = null;
  const monthName = n => { const m = n.match(/^(\d{4})-(\d{2})/); return m ? `${mesNombre(+m[2] - 1)} ${m[1]}` : n; };
  const s = openSheet({
    cls: 'full',
    render: () => `${head('Copias mensuales', 'En GitHub · ' + esc(sync.repo) + '/' + BACKUP_DIR)}
      <p class="small">Cada mes, la primera vez que se sincroniza, se guarda una copia completa. Restaurar una copia reemplaza los datos actuales en todos tus dispositivos.</p>
      ${error ? `<div class="empty-state">⚠️ ${esc(error)}</div>` : files === null ? '<div class="empty-state">Cargando…</div>' : !files.length ? '<div class="empty-state">No tienes copias mensuales.</div>' :
        files.map(f => `<button class="row" data-act="restore" data-path="${esc(f.path)}"><span class="ico" style="background:var(--line)">🗓️</span><div class="main"><div class="name">${esc(monthName(f.name))}</div><div class="sub">${Math.max(1, Math.round(f.size / 1024))} KB</div></div><span class="chev">›</span></button>`).join('')}`,
    actions: {
      restore: async t => {
        try {
          toast('Descargando copia…');
          const { text } = await getFile(t.dataset.path);
          if (text === null) throw new Error('La copia ya no existe');
          restoreBackup(text);
        } catch (e) { alert(e.message || String(e)); }
      },
    },
  });
  gh(`/contents/${BACKUP_DIR}`).then(async r => {
    if (r.status === 404) files = [];
    else if (!r.ok) error = ghError(r);
    else files = (await r.json()).filter(f => f.type === 'file' && f.name.endsWith('.json')).sort((a, b) => b.name.localeCompare(a.name));
  }).catch(e => error = e.message).finally(() => sheets.includes(s) && s.refresh());
}
function applyRemote(newDb) {
  const changed = canon(newDb) !== canon(db);
  if (newDb.gastos) Savey.aplicar(newDb.gastos);
  db = { ...newDb, settings: db.settings }; normalize(); avanzarSolas(); conGastos(); saveRaw();
  if (actualizarNoLab()) save();
  if (changed) reprogramarAvisos(); // lo que llega de otro dispositivo también cambia los avisos de este
  return changed;
}
/* Atajo de gastos (Atajos de iOS, sin Scriptable): lee categorias.txt del repositorio de datos (las categorías de gasto,
   en el orden de Nora, una por línea) y deja cada gasto en entradas/, que una Action pasa a datos.json. Solo se sube si cambia. */
async function publicarCategorias() {
  const texto = Savey.categoriasTexto();
  if (!sync?.token || sync.categoriasTxt === texto) return;
  const r = await gh('/contents/categorias.txt');
  if (!r.ok && r.status !== 404) return;
  const sha = r.ok ? (await r.json()).sha : null;
  const res = await gh('/contents/categorias.txt', { method: 'PUT', body: JSON.stringify({ message: 'Categorías para el atajo de gastos', content: b64enc(texto), ...(sha ? { sha } : {}) }) });
  if (res.ok) { sync.categoriasTxt = texto; saveSyncCfg(); }
}
function scheduleSync(delay = 1500) {
  if (!sync?.token && !drive?.activa) return;
  clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, delay);
}
/* «Sincronizar ahora» lanza también el workflow «Google Calendar» de panel-data (calendario.yml) para no esperar a la
   pasada de cada hora. Necesita que el token tenga el permiso «Actions: Read and write». El WhatsApp no se lanza:
   repetiría el aviso del día. Devuelve si GitHub lo ha aceptado. */
async function lanzarCalendario() {
  try {
    const r = await gh('/actions/workflows/calendario.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
    return r.status === 204;
  } catch (e) { return false; }
}
/* ---------------- Avisos en tu repositorio (las GitHub Actions) ----------------
   Los workflows y scripts de los avisos (notificación, WhatsApp, Google Calendar y el buzón del atajo de gastos) se
   publican con la app en acciones/ y Nora los copia a .github/workflows/ y scripts/ del repositorio de datos. Esa es la
   copia buena: se cambian en app/acciones y Nora los actualiza sola al sincronizar (una vez por sesión) si ya estaban
   instalados. Se comparan por el sha de git de cada fichero. Escribir en .github/workflows necesita que el token tenga
   «Workflows: Read and write»; lanzar la prueba, «Actions: Read and write». Primero los scripts y luego los workflows. */
const ACCIONES = ['scripts/avisos-logica.mjs', 'scripts/push.mjs', 'scripts/avisos.mjs', 'scripts/calendario-logica.mjs', 'scripts/calendario.mjs',
  'scripts/entradas-logica.mjs', 'scripts/entradas.mjs', '.github/workflows/avisos.yml', '.github/workflows/calendario.yml', '.github/workflows/entradas.yml'];
const urlAccion = ruta => 'acciones/' + ruta.replace('.github/', '') + '?fresh=1'; // ?fresh: el service worker no lo sirve de su caché
let acciones = null, accionesMiradas = false; // acciones: { instalados, ficheros, pendientes } o { error }
async function shaGit(texto) { // sha de git de un fichero (blob): así se sabe si el del repositorio es igual sin descargarlo
  const b = new TextEncoder().encode(texto), cab = new TextEncoder().encode(`blob ${b.length}\0`), todo = new Uint8Array(cab.length + b.length);
  todo.set(cab); todo.set(b, cab.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', todo))].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function revisarAcciones() {
  try {
    const pub = await Promise.all(ACCIONES.map(async ruta => { const x = await fetch(urlAccion(ruta), { cache: 'no-store' }); if (!x.ok) throw new Error('No se han podido descargar los avisos de Nora. Comprueba la conexión.'); const txt = await x.text(); if (!txt.trim()) throw new Error('Los avisos de Nora han llegado vacíos. Prueba más tarde.'); return txt; })); // vacíos no se instalan: dejarían el repositorio sin avisos
    const repo = {};
    for (const d of ['scripts', '.github/workflows']) {
      const x = await gh(`/contents/${d}`);
      if (x.status === 404) continue;
      if (!x.ok) throw new Error(ghError(x));
      for (const f of await x.json()) repo[f.path] = f.sha;
    }
    const ficheros = await Promise.all(ACCIONES.map(async (ruta, i) => ({ ruta, texto: pub[i], sha: repo[ruta] || null, igual: repo[ruta] === await shaGit(pub[i]) })));
    acciones = { instalados: !!repo['.github/workflows/avisos.yml'], ficheros, pendientes: ficheros.filter(f => !f.igual).length };
  } catch (e) { acciones = { error: e.message || String(e) }; }
  return acciones;
}
async function instalarAcciones() {
  const a = await revisarAcciones();
  if (a.error) throw new Error(a.error);
  for (const f of a.ficheros.filter(f => !f.igual)) {
    const x = await gh(`/contents/${f.ruta}`, { method: 'PUT', body: JSON.stringify({ message: `Nora: ${f.sha ? 'actualiza' : 'instala'} ${f.ruta}`, content: b64enc(f.texto), ...(f.sha ? { sha: f.sha } : {}) }) });
    if (x.ok) continue;
    if (f.ruta.startsWith('.github/') && (x.status === 403 || x.status === 404)) throw new Error('Al token le falta un permiso para instalar los avisos. Crea uno nuevo con el enlace de la guía (Configuración → Avanzado → Guía de configuración, paso 2) y pégalo en Sincronización.');
    throw new Error(ghError(x));
  }
  return revisarAcciones();
}
const textoAcciones = () => !acciones ? 'Comprobando…' : acciones.error ? '⚠️ ' + acciones.error : !acciones.instalados ? 'Sin instalar: hacen falta para las notificaciones y el WhatsApp'
  : acciones.pendientes ? 'Hay una versión nueva: toca para actualizar' : 'Instalados y al día';
// «Enviar un aviso de prueba» (Avisos en tu repositorio y la guía): lanza avisos.yml, que envía ya aunque no haya nada
async function probarAvisos() {
  if (!sync?.token) return toast('Primero conecta Nora (paso 3)');
  const x = await gh('/actions/workflows/avisos.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main', inputs: { enviar: true } }) }).catch(() => null);
  if (x?.status === 204) toast('Prueba pedida: llega en un minuto o dos');
  else alert(x?.status === 403 || x?.status === 404 ? 'Al token le falta un permiso para lanzar la prueba. Crea uno nuevo con el enlace de la guía (paso 2) y pégalo en Sincronización.' : 'No se ha podido pedir la prueba' + (x ? ' (' + ghError(x) + ')' : '') + '.');
}
function openAcciones() {
  let ocupado = '';
  const repoUrl = () => `https://github.com/${encodeURIComponent(sync.owner)}/${encodeURIComponent(sync.repo)}`;
  const s = openSheet({
    cls: 'full',
    render: () => `${head('Avisos en tu repositorio')}
      <p class="small">El aviso de cada mañana (la notificación y, si lo configuras, el WhatsApp) lo envía GitHub desde tu repositorio <b>${esc(sync.repo)}</b> con unos pequeños programas (GitHub Actions). Nora los instala y los mantiene al día.</p>
      <div class="set-row"><span class="t">Estado<div class="small">${esc(textoAcciones())}</div></span></div>
      <p class="small">Se ejecutan cada hora (solo envían algo a la hora del aviso) y gastan unos 1.100 de los 2.000 minutos gratis al mes que GitHub da para repositorios privados.</p>
      ${acciones?.instalados ? `<button class="set-row" data-act="probar" ${ocupado ? 'disabled' : ''}><span class="ic">${IC.notif}</span><span class="t">${ocupado === 'probar' ? 'Pidiendo la prueba…' : 'Enviar un aviso de prueba'}<div class="small">Llega en un minuto o dos, aunque no haya nada pendiente</div></span>›</button>
        <a class="set-row" href="${repoUrl()}/actions" target="_blank" rel="noopener"><span class="ic">${IC.info}</span><span class="t">Ver lo que ha hecho GitHub<div class="small">El registro de cada ejecución, en Actions</div></span>›</a>` : ''}
      <div class="form-foot">${acciones && !acciones.error && !acciones.pendientes ? `<button class="btn ghost" data-act="mirar" ${ocupado ? 'disabled' : ''}>Comprobar otra vez</button>`
        : `<button class="btn navy" data-act="instalar" ${ocupado ? 'disabled' : ''}>${ocupado === 'instalar' ? 'Instalando…' : acciones?.instalados ? 'Actualizar' : 'Instalar'}</button>`}</div>`,
    actions: {
      instalar: async (t, s) => {
        ocupado = 'instalar'; s.refresh();
        try { await instalarAcciones(); toast(acciones.instalados ? 'Avisos instalados' : 'Hecho'); } catch (e) { alert(e.message || String(e)); }
        ocupado = ''; s.refresh(); sheets.forEach(x => x.live && x.refreshLive());
      },
      mirar: async (t, s) => { acciones = null; s.refresh(); await revisarAcciones(); s.refresh(); },
      probar: async (t, s) => { ocupado = 'probar'; s.refresh(); await probarAvisos(); ocupado = ''; s.refresh(); },
    },
  });
  if (!acciones || acciones.error) revisarAcciones().then(() => sheets.includes(s) && s.refreshLive());
}
async function syncNow() {
  clearTimeout(syncTimer); syncTimer = null;
  if (NATIVO) return syncDrive(); // Android: Google Drive en vez de GitHub
  if (!sync?.token || !navigator.onLine) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true; let changed = false; const bannerAntes = avisosBanner();
  try {
    await leerBuzon();
    for (let attempt = 0; ; attempt++) {
      const { sha, data } = await pullRemote();
      conGastos();
      if (data) changed = applyRemote(mergeData(db, data)) || changed;
      if (data && canon(data) === canon(db)) break; // la nube ya está al día
      const res = await gh(`/contents/${SYNC_FILE}`, {
        method: 'PUT',
        body: JSON.stringify({ message: `Cambios desde ${deviceName}`, content: b64enc(JSON.stringify(syncPayload(db))), ...(sha ? { sha } : {}) }),
      });
      if (res.ok) break;
      if ((res.status === 409 || res.status === 422) && attempt < 3) continue; // otro dispositivo subió algo a la vez: reintentar
      throw new Error(ghError(res));
    }
    sync.lastSync = new Date().toISOString(); sync.lastError = null; sync.gastosUnidos = true;
    await leerEstadoAvisos();
    publicarCategorias().catch(() => { }); // para el atajo de gastos; si falla, se reintenta en la próxima
    if (!accionesMiradas) { // avisos del repositorio: si ya están instalados y hay versión nueva, se actualizan solos
      accionesMiradas = true;
      revisarAcciones().then(a => a.instalados && a.pendientes ? instalarAcciones() : a).catch(e => { acciones = { error: e.message || String(e) }; });
    }
    await monthlySnapshot();
  } catch (e) {
    sync.lastError = e.message || String(e);
  } finally {
    syncing = false; saveSyncCfg();
    if (changed || bannerAntes !== avisosBanner()) render(); else sheets.forEach(s => s.live && s.refreshLive());
    if (syncAgain) { syncAgain = false; scheduleSync(300); }
  }
}
/* ---------------- Google Drive (solo en Android) ----------------
   En la app de Android los datos se guardan en el Google Drive del usuario, en la carpeta oculta de la app (appDataFolder:
   no se ve entre sus archivos y Nora no ve nada más de su Drive). Mismo datos.json y misma combinación registro a registro
   que con GitHub (mergeData). El permiso lo da Google con NoraGooglePlugin (android/), que devuelve un token de una hora;
   se pide otra vez cuando caduca, sin preguntar. Drive no tiene sha como GitHub: dos móviles guardando en el mismo segundo
   podrían pisarse, pero la siguiente sincronización de cada uno vuelve a combinar lo suyo. Aparte, Android hace su copia
   automática de la app (allowBackup) si el usuario tiene activada la copia de seguridad de Google. */
const saveDriveCfg = () => { try { localStorage.setItem(DRIVE_KEY, JSON.stringify(drive)); } catch (e) { } };
let driveToken = null;
async function tokenDrive(interactivo = false) {
  if (driveToken && !interactivo) return driveToken;
  try { driveToken = (await Nativo.NoraGoogle.autorizar({ interactivo })).token; }
  catch (e) { throw new Error(e?.code === 'PERMISO' ? 'Google pide permiso otra vez: toca para conectar' : e?.code === 'CANCELADO' ? 'No has dado permiso' : (e?.message || 'Google no ha dado acceso')); }
  return driveToken;
}
async function gd(ruta, opts = {}, otraVez = true) {
  const t = await tokenDrive();
  const r = await fetch('https://www.googleapis.com' + ruta, { ...opts, cache: 'no-store', headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) } });
  if (r.status === 401 && otraVez) { await Nativo.NoraGoogle.olvidarToken({ token: t }).catch(() => { }); driveToken = null; return gd(ruta, opts, false); }
  return r;
}
const gdError = r => r.status === 401 ? 'Google ha retirado el permiso: vuelve a conectar' : r.status === 403 ? 'Google Drive no deja guardar (puede que esté lleno)' : 'Error de Google Drive ' + r.status;
async function buscarDrive(q) {
  const r = await gd(`/drive/v3/files?spaces=appDataFolder&orderBy=modifiedTime desc&fields=files(id,name,size,modifiedTime)&q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error(gdError(r));
  return (await r.json()).files || [];
}
async function leerDrive(id) {
  const r = await gd(`/drive/v3/files/${id}?alt=media`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(gdError(r));
  return r.text();
}
async function escribirDrive(nombre, texto, id = null) {
  let r;
  if (id) r = await gd(`/upload/drive/v3/files/${id}?uploadType=media&fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: texto });
  else {
    const b = 'nora' + Date.now();
    r = await gd('/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` },
      body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: nombre, parents: ['appDataFolder'] })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${texto}\r\n--${b}--`,
    });
  }
  if (!r.ok) throw new Error(gdError(r));
  return (await r.json()).id;
}
async function syncDrive() {
  if (!drive?.activa || !navigator.onLine) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true; let changed = false;
  sheets.forEach(s => s.live && s.refreshLive());
  try {
    let id = drive.fileId, texto = id ? await leerDrive(id) : null;
    if (texto === null) { const f = (await buscarDrive(`name='${SYNC_FILE}'`))[0]; id = f?.id || null; texto = id ? await leerDrive(id) : null; }
    const data = texto ? JSON.parse(texto) : null;
    if (data && !esDePanel(data)) throw new Error('Lo guardado en Google Drive no es de Nora');
    conGastos();
    if (data) changed = applyRemote(mergeData(db, data));
    if (!data || canon(data) !== canon(db)) id = await escribirDrive(SYNC_FILE, JSON.stringify(syncPayload(db)), id);
    Object.assign(drive, { fileId: id, lastSync: new Date().toISOString(), lastError: null, gastosUnidos: true });
    // Copia mensual: la primera sincronización de cada mes guarda una copia completa (copia-AAAA-MM.json); nunca se sobrescribe
    const d = new Date(), mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (drive.lastSnapshot !== mes) {
      if (!(await buscarDrive(`name='copia-${mes}.json'`)).length) await escribirDrive(`copia-${mes}.json`, backupJson());
      drive.lastSnapshot = mes;
    }
  } catch (e) {
    if (drive) drive.lastError = e.message || String(e);
  } finally {
    syncing = false; if (drive) saveDriveCfg();
    if (changed) render(); else sheets.forEach(s => s.live && s.refreshLive());
    if (syncAgain) { syncAgain = false; scheduleSync(300); }
  }
}
function driveStatus() {
  if (!drive?.activa) return 'Guarda tus datos y úsalos en otro móvil';
  if (syncing) return 'Guardando…';
  if (drive.lastError) return '⚠️ ' + drive.lastError;
  if (!drive.lastSync) return 'Pendiente';
  const m = Math.round((Date.now() - new Date(drive.lastSync)) / 60000);
  return 'Guardado ' + (m < 1 ? 'ahora mismo' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : longDate(new Date(drive.lastSync)));
}
// Pide el permiso a Google (con su pantalla), guarda la cuenta y sincroniza. Devuelve si ha llegado algo de Drive.
async function conectarDrive() {
  await tokenDrive(true);
  const r = await gd('/drive/v3/about?fields=user(emailAddress)').catch(() => null);
  drive = { activa: true, email: r?.ok ? (await r.json()).user?.emailAddress || '' : '', gastosUnidos: false };
  saveDriveCfg();
  const antes = canon(conGastos());
  await syncDrive();
  if (drive.lastError) throw new Error(drive.lastError);
  return canon(conGastos()) !== antes;
}
function openDrive() {
  let ocupado = false;
  const s = openSheet({
    cls: 'full',
    render: () => `${head('Google Drive')}
      <p class="small">Guardo una copia de tus datos en tu Google Drive, en una carpeta privada para Nora: no sale entre tus archivos y yo no veo nada más de tu Drive. Así no pierdes nada si cambias de móvil, y puedes usar Nora en otro Android con la misma cuenta.</p>
      ${drive?.activa ? `<div class="set-row"><span class="ic">${IC.perfil}</span><span class="t">Cuenta<div class="small">${esc(drive.email || 'Tu cuenta de Google')}</div></span></div>
        <button class="set-row" data-act="ahora" ${ocupado || syncing ? 'disabled' : ''}><span class="ic">${IC.ahora}</span><span class="t">Guardar ahora<div class="small">${esc(driveStatus())}</div></span></button>
        <button class="set-row" data-act="copias"><span class="ic">${IC.copias}</span><span class="t">Copias mensuales<div class="small">Una copia completa cada mes, por si necesitas volver atrás</div></span>›</button>
        <div class="form-foot"><button class="btn ghost" data-act="desconectar">Dejar de guardar en Drive</button></div>`
      : `<p class="small">Además, si tienes activada la copia de seguridad de Google en tu móvil, Android guarda Nora con el resto de tus apps.</p>
        <div class="form-foot"><button class="btn navy" data-act="conectar" ${ocupado ? 'disabled' : ''}>${ocupado ? 'Conectando…' : 'Conectar con Google'}</button></div>`}`,
    actions: {
      conectar: async (t, s) => {
        ocupado = true; s.refresh();
        try { await conectarDrive(); toast(drive.lastError ? 'Conectado, pero no se ha podido guardar' : 'Guardado en Google Drive'); }
        catch (e) { alert(e.message || String(e)); }
        ocupado = false; s.refresh(); render();
      },
      ahora: async (t, s) => { if (drive?.lastError) driveToken = null; const p = syncDrive(); s.refresh(); await p; toast(drive?.lastError ? 'No se ha podido guardar' : 'Guardado'); },
      copias: () => openCopiasDrive(),
      desconectar: (t, s) => {
        if (!confirm('Dejaré de guardar en Google Drive. Lo que ya está allí y lo de este móvil se quedan como están. ¿Continuar?')) return;
        drive = null; driveToken = null; try { localStorage.removeItem(DRIVE_KEY); } catch (e) { }
        s.refresh(); render();
      },
    },
  });
}
function openCopiasDrive() {
  let files = null, error = null;
  const nombreMes = n => { const m = n.match(/(\d{4})-(\d{2})/); return m ? `${mesNombre(+m[2] - 1)} ${m[1]}` : n; };
  const s = openSheet({
    cls: 'full',
    render: () => `${head('Copias mensuales', 'En tu Google Drive')}
      <p class="small">Cada mes, la primera vez que se guarda, hago una copia completa. Restaurar una copia reemplaza los datos actuales.</p>
      ${error ? `<div class="empty-state">⚠️ ${esc(error)}</div>` : files === null ? '<div class="empty-state">Cargando…</div>' : !files.length ? '<div class="empty-state">No tienes copias mensuales.</div>' :
        files.map(f => `<button class="row" data-act="restore" data-id="${esc(f.id)}"><span class="ico" style="background:var(--line)">🗓️</span><div class="main"><div class="name">${esc(nombreMes(f.name))}</div><div class="sub">${Math.max(1, Math.round((+f.size || 0) / 1024))} KB</div></div><span class="chev">›</span></button>`).join('')}`,
    actions: {
      restore: async t => {
        try { toast('Descargando copia…'); const text = await leerDrive(t.dataset.id); if (text === null) throw new Error('La copia ya no existe'); restoreBackup(text); }
        catch (e) { alert(e.message || String(e)); }
      },
    },
  });
  buscarDrive("name contains 'copia-'").then(l => files = l.sort((a, b) => b.name.localeCompare(a.name))).catch(e => error = e.message).finally(() => sheets.includes(s) && s.refresh());
}

/* ---------------- Avisos en Android (notificaciones del propio móvil) ----------------
   En la app de Android el aviso diario no lo manda GitHub: Nora deja programadas en el móvil las notificaciones de los
   próximos DIAS_AVISOS días, cada una con lo que tocará ese día según los datos de ahora, con la misma lógica que la
   Action (acciones/scripts/avisos-logica.mjs, notificacion()). Se rehacen cada vez que cambia algo (save), al abrir y
   al volver a Nora. Sin hora exacta (Play solo da ese permiso a las apps de alarmas): pueden llegar con unos minutos de
   margen. panel.avisos.nativo = 'si' | 'no' en este dispositivo (sin valor: aún no se ha preguntado). */
// var (no const/let): save() y render() pueden llamar a esto al arrancar, antes de llegar a estas líneas
var AVISOS_NATIVO_KEY = 'panel.avisos.nativo', DIAS_AVISOS = 30;
function avisosNativos() { try { return NATIVO && localStorage.getItem(AVISOS_NATIVO_KEY) === 'si'; } catch (e) { return false; } }
// Con o sin sonido, en este móvil (sin valor: con sonido). Android fija el sonido de un canal al crearlo y la app ya no
// puede cambiarlo: por eso son dos canales, «avisos» y «avisos-silencio» (importancia baja: ni suena, ni vibra, ni salta).
var AVISOS_SONIDO_KEY = 'panel.avisos.sonido';
function avisosConSonido() { try { return localStorage.getItem(AVISOS_SONIDO_KEY) !== 'no'; } catch (e) { return true; } }
function canalAvisos() { return avisosConSonido() ? 'avisos' : 'avisos-silencio'; }
function avisaYa() { return !!sync?.token || avisosNativos(); } // ¿puede Nora avisar? (para los textos: «te aviso» o «lo verás en Inicio»)
var permisoNotif = null, logicaAvisos = null, programarTimer = null;
async function leerPermisoNotif() {
  try { permisoNotif = (await Nativo.LocalNotifications.checkPermissions()).display; } catch (e) { permisoNotif = 'denied'; }
  return permisoNotif;
}
async function activarAvisosNativos() {
  try { permisoNotif = (await Nativo.LocalNotifications.requestPermissions()).display; } catch (e) { permisoNotif = 'denied'; }
  if (permisoNotif !== 'granted') { localStorage.setItem(AVISOS_NATIVO_KEY, 'no'); throw new Error('Sin permiso no puedo avisarte. Puedes darlo en Ajustes del móvil → Aplicaciones → Nora → Notificaciones.'); }
  localStorage.setItem(AVISOS_NATIVO_KEY, 'si');
  await programarAvisos();
}
function desactivarAvisosNativos() { localStorage.setItem(AVISOS_NATIVO_KEY, 'no'); return programarAvisos(); }
async function programarAvisos() {
  if (!NATIVO) return;
  const LN = Nativo.LocalNotifications;
  try {
    const pend = (await LN.getPending()).notifications || [];
    if (pend.length) await LN.cancel({ notifications: pend.map(n => ({ id: n.id })) });
    if (!avisosNativos() || await leerPermisoNotif() !== 'granted') return;
    logicaAvisos = logicaAvisos || await import('./acciones/scripts/avisos-logica.mjs');
    const datos = syncPayload(db), hora = db.avisos.hora ?? 7, ahora = new Date(), lista = [];
    for (let i = 0; i < DIAS_AVISOS; i++) {
      const at = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + i, hora, 0, 0);
      if (at <= ahora) continue; // el de hoy, si ya pasó la hora, no se manda tarde
      const n = logicaAvisos.notificacion(datos, dayKey(at));
      // isExactNotification: false, o el plugin abre la pantalla de «Alarmas y recordatorios» para pedir la hora exacta
      if (n) lista.push({ id: 100 + i, title: n.title, body: n.body, largeBody: n.body, channelId: canalAvisos(), isExactNotification: false, schedule: { at, allowWhileIdle: true } });
    }
    if (lista.length) await LN.schedule({ notifications: lista });
  } catch (e) { console.warn('No se han podido programar los avisos', e); }
}
// También los widgets: lo que cambia los avisos cambia lo que enseñan
function reprogramarAvisos() { if (!NATIVO) return; clearTimeout(programarTimer); programarTimer = setTimeout(() => { programarAvisos(); publicarWidgets(); }, 1500); }

/* Widgets de Android (WidgetTareas y WidgetMes, en android/…/nora/). Nora les deja lo que necesitan ya calculado
   (NoraWidgetPlugin lo guarda en el móvil) y ellos solo lo pintan, así las reglas están solo aquí:
   - tareas: las pendientes, en el orden de Nora; el widget decide cada día cuáles salen, con las reglas de Inicio
     (sin fecha, los próximos 7 días o ya dentro de su aviso; los cumpleaños, solo dentro de su aviso).
     Las que se repiten llevan sus próximas veces (r, en días desde «desde»), si pasan solas a la siguiente (s: pasado su
     día, el widget usa la próxima aunque Nora no se haya abierto) y si son muy seguidas (d: no van en la lista del mes).
   - dias: el color de cada día (como infoDia) de 12 meses atrás a 24 adelante, si tiene tareas y el color de su turno.
   - col: los colores de la paleta en claro y en oscuro; tema: el de Nora (auto = el del móvil). */
function coloresWidget() {
  const r = document.documentElement, antes = r.dataset.theme, out = {};
  for (const th of ['light', 'dark']) {
    r.dataset.theme = th; const cs = getComputedStyle(r);
    out[th] = Object.fromEntries(['bg', 'card', 'text', 'muted', 'line', 'accent', 'red'].map(k => [k, cs.getPropertyValue('--' + k).trim()]));
  }
  if (antes == null) delete r.dataset.theme; else r.dataset.theme = antes;
  return out;
}
function publicarWidgets() {
  if (!NATIVO || !Nativo.NoraWidget) return;
  try {
    // De 12 meses atrás a 24 adelante: hasta donde llegan las flechas del widget del mes (WidgetMes.MIN / MAX)
    const h = new Date(), desde = new Date(h.getFullYear(), h.getMonth() - 12, 1), hasta = new Date(h.getFullYear(), h.getMonth() + 25, 0), dias = {};
    const reps = {}; // las próximas veces de cada tarea que se repite, en días desde «desde»
    for (let d = new Date(desde), i = 0; d <= hasta; d.setDate(d.getDate() + 1), i++) {
      const info = infoDia(dayKey(d)), tu = cal().turnos ? turnoDe(info.f) : null, con = info.tareas.length || info.previstas.length;
      if (info.cls || con || tu) dias[info.f] = [info.cls, con ? 1 : 0, tu?.color || ''];
      for (const t of info.previstas) (reps[t.id] ||= []).push(i);
    }
    const tareas = pendientes().map(t => ({ id: t.id, t: t.titulo, i: iconoTarea(t), f: t.fecha || null, h: t.hora || null, a: t.avisoDias ?? null, c: esCumple(t) ? 1 : 0,
      ...(reps[t.id] ? { r: reps[t.id], s: t.sola ? 1 : 0, d: muySeguida(t) ? 1 : 0 } : {}) }));
    // Para el widget «Apuntar gasto»: lo gastado este mes (solo lo enseña mientras sea este mes)
    const g = Savey.resumenMes(), gastos = { mes: hoy().slice(0, 7), nombre: g.mes, gastado: g.gastado };
    const datos = { v: 1, tema: db.settings.theme || 'auto', col: coloresWidget(), desde: dayKey(desde), hasta: dayKey(hasta), dias, tareas, gastos };
    Nativo.NoraWidget.actualizar({ datos: JSON.stringify(datos) }).catch(e => console.warn('Widgets', e));
  } catch (e) { console.warn('No se han podido actualizar los widgets', e); }
}
// «Ver cómo se ve»: el aviso de hoy, ya (aunque no haya nada)
async function probarAvisoNativo() {
  logicaAvisos = logicaAvisos || await import('./acciones/scripts/avisos-logica.mjs');
  const n = logicaAvisos.notificacion(syncPayload(db), hoy(), { prueba: true });
  // Sin «schedule»: sale al momento. isExactNotification: false también aquí, o el plugin abre antes «Alarmas y recordatorios»
  await Nativo.LocalNotifications.schedule({ notifications: [{ id: 99, title: n.title, body: n.body, largeBody: n.body, channelId: canalAvisos(), isExactNotification: false }] });
}
if (NATIVO) {
  Nativo.LocalNotifications?.createChannel({ id: 'avisos', name: 'Aviso diario', description: 'Lo que toca cada día, a la hora que elijas', importance: 4 }).catch(() => { });
  Nativo.LocalNotifications?.createChannel({ id: 'avisos-silencio', name: 'Aviso diario sin sonido', description: 'Lo mismo, sin sonido ni vibración', importance: 2 }).catch(() => { });
  setTimeout(() => { programarAvisos(); publicarWidgets(); }, 1000);
}

/* Buzón del atajo de gastos: al sincronizar, Nora lee ella misma lo que haya en entradas/ y lo apunta en el acto (la
   Action de panel-data tarda unos 15 s en arrancar). Usa el mismo id que la Action (Savey.desdeBuzon), así que cuando
   esta lo procese después no se duplica: solo borra el fichero. Lo que Nora no entiende se queda para la Action. */
const buzonLeidos = new Set(); // ficheros ya mirados en esta sesión (para no pedirlos otra vez)
async function leerBuzon() {
  try {
    const r = await gh('/contents/entradas');
    if (!r.ok) return; // 404: buzón vacío
    const lista = await r.json();
    if (!Array.isArray(lista)) return;
    for (const f of lista.filter(f => f.type === 'file' && f.name.endsWith('.txt')).sort((a, b) => a.name < b.name ? -1 : 1)) {
      if (buzonLeidos.has(f.name)) continue;
      const { text } = await getFile(`entradas/${f.name}`);
      buzonLeidos.add(f.name);
      if (text === null) continue;
      const nombre = f.name.replace(/\.txt$/, ''), m = nombre.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d{3})?/);
      // El nombre es la hora del iPhone al apuntarlo (yyyyMMddHHmmssSSS)
      const fecha = (m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6], +(m[7] || 0)) : new Date()).toISOString();
      Savey.desdeBuzon(text, nombre, fecha);
    }
  } catch (e) { } // si falla, lo apuntará la Action
}

/* Resultado de los avisos por WhatsApp: la Action de panel-data lo guarda en avisos-estado.json en cada intento.
   Se lee (solo lectura) al sincronizar y se guarda aparte en este dispositivo: no forma parte de los datos. */
const AVISOS_ESTADO_KEY = 'panel.avisos.estado';
let avisosEstado = null; // { leido: ISO, data: { programado, prueba } | null }
try { avisosEstado = JSON.parse(localStorage.getItem(AVISOS_ESTADO_KEY)); } catch (e) { }
async function leerEstadoAvisos() {
  try {
    const { text } = await getFile('avisos-estado.json');
    avisosEstado = { leido: new Date().toISOString(), data: text ? JSON.parse(text) : null };
    localStorage.setItem(AVISOS_ESTADO_KEY, JSON.stringify(avisosEstado));
  } catch (e) { } // si no se puede leer, se queda el último conocido
}
// Situación del último aviso programado: null (no hay datos), ok, error o falta (pasada la hora no consta ninguno)
function estadoAvisos() {
  const p = avisosEstado?.data?.programado;
  if (!sync?.token || !p) return null;
  const hora = db.avisos.hora ?? 7, ahora = new Date();
  // Con margen de 2 horas por los retrasos de GitHub; si aún no ha pasado, se espera el de ayer
  const esperado = ahora.getHours() >= hora + 2 ? hoy() : dayKey(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1));
  const [y, m, d] = esperado.split('-').map(Number), limite = new Date(y, m - 1, d, hora + 2);
  const cuando = `${p.fecha === hoy() ? 'hoy' : 'el ' + fmtDia(p.fecha).slice(0, 5)}${p.hora ? ' a las ' + new Date(p.hora).toTimeString().slice(0, 5) : ''}`;
  if (!p.ok) return { nivel: 'error', fecha: p.fecha, texto: `Falló ${cuando}${p.intentos > 1 ? ` (${p.intentos} intentos)` : ''}: ${(p.detalle || 'error desconocido').replace(/([^.!?])$/, '$1.')}` };
  if (p.fecha < esperado && new Date(avisosEstado.leido) >= limite) return { nivel: 'falta', fecha: esperado, texto: `No consta el aviso del ${fmtDia(esperado).slice(0, 5)}. El último fue ${cuando}.` };
  return { nivel: 'ok', texto: `Último: ${cuando} · ${p.detalle === 'Enviado' ? 'enviado ✓' : (p.detalle || 'bien').toLowerCase() + ' ✓'}` };
}
function avisosBanner() {
  const e = estadoAvisos();
  if (!e || e.nivel === 'ok') return '';
  return `<button class="banner" data-act="avisosSetup">⚠️ <span>${e.nivel === 'error' ? 'No se ha podido enviar el aviso del día.' : `El aviso del ${fmtDia(e.fecha).slice(0, 5)} no se ha llegado a ejecutar.`} <b>Toca para revisarlo.</b></span></button>`;
}
const horaTxt = h => `${String(h ?? 7).padStart(2, '0')}:00`;

function syncStatus() {
  if (!sync?.token) return 'Desactivada';
  if (syncing) return 'Sincronizando…';
  if (sync.lastError) return '⚠️ ' + sync.lastError;
  if (!sync.lastSync) return 'Pendiente';
  const m = Math.round((Date.now() - new Date(sync.lastSync)) / 60000);
  return 'Sincronizado ' + (m < 1 ? 'ahora mismo' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : longDate(new Date(sync.lastSync)));
}
function openSyncSetup() {
  const f = { owner: sync?.owner || '', repo: sync?.repo || 'nora-datos', token: sync?.token || '' };
  let busy = false;
  openSheet({
    cls: 'full',
    render: () => `${head('Sincronización')}
      <p class="small">Tus datos se guardan en un repositorio <b>privado</b> de tu cuenta de GitHub, y todos los dispositivos conectados ven lo mismo. Cada cambio queda en el historial del repositorio, así que también sirve de copia de seguridad.</p>
      <div class="field"><label>Usuario de GitHub</label><input data-input="owner" value="${esc(f.owner)}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
      <div class="field"><label>Repositorio privado</label><input data-input="repo" value="${esc(f.repo)}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
      <div class="field"><label>Token</label><input data-input="token" type="password" value="${esc(f.token)}" placeholder="github_pat_…" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
      ${sync?.token ? '' : '<p class="small">Antes, en GitHub, crea un repositorio <b>privado</b> (por ejemplo, nora-datos) y un token: la guía de configuración trae los enlaces ya rellenados.</p>'}
      <p class="small">El token se guarda solo en este dispositivo y no se incluye en las copias de seguridad.</p>
      <div class="form-foot">${sync?.token ? '<button class="btn ghost" data-act="off">Desconectar</button>' : ''}<button class="btn navy" data-act="connect">${busy ? 'Conectando…' : sync?.token ? 'Guardar' : 'Conectar'}</button></div>`,
    actions: {
      owner: t => f.owner = t.value.trim(), repo: t => f.repo = t.value.trim(), token: t => f.token = t.value.trim(),
      off: (t, s) => {
        if (!confirm('¿Desconectar este dispositivo? Los datos se quedan aquí y en GitHub, pero dejarán de sincronizarse.')) return;
        sync = null; localStorage.removeItem(SYNC_KEY); s.close(); render();
      },
      connect: async (t, s) => {
        if (busy) return;
        if (!f.owner || !f.repo || !f.token) return toast('Rellena los tres campos');
        if (/^savey/i.test(f.repo)) return alert('Ese es el repositorio de Savey. Nora usa su propio repositorio (por ejemplo, nora-datos) y nunca escribe en el de Savey.');
        const cfg = { owner: f.owner, repo: f.repo, token: f.token };
        busy = true; s.refresh();
        try {
          const r = await gh('', {}, cfg);
          if (!r.ok) throw new Error(ghError(r));
          const info = await r.json();
          if (!info.private) throw new Error('El repositorio es PÚBLICO. Hazlo privado (Settings → General → Change visibility) antes de guardar tus datos en él.');
          const { data } = await pullRemote(cfg);
          const n = d => d.caducidades.length + d.tareas.length + d.trabajo.ausencias.length;
          if (data && n(data)) {
            const replace = confirm(`En GitHub ya hay datos (${data.tareas.length + data.caducidades.length} tareas y ${data.trabajo.ausencias.length} días y festivos).\n\nAceptar: usar los de GitHub y descartar los de este dispositivo (${n(db)} registros). Recomendado si este no es tu dispositivo principal.\n\nCancelar: combinar ambos.`);
            if (replace) { db = { ...data, settings: db.settings }; normalize(); saveRaw(); }
          }
          sync = { ...cfg, lastSync: null, lastError: null }; saveSyncCfg();
          busy = false; s.close();
          await syncNow(); render();
          toast(sync.lastError ? 'No se ha podido sincronizar' : 'Sincronización activada');
        } catch (e) {
          busy = false; s.refresh(); alert(e.message || String(e));
        }
      },
    },
  });
}

/* ---------------- Nora: avatar, presentación, saludo de Inicio, pistas y ayuda ----------------
   Avatar elegido: el bocadillo blanco del icono, sin detalle y con coloretes, con cuatro expresiones:
   'hola' (saludo), 'bien' (todo hecho), 'ojo' (hay vencidas) y 'zzz' (nada pendiente). */
let avatarN = 0;
const FORMA_NORA = 'M22 52a30 30 0 0 1 30-30h16a30 30 0 0 1 30 30v14a30 30 0 0 1-30 30H48l-16 12 4-15A30 30 0 0 1 22 66z';
function avatarNora(e = 'hola') {
  const id = ++avatarN, s = 1.15, cx = 60, cy = 54, c = '#2b2550', mej = '#f29b9b';
  const L = cx - 11 * s, R = cx + 11 * s, ey = cy - 3 * s, my = cy + 9 * s, w = 2.6 * s;
  const mejillas = (dy, r, op) => `<circle cx="${L - 3 * s}" cy="${my + dy * s}" r="${r * s}" fill="${mej}" opacity="${op}"/><circle cx="${R + 3 * s}" cy="${my + dy * s}" r="${r * s}" fill="${mej}" opacity="${op}"/>`;
  const cara = {
    hola: `<ellipse cx="${L}" cy="${ey}" rx="${2.6 * s}" ry="${3.4 * s}" fill="${c}"/><ellipse cx="${R}" cy="${ey}" rx="${2.6 * s}" ry="${3.4 * s}" fill="${c}"/><circle cx="${L + s}" cy="${ey - 1.3 * s}" r="${.9 * s}" fill="#fff"/><circle cx="${R + s}" cy="${ey - 1.3 * s}" r="${.9 * s}" fill="#fff"/><path d="M${cx - 6 * s} ${my - s}q${6 * s} ${5 * s} ${12 * s} 0" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>${mejillas(-1, 3, .45)}`,
    bien: `<path d="M${L - 4 * s} ${ey + s}q${4 * s} -${6 * s} ${8 * s} 0M${R - 4 * s} ${ey + s}q${4 * s} -${6 * s} ${8 * s} 0" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/><path d="M${cx - 8 * s} ${my - 2 * s}h${16 * s}q0 ${9 * s} -${8 * s} ${9 * s}t-${8 * s} -${9 * s}z" fill="${c}"/><path d="M${cx - 4 * s} ${my + 5 * s}q${4 * s} -${3 * s} ${8 * s} 0" fill="${mej}"/>${mejillas(-2, 3.4, .7)}`,
    ojo: `<ellipse cx="${L}" cy="${ey + s}" rx="${2.6 * s}" ry="${3.2 * s}" fill="${c}"/><ellipse cx="${R}" cy="${ey + s}" rx="${2.6 * s}" ry="${3.2 * s}" fill="${c}"/><path d="M${L - 5 * s} ${ey - 6 * s}l${9 * s} -${2.5 * s}M${R + 5 * s} ${ey - 6 * s}l-${9 * s} -${2.5 * s}" stroke="${c}" stroke-width="${w * .85}" stroke-linecap="round"/><path d="M${cx - 6 * s} ${my + 3 * s}q${3 * s} -${4 * s} ${6 * s} -${s}t${6 * s} -${s}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/><path d="M${R + 9 * s} ${ey - 9 * s}q${2 * s} ${4 * s} 0 ${6 * s}q-${2 * s} -${2 * s} 0 -${6 * s}z" fill="#8fc3f0"/>`,
    zzz: `<path d="M${L - 4 * s} ${ey}q${4 * s} ${4 * s} ${8 * s} 0M${R - 4 * s} ${ey}q${4 * s} ${4 * s} ${8 * s} 0" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/><ellipse cx="${cx}" cy="${my + s}" rx="${2.4 * s}" ry="${2 * s}" fill="${c}"/>${mejillas(-1, 2.6, .3)}<text x="92" y="22" font-family="Georgia,serif" font-size="13" fill="var(--muted)">z<tspan font-size="10" dx="1" dy="-6">z</tspan></text>`,
  }[e] || '';
  return `<svg class="avatar" viewBox="0 0 120 120" aria-hidden="true"><defs><clipPath id="nora${id}"><path d="${FORMA_NORA}"/></clipPath></defs>
    <ellipse cx="60" cy="112" rx="30" ry="4.5" fill="var(--line)"/><path d="${FORMA_NORA}" fill="#fbfaff"/>
    <g clip-path="url(#nora${id})"><path d="M98 30v80H70q22-8 26-44 1-20-8-36z" fill="#e4e1f4"/><path d="M30 40a26 26 0 0 1 22-14h8" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/></g>
    <path d="${FORMA_NORA}" fill="none" stroke="#cfcbe6" stroke-width="1.6"/>${cara}</svg>`;
}

// Saludo de Inicio: la expresión y la frase según lo que haya
function saludoInicio(lista) {
  const h = hoy(), hora = new Date().getHours(), nombre = (db.perfil?.nombre || '').trim();
  const venc = lista.filter(t => t.fecha && t.fecha < h), deHoy = lista.filter(t => t.fecha === h), resto = lista.length - venc.length - deHoy.length;
  const hechasHoy = db.tareas.some(t => t.estado === 'hecha' && t.u && dayKey(new Date(t.u)) === h);
  let e, sub;
  if (venc.length) { e = 'ojo'; sub = venc.length === 1 ? `Se te ha pasado «${esc(venc[0].titulo)}».` : `Tienes ${venc.length} tareas vencidas.`; }
  else if (deHoy.length) { e = 'hola'; sub = `Hoy tienes ${plural(deHoy.length, 'tarea', 'tareas')}${resto ? ` y ${resto} más a la vista` : ''}.`; }
  else if (resto) { e = 'hola'; sub = `Hoy no tienes nada; hay ${plural(resto, 'tarea', 'tareas')} a la vista.`; }
  else if (hechasHoy) { e = 'bien'; sub = '¡Todo hecho! Disfruta del día.'; }
  else { e = 'zzz'; sub = avisaYa() ? 'Nada pendiente. Te aviso si algo se acerca.' : 'Nada pendiente. Cuando algo se acerque, lo verás aquí.'; }
  const saludo = hora >= 6 && hora < 14 ? 'Buenos días' : hora >= 14 && hora < 21 ? 'Buenas tardes' : 'Buenas noches';
  return `<div class="saludo">${avatarNora(e)}<div><div class="serif st">${saludo}${nombre ? ', ' + esc(nombre) : ''}</div><div class="small">${sub}</div></div></div>`;
}

/* Presentación: sale sola la primera vez en cada dispositivo (panel.presentacion) y desde Configuración → Ayuda.
   Pide el nombre (perfil.nombre, sincronizado). Si se abre en el navegador del ordenador, añade la pantalla de instalar.
   En el navegador del móvil (soloInstalada) no pide el nombre (se pediría otra vez al instalarla: en iPhone, la app instalada
   no ve lo guardado en Safari), acaba en Gastos y lleva a la pantalla de instalar, que no deja usar Nora en el navegador.
   Ya instalada, si la presentación se vio en el navegador (panel.presentacion.web, Android), sale la corta: nombre y «Todo listo». */
const visto = k => { try { return localStorage.getItem(k) === '1'; } catch (e) { return true; } };
const marcar = k => { try { localStorage.setItem(k, '1'); } catch (e) { } };
const esMovil = () => esIOS() || /Android/.test(navigator.userAgent);
const soloInstalada = () => esMovil() && !esInstalada();
// Pantalla de instalar del navegador del móvil: ocupa todo y no se puede cerrar (como la presentación, id «intro»: así no
// salen pistas).
function bloquearInstalar() {
  if ($('#intro')) return;
  const el = document.createElement('div');
  el.id = 'intro'; el.className = 'intro bloqueo';
  let instalada = false;
  const pinta = () => {
    el.innerHTML = `<div class="in-track"><section class="in-slide"><div class="in-pic">${avatarNora('hola')}</div><h2 class="serif">Instálame para empezar</h2>
      <p>Funciono desde la pantalla de inicio, como una app.</p>
      ${instalada ? '<p><b>¡Listo! Ábreme desde mi icono.</b></p>' : pedirInstalar ? '<button class="btn navy" style="width:100%;margin-top:14px" data-in="instalar">Instalar Nora</button>' : pasosInstalar()}</section></div>`;
  };
  pinta();
  el.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-in]'); if (!b) return;
    const e = pedirInstalar; if (!e) return;
    e.prompt(); const r = await e.userChoice.catch(() => null);
    if (r?.outcome === 'accepted') { pedirInstalar = null; instalada = true; pinta(); }
  });
  document.body.appendChild(el);
  if (!pedirInstalar) setTimeout(() => { if (pedirInstalar && el.isConnected) pinta(); }, 1500); // Chrome lo ofrece un poco después de cargar
}
/* Nora en Google Play. Con EN_PLAY (cuando la ficha sea pública), abrir el enlace de Nora en el navegador de un Android
   (por ejemplo, compartido por WhatsApp) no enseña la presentación ni «instálame»: dice que está en Google Play, con la
   insignia oficial (icons/google-play.png), que abre la tienda. La versión ya instalada desde el navegador sigue igual. */
const EN_PLAY = false;
const verPlay = () => EN_PLAY && !NATIVO && !esInstalada() && /Android/.test(navigator.userAgent);
function pantallaPlay() {
  if ($('#intro')) return;
  const el = document.createElement('div');
  el.id = 'intro'; el.className = 'intro bloqueo';
  el.innerHTML = `<div class="in-track"><section class="in-slide"><div class="in-pic">${avatarNora('hola')}</div>
    <h2 class="serif">¡Nora está disponible para tu móvil en Google Play!</h2>
    <p>Tus tareas, notas, calendario y gastos en una sola app, con avisos y widgets. Gratis y sin anuncios.</p>
    <a class="play-insignia" href="${PLAY_URL}" rel="noopener"><img src="icons/google-play.png" alt="Disponible en Google Play"></a></section></div>`;
  document.body.appendChild(el);
}
function openPresentacion(completa = false) {
  if ($('#intro')) return;
  const web = soloInstalada(), corta = !completa && !web && visto('panel.presentacion.web');
  const nom = (db.perfil?.nombre || '').trim(), coma = nom ? ', ' + esc(nom) : '';
  const fila = (t, sub = '', tag = '', dot = '') => `<div class="in-row"><span class="in-ck"></span>${dot ? `<span class="in-dot" style="background:${dot}"></span>` : ''}<div class="in-nm">${t}${sub ? `<div class="small">${sub}</div>` : ''}</div>${tag}</div>`;
  // Diciembre de 2026 de ejemplo, como la vista Mes: empieza en martes, con el 30 de noviembre y del 1 al 3 de enero apagados
  const marca = { 7: 'ok', 8: 'nac', 21: 'pend', 22: 'pend', 23: 'pend', 24: 'nac', 25: 'nac', 31: 'nac' };
  let calHtml = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(x => `<div class="h">${x}</div>`).join('') + '<div class="d otro">30</div>';
  for (let d = 1; d <= 31; d++) { const dw = (d + 1) % 7; calHtml += `<div class="d ${marca[d] || (dw === 6 || dw === 0 ? 'fin' : '')} ${d === 4 ? 'hoy' : ''} ${[10, 19].includes(d) ? 'conTareas' : ''}">${d}</div>`; }
  calHtml += [1, 2, 3].map((d, i) => `<div class="d otro ${i ? 'fin' : 'nac'}">${d}</div>`).join('');
  const S = [
    [avatarNora('hola'), 'Hola, soy Nora', `Llevo tus tareas, tus notas, tus días libres y tus gastos, y ${sync?.token || NATIVO ? 'te aviso cuando algo se acerca' : 'te recuerdo lo que se acerca'}.`, web ? '' : `<div class="field" style="margin-top:16px"><label>¿Cómo te llamas?</label><input id="in-nombre" value="${esc(nom)}" placeholder="Tu nombre" maxlength="30" autocomplete="given-name"></div>`
      // Android: quien reinstala Nora o estrena móvil recupera lo suyo de Google Drive sin buscarlo en Configuración
      + (NATIVO && !drive?.activa ? '<button class="in-recuperar" data-in="recuperar">¿Ya usabas Nora? <b>Recupera tus datos de Google Drive</b></button>' : '')],
    ...(corta ? [] : [[`<div class="in-mock"><div class="serif in-t">Buenos días<span class="in-coma">${coma}</span></div><div class="in-grp">Vencidas</div>${fila('Pagar el seguro del coche', '', '<span class="tag red">hace 2 días</span>', 'var(--red)')}<div class="in-grp">Hoy</div>${fila('Llamar al dentista', '', '<span class="tag">hoy</span>', 'var(--warn)')}<div class="in-grp">Se acerca</div>${fila('🚗 Pasar la ITV', '', '<span class="tag">en 6 días</span>', 'var(--warn)')}</div>`,
      'Lo que toca, de un vistazo', `En Inicio tienes lo vencido, lo de hoy y lo que se acerca. No hace falta que me mires a diario: ${sync?.token || NATIVO ? 'ya te aviso yo' : 'cuando algo se acerque, lo verás aquí'}.`],
    [`<div class="in-mock"><div class="serif in-t">Tareas</div>${fila('🪪 Renovar el DNI', '12/03/2027 · 🔁 cada 10 años', '')}${fila('🛡️ Seguro de la casa', '01/02/2027 · 🔁 cada año')}${fila('🎂 Cumpleaños de mamá', '19/12/2026 · 🔁 cada año', '<span class="tag">en 15 días</span>')}</div>`,
      'Tareas, también las que se repiten', `Elige la fecha, cada cuánto se repite y con cuánta antelación quieres ${sync?.token || NATIVO ? 'que te avise' : 'verla en Inicio'}.`],
    [`<div class="in-dos"><div class="in-mock in-nota"><div class="serif in-t">🍳 Lentejas</div><p>Para 4 personas</p><p>300 g de lentejas, 1 chorizo, 2 zanahorias y un pimiento</p><p class="in-link">recetas.es/lentejas</p></div>
      <div class="in-mock"><div class="serif in-t">🛒 Compra</div>${fila('Leche')}${fila('Pan', 'el de semillas')}${fila('Tomates')}</div></div>`,
      'Notas y listas', 'Las dos, en la pestaña Notas.'],
    [`<div class="in-calbox"><div class="calnav"><span class="iconbtn">${I.left}</span><span class="serif" style="font-size:21px">Diciembre <span style="color:var(--accent)">2026</span></span><span class="iconbtn">${I.right}</span></div><div class="cal">${calHtml}</div><div class="small" style="text-align:center;margin-top:8px">10 de diciembre: Pasar la ITV</div></div>`,
      'Tu mes, de un vistazo', 'Toca un día y ves sus tareas; los festivos ya salen marcados. Y si lo necesitas, también llevo tus turnos y tus vacaciones.'],
    [`<div class="in-mock"><div class="serif in-t">Gastos · diciembre</div>${['🛒 Supermercado|−38,40 €', '☕ Café con Marta|−3,20 €', '⛽ Gasolina|−52,00 €', '💶 Nómina|+1.640,00 €'].map(x => { const [a, b] = x.split('|'); return `<div class="in-row"><div class="in-nm">${a}</div><b class="${b.startsWith('+') ? 'green' : 'red'}" style="font-weight:500">${b}</b></div>`; }).join('')}</div>`,
      'Y tus gastos', 'Lleva un control de tus gastos y verás de un vistazo cuánto ahorras y en qué se va.']]),
    ...(web ? [] : sync?.token ? !esInstalada() ? [] : [[`<div class="in-bloqueo"><div class="in-hora">7:02</div><div class="in-ios"><img src="icons/icon-180.png" alt=""><div class="in-ios-tx"><div class="in-ios-top"><b>3 tareas · 1 vencida</b><span>ahora</span></div><div class="in-ios-de">from Nora</div><div>• Llamar al dentista — hoy<br>• Pagar el seguro del coche — hace 2 días (02/12)<br>• Pasar la ITV — en 6 días (10/12)</div></div></div></div>`,
      'Te aviso yo', 'Cada mañana, una notificación con lo que toca (y si quieres, también un WhatsApp). Si no hay nada, no te molesto. Se activa en Configuración → Avisos.']] : [
      // Android: los avisos son del propio móvil, para todos; el permiso se pide aquí, con su explicación delante
      ...(NATIVO ? [[`<div class="in-bloqueo"><div class="in-hora">7:02</div><div class="in-ios"><img src="icons/icon-180.png" alt=""><div class="in-ios-tx"><div class="in-ios-top"><b>3 tareas · 1 vencida</b><span>ahora</span></div><div>• Llamar al dentista — hoy<br>• Pagar el seguro del coche — hace 2 días (02/12)<br>• Pasar la ITV — en 6 días (10/12)</div></div></div></div>`,
        'Te aviso yo', 'Cada mañana, una notificación con lo que toca. Si no hay nada, no te molesto.',
        avisosNativos() ? '' : '<button class="btn navy in-avisar" data-in="avisar">Sí, avísame</button>'],
        // Los widgets y el gasto rápido: si nadie los enseña, casi nadie los descubre (capturas reales, como en el menú de widgets)
        [(() => { const t = oscuroAhora() ? 'oscuro' : 'claro'; return `<div class="in-widgets"><img src="icons/widget-tareas-${t}.png" alt="Widget de tareas"><img src="icons/widget-mes-${t}.png" alt="Widget del calendario"></div>`; })(),
        'También fuera de la app', 'Pon mis widgets en tu pantalla de inicio: tus tareas y tu mes sin abrirme, y un botón para apuntar un gasto al momento. Mantén pulsado un hueco libre y toca «Widgets».',
        '<div class="small in-widgets-mas">Para apuntar un gasto, también puedes mantener pulsado mi icono o añadir mi botón a los ajustes rápidos.</div>']] : []),
      NATIVO ? [`<div class="in-extra">${[[IC.sync, 'En tu Google Drive'], [IC.perfil, 'Con tu cuenta de siempre'], [IC.copias, 'Y una copia cada mes']].map(([i, x]) => `<div><span>${i}</span>${x}</div>`).join('')}</div>`,
      'Tus datos, a salvo', 'Lo que apuntas se queda en este móvil. Si quieres, lo guardo también en tu Google Drive, para que no lo pierdas si cambias de móvil. Se activa en Configuración → Tus datos.'] : [`<div class="in-copia"><button class="banner" tabindex="-1">💾 <span>Hace más de un mes de tu última copia de seguridad. <b>Toca para hacerla ahora.</b></span></button></div>`,
      'Tus datos, aquí', 'Todo lo que apuntas se guarda en este dispositivo, sin cuentas ni contraseñas. De vez en cuando haz una copia de seguridad (en Configuración): yo te lo recuerdo.'],
      ...(NATIVO ? [] : [[`<div class="in-extra">${[[IC.sync, 'En la nube y en todos tus dispositivos'], [IC.notif, 'Notificaciones cada mañana'], [IC.whatsapp, 'Y hasta un WhatsApp']].map(([i, x]) => `<div><span>${i}</span>${x}</div>`).join('')}</div>`,
        'Y si quieres más', 'Con algo de configuración extra (una cuenta gratis de GitHub) puedo guardar tus datos en la nube, tenerlos iguales en todos tus dispositivos y avisarte cada mañana. Tienes la guía en Configuración → Avanzado.']])]),
    // Instalar, al final (antes de «Todo listo»): sin instalar, «Te aviso yo» no sale, porque desde el navegador no puedo avisar
    ...(esInstalada() || web ? [] : [[pasosInstalar(),
      'Por último, instálame', (esIOS() ? 'Desde la pantalla de inicio funciono como una app y tus datos se quedan guardados: en el navegador, si pasas una semana sin entrar, puede borrar lo que apuntes.' : 'Instalada, me abres desde mi icono como cualquier app, sin las barras del navegador.') + (sync?.token ? ' Y así, además, puedo avisarte cada mañana con una notificación.' : '')]]),
    ...(web ? [] : [[avatarNora('bien'), `Todo listo<span class="in-coma">${coma}</span>`, 'Empieza por una tarea o una lista. Si algo no queda claro, en Configuración → Ayuda tienes esta presentación y unos cuantos trucos.']]),
  ];
  if (corta) S[0][2] = 'Ya estoy instalada. Antes de empezar, ¿cómo te llamas?';
  const el = document.createElement('div');
  el.id = 'intro'; el.className = 'intro';
  el.innerHTML = `<div class="in-track">${S.map(([pic, t, p, extra = '']) => `<section class="in-slide"><div class="in-pic">${pic}</div><h2 class="serif">${t}</h2><p>${p}</p>${extra}</section>`).join('')}</div>
    <div class="in-foot"><button class="in-saltar" data-in="saltar">Saltar</button><div class="in-dots"></div><button class="btn navy in-sig" data-in="sig">Siguiente</button></div>`;
  document.body.appendChild(el);
  // La pantalla actual se lleva aparte (cur): mientras se desplaza, scrollLeft aún no ha llegado
  const track = el.querySelector('.in-track'), n = S.length;
  // Al tocar «Siguiente», cur pasa ya a la pantalla de destino y los puntos no siguen el desplazamiento hasta llegar (destino);
  // al deslizar con el dedo, los puntos cambian en cuanto se pasa de la mitad
  let cur = 0, destino = null;
  const actual = () => cur;
  const dots = el.querySelector('.in-dots');
  dots.innerHTML = '<i></i>'.repeat(n);
  const pinta = () => {
    const i = Math.min(cur, n - 1);
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
    el.querySelector('.in-sig').textContent = i === n - 1 ? (web ? 'Instálame' : 'Empezar') : 'Siguiente';
    el.querySelector('.in-saltar').style.visibility = i === n - 1 ? 'hidden' : 'visible';
  };
  const ir = i => { cur = Math.max(0, Math.min(i, n - 1)); destino = cur * track.clientWidth; track.scrollTo({ left: cur * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); pinta(); };
  const cerrar = () => {
    const v = (el.querySelector('#in-nombre')?.value || '').trim().slice(0, 30);
    if (v !== (db.perfil.nombre || '')) { db.perfil.nombre = v; save(); }
    if (web) { marcar('panel.presentacion.web'); el.remove(); return bloquearInstalar(); }
    marcar('panel.presentacion'); el.remove(); render();
  };
  el.addEventListener('click', ev => {
    const b = ev.target.closest('[data-in]'); if (!b) return;
    if (b.dataset.in === 'recuperar') {
      if (b.disabled) return;
      b.disabled = true; b.textContent = 'Recuperando…';
      conectarDrive().then(recuperado => {
        if (!recuperado) { b.remove(); return toast('No había nada guardado en tu Drive. Desde ahora, guardo ahí lo que apuntes'); }
        marcar('panel.presentacion'); el.remove(); render(); toast('Tus datos están de vuelta');
      }).catch(e => { b.disabled = false; b.innerHTML = '¿Ya usabas Nora? <b>Recupera tus datos de Google Drive</b>'; alert(e.message || String(e)); });
      return;
    }
    if (b.dataset.in === 'avisar') {
      activarAvisosNativos().then(() => { b.outerHTML = `<p class="small in-avisado">Hecho: te aviso cada día a las ${horaTxt(db.avisos.hora)}. La hora la cambias en Configuración → Avisos.</p>`; })
        .catch(e => alert(e.message || String(e)));
      return;
    }
    if (b.dataset.in === 'saltar') ir(n - 1);
    else if (actual() >= n - 1) cerrar(); else { el.querySelector('#in-nombre')?.blur(); ir(actual() + 1); }
  });
  el.querySelector('#in-nombre')?.addEventListener('input', ev => { const v = ev.target.value.trim(); el.querySelectorAll('.in-coma').forEach(x => x.textContent = v ? ', ' + v : ''); });
  el.querySelector('#in-nombre')?.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); ev.target.blur(); ir(1); } });
  track.addEventListener('scroll', () => {
    if (destino !== null) { if (Math.abs(track.scrollLeft - destino) > 2) return; destino = null; }
    const i = Math.round(track.scrollLeft / track.clientWidth);
    if (i !== cur) { cur = i; pinta(); }
  }, { passive: true });
  ['touchstart', 'pointerdown', 'wheel'].forEach(t => track.addEventListener(t, () => { destino = null; }, { passive: true }));
  pinta();
}

/* Pistas: la primera vez que se entra en una pantalla, un globo abajo y una mano que señala un botón fácil de pasar por alto.
   Pocas y solo de botones (12/12/2026, revisadas por Álvaro): los gestos están en Trucos y ordenar se ve en las rayitas (ASA).
   Una sola a la vez, nunca con hojas abiertas ni con la presentación. Las vistas, en panel.pistas (este dispositivo). */
const PISTAS = {
  // [gesto, título, texto, (solo «toca») a qué apunta el dedo: el elemento real, para que caiga justo encima; «a | b» = a o, si no está, b, (opcional) otro elemento que se resalta a la vez (el aro, en styles.css)]
  gastoInicio: ['toca', 'Apunta un gasto sin salir de Inicio', '¿No quieres verlo? Quítalo en Configuración → Gastos.', '#topbar [data-act="settings"] | #view .gbtn', '#view .gbtn'],
  nota: ['toca', 'Toca los tres puntos para más opciones', 'Fijarla, mostrarla en Inicio, duplicarla o convertirla en lista.', '.nota-ed [data-act="menu"]'],
  editLista: ['toca', 'Toca aquí para modificar la lista', 'Su nombre, su icono o si sale en Inicio. Y también para eliminarla.', '#view [data-act="editLista"]'],
  tareasAjustes: ['toca', '¿Tareas de trabajo y personales?', 'En Configuración → Tareas puedes separarlas, con un filtro para cada una.', '#topbar [data-act="settings"]'],
  calAjustes: ['toca', 'Los ajustes del calendario, aquí', 'Los festivos de tu zona, las vacaciones y los turnos se eligen en Configuración → Calendario.', '#topbar [data-act="settings"]'],
  gastosMenu: ['toca', 'Toca aquí para ver más', 'El resumen del mes, el gráfico, los gastos que se repiten, tus cuentas y las categorías.', '[aria-label="Pantallas de Gastos"]'],
  categorias: ['toca', 'Toca el engranaje para editar las categorías', 'Ahí puedes crear nuevas y ordenarlas.', '.sheet [data-act="manage"]'],
};
const pistasVistas = () => { try { return JSON.parse(localStorage.getItem('panel.pistas')) || []; } catch (e) { return []; } };
// Las pistas de la pantalla, en orden: sale la primera que no se haya visto y, al pulsar «Entendido», la siguiente
function pistasDe() {
  if (ui.tab === 'home') return gastosEnInicio() ? ['gastoInicio'] : [];
  if (ui.tab === 'tareas') return ambitosOn() ? [] : ['tareasAjustes'];
  if (ui.tab === 'listas') return ui.lista ? ['editLista'] : [];
  if (ui.tab === 'trabajo') return ['calAjustes'];
  if (ui.tab === 'gastos') return ['gastosMenu'];
  return [];
}
const pistaDe = () => { const v = pistasVistas(); return pistasDe().find(k => k && !v.includes(k)) || null; };
function mostrarPista() {
  const k = pistaDe(), vieja = $('#pista');
  if (vieja && vieja.dataset.k !== k && !vieja.classList.contains('en-hoja')) vieja.remove();
  if (!k || $('#pista') || $('#intro') || sheets.length || !visto('panel.presentacion') || pistasVistas().includes(k)) return;
  pintarPista(k);
}
// Pista dentro de una hoja (por ahora, la del menú de una nota): encima de la hoja, con la mano arriba a la derecha
function pistaEnHoja(k) {
  if ($('#pista') || $('#intro') || !visto('panel.presentacion') || pistasVistas().includes(k)) return;
  pintarPista(k, true);
}
function pintarPista(k, enHoja = false) {
  const [gesto, t, s, sel, resaltado] = PISTAS[k];
  let subido = false; // si hubo que desplazar la página para que el globo no tape lo resaltado
  const el = document.createElement('div');
  el.id = 'pista'; el.className = 'pista' + (enHoja ? ' en-hoja' : ''); el.dataset.k = k;
  // Cada pista sale como mucho 5 veces: a la quinta ya cuenta como vista, aunque no se pulse «Entendido»
  const vista = () => { try { if (!pistasVistas().includes(k)) localStorage.setItem('panel.pistas', JSON.stringify([...pistasVistas(), k])); } catch (e) { } };
  try {
    const veces = JSON.parse(localStorage.getItem('panel.pistas.veces')) || {};
    veces[k] = (veces[k] || 0) + 1;
    localStorage.setItem('panel.pistas.veces', JSON.stringify(veces));
    if (veces[k] >= 5) vista();
  } catch (e) { }
  // Tocar lo que señala la pista también la quita (cuenta como «Entendido»)
  if (sel) {
    const alTocar = ev => {
      if (!el.isConnected) return document.removeEventListener('click', alTocar, true);
      if (!sel.split('|').some(x => ev.target.closest?.(x.trim()))) return;
      document.removeEventListener('click', alTocar, true);
      vista(); el.remove();
    };
    document.addEventListener('click', alTocar, true);
  }
  el.innerHTML = `<div class="mano ${gesto}" aria-hidden="true"><svg viewBox="0 0 40 48"><circle class="toque" cx="15" cy="9" r="9"/><path d="M12 9a3 3 0 0 1 6 0v12l2-.6a3 3 0 0 1 3 1l.4.5 1.8-.5a3 3 0 0 1 3.3 1.6l1.6-.3A3 3 0 0 1 34 26v9c0 6-4 11-10 11h-3c-3.5 0-6.5-2-8-5L8 32a3 3 0 0 1 4-4z" fill="var(--card)" stroke="var(--text)" stroke-width="2" stroke-linejoin="round"/></svg></div>
    <div class="globo" role="status"><div><b>${t}</b><div class="small">${s}</div></div><button class="btn navy" data-pista="ok">Entendido</button></div>`;
  el.querySelector('[data-pista]').addEventListener('click', () => {
    vista();
    if (subido) window.scrollTo({ top: 0, behavior: suave });
    el.remove();
    if (!enHoja) setTimeout(mostrarPista, 350); // la siguiente de esta pantalla, si la hay
  });
  document.body.appendChild(el);
  const suave = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', marcado = resaltado && $(resaltado);
  if (marcado) {
    const bajar = como => {
      const b = $(resaltado); if (!b || !el.isConnected) return;
      const tapa = b.getBoundingClientRect().bottom + 24 - el.querySelector('.globo').getBoundingClientRect().top;
      if (tapa > 1) { subido = true; window.scrollBy({ top: tapa, behavior: como }); }
    };
    bajar(suave);
    // Si algo cortó el desplazamiento suave (un redibujado), se termina; si fue el dedo, se respeta
    let tocado = false; const toque = () => { tocado = true; };
    window.addEventListener('pointerdown', toque, { once: true, capture: true });
    setTimeout(() => { window.removeEventListener('pointerdown', toque, true); if (!tocado) bajar('auto'); }, 1000);
  }
  // Con un elemento al que apuntar, la punta del dedo (x 18,75 e y 11,25 de los 50 px de la mano) va a su centro
  // Se recoloca cada 0,3 s mientras está la pista: así sigue al elemento si la hoja aún estaba subiendo o se hace scroll
  // (se busca cada vez: si la vista se redibuja, por ejemplo al sincronizar, el elemento es otro)
  const buscar = () => sel && sel.split('|').map(x => $(x.trim())).find(Boolean); // «a | b»: a si existe; si no, b
  if (buscar()) {
    const m = el.querySelector('.mano');
    const colocar = () => { if (!el.isConnected) return clearInterval(cada); const r = buscar()?.getBoundingClientRect(); if (!r) return; Object.assign(m.style, { left: r.left + r.width / 2 - 18.75 + 'px', top: r.top + r.height / 2 - 11.25 + 'px' }); };
    m.className = 'mano apunta';
    const cada = setInterval(colocar, 300); colocar();
  }
}

// Configuración → Ayuda → Trucos: lo que no se ve a simple vista
const TRUCOS = [
  ['En todas partes', [['Vuelve a tocar la pestaña en la que estás', 'Te lleva a su principio: Tareas a «Todas», Notas al resumen y Calendario y Gastos al mes actual.'],
    ['Si me dejas un rato, vuelvo a Inicio', 'Tras 15 minutos fuera empiezo de cero, como las apps del móvil.']]],
  // Solo en Android: los widgets y los atajos del icono
  ...(NATIVO ? [['En tu móvil', [['Widgets en la pantalla de inicio', 'Mantén pulsado un hueco libre de la pantalla de inicio → Widgets → Nora: tus tareas, el calendario del mes (con flechas para cambiar de mes) y «Apuntar gasto», con lo gastado este mes.'],
    ['Apunta un gasto con el móvil bloqueado', 'Baja el panel de arriba, toca el lápiz y añade «Apuntar gasto» de Nora a tus botones: un toque y estás en el gasto.'],
    ['Mantén pulsado mi icono', 'Para crear una tarea, apuntar un gasto o ir al calendario sin pasar por Inicio.']]]] : []),
  ['Inicio', [['«+ Gasto» en la tarjeta de Gastos', 'Apuntas un gasto sin salir de Inicio.'], ['Notas y listas en Inicio', '«Mostrar en Inicio», en los tres puntos de una nota o al editar una lista.']]],
  ['Tareas', [['Desliza a los lados', 'Cambias entre Todas y Periódicas.'], ['Arrastra las tres rayitas', 'Para ordenar las que no tienen fecha o las que caen el mismo día.'],
    ['Cumpleaños', 'Ponle fecha a la tarea y marca «Es un cumpleaños»: se repite cada año.'], ['«Avisar»', 'Eliges con cuántos días de antelación sale en Inicio.']]],
  ['Notas', [['Desliza a los lados', 'Cambias entre Notas y Listas.'], ['Se guarda sola mientras escribes', 'Una nota que dejas vacía desaparece al cerrarla.'], ['Los tres puntos de una nota', 'Fijarla, mostrarla en Inicio, duplicarla o convertirla en lista: cada línea, una cosa.'],
    ['Los enlaces se pueden tocar', 'Una dirección web en una nota se abre al tocarla.'], ['Arrastra las tres rayitas', 'Así ordenas las notas a tu gusto.']]],
  ['Listas', [['Intro o ✓ para apuntar seguido', 'El teclado no se cierra: escribe, Intro, y la siguiente.'], ['Desliza a la derecha dentro de una lista', 'Vuelves a todas tus listas.'], ['Arrastra las tres rayitas', 'Ordenas las listas, y lo apuntado dentro de cada una.']]],
  ['Calendario', [['Toca un día', 'Ves sus tareas y puedes añadir otra con esa fecha.'], ['Desliza o toca el nombre del mes', 'Cambias de mes; tocando el nombre vuelves al actual.'], ['¿Te toca trabajar un festivo?', 'En Lista → No laborables, «Quitar»: ese día cuenta como laborable.'],
    ['¿No necesitas las vacaciones?', 'Apaga «Gestión de vacaciones» en Configuración → Calendario. ¿Trabajas por turnos? Ahí mismo, en Turnos.']]],
  ['Gastos', [['Desliza a los lados', 'Cambias de mes; tocando el mes vuelves al actual.'], ['Recurrentes', 'Al apuntar algo que se repite, elige en «Recurrente» cada cuánto: se apuntará solo. Los tienes en el menú ☰ → Recurrentes.'],
    ['Toca una categoría', 'En Resumen o en Gráfico, ves todos sus movimientos.'], ['«Es mi dinero»', 'En Cuentas, en el menú de Gastos. Apágalo en una cuenta que no es tuya: lo que pases a ella cuenta como gasto, y lo que te llegue, como ingreso.'],
    ['Ordena categorías y cuentas con las tres rayitas', 'Ese orden es el que ves al apuntar un gasto.']]],
];
function openTrucos() {
  openSheet({ cls: 'full', render: () => `${head('Trucos')}${TRUCOS.map(([g, l]) => `<div class="set-h">${g}</div>${l.map(([t, s]) => `<div class="truco"><b>${t}</b><div class="small">${s}</div></div>`).join('')}`).join('')}` });
}
// Configuración → Avanzado → Guía de configuración: lo necesario para sincronizar, desde cero (para quien no conoce GitHub)
// Cargador de los widgets (lo que se pega una vez en Scriptable; el mismo que en el LEEME): descarga el widget de Pages
const CARGADOR_WIDGET = `// Nora · widgets (cargador): descarga la última versión del widget y la ejecuta.
// Desde Atajos usa la copia del iPhone (más rápido); los widgets la mantienen al día.
const fm = FileManager.local(), ruta = fm.joinPath(fm.documentsDirectory(), 'nora-widget.js');
if (!(args.shortcutParameter && fm.fileExists(ruta))) try {
  const r = new Request('https://honoriux.github.io/nora/widgets/nora-widget.js?v=' + Date.now());
  const code = await r.loadString();
  if (r.response.statusCode === 200 && code.includes('NORA_WIDGET')) fm.writeString(ruta, code);
} catch (e) {}
await importModule(ruta).run();`;
// Atajo de gastos para compartir (iCloud, con «Preguntas de importación» para usuario, repositorio y token). Vacío: la guía
// explica cómo montarlo a mano.
const ATAJO_GASTO_URL = 'https://www.icloud.com/shortcuts/47e07544ec36477b8c508a74eda20a07';
function openGuia(apartado = null) { // apartado: el principio del título al que ir (p. ej. '7.')
  const paso = (n, x) => `<div><span>${n}</span><span class="tx">${x}</span></div>`;
  const usuario = sync?.owner ? esc(sync.owner) : 'TU_USUARIO', repo = sync?.repo ? esc(sync.repo) : 'nora-datos';
  const api = `https://api.github.com/repos/${usuario}/${repo}/contents`;
  // Enlaces a GitHub con el formulario ya rellenado (parámetros documentados por GitHub: /new y personal-access-tokens/new)
  const enlace = (url, texto) => `<a class="enlace" href="${url}" target="_blank" rel="noopener">${texto}</a>`;
  const s = openSheet({
    cls: 'full',
    render: () => `${head('Guía de configuración')}
      <p class="small">Nora guarda tus datos en este dispositivo. Para tenerlos también en la nube y en todos tus dispositivos, se guardan en un repositorio <b>privado</b> de GitHub (gratis): solo tú puedes verlo y cada cambio queda en su historial, así que además es una copia de seguridad.</p>
      <div class="set-h">1. Cuenta y repositorio</div>
      <div class="in-pasos">${[
        `Si no tienes cuenta en GitHub, créala ${enlace('https://github.com/signup', 'aquí')} (gratis).`,
        `Crea un repositorio para guardar tus datos desde ${enlace('https://github.com/new?name=nora-datos&visibility=private&description=Datos+de+Nora', 'este enlace')}. Ya viene con el nombre <b>nora-datos</b>: solo tienes que darle a <b>Create repository</b>.`,
      ].map((x, i) => paso(i + 1, x)).join('')}</div>
      <div class="set-h">2. La llave (token)</div>
      <div class="in-pasos">${[
        `Crea un token desde ${enlace('https://github.com/settings/personal-access-tokens/new?name=nora&description=Sincronizar+Nora&expires_in=none&contents=write&workflows=write&actions=write', 'este enlace')}. Solo tienes que cambiar una cosa: mira el paso 2.`,
        'En <b>Repository access</b>, elige <i>Only select repositories</i> y busca <b>nora-datos</b>.',
        'Pulsa <b>Generate token</b> y copia el código (<i>github_pat_…</i>). Cuidado: solo puedes verlo una vez.',
      ].map((x, i) => paso(i + 1, x)).join('')}</div>
      <div class="set-h">3. Conectar Nora a la nube</div>
      <div class="in-pasos">${[
        'Ve a <button class="enlace" data-act="conectar">Sincronizar entre dispositivos</button>.',
        'Escribe tu usuario de GitHub, <b>nora-datos</b> y el token, y pulsa <b>Conectar</b>.',
        'Tienes que usar estos mismos datos en cada dispositivo que quieras sincronizado.',
      ].map((x, i) => paso(i + 1, x)).join('')}</div>
      <p class="small">El token se guarda solo en el dispositivo, nunca en las copias. Si algún día deja de funcionar, Nora te avisa: crea otro y pégalo en el mismo sitio.</p>
      <div class="set-h">4. Notificaciones cada mañana</div>
      <p class="small">El aviso lo envía GitHub desde tu repositorio con unos pequeños programas que instala Nora.</p>
      <div class="in-pasos">${[
        'Ve a <button class="enlace" data-act="acciones">Avisos en tu repositorio</button> → <b>Instalar</b>.',
        'Ve a Configuración → <button class="enlace" data-act="notif">Notificaciones</button> → <b>Activar</b>. En cada dispositivo donde las quieras.',
        'Elige la hora en <button class="enlace" data-act="avisos">Aviso diario</button>. Para comprobarlo: <button class="enlace" data-act="acciones">Enviar un aviso de prueba</button>.',
      ].map((x, i) => paso(i + 1, x)).join('')}</div>
      <div class="set-h">5. WhatsApp</div>
      <p class="small">El mismo aviso, también por WhatsApp, con el servicio gratuito CallMeBot. Sus títulos y fechas pasan por los servidores de CallMeBot (nunca las notas).</p>
      <div class="in-pasos">${[
        `Sigue ${enlace('https://www.callmebot.com/blog/free-api-whatsapp-messages/', 'las instrucciones')} de CallMeBot: guardar su número en tus contactos y mandarle por WhatsApp el mensaje que indican. Te responde con tu <i>apikey</i>.`,
        `${sync?.token ? 'Ve a ' + enlace(`https://github.com/${encodeURIComponent(sync.owner)}/${encodeURIComponent(sync.repo)}/settings/secrets/actions/new`, 'este enlace') : 'En GitHub, abre tu repositorio <b>nora-datos</b> → <i>Settings</i> → <i>Secrets and variables</i> → <i>Actions</i> → <i>New repository secret</i>'} y crea el secreto <b>CALLMEBOT_PHONE</b> con tu número con prefijo y sin «+» (por ejemplo, 34600111222).`,
        'Crea otro, <b>CALLMEBOT_APIKEY</b>, con la apikey que te dio CallMeBot.',
        'Listo: el siguiente aviso llega también por WhatsApp. Puedes probarlo con <button class="enlace" data-act="acciones">Enviar un aviso de prueba</button>.',
      ].map((x, i) => paso(i + 1, x)).join('')}</div>
      <p class="small">Todo esto es gratis: lo que GitHub regala cada mes da de sobra para los avisos.</p>
      <div class="set-h">6. Widgets del iPhone</div>
      <p class="small">Tus tareas y el calendario del mes en la pantalla de inicio (y las tareas en la de bloqueo), con lo que haya en tu repositorio. Funcionan con la app gratuita Scriptable.</p>
      <div class="in-pasos">${[
        `Instala ${enlace('https://apps.apple.com/app/scriptable/id1405459188', 'Scriptable')} desde la App Store.`,
        `Crea un token nuevo desde ${enlace('https://github.com/settings/personal-access-tokens/new?name=nora-widget&description=Widgets+de+Nora&expires_in=none&contents=read', 'este enlace')}. En <b>Repository access</b>, <i>Only select repositories</i> → <b>${repo}</b>, y <b>Generate token</b>.`,
        'En Scriptable, pulsa <b>+</b>, llama al script <b>Nora</b> y pega esto: <button class="enlace" data-act="copiarCargador">Copiar</button>',
        'Ejecútalo con el botón <svg width="13" height="13" viewBox="0 0 24 24" style="vertical-align:-2px" aria-label="reproducir"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>. Selecciona <b>Configurar</b>. Pon tu usuario de GitHub, <b>' + repo + '</b> y el token que acabas de crear.',
        'Al añadir el widget a la pantalla de inicio de tu móvil, busca <b>Scriptable</b> y luego selecciona el script <b>Nora</b>. En <i>Parámetro</i>, escribe <b>tareas</b> o <b>mes</b>, según lo que quieras ver. Añade <b>claro</b> para verlo con el tema claro (por ejemplo, <i>mes claro</i>).',
      ].map((x, i) => paso(i + 1, x)).join('')}</div>
      <p class="small">Se pega una sola vez: el widget se actualiza solo. Lo que muestra se refresca cada 15 minutos, más o menos (lo decide el iPhone).</p>
      <div class="set-h">7. Atajo para apuntar gastos</div>
      <p class="small">Apunta un gasto en dos toques sin abrir Nora: eliges la categoría, el importe y una nota. Aparece en Gastos (en tu primera cuenta) la próxima vez que Nora sincronice.</p>
      ${ATAJO_GASTO_URL ? `<div class="in-pasos">${[
        `Añade el atajo desde ${enlace(ATAJO_GASTO_URL, 'este enlace')}.`,
        `Te pregunta tu usuario de GitHub, el repositorio (<b>${repo}</b>) y un token: sirve el mismo de Nora.`,
        'Ponlo donde quieras: pantalla de bloqueo, botón de acción o Centro de control.',
      ].map((x, i) => paso(i + 1, x)).join('')}</div>` : `<div class="in-pasos">${[
        'En la app <b>Atajos</b>, crea un atajo nuevo llamado <b>Gasto</b>. Donde pone <i>TOKEN</i>, pega el mismo token de Nora.',
        `<b>Obtener contenido de URL</b>: <i>${api}/categorias.txt</i>, método GET, cabeceras <i>Authorization</i> = <i>Bearer TOKEN</i> y <i>Accept</i> = <i>application/vnd.github.raw+json</i>.`,
        '<b>Dividir texto</b> por saltos de línea y <b>Elegir de la lista</b> (indicación: «¿En qué?»).',
        '<b>Solicitar entrada</b> de tipo número con decimales («Importe») y otra de texto («Nota», se puede dejar vacía).',
        '<b>Texto</b>, en tres líneas: el importe, el elemento elegido y la nota. Luego <b>Codificar</b> en Base64, sin saltos de línea.',
        '<b>Fecha actual</b> y <b>Formatear fecha</b> con el formato personalizado <i>yyyyMMddHHmmssSSS</i>.',
        `<b>Obtener contenido de URL</b>: <i>${api}/entradas/</i> + la fecha formateada + <i>.txt</i>, método <b>PUT</b>, las mismas cabeceras pero con <i>Accept</i> = <i>application/vnd.github+json</i>, y cuerpo JSON con <i>message</i> = <i>Gasto rápido</i> y <i>content</i> = el texto codificado.`,
        '<b>Mostrar notificación</b>: «Apuntado ✓» con el importe y la categoría. Y ponlo donde quieras: pantalla de bloqueo, botón de acción o Centro de control.',
      ].map((x, i) => paso(i + 1, x)).join('')}</div>`}
      <p class="small">Las categorías salen en el orden de Gastos → ☰ → Categorías: Nora deja la lista en tu repositorio cada vez que sincroniza. El token queda dentro del atajo: no lo compartas con él dentro.</p>
      <div class="set-h">Google Calendar (avanzado)</div>
      <p class="small">Nora también puede llevar tus tareas y días libres a Google Calendar y traer de allí cumpleaños y eventos. Hace falta crear una cuenta de servicio en Google Cloud, así que es para quien se maneje con eso: ${enlace('https://github.com/honoriux/nora/blob/main/LEEME.md#7-google-calendar-avanzado', 'los pasos están aquí')}.</p>`,
    actions: {
      conectar: () => openSyncSetup(),
      acciones: () => sync?.token ? openAcciones() : toast('Primero conecta Nora (paso 3)'),
      notif: () => openNotificaciones(),
      avisos: () => openAvisos(),
      copiarCargador: async () => { try { await navigator.clipboard.writeText(CARGADOR_WIDGET); toast('Copiado: pégalo en Scriptable'); } catch (e) { prompt('No se ha podido copiar solo. Cópialo de aquí:', CARGADOR_WIDGET); } },
    },
  });
  if (apartado) irApartado(s, apartado); // directamente en el apartado, sin ver antes el 1. (en iPhone, el 7. se bloqueaba)
}
function openPerfil() {
  let nombre = db.perfil.nombre || '';
  openSheet({
    render: () => `${head('Tu nombre')}<div class="field"><label>Nombre</label><input data-input="nombre" value="${esc(nombre)}" placeholder="Tu nombre" maxlength="30" autocomplete="given-name"></div>
      <p class="small">Lo uso para saludarte en Inicio. Se guarda con tus datos y lo ven todos tus dispositivos.</p>
      <div class="form-foot"><button class="btn navy" data-act="save">Guardar</button></div>`,
    actions: { nombre: t => nombre = t.value, save: (t, s) => { db.perfil.nombre = nombre.trim().slice(0, 30); save(); s.close(); render(); sheets.forEach(x => x.live && x.refreshLive()); toast('Nombre guardado'); } },
  });
}

/* ---------------- Arranque ---------------- */
navigator.storage?.persist?.().catch(() => { }); // pide al navegador que no borre los datos cuando necesite espacio
load();
if (!mantenerUi) reiniciarUi();
// En el navegador del móvil, Nora no se usa: la presentación la primera vez y luego, siempre, la pantalla de instalar
if (verPlay()) setTimeout(pantallaPlay, 300);
else if (soloInstalada()) setTimeout(() => visto('panel.presentacion.web') || visto('panel.presentacion') ? bloquearInstalar() : openPresentacion(), 300);
else if (!visto('panel.presentacion')) setTimeout(openPresentacion, 300); // la primera vez en este dispositivo
// El antiguo resumen de gastos de solo lectura ya no existe (ahora Gastos es Savey): se borra su token y su caché
try { localStorage.removeItem('panel.gastos'); localStorage.removeItem('panel.gastos.resumen'); } catch (e) { }
render();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ocultaDesde = Date.now(); if (syncTimer) syncNow(); Savey.alOcultar(); return; } // sube lo pendiente antes de que iOS congele la app
  if (ocultaDesde && Date.now() - ocultaDesde > REINICIO_MIN * 60e3 && !sheets.length) reiniciarUi(); // mucho rato fuera: como recién abierta
  ocultaDesde = 0;
  ponerAlDia(); // las que pasan solas a la siguiente, si ha cambiado el día
  render(); // al volver a la app, recalcula los días restantes
  reprogramarAvisos(); // Android: los avisos de los próximos días, desde hoy
  syncNow();
  Savey.alVolver(); // apunta los recurrentes que tocan y sincroniza con savey-data
  buscarVersionNueva();
});
window.addEventListener('online', () => syncNow());
/* Android: el botón o gesto de «atrás» del sistema. Cierra la hoja de arriba, sale de la lista abierta, vuelve a Inicio
   y, desde Inicio, deja Nora en segundo plano (como cualquier app). Con la presentación delante no hace nada. */
if (NATIVO) Nativo.App?.addListener('backButton', () => {
  if ($('#intro')) return;
  if (sheets.length) return sheets[sheets.length - 1].close();
  if (ui.tab === 'listas' && ui.lista) return mainActions.cerrarLista();
  if (ui.tab !== 'home') return mainActions.tab({ dataset: { tab: 'home' } });
  Nativo.App.minimizeApp();
});
/* Android: al tocar un widget, Nora se abre en su sitio: nora://tareas, nora://calendario (el mes actual),
   nora://tarea/<id> (esa tarea), nora://nueva (tarea nueva), nora://gasto (apuntar un gasto; con nueva y calendario,
   los atajos del icono, res/xml/shortcuts.xml) y, desde el widget del mes, nora://dia/AAAA-MM-DD (ese
   día, como al tocarlo en Calendario → Mes) y nora://dia/AAAA-MM-DD/<id> (la tarea, sobre el mes de ese día, como al
   tocarla en la hoja del día). Con un poco de espera, para que no lo deshaga el «volver tras mucho rato» de
   visibilitychange, que llega casi a la vez. */
function abrirDesdeWidget(url) {
  const m = /^nora:\/\/([a-z]+)\/?(.*)$/.exec(url || ''); if (!m || $('#intro')) return;
  const [, que, resto] = m, [f, idDia] = resto.split('/'), dia = que === 'dia' && /^\d{4}-\d{2}-\d{2}$/.test(f) ? parseDia(f) : null;
  setTimeout(() => {
    while (sheets.length) closeSheet();
    if (que === 'calendario') Object.assign(ui, { tab: 'trabajo', vistaTrabajo: 'mes', calY: null });
    else if (dia) Object.assign(ui, { tab: 'trabajo', vistaTrabajo: 'mes', calY: dia.getFullYear(), calM: dia.getMonth() });
    else if (['tareas', 'tarea', 'nueva'].includes(que)) Object.assign(ui, { tab: 'tareas', filtroTareas: 'todas' });
    else if (que === 'gasto') { Savey.reiniciar(); ui.tab = 'gastos'; }
    render(); window.scrollTo(0, 0);
    const x = que === 'tarea' ? tarea(decodeURIComponent(resto)) : dia && idDia ? tarea(decodeURIComponent(idDia)) : null;
    if (x) openTareaForm(x);
    else if (dia) openDia(f);
    if (que === 'nueva') openTareaForm(null);
    if (que === 'gasto') Savey.nuevo();
  }, 300);
}
if (NATIVO) {
  Nativo.App?.addListener('appUrlOpen', e => abrirDesdeWidget(e.url));
  Nativo.App?.getLaunchUrl?.().then(r => abrirDesdeWidget(r?.url)).catch(() => { });
}
Savey.onCambio(() => { scheduleSync(); reprogramarAvisos(); }); // un gasto nuevo se sube con lo demás (y, en Android, al widget de gastos)
Savey.migrarFinal().catch(() => { }).finally(() => syncNow());
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
if (navigator.storage?.persist) navigator.storage.persist().catch(() => { });
/* Actualizaciones. En iPhone la app instalada casi nunca se «cierra» de verdad: al volver solo se reanuda, sin pedir nada a la red.
   Por eso, al abrirla y cada vez que vuelve al primer plano, se pregunta si hay un sw.js nuevo (sin caché HTTP). Si lo hay,
   el nuevo service worker descarga la versión entera, toma el control y la app se recarga sola con ella
   (en cuanto no haya ninguna hoja abierta, para no perder lo que se esté escribiendo). */
let recargarPendiente = false;
function recargarSiSePuede() {
  if (sheets.length || document.hidden) return; // se intenta otra vez al cerrar la hoja o al volver a la app
  recargarPendiente = false;
  try { sessionStorage.setItem('panel.mantenerUi', '1'); } catch (e) { } // una actualización no te saca de donde estabas
  location.reload();
}
function buscarVersionNueva() {
  mirarPlay();
  if (recargarPendiente) return recargarSiSePuede();
  navigator.serviceWorker?.getRegistration().then(reg => reg?.update()).catch(() => { });
}
setTimeout(mirarPlay, 1500);
// En Android no hace falta service worker (los ficheros ya van dentro de la app): si quedara uno, serviría una versión vieja
if (NATIVO && navigator.serviceWorker?.controller) navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))).then(() => location.reload()).catch(() => { });
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !NATIVO) { // en Android, Nora va dentro de la app y se actualiza desde Google Play
  const habiaControl = !!navigator.serviceWorker.controller; // la primera instalación no necesita recargar
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (habiaControl) { recargarPendiente = true; recargarSiSePuede(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => reg.update()).catch(() => { });
  // La dirección vieja (/panel/, antes de renombrar el repositorio a «nora») ya no existe, pero su service worker seguía
  // sirviendo la app guardada en el navegador: se da de baja desde aquí (mismo dominio). Sus datos no se tocan: son los mismos.
  navigator.serviceWorker.getRegistrations().then(rs => rs.filter(r => new URL(r.scope).pathname === '/panel/').forEach(r => r.unregister())).catch(() => { });
}
