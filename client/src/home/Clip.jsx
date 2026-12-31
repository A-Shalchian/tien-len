import { useEffect, useRef, useState } from 'react';
import { useLang } from '../i18n/index.jsx';

export default function Clip({ name, label }) {
  const { t } = useLang();
  const ref = useRef(null);
  const stopped = useRef(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const video = ref.current;
    video.muted = true;
    stopped.current = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const watcher = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) video.pause();
      else if (!stopped.current) video.play().catch(() => {});
    }, { threshold: 0.25 });
    watcher.observe(video);
    return () => watcher.disconnect();
  }, []);

  const toggle = () => {
    const video = ref.current;
    stopped.current = !video.paused;
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  };

  return (
    <div className="g3-clip">
      <video
        ref={ref}
        src={`/game3d/${name}.mp4`}
        poster={`/game3d/${name}.webp`}
        width="960"
        height="540"
        preload="none"
        loop
        muted
        playsInline
        aria-label={label}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
      <button type="button" className="g3-toggle" aria-label={t(playing ? 'Pause the video' : 'Play the video')} onClick={toggle}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d={playing ? 'M5 3h4v14H5zM11 3h4v14h-4z' : 'M5 2.5v15l12-7.5z'} fill="currentColor" /></svg>
      </button>
    </div>
  );
}
