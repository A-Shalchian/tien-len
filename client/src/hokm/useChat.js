import { useCallback, useEffect, useRef, useState } from 'react';
import { CHAT_KEPT, cleanChat } from './chat.js';
import { fresh } from './socket.js';

export function useChat(socket) {
  const [messages, setMessages] = useState([]);
  const [unsent, setUnsent] = useState([]);
  const waiting = useRef([]);

  const wait = useCallback((list) => {
    waiting.current = list;
    setUnsent(list);
  }, []);

  useEffect(() => {
    if (!socket) return undefined;
    let code = null;
    const onUpdate = (data) => {
      if (data.code !== code) {
        code = data.code;
        wait([]);
        setMessages([]);
      }
      if (!data.chat) return;
      setMessages(data.chat);
      const arrived = data.chat.map((m) => m.ref);
      wait(waiting.current.filter((m) => !arrived.includes(m.ref)));
      for (const message of waiting.current) socket.emit('chat', message);
    };
    const onChat = (message) => {
      setMessages((list) => [...list, message].slice(-CHAT_KEPT));
      wait(waiting.current.filter((m) => m.ref !== message.ref));
    };
    socket.on('update', onUpdate);
    socket.on('chat', onChat);
    return () => {
      socket.off('update', onUpdate);
      socket.off('chat', onChat);
    };
  }, [socket, wait]);

  const send = useCallback((text) => {
    const message = { ref: fresh(), text: cleanChat(text) };
    if (!message.text) return;
    wait([...waiting.current, message]);
    if (socket.connected) socket.emit('chat', message);
  }, [socket, wait]);

  return { messages, unsent, send };
}
