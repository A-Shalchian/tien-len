import { cleanOptions, isSeats } from './options.js';

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

export function savedOptions() {
  try {
    return cleanOptions(JSON.parse(read('khabis-options')));
  } catch {
    return cleanOptions();
  }
}

export const saveOptions = (options) => write('khabis-options', JSON.stringify(options));
export const savedSize = () => (isSeats(Number(read('khabis-size'))) ? Number(read('khabis-size')) : 4);
export const saveSize = (n) => write('khabis-size', String(n));
export const savedName = () => read('hokm-name') || read('tienlen-name') || '';
export const saveName = (name) => write('hokm-name', name);
