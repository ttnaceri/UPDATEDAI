export const LEARNED_RULES_STORAGE_KEY = 'my-ai-learned-rules-v1';

function isLearnedRule(rule) {
  return Boolean(
    rule
    && typeof rule.id === 'string'
    && typeof rule.trigger === 'string'
    && rule.trigger.trim()
    && typeof rule.response === 'string'
    && rule.response.trim(),
  );
}

export function normalizeLearnedText(text) {
  return String(text || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function readLearnedRules(storage) {
  try {
    const raw = storage.getItem(LEARNED_RULES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isLearnedRule) : [];
  } catch {
    return [];
  }
}

export function saveLearnedRules(rules, storage) {
  storage.setItem(LEARNED_RULES_STORAGE_KEY, JSON.stringify(rules));
}

export function matchLearnedRule(prompt, rules) {
  const normalizedPrompt = normalizeLearnedText(prompt);
  if (!normalizedPrompt) return null;

  const rule = rules.find(
    (item) => normalizeLearnedText(item.trigger) === normalizedPrompt,
  );
  return rule?.response ?? null;
}
