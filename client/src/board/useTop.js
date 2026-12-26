import { useEffect, useState } from 'react';
import { api } from '../utils/api.js';

export function useTop(path) {
  const [state, setState] = useState({ path: null });

  useEffect(() => {
    if (!path) return undefined;
    let current = true;
    api(path)
      .then((data) => current && setState({ path, data }))
      .catch((error) => current && setState({ path, error }));
    return () => {
      current = false;
    };
  }, [path]);

  return state.path === path ? state : { path };
}
