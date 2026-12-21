export const CHAT_STORAGE_KEY = 'my-ai-conversations-v1';
export const CHAT_ARCHIVE_VERSION = 1;
export const MAX_ATTACHMENT_SIZE = 1024 * 1024;
export const MAX_ARCHIVE_SIZE = 5 * 1024 * 1024;

function isAttachment(attachment) {
  return Boolean(
    attachment
    && typeof attachment.name === 'string'
    && typeof attachment.type === 'string'
    && Number.isFinite(attachment.size)
    && attachment.size >= 0
    && typeof attachment.dataUrl === 'string'
    && /^data:[^,]*;base64,/.test(attachment.dataUrl),
  );
}

function isMessage(message) {
  return Boolean(
    message
    && typeof message.id === 'string'
    && (message.role === 'user' || message.role === 'assistant')
    && typeof message.content === 'string'
    && (message.attachments === undefined
      || (Array.isArray(message.attachments) && message.attachments.every(isAttachment))),
  );
}

function isChat(chat) {
  return Boolean(
    chat
    && typeof chat.id === 'string'
    && typeof chat.title === 'string'
    && Array.isArray(chat.messages)
    && chat.messages.every(isMessage),
  );
}

export function readChatState(storage) {
  try {
    const raw = storage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return { chats: [], activeChatId: null };
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.chats) || !parsed.chats.every(isChat)) {
      return { chats: [], activeChatId: null };
    }

    return {
      chats: parsed.chats,
      activeChatId: typeof parsed.activeChatId === 'string' ? parsed.activeChatId : null,
    };
  } catch {
    return { chats: [], activeChatId: null };
  }
}

export function saveChatState(state, storage) {
  storage.setItem(CHAT_STORAGE_KEY, JSON.stringify({
    version: CHAT_ARCHIVE_VERSION,
    chats: state.chats,
    activeChatId: state.activeChatId,
  }));
}

export function parseChatArchive(text) {
  if (new TextEncoder().encode(text).byteLength > MAX_ARCHIVE_SIZE) {
    throw new Error('Zaxira fayli 5 MB dan katta bo‘lmasligi kerak.');
  }

  let archive;
  try {
    archive = JSON.parse(text);
  } catch {
    throw new Error('Fayl JSON formatida emas yoki buzilgan.');
  }

  if (
    !archive
    || archive.version !== CHAT_ARCHIVE_VERSION
    || !Array.isArray(archive.chats)
    || !archive.chats.every(isChat)
  ) {
    throw new Error('Zaxira faylining formati noto‘g‘ri yoki mos emas.');
  }

  return archive.chats;
}

export function mergeChatArchives(currentChats, importedChats) {
  const knownIds = new Set(currentChats.map((chat) => chat.id));
  const imported = importedChats.map((chat, index) => {
    if (!knownIds.has(chat.id)) {
      knownIds.add(chat.id);
      return chat;
    }

    let id = `${chat.id}-imported-${Date.now()}-${index}`;
    while (knownIds.has(id)) id = `${id}-copy`;
    knownIds.add(id);
    return { ...chat, id };
  });

  return [...imported, ...currentChats];
}

export function readFileAsAttachment(file) {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_ATTACHMENT_SIZE) {
      reject(new Error(`${file.name}: fayl hajmi 1 MB dan oshmasligi kerak.`));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error(`${file.name}: faylni o‘qib bo‘lmadi.`));
        return;
      }

      resolve({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name || 'Nomsiz fayl',
        type: file.type || 'application/octet-stream',
        size: file.size,
        dataUrl: reader.result,
      });
    };
    reader.onerror = () => reject(new Error(`${file.name}: faylni o‘qib bo‘lmadi.`));
    reader.readAsDataURL(file);
  });
}
