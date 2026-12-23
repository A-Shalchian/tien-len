export function cleanImage(url) {
  return typeof url === 'string' && url.startsWith('https://lh3.googleusercontent.com/') ? url : null;
}

export function stripControls(text) {
  return text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '');
}

export function cleanName(name) {
  return typeof name === 'string' ? stripControls(name).trim().slice(0, 40) || 'Player' : 'Player';
}

export function publicName(displayName, googleName) {
  if (typeof displayName === 'string' && displayName.trim()) return cleanName(displayName);
  const parts = cleanName(googleName).split(/\s+/);
  if (parts.length < 2) return parts[0];
  const initial = Array.from(parts[parts.length - 1])[0].toUpperCase();
  return `${parts[0]} ${initial}.`;
}
