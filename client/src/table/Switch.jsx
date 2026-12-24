export default function Switch({ on, title, note, onToggle }) {
  return (
    <button type="button" className="hk-switch" role="switch" aria-checked={on} onClick={onToggle}>
      <span><b>{title}</b>{note && <small>{note}</small>}</span>
      <i aria-hidden="true" />
    </button>
  );
}
