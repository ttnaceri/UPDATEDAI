import apiConfig from '../api.config.json' with { type: 'json' };

export async function fetchUsdToUzsRate(apiKey, fetchImplementation = fetch, endpointOverride = '') {
  const key = String(apiKey || '').trim();
  const configuredEndpoint = String(endpointOverride || '').trim();
  if (!key && !configuredEndpoint) {
    throw new Error(
      'Kurs API manzili sozlanmagan. AI papkasidagi .env faylga VITE_EXCHANGE_RATE_API_URL manzilini kiriting.',
    );
  }

  const url = configuredEndpoint
    || apiConfig.exchangeRate.endpoint.replace('{API_KEY}', encodeURIComponent(key));
  const response = await fetchImplementation(url);
  if (!response.ok) throw new Error(`Valyuta API so‘rovi xato qaytardi (${response.status}).`);

  const data = await response.json();
  const rate = data?.conversion_rates?.[apiConfig.exchangeRate.targetCurrency];
  if (data?.result !== 'success' || !Number.isFinite(rate) || rate <= 0) {
    throw new Error('Valyuta API javobida USD → UZS kursi topilmadi.');
  }

  return rate;
}

export function solveCurrencyPrompt(prompt, usdToUzsRate) {
  const normalized = String(prompt || '').toLowerCase().replace(/[’‘`]/g, "'");
  const mentionsDollar = /(?:\bdollar(?:lar)?\b|\busd\b|\$)/.test(normalized);
  const asksForExchange = /(?:\bkurs\b|\buzs\b|\bsom\b|so['']?m|\bqancha\b|\bnecha\b|\bconvert\b|\bexchange\b)/.test(normalized);
  if (!mentionsDollar || !asksForExchange) return null;

  if (!Number.isFinite(usdToUzsRate) || usdToUzsRate <= 0) {
    return 'Dollar kursi hozircha olinmadi. Sozlamalarda API kalitini kiriting yoki keyinroq qayta urinib ko‘ring.';
  }

  const amountMatch = normalized.match(/(?:\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*\$|(\d+(?:[.,]\d+)?)\s*(?:dollar(?:lar)?|usd)\b)/);
  const amount = amountMatch
    ? Number((amountMatch[1] || amountMatch[2] || amountMatch[3]).replace(',', '.'))
    : 1;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const converted = new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 2 }).format(amount * usdToUzsRate);
  const formattedRate = new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 2 }).format(usdToUzsRate);
  return amount === 1
    ? `1 USD ≈ ${formattedRate} UZS (joriy kurs).`
    : `${amount} USD ≈ ${converted} UZS (1 USD ≈ ${formattedRate} UZS).`;
}
