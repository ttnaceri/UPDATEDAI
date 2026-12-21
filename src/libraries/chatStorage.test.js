import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_STORAGE_KEY,
  mergeChatArchives,
  parseChatArchive,
  readChatState,
  saveChatState,
} from './chatStorage.js';

function createStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

const sampleChat = {
  id: 'chat-1',
  title: 'Salom',
  messages: [{
    id: 'message-1',
    role: 'user',
    content: 'Salom',
    attachments: [{
      id: 'file-1',
      name: 'rasm.png',
      type: 'image/png',
      size: 3,
      dataUrl: 'data:image/png;base64,YWJj',
    }],
  }],
};

test('saves and restores conversations, active chat, and attachments', () => {
  const storage = createStorage();
  const state = { chats: [sampleChat], activeChatId: 'chat-1' };

  saveChatState(state, storage);

  assert.deepEqual(readChatState(storage), state);
  assert.equal(JSON.parse(storage.getItem(CHAT_STORAGE_KEY)).version, 1);
});

test('returns an empty state for invalid stored conversation data', () => {
  const storage = createStorage({
    [CHAT_STORAGE_KEY]: JSON.stringify({ chats: [{ id: 'broken' }] }),
  });

  assert.deepEqual(readChatState(storage), { chats: [], activeChatId: null });
});

test('rejects invalid archives and archives with unsupported versions', () => {
  assert.throws(() => parseChatArchive('{broken'), /JSON formatida emas/);
  assert.throws(
    () => parseChatArchive(JSON.stringify({ version: 2, chats: [sampleChat] })),
    /formati noto‘g‘ri/,
  );
  assert.throws(
    () => parseChatArchive(JSON.stringify({ version: 1, chats: [{ ...sampleChat, messages: [{ ...sampleChat.messages[0], attachments: [{ dataUrl: 'javascript:alert(1)' }] }] }] })),
    /formati noto‘g‘ri/,
  );
});

test('merges imported chats and preserves existing chats when IDs collide', () => {
  const [imported, existing] = mergeChatArchives([sampleChat], [sampleChat]);

  assert.equal(imported.title, sampleChat.title);
  assert.notEqual(imported.id, sampleChat.id);
  assert.equal(existing, sampleChat);
});
