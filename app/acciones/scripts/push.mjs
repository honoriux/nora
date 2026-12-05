// Notificaciones de Nora (Web Push, RFC 8030/8291/8292) sin dependencias: solo node:crypto.
// Cada dispositivo que las activa en la app guarda su suscripción en notificaciones.json:
// { vapid: { publicKey, privateJwk }, suscripciones: { [id]: { endpoint, keys: { p256dh, auth }, dispositivo, creada } } }
// El contenido va cifrado (aes128gcm) con las claves del dispositivo: el servicio de push (Apple, Google, Microsoft…) no lo puede leer.
import { createECDH, createCipheriv, createPrivateKey, createSign, hkdfSync, randomBytes } from 'node:crypto';

const b64u = b => Buffer.from(b).toString('base64url');
const deB64u = s => Buffer.from(s, 'base64url');
const hkdf = (salt, ikm, info, n) => Buffer.from(hkdfSync('sha256', ikm, salt, info, n));

// Firma VAPID (JWT ES256) para el servidor de push de esa suscripción
function vapid(endpoint, v) {
  const aud = new URL(endpoint).origin;
  const cab = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const cuerpo = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://honoriux.github.io/panel/' }));
  const firma = createSign('SHA256').update(`${cab}.${cuerpo}`).sign({ key: createPrivateKey({ key: v.privateJwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${cab}.${cuerpo}.${b64u(firma)}, k=${v.publicKey}`;
}

// Cifrado aes128gcm (RFC 8291): un solo registro
// (local y salt solo se pasan en pruebas; normalmente son nuevos en cada envío)
export function cifrar(texto, keys, local = null, salt = randomBytes(16)) {
  const uaPublic = deB64u(keys.p256dh), auth = deB64u(keys.auth);
  if (!local) { local = createECDH('prime256v1'); local.generateKeys(); }
  const asPublic = local.getPublicKey();
  const secreto = local.computeSecret(uaPublic);
  const ikm = hkdf(auth, secreto, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = createCipheriv('aes-128-gcm', cek, nonce);
  const cifrado = Buffer.concat([c.update(Buffer.concat([Buffer.from(texto, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, cifrado]);
}

// Envía { title, body } a todas las suscripciones. Devuelve cuántas han ido bien, cuántas no y las caducadas (para quitarlas).
export async function enviarPush(notif, datosNotif) {
  const v = datosNotif?.vapid, subs = Object.entries(datosNotif?.suscripciones || {});
  const res = { enviados: 0, fallidos: [], caducadas: [] };
  if (!v || !subs.length) return res;
  const cuerpo = JSON.stringify({ title: notif.title, body: notif.body, tag: 'nora-aviso', url: './' });
  for (const [id, s] of subs) {
    try {
      const r = await fetch(s.endpoint, {
        method: 'POST',
        headers: { Authorization: vapid(s.endpoint, v), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(20 * 3600), Urgency: 'normal' },
        body: cifrar(cuerpo, s.keys), signal: AbortSignal.timeout(30000),
      });
      if (r.ok) res.enviados++;
      else if (r.status === 404 || r.status === 410) res.caducadas.push(id); // el dispositivo ya no la tiene (app borrada, permiso quitado…)
      else res.fallidos.push(`${s.dispositivo || id}: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`);
    } catch (e) { res.fallidos.push(`${s.dispositivo || id}: ${e.message}`); }
  }
  return res;
}
