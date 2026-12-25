import { useLang } from '../i18n/index.jsx';
import { useWatching } from '../table/useWatching.js';
import WatchTools from '../table/WatchTools.jsx';
import { EmotePop } from './EmoteSheet.jsx';
import { Stage, useStage } from './Stage.jsx';

const beforeDeal = (view) => ({
  ...view, phase: 'intro', turn: null, hakem: null, trump: null, stock: 52, discards: 0, counts: view.counts.map(() => 0), trick: [], tricks: [0, 0], piles: [0, 0],
  abilities: view.counts.map(() => []), double: false, result: null, hands: undefined,
});

export default function TvTable({ socket, first, latest, online, idle, onLeave }) {
  const { t } = useLang();
  const starts = first.events.some((e) => e.t === 'shuffle');
  const stage = useStage({ view: starts ? beforeDeal(first.view) : first.view, seats: first.seats, deck: first.deck, far: true });
  const { ready, show, sceneRef, setSeats } = stage;
  const onLook = (name, id) => sceneRef.current?.setDeck(id);
  const { clock, paused, pops } = useWatching({ socket, first, latest, ready, show, setSeats, onLook });

  return (
    <Stage
      stage={stage}
      tools={<WatchTools onLeave={onLeave} />}
      clock={clock}
      look={idle ? 'hk-tv hk-tv-idle' : 'hk-tv'}
      pops={(spotOf, nameOf) => pops.map(({ key, p, id }) => {
        const { x, y, at } = spotOf(p);
        const up = at === 'middle' || y > 300;
        return <div key={key} className="hk-watch-pop" style={{ left: at === 'start' ? x + 70 : x, top: y + (up ? -84 : 84) }}><EmotePop id={id} place="screen" name={nameOf(p)} /></div>;
      })}
    >
      {paused && <p className="hk-tv-note" role="status">{t('Paused')}</p>}
      {!online && <p className="hk-tv-note hk-tv-lost" role="status">{t('Connection lost. Reconnecting...')}</p>}
    </Stage>
  );
}
