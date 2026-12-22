import { useEffect, useRef, useState } from 'react';
import config from './ai-config.json';
import apiConfig from './api.config.json';
import {
  CHAT_ARCHIVE_VERSION,
  CHAT_STORAGE_KEY,
  MAX_ARCHIVE_SIZE,
  mergeChatArchives,
  parseChatArchive,
  readChatState,
  readFileAsAttachment,
  saveChatState,
} from './libraries/chatStorage.js';
import { solveMathPrompt } from './libraries/math.js';
import { fetchUsdToUzsRate, solveCurrencyPrompt } from './libraries/exchangeRate.js';
import {
  matchLearnedRule,
  normalizeLearnedText,
  readLearnedRules,
  saveLearnedRules,
} from './libraries/learnedRules.js';

function makeChat() {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: 'Yangi suhbat',
    messages: [],
  };
}

function getStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function makeInitialState() {
  const saved = readChatState(getStorage());
  if (saved.chats.length) {
    const activeChatId = saved.chats.some((chat) => chat.id === saved.activeChatId)
      ? saved.activeChatId
      : saved.chats[0].id;
    return { ...saved, activeChatId };
  }

  const chat = makeChat();
  return { chats: [chat], activeChatId: chat.id };
}

function formatFileSize(size) {
  if (size < 1024) return `${size} B`;
  return `${(size / 1024).toFixed(size < 1024 * 100 ? 0 : 1)} KB`;
}

