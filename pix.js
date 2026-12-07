// Pix copia e cola (BR Code estático), v1.3.2 (lote 2). Monta o payload EMV
// do Manual de Padrões para Iniciação do Pix (Banco Central), com CRC16-CCITT
// (polinômio 0x1021, valor inicial 0xFFFF). O valor cai direto na conta do
// estabelecimento: não há intermediário, então a confirmação do pagamento é
// manual (a recepção confere o extrato e marca "Pix recebido").
const tlv = (id, value) => { const v = String(value); return id + String(v.length).padStart(2, '0') + v; };
export function crc16(str) {
  let crc = 0xffff;
  for (const b of Buffer.from(str, 'utf8')) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
// Nome e cidade do recebedor: só ASCII, sem acentos, com limite de tamanho.
const plain = (s, max) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .\-]/g, '').trim().slice(0, max);
export const txidOf = (s) => (String(s || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***');

// Chave Pix com o tipo informado (telefone e CPF têm 11 dígitos: o tipo é
// escolhido no painel, não adivinhado).
export const PIX_KEY_TYPES = ['cpf', 'cnpj', 'email', 'telefone', 'aleatoria'];
export function normalizePixKey(raw, type) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const d = s.replace(/\D/g, '');
  if (type === 'cpf') { if (d.length !== 11) throw new Error('CPF da chave Pix precisa ter 11 dígitos.'); return d; }
  if (type === 'cnpj') { if (d.length !== 14) throw new Error('CNPJ da chave Pix precisa ter 14 dígitos.'); return d; }
  if (type === 'email') { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new Error('E-mail da chave Pix inválido.'); return s.toLowerCase(); }
  if (type === 'telefone') {
    const n = s.startsWith('+') ? d : (d.length === 10 || d.length === 11 ? '55' + d : d);
    if (!/^55\d{10,11}$/.test(n)) throw new Error('Telefone da chave Pix inválido. Use DDD e número.');
    return '+' + n;
  }
  if (type === 'aleatoria') { if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) throw new Error('Chave aleatória inválida (formato 8-4-4-4-12).'); return s.toLowerCase(); }
  throw new Error('Escolha o tipo da chave Pix.');
}

export function pixPayload({ key, name, city, amount, txid, description }) {
  if (!key) throw new Error('Cadastre a chave Pix do estabelecimento em Minha página.');
  const mai = tlv('00', 'br.gov.bcb.pix') + tlv('01', key) + (description ? tlv('02', plain(description, 40)) : '');
  let p = tlv('00', '01') + tlv('26', mai) + tlv('52', '0000') + tlv('53', '986');
  if (amount != null && Number(amount) > 0) p += tlv('54', (Math.round(Number(amount) * 100) / 100).toFixed(2));
  p += tlv('58', 'BR') + tlv('59', plain(name, 25) || 'RECEBEDOR') + tlv('60', plain(city, 15) || 'BRASIL') + tlv('62', tlv('05', txidOf(txid)));
  p += '6304';
  return p + crc16(p);
}
