// 画面の切り替えと通知。ユーザー入力を innerHTML に入れない。
export const $ = (selector) => document.querySelector(selector);

const SCREENS = ['setup', 'lock', 'fatal', 'main'];

export function showScreen(name) {
  for (const s of SCREENS) $(`#screen-${s}`).hidden = s !== name;
}

let toastTimer;
export function toast(message, ms = 2500) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export function setError(selector, message) {
  const el = $(selector);
  el.textContent = message;
  el.hidden = !message;
}

const ICONS = {
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
};
export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.innerHTML = ICONS[name]; // 固定の文字列のみ
  return svg;
}
export function fillIcons() {
  document.querySelectorAll('[data-icon]').forEach((el) => el.replaceChildren(icon(el.dataset.icon)));
}
