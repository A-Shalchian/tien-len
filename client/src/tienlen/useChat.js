import { useCallback, useEffect, useRef, useState } from 'react';
import { cleanChat } from '../hokm/chat.js';
import { fresh } from '../hokm/socket.js';
import { mergeChat } from './views.js';

export function useChat(socket, code) {
  const [messages, setMessages] = useState([]);
  const [unsent, setUnsent] = useState([]);
  const waiting = useRef([]);
  const room = useRef(null);

  const wait = useCallback((list) => {
    waiting.current = list;
    setUnsent(list);
  }, []);

  const enter = useCallback((next) => {
    if (next === room.current) return;
    room.current = next;
    wait([]);
    setMessages([]);
  }, [wait]);

  useEffect(() => {
    if (code) enter(code);
  }, [code, enter]);

  useEffect(() => {
    if (!socket) return undefined;
    const arrive = (list) => {
      setMessages((now) => mergeChat(now, list));
      const refs = list.map((m) => m.ref);
      wait(waiting.current.filter((m) => !refs.includes(m.ref)));
    };
    const onLog = ({ roomCode, messages: list }) => {
      enter(roomCode);
      arrive(list);
      for (const message of waiting.current) socket.emit('chat', message);
    };
    const onChat = (message) => arrive([message]);
    socket.on('chat-log', onLog);
    socket.on('chat', onChat);
    return () => {
      socket.off('chat-log', onLog);
      socket.off('chat', onChat);
    };
  }, [socket, wait, enter]);

  const send = useCallback((text) => {
    const message = { ref: fresh(), text: cleanChat(text) };
    if (!message.text) return;
    wait([...waiting.current, message]);
    if (socket.connected) socket.emit('chat', message);
  }, [socket, wait]);

  return { messages, unsent, send };
}
