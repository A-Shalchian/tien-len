import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { CHAT_EMOJIS } from './emojis.js';
import { MAX_CHAT_CHARS, isBigEmoji } from './chat.js';

const KEYBOARD_CLOSES_MS = 400;
const seenHeight = () => window.visualViewport?.height ?? window.innerHeight;
const keepFocus = (e) => e.preventDefault();

function useSeenHeight() {
  const [height, setHeight] = useState(seenHeight);
  useEffect(() => {
    const target = window.visualViewport ?? window;
    const update = () => setHeight(seenHeight());
    target.addEventListener('resize', update);
    return () => target.removeEventListener('resize', update);
  }, []);
  return height;
}

function useSteadyTable(tableRef) {
  const timer = useRef(null);
  const width = useRef(0);
  const release = () => {
    clearTimeout(timer.current);
    if (tableRef.current) Object.assign(tableRef.current.style, { height: '', bottom: '' });
  };
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth !== width.current) release();
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      setTimeout(release, KEYBOARD_CLOSES_MS);
    };
  }, []);
  return {
    onFocus: () => {
      clearTimeout(timer.current);
      width.current = window.innerWidth;
      const table = tableRef.current;
      Object.assign(table.style, { height: `${table.offsetHeight}px`, bottom: 'auto' });
    },
    onBlur: () => {
      timer.current = setTimeout(release, KEYBOARD_CLOSES_MS);
    },
  };
}

function Message({ text, mine, name, named, unsent }) {
  return (
    <li className={`${mine ? 'hk-said-me' : ''} ${isBigEmoji(text) ? 'hk-said-big' : ''} ${unsent ? 'hk-said-unsent' : ''}`}>
      <span className={named && !mine ? 'hk-said-name' : 'hk-said-by'}>{name}<span className="hk-said-by">: </span></span>
      <span dir="auto">{text}</span>
    </li>
  );
}

export function ChatPanel({ chat, seats, you, group = seats.length === 4, tableRef, onClose }) {
  const { t } = useLang();
  const [text, setText] = useState('');
  const [picking, setPicking] = useState(false);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const height = useSeenHeight();
  const steady = useSteadyTable(tableRef);
  const { messages, unsent, send } = chat;
  const title = group ? t('Table chat') : seats[1 - you].name;

  useEffect(() => {
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) inputRef.current.focus();
  }, []);

  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    send(text);
    setText('');
    listRef.current.scrollTop = 0;
  };

  const add = (emoji) => {
    const { selectionStart: from, selectionEnd: to } = inputRef.current;
    const next = text.slice(0, from) + emoji + text.slice(to);
    if (next.length > MAX_CHAT_CHARS) return;
    setText(next);
    const caret = from + emoji.length;
    requestAnimationFrame(() => inputRef.current?.setSelectionRange(caret, caret));
  };

  return (
    <section
      className={`hk-chat ${picking ? 'hk-chat-tall' : ''}`}
      style={{ '--hk-seen': `${height}px` }}
      aria-label={group ? title : t('Chat with {name}', { name: title })}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" onClick={onClose} aria-label={t('Close')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </header>
      <div className="hk-chat-list" ref={listRef}>
        {messages.length + unsent.length === 0
          ? <p className="hk-note">{t('No messages yet. Say hi!')}</p>
          : (
            <ol role="log">
              {messages.map((m) => <Message key={m.ref || m.id} text={m.text} mine={m.p === you} name={(seats[m.p] ?? m).name} named={group} />)}
              {unsent.map((m) => <Message key={m.ref} text={m.text} mine name={seats[you].name} unsent />)}
            </ol>
          )}
      </div>
      {picking && (
        <div className="hk-chat-emojis" onPointerDown={keepFocus} onMouseDown={keepFocus}>
          {CHAT_EMOJIS.map((emoji) => <button key={emoji} type="button" onClick={() => add(emoji)}>{emoji}</button>)}
        </div>
      )}
      <form onSubmit={submit}>
        <button type="button" className="hk-chat-pick" aria-expanded={picking} onMouseDown={keepFocus} onClick={() => setPicking(!picking)} aria-label={t('Emojis')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.2 4.2 0 0 0 7 0M9 9.5v.1m6-.1v.1" /></svg>
        </button>
        <input
          ref={inputRef}
          value={text}
          dir={text ? 'auto' : undefined}
          maxLength={MAX_CHAT_CHARS}
          enterKeyHint="send"
          autoComplete="off"
          placeholder={t('Write a message')}
          aria-label={t('Write a message')}
          onChange={(e) => setText(e.target.value)}
          {...steady}
        />
        <button type="submit" className="hk-chat-send" disabled={!text.trim()} onMouseDown={keepFocus} aria-label={t('Send')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>
        </button>
      </form>
    </section>
  );
}

export function ChatBubble({ message, name, named, aside, onOpen }) {
  return (
    <button type="button" className={`hk-bubble ${aside ? 'hk-bubble-aside' : ''} ${isBigEmoji(message.text) ? 'hk-said-big' : ''}`} onClick={onOpen}>
      <span className={named ? 'hk-said-name' : 'hk-said-by'}>{name}<span className="hk-said-by">: </span></span>
      <span dir="auto">{message.text}</span>
    </button>
  );
}
