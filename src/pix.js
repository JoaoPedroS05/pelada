import { randomBytes } from 'node:crypto';
import { ManualPix } from './pixmanual.js';

// Contrato de qualquer gateway (Mercado Pago / Asaas / Efí / InfinitePay):
//   createCharge({ txid, valorCentavos, descricao, pelada, recebedorNome }) -> { txid, copiaECola }
// Gateway real: chama POST /webhooks/pix quando o pagamento for liquidado.
// Gateway manual: sem webhook; o organizador confirma na tela (ver pixmanual.js).
export class MockPix {
  async createCharge({ txid, valorCentavos }) {
    const valor = (valorCentavos / 100).toFixed(2);
    return { txid, copiaECola: `00020126MOCK${txid}5406${valor}6304${randomBytes(2).toString('hex').toUpperCase()}` };
  }
}

export function criaGatewayPix(provider = process.env.PIX_PROVIDER || 'manual') {
  if (provider === 'manual') return new ManualPix();
  if (provider === 'mock') return new MockPix();
  throw new Error(`Gateway PIX "${provider}" ainda não implementado (use "manual" ou "mock")`);
}
