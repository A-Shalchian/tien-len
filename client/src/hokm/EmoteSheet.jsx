import { useEffect, useState } from 'react';
import { useLang } from '../i18n/index.jsx';
import { api } from '../utils/api.js';
import { CORE_EMOTE_IDS, findEmote, emoteImage } from '../utils/emotes.js';
import { EMOJIS } from './emojis.js';

const TIEN_LEN_ONLY = ['chat', 'thoi', 'toitrang', 'cong'];
const FLOATS = [0, 1, 2, 3, 4, 5, 6];
const FIRST = ['tw-67', 'tw-sahur', 'tw-shark', 'tw-croc', 'tw-cooked', 'tw-aura', 'tw-huh', 'tw-spin', 'skibidi', 'no-u', 'moai', 'side-eye'];
const place = (id) => (FIRST.includes(id) ? FIRST.indexOf(id) : FIRST.length);
const usable = (ids) => ids.filter((id) => findEmote(id) && !TIEN_LEN_ONLY.includes(id)).sort((a, b) => place(a) - place(b));

export function EmoteSheet({ onSend }) {
  const { t } = useLang();
  const [ids, setIds] = useState(() => usable(CORE_EMOTE_IDS));

  useEffect(() => {
    let live = true;
    api('/emotes')
      .then((data) => {
        const list = data?.hokm || data?.enabled;
        if (live && Array.isArray(list)) setIds(usable(list));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="hk-emotes">
      {EMOJIS.map((emoji) => <button key={emoji} type="button" onClick={() => onSend(emoji)}>{emoji}</button>)}
      {ids.map((id) => (
        <button key={id} type="button" onClick={() => onSend(id)} aria-label={t(findEmote(id).label)} title={t(findEmote(id).label)}>
          <img src={emoteImage(id, false)} alt="" width="36" height="36" loading="lazy" />
        </button>
      ))}
    </div>
  );
}

export function EmotePop({ id, mine, name }) {
  const image = emoteImage(id);
  return (
    <div className={`hk-pop ${mine ? 'hk-pop-me' : 'hk-pop-them'}`} role="status" aria-label={`${name}: ${image ? findEmote(id).label : id}`}>
      {image
        ? <img src={image} alt="" width="104" height="104" />
        : <><b>{id}</b>{FLOATS.map((i) => <i key={i} style={{ '--at': i }}>{id}</i>)}</>}
    </div>
  );
}
