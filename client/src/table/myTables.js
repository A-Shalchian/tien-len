const NAME = 'my-tables';
const KEPT = 5;
let here = null;

function saved() {
  try {
    const codes = JSON.parse(localStorage.getItem(NAME));
    return Array.isArray(codes) ? codes : [];
  } catch {
    return [];
  }
}

function save(codes) {
  try {
    localStorage.setItem(NAME, JSON.stringify(codes.slice(0, KEPT)));
  } catch {
    here = null;
  }
}

export const isMyTable = (code) => saved().includes(code);

export function rememberTable(code) {
  here = code;
  save([code, ...saved().filter((c) => c !== code)]);
}

export function forgetTable() {
  save(saved().filter((c) => c !== here));
}
