// Datas e horas no padrão brasileiro (dd/mm/aaaa, 24h), sempre no fuso de Brasília.
// Brasil não tem horário de verão desde 2019, então o deslocamento fixo -03:00 é seguro.
export const FUSO = 'America/Sao_Paulo';

const fmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function partes(ms) {
  const o = {};
  for (const p of fmt.formatToParts(new Date(ms))) o[p.type] = p.value;
  return o;
}
export const dataBR = (ms) => { const p = partes(ms); return `${p.day}/${p.month}/${p.year}`; };
export const horaBR = (ms) => { const p = partes(ms); return `${p.hour}:${p.minute}`; };
export const quandoBR = (ms) => `${dataBR(ms)} às ${horaBR(ms)}`;

export function mascaraData(v) {
  const d = String(v).replace(/\D/g, '').slice(0, 8);
  if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
}
export function mascaraHora(v) {
  const d = String(v).replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

// "25/12/2026" + "19:30" -> "2026-12-25T19:30:00-03:00" (valida data e hora reais)
export function paraISO(data, hora) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(data).trim());
  const t = /^(\d{2}):(\d{2})$/.exec(String(hora).trim());
  if (!m) throw new Error('Data inválida. Use dd/mm/aaaa, por exemplo 25/12/2026.');
  if (!t) throw new Error('Hora inválida. Use hh:mm, por exemplo 19:30.');
  const [, dd, mm, yyyy] = m, [, hh, mi] = t;
  const c = new Date(Date.UTC(+yyyy, +mm - 1, +dd, +hh, +mi));
  if (c.getUTCFullYear() !== +yyyy || c.getUTCMonth() !== +mm - 1 || c.getUTCDate() !== +dd
    || c.getUTCHours() !== +hh || c.getUTCMinutes() !== +mi) throw new Error('Essa data ou hora não existe.');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:00-03:00`;
}
