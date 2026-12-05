// Buzón del atajo de gastos (Atajos de iOS): cada gasto llega como entradas/<nombre>.txt con tres líneas
//   1) importe («12,50» o «12.5»)   2) categoría tal como sale en categorias.txt («🛒 Supermercado»)   3) nota (opcional)
// y aquí se convierte en un movimiento de datos.json. Sin dependencias ni red, para poder probarlo aparte.
// Cuenta: la primera tuya («Es mi dinero») en el orden de Nora (Gastos → ☰ → Editar cuentas).
const porOrden = l => l.map((x, i) => [x, i]).sort((a, b) => (a[0].orden ?? 1000 + a[1]) - (b[0].orden ?? 1000 + b[1])).map(([x]) => x);
const nombreCat = c => `${c.icon || '❔'} ${c.name}`;

// texto = contenido del fichero; nombre = su nombre (sin .txt, da el id: así repetir no duplica); fecha = ISO de cuando llegó
export function entradaAMovimiento(d, texto, nombre, fecha, ahora) {
  const [imp = '', cat = '', ...resto] = String(texto).replace(/^\uFEFF/, '').split(/\r?\n/);
  const n = imp.replace(/[\s€]/g, '');
  const cents = Math.round(parseFloat(n.includes(',') ? n.replace(/\./g, '').replace(',', '.') : n) * 100);
  if (!(cents > 0)) return { error: `importe no válido («${imp}»)` };
  const nc = cat.trim(), c = d.categories.find(x => x.type === 'expense' && (nombreCat(x) === nc || x.name === nc));
  if (!c) return { error: `no encuentro la categoría «${nc}»` };
  const acc = porOrden(d.accounts.filter(a => a.personal !== false))[0];
  if (!acc) return { error: 'no hay ninguna cuenta tuya' };
  const id = 'at' + nombre.replace(/[^0-9A-Za-z]/g, '').slice(-24);
  if (d.transactions.some(t => t.id === id) || d.deleted?.[id]) return { repetido: true };
  return { mov: { id, type: 'expense', amount: cents, cat: c.id, acc: acc.id, to: null, note: resto.join(' ').trim(), date: fecha, u: ahora } };
}