function isPreviewableImage(attachment) {
  return /^image\/(png|jpeg|gif|webp|avif)$/.test(attachment.type)
    && attachment.dataUrl.startsWith(`data:${attachment.type};base64,`);
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [chatState, setChatState] = useState(makeInitialState);
  const chatStateRef = useRef(chatState);
  const [learnedRules, setLearnedRules] = useState(() => readLearnedRules(getStorage()));
  const [draft, setDraft] = useState('');
  const [learningTrigger, setLearningTrigger] = useState('');
  const [learningResponse, setLearningResponse] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [notice, setNotice] = useState('');
  const [noticeKind, setNoticeKind] = useState('info');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [openMenuChatId, setOpenMenuChatId] = useState(null);
  const [editingChatId, setEditingChatId] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [selectedChatIds, setSelectedChatIds] = useState([]);
  const [deleteChatIds, setDeleteChatIds] = useState([]);
  const [exchangeRate, setExchangeRate] = useState({ rate: null, loading: true, error: '' });
  const [rateRefresh, setRateRefresh] = useState(0);
  const uploadInputRef = useRef(null);
  const importInputRef = useRef(null);
  const chatMenuRef = useRef(null);
  const chats = chatState.chats;
  const activeChat = chats.find((chat) => chat.id === chatState.activeChatId);
  const orderedChats = [...chats].sort((first, second) => Number(Boolean(second.pinned)) - Number(Boolean(first.pinned)));
  const exchangeRateNeedsConfiguration = exchangeRate.error.includes('API manzili sozlanmagan');
  const exchangeRateLabel = exchangeRate.rate
    ? `$1 ≈ ${new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 2 }).format(exchangeRate.rate)} UZS`
    : exchangeRate.loading
      ? 'USD → UZS: yuklanmoqda'
      : exchangeRateNeedsConfiguration ? '' : 'Kurs olinmadi';

  const showNotice = (message, kind = 'info') => {
    setNotice(message);
    setNoticeKind(kind);
  };

  const commitChatState = (update) => {
    const next = typeof update === 'function' ? update(chatStateRef.current) : update;
    try {
      saveChatState(next, getStorage());
    } catch (error) {
      showNotice(
        'Suhbatlarni brauzer xotirasiga saqlab bo‘lmadi. Xotira to‘lgan bo‘lishi mumkin; yozishmalarni eksport qiling.',
        'error',
      );
      console.error('[ai] Could not save conversations:', error);
      return false;
    }

    chatStateRef.current = next;
    setChatState(next);
    setNotice('');
    return true;
  };

  const commitLearnedRules = (nextRules, successMessage) => {
    try {
      saveLearnedRules(nextRules, getStorage());
    } catch (error) {
      showNotice('O‘rgatilgan qoidalarni brauzerda saqlab bo‘lmadi.', 'error');
      console.error('[ai] Could not save learned rules:', error);
      return false;
    }

    setLearnedRules(nextRules);
    showNotice(successMessage);
    return true;
  };

  const teachRule = (event) => {
    event.preventDefault();
    const trigger = learningTrigger.trim();
    const response = learningResponse.trim();
    if (!trigger || !response) {
      showNotice('Buyruq va unga mos javobni kiriting.', 'error');
      return;
    }

    const normalizedTrigger = normalizeLearnedText(trigger);
    const existingRule = learnedRules.find(
      (rule) => normalizeLearnedText(rule.trigger) === normalizedTrigger,
    );
    const nextRule = existingRule
      ? { ...existingRule, trigger, response }
      : {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        trigger,
        response,
      };
    const nextRules = existingRule
      ? learnedRules.map((rule) => (rule.id === existingRule.id ? nextRule : rule))
      : [nextRule, ...learnedRules];

    if (commitLearnedRules(nextRules, 'Yangi qoida eslab qolindi.')) {
      setLearningTrigger('');
      setLearningResponse('');
    }
  };

  const forgetRule = (ruleId) => {
    commitLearnedRules(
      learnedRules.filter((rule) => rule.id !== ruleId),
      'Qoida o‘chirildi.',
    );
  };

  const startChat = () => {
    const chat = makeChat();
    if (commitChatState((current) => ({
      chats: [chat, ...current.chats],
      activeChatId: chat.id,
    }))) {
      setDraft('');
      setPendingAttachments([]);
    }
  };

  const selectChat = (chatId) => {
    setSelectedChatIds((current) => (
      current.includes(chatId)
        ? current.filter((id) => id !== chatId)
        : [...current, chatId]
    ));
  };

  const renameChat = (chatId) => {
    const title = editTitle.trim();
    if (!title) {
      showNotice('Chat nomi bo‘sh bo‘lishi mumkin emas.', 'error');
      return;
    }

    if (commitChatState((current) => ({
      ...current,
      chats: current.chats.map((chat) => (
        chat.id === chatId ? { ...chat, title, titleCustomized: true } : chat
      )),
    }))) {
      setEditingChatId(null);
      setEditTitle('');
    }
  };

  const togglePinned = (chatId) => {
    commitChatState((current) => ({
      ...current,
      chats: current.chats.map((chat) => (
        chat.id === chatId ? { ...chat, pinned: !chat.pinned } : chat
      )),
    }));
    setOpenMenuChatId(null);
  };

  const shareChat = async (chat) => {
    const conversation = chat.messages.map((message) => {
      const speaker = message.role === 'user' ? 'Siz' : config.assistant.name;
      const files = message.attachments?.map((file) => ` [Fayl: ${file.name}]`).join('') || '';
      return `${speaker}: ${message.content}${files}`;
    }).join('\n\n');
    const text = `${chat.title}\n\n${conversation || 'Hali xabar yo‘q.'}`;

    try {
      if (navigator.share) {
        await navigator.share({ title: chat.title, text });
        showNotice('Suhbat ulashish uchun tayyor.');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showNotice('Suhbat matni clipboard’ga nusxalandi.');
      } else {
        throw new Error('Bu brauzerda ulashish yoki nusxalash qo‘llab-quvvatlanmaydi.');
      }
    } catch (error) {
      if (error.name !== 'AbortError') {
        showNotice(error.message || 'Suhbatni ulashib bo‘lmadi.', 'error');
      }
    }
    setOpenMenuChatId(null);
  };

  const confirmDeleteChats = () => {
    if (!deleteChatIds.length) return;
    const deletingCurrentChat = deleteChatIds.includes(chatStateRef.current.activeChatId);
    const saved = commitChatState((current) => {
      const remaining = current.chats.filter((chat) => !deleteChatIds.includes(chat.id));
      if (!remaining.length) {
        const freshChat = makeChat();
        return { chats: [freshChat], activeChatId: freshChat.id };
      }
      return {
        chats: remaining,
        activeChatId: deletingCurrentChat ? remaining[0].id : current.activeChatId,
      };
    });

    if (saved) {
      setSelectedChatIds([]);
      setDeleteChatIds([]);
      setOpenMenuChatId(null);
      setDraft('');
      setPendingAttachments([]);
    }
  };

  const shareSelectedChats = async () => {
    const selectedChats = orderedChats.filter((chat) => selectedChatIds.includes(chat.id));
    const text = selectedChats.map((chat) => {
      const conversation = chat.messages.map((message) => (
        `${message.role === 'user' ? 'Siz' : config.assistant.name}: ${message.content}`
      )).join('\n');
      return `${chat.title}\n${conversation}`;
    }).join('\n\n---\n\n');

    try {
      if (navigator.share) await navigator.share({ title: 'Suhbatlar', text });
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else throw new Error('Bu brauzerda ulashish yoki nusxalash qo‘llab-quvvatlanmaydi.');
      showNotice('Tanlangan suhbatlar ulashish uchun tayyor.');
    } catch (error) {
      if (error.name !== 'AbortError') {
        showNotice(error.message || 'Suhbatlarni ulashib bo‘lmadi.', 'error');
      }
    }
  };

  useEffect(() => {
    let active = true;
    const apiKey = import.meta.env.VITE_EXCHANGE_RATE_API_KEY;
    const apiUrl = import.meta.env.VITE_EXCHANGE_RATE_API_URL;
    const loadRate = async () => {
      try {
        const rate = await fetchUsdToUzsRate(apiKey, fetch, apiUrl);
        if (active) setExchangeRate({ rate, loading: false, error: '' });
      } catch (error) {
        if (active) {
          setExchangeRate((current) => ({
            ...current,
            loading: false,
            error: error.message || 'Dollar kursini olib bo‘lmadi.',
          }));
        }
      }
    };

    void loadRate();
    const interval = window.setInterval(loadRate, apiConfig.exchangeRate.refreshIntervalMs);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [rateRefresh]);

  const addFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const results = await Promise.allSettled(files.map(readFileAsAttachment));
    const accepted = results
      .filter((result) => result.status === 'fulfilled')
      .map((result) => result.value);
    const rejected = results
      .filter((result) => result.status === 'rejected')
      .map((result) => result.reason.message);

    if (accepted.length) {
      setPendingAttachments((current) => [...current, ...accepted]);
    }
    if (rejected.length) {
      showNotice(rejected.join(' '), 'error');
    } else if (accepted.length) {
      showNotice(`${accepted.length} ta fayl biriktirildi. Yuborish uchun matn yozing yoki ↑ tugmasini bosing.`);
    }
  };

  const sendMessage = (message = draft) => {
    const content = message.trim();
    if ((!content && !pendingAttachments.length) || !activeChat) return;

    const userMessage = {
      id: `${Date.now()}-user`,
      role: 'user',
      content,
      attachments: pendingAttachments,
    };
    const assistantMessage = {
      id: `${Date.now()}-assistant`,
      role: 'assistant',
      content: matchLearnedRule(content, learnedRules)
        || solveCurrencyPrompt(content, exchangeRate.rate)
        || solveMathPrompt(content)
        || 'Hozircha matematik misollarni hisoblay olaman. Boshqa AI javoblarini keyin birga ulaymiz.',
    };

    const saved = commitChatState((current) => ({
      ...current,
      chats: current.chats.map((chat) => {
        if (chat.id !== current.activeChatId) return chat;
        const isFirstMessage = chat.messages.length === 0;
        const titleSource = content || pendingAttachments[0]?.name || 'Fayl biriktirildi';
        return {
          ...chat,
          title: isFirstMessage && !chat.titleCustomized
            ? (titleSource.length > 32 ? `${titleSource.slice(0, 32)}...` : titleSource)
            : chat.title,
          messages: [...chat.messages, userMessage, assistantMessage],
        };
      }),
    }));

    if (saved) {
      setDraft('');
      setPendingAttachments([]);
    }
  };

  const handlePaste = (event) => {
    const clipboardItems = Array.from(event.clipboardData?.items || []);
    const files = clipboardItems
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter(Boolean);

    if (files.length) {
      event.preventDefault();
      void addFiles(files);
    }
  };

  const pasteFromClipboard = async () => {
    if (!navigator.clipboard?.read) {
      showNotice('Fayl yoki rasmni nusxalang, so‘ng xabar maydonida Ctrl+V bosing.');
      return;
    }

    try {
      const items = await navigator.clipboard.read();
      const files = [];
      for (const item of items) {
        for (const type of item.types) {
          if (type.startsWith('text/')) continue;
          const blob = await item.getType(type);
          const extension = type.split('/')[1]?.replace('jpeg', 'jpg') || 'bin';
          files.push(new File([blob], `clipboard-${Date.now()}.${extension}`, { type }));
        }
      }

      if (!files.length) {
        showNotice('Clipboard ichida biriktiriladigan fayl topilmadi.');
        return;
      }
      await addFiles(files);
    } catch (error) {
      showNotice('Clipboard’ga kirish imkoni bo‘lmadi. Faylni nusxalab, xabar maydonida Ctrl+V bosing.', 'error');
      console.warn('[ai] Could not read clipboard:', error);
    }
  };

  const handleComposerKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  const handleDragOver = (event) => {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragging(true);
  };

  const handleDragLeave = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setIsDragging(false);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);
    void addFiles(event.dataTransfer.files);
  };

  const exportChats = () => {
    const archive = {
      version: CHAT_ARCHIVE_VERSION,
      exportedAt: new Date().toISOString(),
      chats,
    };
    const file = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mening-ai-suhbatlar-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showNotice(`${chats.length} ta suhbat eksport qilindi.`);
  };

  const importChats = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      if (file.size > MAX_ARCHIVE_SIZE) {
        throw new Error('Zaxira fayli 5 MB dan katta bo‘lmasligi kerak.');
      }
      const importedChats = parseChatArchive(await file.text());
      if (!importedChats.length) {
        showNotice('Tanlangan zaxira faylida suhbatlar topilmadi.', 'error');
        return;
      }

      const mergedChats = mergeChatArchives(chats, importedChats);
      const importedCount = mergedChats.length - chats.length;
      const firstImportedChat = mergedChats[0];
      if (commitChatState({ chats: mergedChats, activeChatId: firstImportedChat.id })) {
        showNotice(`${importedCount} ta suhbat import qilindi. Avvalgi suhbatlaringiz saqlab qolindi.`);
      }
    } catch (error) {
      showNotice(error.message || 'Zaxira faylini import qilib bo‘lmadi.', 'error');
    }
  };

  useEffect(() => {
    try {
      const storage = getStorage();
      const storedValue = storage?.getItem(CHAT_STORAGE_KEY);
      if (storedValue) {
        if (!readChatState(storage).chats.length) {
          showNotice('Avvalgi suhbatlar xotirasini o‘qib bo‘lmadi. Zaxira faylidan import qilib ko‘ring.', 'error');
        }
        return;
      }
      saveChatState(chatStateRef.current, storage);
    } catch (error) {
      showNotice('Brauzer xotirasiga ulanish imkoni bo‘lmadi. Suhbatlar saqlanmasligi mumkin.', 'error');
      console.error('[ai] Could not initialize conversation storage:', error);
    }
  }, []);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const handleEscape = (event) => {
      if (event.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [settingsOpen]);

  useEffect(() => {
    if (!openMenuChatId) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!chatMenuRef.current?.contains(event.target)) setOpenMenuChatId(null);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpenMenuChatId(null);
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsideClick);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [openMenuChatId]);

  return (
    <div className={`ai-shell${darkMode ? ' theme-dark' : ''}${sidebarOpen ? '' : ' sidebar-collapsed'}`}>
      <aside className="sidebar" aria-label="Suhbatlar paneli">
        <a className="brand" href="/" aria-label={config.assistant.name}>
          <span className="brand-mark">AI</span>
          <span>{config.assistant.name}</span>
        </a>

        <div className="sidebar-actions">
          <button className="new-chat" type="button" onClick={startChat}>
            <span className="new-chat__plus" aria-hidden="true">+</span>
            <span>Yangi suhbat</span>
          </button>
          <button
            className="sidebar-collapse"
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Yon panelni yopish"
            title="Yon panelni yopish"
          >
            <span aria-hidden="true">‹</span>
          </button>
        </div>

        <div className="chat-history">
          <p className="section-label">Suhbatlar</p>
          {selectedChatIds.length > 0 && (
            <div className="selection-toolbar">
              <span>{selectedChatIds.length} ta tanlandi</span>
              <div className="selection-toolbar__actions">
                <button
                  type="button"
                  onClick={() => setSelectedChatIds([])}
                  aria-label="Tanlovni bekor qilish"
                  title="Tanlovni bekor qilish"
                >
                  ×
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedChatIds(
                    selectedChatIds.length === chats.length ? [] : chats.map((chat) => chat.id),
                  )}
                  aria-label={selectedChatIds.length === chats.length ? 'Tanlovni bekor qilish' : 'Barchasini tanlash'}
                  title={selectedChatIds.length === chats.length ? 'Tanlovni bekor qilish' : 'Barchasini tanlash'}
                >
                  {selectedChatIds.length === chats.length ? '−' : '✓'}
                </button>
                <button
                  type="button"
                  onClick={shareSelectedChats}
                  aria-label="Tanlangan suhbatlarni ulashish"
                  title="Ulashish"
                >
                  ↗
                </button>
                <button
                  className="selection-delete"
                  type="button"
                  onClick={() => setDeleteChatIds(selectedChatIds)}
                  aria-label="Tanlangan suhbatlarni o‘chirish"
                  title="O‘chirish"
                >
                  ×
                </button>
              </div>
            </div>
          )}
          {orderedChats.map((chat) => (
            <div
              className={`chat-row${chat.id === chatState.activeChatId ? ' is-active' : ''}${selectedChatIds.includes(chat.id) ? ' is-selected' : ''}`}
              key={chat.id}
              ref={openMenuChatId === chat.id ? chatMenuRef : null}
            >
              {selectedChatIds.length > 0 && (
                <input
                  className="chat-select"
                  type="checkbox"
                  checked={selectedChatIds.includes(chat.id)}
                  onChange={() => selectChat(chat.id)}
                  aria-label={`${chat.title} chatini tanlash`}
                />
              )}
              {editingChatId === chat.id ? (
                <form
                  className="chat-rename-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    renameChat(chat.id);
                  }}
                  onClick={(event) => event.stopPropagation()}
                >
                  <input
                    autoFocus
                    aria-label="Chat nomi"
                    value={editTitle}
                    maxLength={80}
                    onChange={(event) => setEditTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setEditingChatId(null);
                    }}
                  />
                  <button type="submit" aria-label="Nomni saqlash" title="Saqlash">✓</button>
                </form>
              ) : (
                <button
                  className={`history-item${chat.id === chatState.activeChatId ? ' is-active' : ''}`}
                  type="button"
                  onClick={() => {
                    if (selectedChatIds.length) {
                      selectChat(chat.id);
                      return;
                    }
                    commitChatState((current) => ({ ...current, activeChatId: chat.id }));
                    setPendingAttachments([]);
                    setDraft('');
                  }}
                  title={chat.title}
                >
                  <span className="history-item__icon" aria-hidden="true">◷</span>
                  <span className="history-item__title">{chat.title}</span>
                  {chat.pinned && <span className="pinned-indicator" title="Qadalgan">◆</span>}
                </button>
              )}
              {editingChatId !== chat.id && (
                <button
                  className="chat-menu-toggle"
                  type="button"
                  onClick={() => setOpenMenuChatId((current) => current === chat.id ? null : chat.id)}
                  aria-label={`${chat.title} amallari`}
                  aria-haspopup="menu"
                  aria-expanded={openMenuChatId === chat.id}
                  title="Boshqa amallar"
                >
                  <span aria-hidden="true">···</span>
                </button>
              )}
              {openMenuChatId === chat.id && (
                <div className="chat-menu" role="menu" aria-label={`${chat.title} amallari`}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setEditTitle(chat.title);
                      setEditingChatId(chat.id);
                      setOpenMenuChatId(null);
                    }}
                  >
                    <span aria-hidden="true">✎</span> Nomini o‘zgartirish
                  </button>
                  <button type="button" role="menuitem" onClick={() => void shareChat(chat)}>
                    <span aria-hidden="true">↗</span> Ulashish
                  </button>
                  <button type="button" role="menuitem" onClick={() => togglePinned(chat.id)}>
                    <span aria-hidden="true">{chat.pinned ? '◆' : '◇'}</span>
                    {chat.pinned ? 'Qadashni bekor qilish' : 'Qadash'}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      selectChat(chat.id);
                      setOpenMenuChatId(null);
                    }}
                  >
                    <span aria-hidden="true">☑</span>
                    {selectedChatIds.includes(chat.id) ? 'Tanlovdan chiqarish' : 'Tanlash'}
                  </button>
                  <button
                    className="chat-menu__delete"
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDeleteChatIds([chat.id]);
                      setOpenMenuChatId(null);
                    }}
                  >
                    <span aria-hidden="true">⌫</span> O‘chirish
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="sidebar-note">
          <span className="status-dot" aria-hidden="true" />
          <span>Faqat shu brauzerda saqlanadi</span>
        </div>
      </aside>

      <main className="chat-panel">
        <header className="topbar">
          <div className="topbar-leading">
            {!sidebarOpen && (
              <button
                className="sidebar-expand"
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Yon panelni ochish"
                title="Yon panelni ochish"
              >
                <span aria-hidden="true">☰</span>
              </button>
            )}
            <div className="model-name">
              <span className="model-indicator" aria-hidden="true" />
              <span>{config.assistant.name}</span>
              <span className="beta-label">BETA</span>
            </div>
          </div>
          <div className="topbar-actions">
            <div
              className={`exchange-rate${exchangeRate.error && !exchangeRateNeedsConfiguration ? ' has-error' : ''}`}
              title={exchangeRateNeedsConfiguration ? 'ExchangeRate-API, USD dan UZS ga' : exchangeRate.error || 'ExchangeRate-API, USD dan UZS ga'}
            >
              {exchangeRateLabel}
            </div>
            <button
              className="rate-refresh"
              type="button"
              onClick={() => setRateRefresh((current) => current + 1)}
              aria-label="Dollar kursini yangilash"
              title={exchangeRateNeedsConfiguration ? 'Dollar kursini yangilash' : exchangeRate.error || 'Dollar kursini yangilash'}
            >
              ↻
            </button>
            <button
              className="theme-toggle"
              type="button"
              onClick={() => setDarkMode((current) => !current)}
              aria-label={darkMode ? 'Yorug‘ rejimga o‘tish' : 'Qorong‘i rejimga o‘tish'}
              title={darkMode ? 'Yorug‘ rejim' : 'Qorong‘i rejim'}
            >
              <span aria-hidden="true">{darkMode ? '☼' : '☾'}</span>
            </button>
            <button
              className="settings-toggle"
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Sozlamalar"
              title="Sozlamalar"
            >
              <span aria-hidden="true">⚙</span>
            </button>
          </div>
        </header>

        <section
          className={`conversation${activeChat?.messages.length ? ' has-messages' : ''}`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {activeChat?.messages.length ? (
            <div className="messages" aria-live="polite">
              {activeChat.messages.map((message) => (
                <article className={`message message--${message.role}`} key={message.id}>
                  {message.role === 'assistant' && <span className="message-avatar">AI</span>}
                  <div className="message-content">
                    {message.content && <p>{message.content}</p>}
                    {message.attachments?.length > 0 && (
                      <div className="message-attachments">
                        {message.attachments.map((attachment) => (
                          <div className="file-card" key={attachment.id}>
                            {isPreviewableImage(attachment) && (
                              <img src={attachment.dataUrl} alt={attachment.name} />
                            )}
                            <span className="file-card__icon" aria-hidden="true">
                              {attachment.type.startsWith('image/') ? '▧' : '▤'}
                            </span>
                            <span className="file-card__details">
                              <span className="file-card__name">{attachment.name}</span>
                              <span className="file-card__size">{formatFileSize(attachment.size)}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="welcome">
              <span className="welcome-mark" aria-hidden="true">✳</span>
              <p className="eyebrow">YANGI SUHBAT</p>
              <h1>{config.ui.welcomeTitle}</h1>
              <p className="welcome-subtitle">{config.ui.welcomeSubtitle}</p>
              <div className="suggestions">
                {config.ui.suggestions.map((suggestion) => (
                  <button
                    className="suggestion"
                    key={suggestion}
                    type="button"
                    onClick={() => sendMessage(suggestion)}
                  >
                    <span>{suggestion}</span>
                    <span className="suggestion-arrow" aria-hidden="true">↗</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {isDragging && (
            <div className="drop-overlay">
              <span aria-hidden="true">＋</span>
              <strong>Fayllarni shu yerga tashlang</strong>
              <span>Har bir fayl 1 MB gacha</span>
            </div>
          )}
        </section>

        <div
          className="composer-wrap"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage();
            }}
          >
            {pendingAttachments.length > 0 && (
              <div className="pending-files" aria-label="Biriktirilgan fayllar">
                {pendingAttachments.map((attachment) => (
                  <div className="pending-file" key={attachment.id}>
                    <span className="pending-file__icon" aria-hidden="true">
                      {attachment.type.startsWith('image/') ? '▧' : '▤'}
                    </span>
                    <span className="pending-file__details">
                      <span className="pending-file__name">{attachment.name}</span>
                      <span className="pending-file__size">{formatFileSize(attachment.size)}</span>
                    </span>
                    <button
                      type="button"
                      className="remove-file"
                      aria-label={`${attachment.name} faylini olib tashlash`}
                      onClick={() => setPendingAttachments((current) => current.filter((file) => file.id !== attachment.id))}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <textarea
              aria-label="Xabar yozing"
              placeholder="Xabaringizni yozing..."
              rows={2}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              onPaste={handlePaste}
            />
            <div className="composer-footer">
              <div className="composer-tools">
                <button className="tool-button" type="button" onClick={() => void pasteFromClipboard()}>
                  <span aria-hidden="true">▣</span>
                  <span>Paste</span>
                </button>
                <button className="tool-button" type="button" onClick={() => uploadInputRef.current?.click()}>
                  <span aria-hidden="true">＋</span>
                  <span>Upload</span>
                </button>
                <span className="drop-hint">yoki faylni shu yerga torting</span>
                <input
                  ref={uploadInputRef}
                  type="file"
                  multiple
                  hidden
                  aria-hidden="true"
                  onChange={(event) => {
                    void addFiles(event.target.files);
                    event.target.value = '';
                  }}
                  aria-label="Yuklash uchun fayl tanlang"
                />
              </div>
              <button
                className="send-button"
                type="submit"
                disabled={!draft.trim() && !pendingAttachments.length}
                aria-label="Xabarni yuborish"
              >
                <span aria-hidden="true">↑</span>
              </button>
            </div>
          </form>
          {notice && !settingsOpen && (
            <p className={`notice notice--${noticeKind}`} role={noticeKind === 'error' ? 'alert' : 'status'}>
              {notice}
            </p>
          )}
          <p className="disclaimer">
            Enter — yuborish · Shift + Enter — yangi qator · O‘rgatilgan buyruqlar, matematika va dollar kursiga javob beradi
          </p>
        </div>
      </main>

      {settingsOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSettingsOpen(false);
          }}
        >
          <section
            className="settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
          >
            <header className="settings-header">
              <div>
                <p className="eyebrow">SOZLAMALAR</p>
                <h2 id="settings-title">Yozishmalarni boshqarish</h2>
              </div>
              <button
                type="button"
                className="close-settings"
                onClick={() => setSettingsOpen(false)}
                aria-label="Sozlamalarni yopish"
              >
                ×
              </button>
            </header>

            <p className="settings-description">
              Barcha suhbatlar shu brauzerda saqlanadi. Zaxira faylga biriktirilgan fayllar ham qo‘shiladi.
              Import qilinganda mavjud yozishmalar o‘chirilmaydi.
            </p>

            <section className="learned-rules" aria-labelledby="learned-rules-title">
              <h3 id="learned-rules-title">Qoidalarni o‘rgatish</h3>
              <p>
                Buyruq va javobni kiriting. Qoida shu buyruq keyinroq aynan yozilganda ishlaydi;
                qoidalar ushbu brauzerda saqlanadi.
              </p>
              <form className="learned-rule-form" onSubmit={teachRule}>
                <label>
                  Buyruq yoki savol
                  <input
                    required
                    value={learningTrigger}
                    onChange={(event) => setLearningTrigger(event.target.value)}
                    placeholder="Masalan: Ish vaqtimni ayt"
                  />
                </label>
                <label>
                  Javob
                  <textarea
                    required
                    rows={2}
                    value={learningResponse}
                    onChange={(event) => setLearningResponse(event.target.value)}
                    placeholder="Masalan: Ish vaqti 9:00 dan 18:00 gacha"
                  />
                </label>
                <button className="settings-done learned-rule-submit" type="submit">
                  O‘rgatish
                </button>
              </form>
              {learnedRules.length > 0 && (
                <ul className="learned-rules__list">
                  {learnedRules.map((rule) => (
                    <li className="learned-rules__item" key={rule.id}>
                      <div>
                        <strong>{rule.trigger}</strong>
                        <span>{rule.response}</span>
                      </div>
                      <button
                        className="learned-rules__remove"
                        type="button"
                        onClick={() => forgetRule(rule.id)}
                        aria-label={`${rule.trigger} qoidasini o‘chirish`}
                      >
                        O‘chirish
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <div className="settings-actions">
              <button className="settings-action" type="button" onClick={exportChats}>
                <span className="settings-action__icon" aria-hidden="true">↓</span>
                <span className="settings-action__text">
                  <strong>Export qilish</strong>
                  <span>{chats.length} ta suhbatni JSON faylga saqlash</span>
                </span>
              </button>
              <button className="settings-action" type="button" onClick={() => importInputRef.current?.click()}>
                <span className="settings-action__icon" aria-hidden="true">↑</span>
                <span className="settings-action__text">
                  <strong>Import qilish</strong>
                  <span>Zaxira JSON faylidan suhbatlarni qo‘shish</span>
                </span>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                hidden
                aria-hidden="true"
                onChange={importChats}
                aria-label="Import qilish uchun JSON faylni tanlang"
              />
            </div>

            <p className="storage-note">
              Fayllar 1 MB gacha biriktiriladi. Brauzer xotirasi cheklanganligi sababli muhim suhbatlarni muntazam eksport qiling.
            </p>
            <p className="storage-note">
              Dollar kursi sozlamasi: <code>src/api.config.json</code> va loyiha ildizidagi <code>.env</code> fayli. Vite frontendida API URL brauzerda ko‘rinadi; maxfiy kalitlar uchun backend proxy ishlating.
            </p>
            {notice && (
              <p className={`notice notice--${noticeKind}`} role={noticeKind === 'error' ? 'alert' : 'status'}>
                {notice}
              </p>
            )}
            <footer className="settings-footer">
              <button className="settings-done" type="button" onClick={() => setSettingsOpen(false)}>
                Tayyor
              </button>
            </footer>
          </section>
        </div>
      )}

      {deleteChatIds.length > 0 && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDeleteChatIds([]);
          }}
        >
          <section
            className="settings-modal delete-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-title"
          >
            <p className="eyebrow">O‘CHIRISH</p>
            <h2 id="delete-title">
              {deleteChatIds.length === 1 ? 'Chatni o‘chirasizmi?' : `${deleteChatIds.length} ta chatni o‘chirasizmi?`}
            </h2>
            <p className="settings-description">
              O‘chirilgan chatlarni qaytarib bo‘lmaydi. Kerak bo‘lsa, avval sozlamalardan zaxira nusxa oling.
            </p>
            <footer className="delete-dialog__actions">
              <button type="button" className="settings-done settings-done--secondary" onClick={() => setDeleteChatIds([])}>
                Bekor qilish
              </button>
              <button type="button" className="delete-confirm-button" onClick={confirmDeleteChats}>
                O‘chirish
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
