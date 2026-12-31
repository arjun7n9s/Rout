// The open film's name in the top bar. Click it to change it.
import { useEffect, useState } from 'react';
import type { FilmState } from '@shared/motion';

export function FilmName({ film }: { film: FilmState }) {
  const [name, setName] = useState(film.name);
  const [editing, setEditing] = useState(false);
  useEffect(() => setName(film.name), [film.id, film.name]);
  const keep = () => {
    setEditing(false);
    if (name.trim() && name.trim() !== film.name) {
      void window.rout.motion.rename(film.id, name.trim());
    } else {
      setName(film.name);
    }
  };
  return (
    <span className="crumb">
      <span>›</span>
      {editing ? (
        <input
          className="crumb-edit"
          autoFocus
          value={name}
          maxLength={80}
          size={Math.max(8, name.length)}
          onChange={(event) => setName(event.target.value)}
          onBlur={keep}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Enter') {
              keep();
            } else if (event.key === 'Escape') {
              setName(film.name);
              setEditing(false);
            }
          }}
        />
      ) : (
        <b className="crumb-name" title="Rename" onClick={() => setEditing(true)}>
          {film.name}
        </b>
      )}
    </span>
  );
}
