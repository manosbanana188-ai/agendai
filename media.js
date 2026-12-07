// v1.3.8: fotos da conta (logo, banner da página e foto de cada profissional).
//
// As imagens chegam já reduzidas pelo navegador (WebP ou JPEG) e ficam no
// próprio banco, em base64: na Vercel não existe disco permanente, e assim o
// backup do banco leva as fotos junto. Cada envio ganha um id novo, então a
// imagem pode ficar em cache "para sempre" no navegador e na CDN.
//
// Segurança: só JPEG, PNG e WebP, conferidos pelos primeiros bytes (o tipo
// declarado não vale). SVG é recusado (pode carregar script). A resposta
// sai com nosniff e uma CSP que não deixa nada rodar.
import crypto from 'node:crypto';
import { HttpError, bad, notFound } from './http.js';
import { allow } from './ratelimit.js';

export const MEDIA_LIMITS = { logo: 300_000, cover: 900_000, staff: 250_000 };

export function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const mediaUrl = (id) => (id ? `/api/m/${id}` : null);

export function registerMedia(add, { db }, { owner }) {
  const decode = (dataUrl, kind) => {
    const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw bad('Envie uma imagem JPG, PNG ou WebP.');
    const buf = Buffer.from(m[1], 'base64');
    const mime = sniffImage(buf);
    if (!mime) throw bad('O arquivo não é uma imagem JPG, PNG ou WebP válida.');
    if (buf.length > MEDIA_LIMITS[kind]) throw new HttpError(413, `Imagem grande demais (máximo ${Math.round(MEDIA_LIMITS[kind] / 1000)} KB depois de reduzida).`);
    return { buf, mime };
  };
  const target = async (t, kind, staffId) => {
    if (kind === 'logo') return { table: 'tenants', col: 'logo_media', id: t.id };
    if (kind === 'cover') return { table: 'tenants', col: 'cover_media', id: t.id };
    if (kind === 'staff') {
      const s = await db.get('SELECT id FROM staff WHERE id = ? AND tenant_id = ?', Number(staffId) || 0, t.id);
      if (!s) throw notFound('Profissional não encontrado.');
      return { table: 'staff', col: 'photo_media', id: s.id };
    }
    throw bad('Tipo de foto inválido.');
  };

  add('POST', '/api/app/media', async (ctx) => {
    const t = await owner(ctx), b = ctx.body;
    if (!(await allow(db, 'media:' + t.id, 40, 3600e3))) throw new HttpError(429, 'Muitos envios de foto seguidos. Tente de novo mais tarde.');
    const kind = String(b.kind || '');
    if (!MEDIA_LIMITS[kind]) throw bad('Tipo de foto inválido.');
    const { buf, mime } = decode(b.data, kind);
    const tg = await target(t, kind, b.staffId);
    const id = crypto.randomBytes(12).toString('base64url');
    const old = (await db.get(`SELECT ${tg.col} m FROM ${tg.table} WHERE id = ?`, tg.id))?.m;
    await db.run('INSERT INTO media (id, tenant_id, kind, mime, data, bytes, created_at) VALUES (?,?,?,?,?,?,?)', id, t.id, kind, mime, buf.toString('base64'), buf.length, new Date().toISOString());
    await db.run(`UPDATE ${tg.table} SET ${tg.col} = ? WHERE id = ?`, id, tg.id);
    if (old) await db.run('DELETE FROM media WHERE id = ? AND tenant_id = ?', old, t.id);
    return { url: mediaUrl(id) };
  });

  add('DELETE', '/api/app/media/:kind', async (ctx) => {
    const t = await owner(ctx), kind = String(ctx.params.kind);
    if (!MEDIA_LIMITS[kind]) throw bad('Tipo de foto inválido.');
    const tg = await target(t, kind, ctx.query.get('staffId'));
    const old = (await db.get(`SELECT ${tg.col} m FROM ${tg.table} WHERE id = ?`, tg.id))?.m;
    await db.run(`UPDATE ${tg.table} SET ${tg.col} = NULL WHERE id = ?`, tg.id);
    if (old) await db.run('DELETE FROM media WHERE id = ? AND tenant_id = ?', old, t.id);
    return { ok: true };
  });

  add('GET', '/api/m/:id', async (ctx) => {
    const id = String(ctx.params.id).replace(/\.(webp|jpe?g|png)$/i, '');
    if (!/^[A-Za-z0-9_-]{10,40}$/.test(id)) throw notFound();
    const r = await db.get('SELECT mime, data FROM media WHERE id = ?', id);
    if (!r) throw notFound('Imagem não encontrada.');
    return { __raw: { type: r.mime, body: Buffer.from(r.data, 'base64'), cache: 'public, max-age=31536000, immutable',
      headers: { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-site' } } };
  });
}
