import test from 'node:test';
import assert from 'node:assert/strict';
import { solveMathPrompt } from './math.js';

test('solves Uzbek number words and common arithmetic expressions', () => {
  assert.equal(solveMathPrompt('ikki karra ikki necha'), 'Javob: 4');
  assert.equal(solveMathPrompt('yetti qo‘shuv besh'), 'Javob: 12');
  assert.equal(solveMathPrompt('o‘n besh ayirish yetti'), 'Javob: 8');
  assert.equal(solveMathPrompt('12 bo‘lingan 3 qancha'), 'Javob: 4');
});

test('respects arithmetic precedence, parentheses, and decimals', () => {
  assert.equal(solveMathPrompt('(2 + 3) * 4'), 'Javob: 20');
  assert.equal(solveMathPrompt('0.1 + 0.2'), 'Javob: 0.3');
  assert.equal(solveMathPrompt('two times three plus one'), 'Javob: 7');
});

test('handles division by zero and leaves unsupported prompts to the assistant', () => {
  assert.equal(solveMathPrompt('ikki bo‘lish nol'), 'Nolga bo‘lish mumkin emas.');
  assert.equal(solveMathPrompt('Salom, yaxshimisan?'), null);
  assert.equal(solveMathPrompt('2 apples + 2'), null);
  assert.equal(solveMathPrompt('1 + '.repeat(60)), null);
});
