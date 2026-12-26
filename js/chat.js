// Chat while playing with friends (asked for by the owner). T or the Chat button opens it; Enter sends. New messages show
// for a few seconds also when it is closed. A friend's message goes to the host, who sends it on to everyone (net.js).
// All numbers and the ready-made messages: TUNING.friends.chat.
import { TUNING as T } from './tuning.js';

const C = T.friends.chat, $ = id => document.getElementById(id);
// one line of ordinary text, not too long (control and invisible direction characters go)
export const cleanChat = s => [...String(s ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, C.length).join('').trim();

export const Chat = {
  onSend: null,                       // main.js: gives the text to Net
  get open() { return !$('chat').classList.contains('closed'); },
  init(onSend) {
    this.onSend = onSend;
    const box = $('chat'), text = $('chat-text');
    text.maxLength = C.length;
    $('chat-quick').innerHTML = C.quick.map((q, i) => `<button type="button" data-q="${i}">${q}</button>`).join('');
    $('chat-quick').querySelectorAll('[data-q]').forEach(b => {
      b.addEventListener('pointerdown', e => e.preventDefault());       // (the text field keeps the keyboard)
      b.onclick = () => { this.send(C.quick[+b.dataset.q]); this.show(false); };
    });
    $('chat-go').addEventListener('pointerdown', e => e.preventDefault());
    $('chat-form').addEventListener('submit', e => { e.preventDefault(); const ok = this.send(text.value); if (ok) text.value = ''; if (ok || !cleanChat(text.value)) this.show(false); });
    text.addEventListener('keydown', e => { if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); this.show(false); } });
    // a click or tap on the game puts it away
    $('view').addEventListener('pointerdown', () => { if (this.open) this.show(false); });
    box.classList.add('closed');
  },
  show(on, focus = true) {
    $('chat').classList.toggle('closed', !on);
    if (on) { $('chat-log').scrollTop = 1e6; if (focus) $('chat-text').focus(); } else $('chat-text').blur();
  },
  send(s) {
    s = cleanChat(s); const now = performance.now();
    if (!s || !this.onSend || now - (this.sentAt || -1e9) < C.every * 1000) return false;
    this.sentAt = now; this.onSend(s); return true;
  },
  // a message from player n
  add(n, name, s) {
    const p = document.createElement('p'), b = document.createElement('b'), log = $('chat-log');
    b.textContent = name + ':'; b.style.color = C.colors[(Math.max(1, n) - 1) % C.colors.length];
    p.append(b, ' ' + s); log.append(p);
    while (log.children.length > C.keep) log.firstChild.remove();
    log.scrollTop = 1e6; setTimeout(() => p.classList.add('old'), C.showSeconds * 1000);
  },
  clear() { $('chat-log').textContent = ''; $('chat-text').value = ''; this.show(false); },
};
