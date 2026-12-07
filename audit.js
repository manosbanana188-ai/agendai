// Registro de auditoria (v1.3.0/P0-6).
// A tabela audit_log só aceita inclusão: gatilhos no banco recusam UPDATE e
// DELETE (ver db.js). Cada linha diz quem fez (id, e-mail e papel de quem
// estava logado), em qual conta, o quê (action), sobre qual registro
// (target) e de qual IP. `meta` guarda só ids, situações e nomes de campos
// alterados, nunca nome ou telefone de cliente, senha ou token.
export async function audit(q, ctx, action, { tenantId = null, target = null, meta = {} } = {}) {
  const u = ctx && ctx.user;
  await q.run(
    'INSERT INTO audit_log (at, actor_id, actor_email, actor_role, tenant_id, action, target, meta, ip) VALUES (?,?,?,?,?,?,?,?,?)',
    new Date().toISOString(), u ? u.id : null, u ? u.email : null, u ? u.role : (ctx ? 'publico' : 'sistema'),
    tenantId ?? (u ? u.tenant_id : null) ?? null, action, target == null ? null : String(target), JSON.stringify(meta || {}), (ctx && ctx.ip) || null,
  );
}
export const mapAudit = (r) => {
  let meta = {}; try { meta = JSON.parse(r.meta || '{}'); } catch { /* meta inválida */ }
  return { id: String(r.id), at: r.at, actorEmail: r.actor_email, actorRole: r.actor_role, tenantId: r.tenant_id == null ? null : String(r.tenant_id), action: r.action, target: r.target, meta, ip: r.ip };
};
