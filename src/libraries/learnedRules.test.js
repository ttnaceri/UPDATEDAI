import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEARNED_RULES_STORAGE_KEY,
  matchLearnedRule,
  readLearnedRules,
  saveLearnedRules,
} from './learnedRules.js';

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

const sampleRule = {
  id: 'rule-1',
  trigger: 'Mening ismim nima?',
  response: 'Ismingiz Aziz.',
};

test('saves and restores learned rules', () => {
  const storage = createStorage();

  saveLearnedRules([sampleRule], storage);

  assert.deepEqual(readLearnedRules(storage), [sampleRule]);
  assert.equal(JSON.parse(storage.getItem(LEARNED_RULES_STORAGE_KEY)).length, 1);
});

test('matches learned prompts case-insensitively with normalized spaces', () => {
  assert.equal(
    matchLearnedRule('  MENING   ismim nima? ', [sampleRule]),
    sampleRule.response,
  );
  assert.equal(matchLearnedRule('Ismim nima?', [sampleRule]), null);
});

test('ignores invalid learned rules in storage', () => {
  const storage = createStorage({
    [LEARNED_RULES_STORAGE_KEY]: JSON.stringify([sampleRule, { id: 'broken' }]),
  });

  assert.deepEqual(readLearnedRules(storage), [sampleRule]);
});
