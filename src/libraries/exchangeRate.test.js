import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchUsdToUzsRate, solveCurrencyPrompt } from './exchangeRate.js';

test('fetches a valid USD to UZS exchange rate', async () => {
  const rate = await fetchUsdToUzsRate('test-key', async (url) => {
    assert.match(url, /\/test-key\/latest\/USD$/);
    return {
      ok: true,
      json: async () => ({ result: 'success', conversion_rates: { UZS: 12500 } }),
    };
  });

  assert.equal(rate, 12500);
});

test('uses a configured endpoint URL from environment settings', async () => {
  const rate = await fetchUsdToUzsRate('', async (url) => {
    assert.equal(url, 'https://rates.example/latest/USD');
    return {
      ok: true,
      json: async () => ({ result: 'success', conversion_rates: { UZS: 12500 } }),
    };
  }, 'https://rates.example/latest/USD');

  assert.equal(rate, 12500);
});

test('surfaces missing keys and invalid API responses', async () => {
  await assert.rejects(() => fetchUsdToUzsRate(''), /API manzili sozlanmagan/);
  await assert.rejects(
    () => fetchUsdToUzsRate('test-key', async () => ({ ok: false, status: 401 })),
    /401/,
  );
  await assert.rejects(
    () => fetchUsdToUzsRate('test-key', async () => ({
      ok: true,
      json: async () => ({ result: 'error', conversion_rates: {} }),
    })),
    /USD → UZS kursi topilmadi/,
  );
});

test('answers dollar exchange questions and converts amounts', () => {
  const normalizeSpaces = (text) => text.replace(/[\u00a0\u202f]/g, ' ');
  assert.equal(
    normalizeSpaces(solveCurrencyPrompt('Dollar kursi qancha?', 12500)),
    '1 USD ≈ 12 500 UZS (joriy kurs).',
  );
  assert.equal(
    normalizeSpaces(solveCurrencyPrompt('10 dollar so‘mda qancha?', 12500)),
    '10 USD ≈ 125 000 UZS (1 USD ≈ 12 500 UZS).',
  );
  assert.equal(
    normalizeSpaces(solveCurrencyPrompt('100$ so‘mda qancha?', 12500)),
    '100 USD ≈ 1 250 000 UZS (1 USD ≈ 12 500 UZS).',
  );
  assert.match(solveCurrencyPrompt('USD to UZS', null), /API kalitini/);
  assert.equal(solveCurrencyPrompt('ikki karra ikki', 12500), null);
});
