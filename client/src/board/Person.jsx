export default function Person({ row }) {
  const name = <bdi>{row.name}</bdi>;
  return (
    <span className="top-person">
      {row.image
        ? <img src={row.image} alt="" width="36" height="36" referrerPolicy="no-referrer" />
        : <i aria-hidden="true">{[...row.name][0]}</i>}
      {row.id ? <a href={`/u/${row.id}`} rel="nofollow">{name}</a> : <span>{name}</span>}
    </span>
  );
}
