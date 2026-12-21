const NUMBER_WORDS = new Map(Object.entries({
  nol: 0,
  bir: 1,
  ikki: 2,
  uch: 3,
  tort: 4,
  besh: 5,
  olti: 6,
  yetti: 7,
  sakkiz: 8,
  toqqiz: 9,
  on: 10,
  yigirma: 20,
  ottiz: 30,
  qirq: 40,
  ellik: 50,
  oltmish: 60,
  yetmish: 70,
  sakson: 80,
  toqqson: 90,
  yuz: 100,
  ming: 1000,
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  thousand: 1000,
}));

const OPERATORS = new Map([
  ['+', '+'], ['-', '-'], ['*', '*'], ['/', '/'], ['×', '*'], ['÷', '/'],
  ['karra', '*'], ['marta', '*'], ['kopaytir', '*'], ['kopaytiruv', '*'],
  ['kopaytirish', '*'], ['kopaytirilgan', '*'], ['times', '*'], ['multiply', '*'],
  ['multiplied', '*'], ['qosh', '+'], ['qoshuv', '+'], ['qoshish', '+'],
  ['qoshilgan', '+'], ['plus', '+'], ['add', '+'], ['added', '+'],
  ['yigindi', '+'], ['yigindisi', '+'], ['ortiq', '+'],
  ['ayir', '-'], ['ayirish', '-'], ['ayirilgan', '-'], ['minus', '-'],
  ['kam', '-'], ['subtract', '-'], ['subtracted', '-'],
  ['bol', '/'], ['bolish', '/'], ['bolingan', '/'], ['boluv', '/'],
  ['taqsim', '/'], ['divide', '/'], ['divided', '/'], ['over', '/'],
]);

const FILLER_WORDS = new Set([
  'menga', 'ai', 'ga', 'ni', 'necha', 'nechchi', 'qancha', 'nechiga',
  'boladi', 'teng', 'hisobla', 'hisoblang', 'hisoblab', 'ber', 'bering',
  'javob', 'top', 'chiqadi', 'iltimos', 'desam', 'deb', 'bersin',
  'what', 'is', 'how', 'much', 'calculate', 'please', 'equals', 'equal',
  'result', 'answer', 'by',
]);

const DIVISION_BY_ZERO = 'division-by-zero';

function tokenize(prompt) {
  const normalized = String(prompt)
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/'/g, '')
    .replace(/[?!,:;]/g, ' ')
    .replace(/=/g, ' = ');
  const rawTokens = normalized.match(/\d+(?:[.,]\d+)?|[a-z]+|[()+\-*/×÷=]/g) || [];
  if (!rawTokens.length || rawTokens.length > 100) return null;

  const tokens = [];
  let hasOperator = false;
  for (let index = 0; index < rawTokens.length;) {
    const word = rawTokens[index];
    if (/^\d/.test(word)) {
      const value = Number(word.replace(',', '.'));
      if (!Number.isFinite(value)) return null;
      tokens.push({ type: 'number', value });
      index += 1;
      continue;
    }

    if (NUMBER_WORDS.has(word)) {
      let total = 0;
      let group = 0;
      while (index < rawTokens.length && NUMBER_WORDS.has(rawTokens[index])) {
        const value = NUMBER_WORDS.get(rawTokens[index]);
        if (value === 100) group = (group || 1) * 100;
        else if (value === 1000) {
          total += (group || 1) * 1000;
          group = 0;
        } else group += value;
        index += 1;
      }
      tokens.push({ type: 'number', value: total + group });
      continue;
    }

    if (OPERATORS.has(word)) {
      const value = OPERATORS.get(word);
      tokens.push({ type: 'operator', value });
      hasOperator = true;
      index += 1;
      continue;
    }

    if (word === '(' || word === ')') {
      tokens.push({ type: 'parenthesis', value: word });
      index += 1;
      continue;
    }

    if (FILLER_WORDS.has(word)) {
      index += 1;
      continue;
    }

    return null;
  }

  return hasOperator ? tokens : null;
}

function evaluate(tokens) {
  let position = 0;

  function parsePrimary(depth = 0) {
    if (depth > 40) throw new Error('invalid-expression');
    const token = tokens[position];

    if (token?.type === 'operator' && (token.value === '+' || token.value === '-')) {
      position += 1;
      const value = parsePrimary(depth + 1);
      return token.value === '-' ? -value : value;
    }

    if (token?.type === 'number') {
      position += 1;
      return token.value;
    }

    if (token?.type === 'parenthesis' && token.value === '(') {
      position += 1;
      const value = parseExpression(depth + 1);
      if (tokens[position]?.type !== 'parenthesis' || tokens[position].value !== ')') {
        throw new Error('invalid-expression');
      }
      position += 1;
      return value;
    }

    throw new Error('invalid-expression');
  }

  function parseTerm(depth) {
    let value = parsePrimary(depth);
    while (
      tokens[position]?.type === 'operator'
      && (tokens[position].value === '*' || tokens[position].value === '/')
    ) {
      const operator = tokens[position].value;
      position += 1;
      const right = parsePrimary(depth);
      if (operator === '/' && right === 0) throw new Error(DIVISION_BY_ZERO);
      value = operator === '*' ? value * right : value / right;
      if (!Number.isFinite(value)) throw new Error('invalid-expression');
    }
    return value;
  }

  function parseExpression(depth = 0) {
    let value = parseTerm(depth);
    while (
      tokens[position]?.type === 'operator'
      && (tokens[position].value === '+' || tokens[position].value === '-')
    ) {
      const operator = tokens[position].value;
      position += 1;
      const right = parseTerm(depth);
      value = operator === '+' ? value + right : value - right;
      if (!Number.isFinite(value)) throw new Error('invalid-expression');
    }
    return value;
  }

  const result = parseExpression();
  if (position !== tokens.length) throw new Error('invalid-expression');
  return result;
}

export function solveMathPrompt(prompt) {
  if (typeof prompt !== 'string' || prompt.length > 240) return null;
  const tokens = tokenize(prompt);
  if (!tokens) return null;

  try {
    const result = evaluate(tokens);
    const formatted = Number(result.toPrecision(12)).toString();
    return `Javob: ${formatted}`;
  } catch (error) {
    return error.message === DIVISION_BY_ZERO ? 'Nolga bo‘lish mumkin emas.' : null;
  }
}
