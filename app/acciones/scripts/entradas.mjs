// Pasa los gastos del buzón (entradas/*.txt, los deja el atajo de Atajos) a los gastos de Nora (datos.json → gastos)
// y borra los ficheros.
// Lo lanza .github/workflows/entradas.yml en cada push a entradas/. Los que no se entienden van a entradas/errores/.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { entradaAMovimiento } from './entradas-logica.mjs';

const ficheros = readdirSync('entradas', { withFileTypes: true }).filter(f => f.isFile() && f.name.endsWith('.txt')).map(f => f.name).sort();
if (!ficheros.length) { console.log('Buzón vacío.'); process.exit(0); }
const original = readFileSync('datos.json', 'utf8'), todo = JSON.parse(original), ahora = Date.now();
// Los gastos van dentro de datos.json desde diciembre de 2026; si aún no están (Nora no ha sincronizado con esa versión),
// se dejan los ficheros para la próxima vez
const d = todo.gastos;
if (!d || !Array.isArray(d.transactions)) { console.log('datos.json aún no tiene gastos: se dejan en el buzón.'); process.exit(0); }
let nuevos = 0;
for (const f of ficheros) {
  const ruta = `entradas/${f}`;
  // Fecha del gasto = cuando llegó el fichero (fecha de su commit)
  let fecha = new Date(ahora).toISOString();
  try { const c = execFileSync('git', ['log', '-1', '--format=%cI', '--', ruta], { encoding: 'utf8' }).trim(); if (c) fecha = new Date(c).toISOString(); } catch (e) { }
  const r = entradaAMovimiento(d, readFileSync(ruta, 'utf8'), f.replace(/\.txt$/, ''), fecha, ahora);
  if (r.error) {
    console.log(`✗ ${f}: ${r.error}`);
    mkdirSync('entradas/errores', { recursive: true }); renameSync(ruta, `entradas/errores/${f}`);
    continue;
  }
  if (r.mov) { d.transactions.push(r.mov); nuevos++; console.log(`✓ ${f}: ${(r.mov.amount / 100).toFixed(2)} €`); }
  else console.log(`· ${f}: ya estaba`);
  unlinkSync(ruta);
}
// Mismo formato que tenía el fichero (con o sin sangría)
if (nuevos) writeFileSync('datos.json', /^\{\n/.test(original) ? JSON.stringify(todo, null, 2) : JSON.stringify(todo));
console.log(`${nuevos} gasto(s) apuntado(s).`);
