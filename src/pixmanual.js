import QRCode from 'qrcode';
import { HttpError } from './services.js';

// ---- BR Code do PIX (EMV QRCPS-MPM) ----
const campo = (id, valor) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;

// CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF), exigido no fim do BR Code
export function crc16(texto) {
  let crc = 0xffff;
  for (const byte of Buffer.from(texto, 'utf8')) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const limpa = (s, max, padrao) => {
  const t = String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
  return t || padrao;
};

// Chaves aceitas: CPF/CNPJ (só dígitos), e-mail, telefone (+55...) e chave aleatória (UUID). Sem espaços.
export const CHAVE_PIX_VALIDA = /^[A-Za-z0-9@.+_-]{5,77}$/;

export function montaPayloadPix({ chave, valorCentavos, nome, cidade, txid }) {
  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', chave);
  const id = String(txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  let p = campo('00', '01') + campo('01', '11') + campo('26', conta) + campo('52', '0000') + campo('53', '986');
  if (valorCentavos > 0) p += campo('54', (valorCentavos / 100).toFixed(2));
  p += campo('58', 'BR') + campo('59', limpa(nome, 25, 'RECEBEDOR')) + campo('60', limpa(cidade, 15, 'BRASIL'))
    + campo('62', campo('05', id)) + '6304';
  return p + crc16(p);
}

// Gateway "manual": cada organizador recebe direto na própria chave PIX e confirma os pagamentos no app.
export class ManualPix {
  manual = true;          // o app mostra QR Code e o botão "Já paguei"; o organizador confirma
  confirmaGratis = true;  // pelada de R$ 0 não gera cobrança: a vaga já nasce confirmada

  payload({ chave, valorCentavos, nome, txid }) {
    return montaPayloadPix({ chave, valorCentavos, nome, cidade: 'BRASIL', txid });
  }

  async createCharge({ txid, valorCentavos, pelada, recebedorNome }) {
    if (!pelada?.pix_chave) throw new HttpError(409, 'O organizador ainda não informou a chave PIX desta pelada');
    return { txid, copiaECola: this.payload({ chave: pelada.pix_chave, valorCentavos, nome: recebedorNome, txid }) };
  }
}

// QR Code em SVG (data URL, seguro para <img>). Cache simples: a tela atualiza a cada poucos segundos.
const cache = new Map();
export async function qrDataUrl(payload) {
  if (!cache.has(payload)) {
    const svg = await QRCode.toString(payload, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    cache.set(payload, `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
  }
  return cache.get(payload);
}
