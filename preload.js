// Telegram Web (K 版，web.telegram.org/k/) 页面适配器
// Telegram 改版时只需要改这个文件里的选择器。
'use strict';

const { boot, readRichText } = require('./core/renderer-core');

// 只支持 K 版网页（/k/）。有人在 Telegram 菜单里点了“切换到 A 版”之后，翻译和护栏都不认识那个页面——直接切回 K 版
if (location.host === 'web.telegram.org' && !/^\/k(\/|$)/.test(location.pathname)) {
  try {
    location.replace('https://web.telegram.org/k/');
  } catch (_) {}
}

const COMPOSER_SEL = '.input-message-input[contenteditable="true"]:not(.input-field-input-fake)';
// 当前打开着的弹窗（发图片 / 文件、转发附言…），最上面的那个
function topPopup() {
  const pops = Array.from(document.querySelectorAll('.popup')).filter((p) => p.getClientRects().length > 0);
  return pops.length ? pops[pops.length - 1] : null;
}

// 不属于正文的部分：引用、时间、回复按钮、反应、链接预览、署名等
const SKIP_SEL = 'audio-element, .audio, .reply, .time, .time-inner, .reactions, .message-sign, .webpage, .bubble-name-first, .name, .peer-title, .reply-markup, .tgico, .custom-emoji';

const adapter = {
  // 译文字号（设置 → 行为 → 译文字号）各档是多少像素。Telegram 的正文是 16px（WhatsApp 是 14.2px），
  // 所以这里的“标准”是 16px：译文不比正文小。“小”= 0.9.11 及以前的 13px
  trFontPx: { s: 13, m: 16, l: 18, xl: 20 },

  // 页面现在停在哪：'chat' = 已登录（聊天界面在）；'login' = 停在登录界面（手机号 / 二维码 / 验证码 / 密码）；'' = 说不准
  // 只用来在账号栏上提醒“这个账号没登录”，认不出来就不提醒，不影响别的功能
  pageState() {
    const shown = (el) => !!el && el.getClientRects().length > 0;
    if (shown(document.getElementById('page-chats')) || shown(document.querySelector('#column-left, .chatlist-container, .chat.active'))) return 'chat';
    if (shown(document.querySelector('#auth-pages, .page-sign, .page-signQR, .page-authCode, .page-password, .page-signUp'))) return 'login';
    return '';
  },

  // 当前打开的聊天（Telegram 会同时保留多个消息容器，只看 .chat.active 里的）
  getMessageElements() {
    const root = document.querySelector('.chat.active') || document;
    return Array.from(root.querySelectorAll('.bubble[data-mid]')).filter(
      (el) => !el.classList.contains('service') && !el.classList.contains('is-date') && !el.classList.contains('sticker')
    );
  },

  getMessageInfo(el) {
    const msg = el.querySelector('.message');
    if (!msg) return null;
    const src = msg.querySelector('.translatable-message') || msg;
    const text = readRichText(src, SKIP_SEL);
    if (!text) return null;
    const incoming = el.classList.contains('is-out') ? false : true;
    const mid = el.getAttribute('data-mid') || '';
    const peer = el.getAttribute('data-peer-id') || (location.hash || '');
    const tEl = el.querySelector('.time .time-inner') || el.querySelector('.time');
    const time = tEl ? (tEl.getAttribute('title') || tEl.textContent || '').trim() : ''; // 漏发检测用：只对“刚刚发出的”消息报警
    const ts = Number(el.getAttribute('data-timestamp')) || 0; // Telegram 把消息的发送时间（秒）写在气泡上
    return { id: peer + ':' + mid, text, incoming, sure: true, time, ts, mount: msg };
  },

  // 翻译行放在正文后面、时间戳 / 表情回应之前
  placeLine(info, line) {
    const anchor = info.mount.querySelector(':scope > .clearfix, :scope > reactions-element, :scope > .reactions, :scope > .time');
    if (anchor) info.mount.insertBefore(line, anchor);
    else info.mount.appendChild(line);
  },

  // 语音消息：audio-element 里的播放键
  getVoiceInfo(el) {
    const ae = el.querySelector('audio-element, .audio');
    if (!ae) return null;
    const playBtn = ae.querySelector('.audio-toggle, .audio-play-icon, .audio-ico, button');
    if (!playBtn) return null;
    const msg = el.querySelector('.message') || el;
    const mid = el.getAttribute('data-mid') || '';
    if (!mid) return null;
    const peer = el.getAttribute('data-peer-id') || (location.hash || '');
    return { id: peer + ':' + mid, incoming: !el.classList.contains('is-out'), mount: msg, playBtn, voice: true };
  },

  // 图片消息：.attachment / .media-container 里的图；头像、表情、链接预览小图不算
  getImageInfo(el) {
    const imgs = Array.from(el.querySelectorAll('.attachment img, .media-container img, img.media-photo, .document-thumb img')).filter((img) => {
      if (img.closest('.wa-tr-line, .avatar, .reply, .webpage, .reactions, .custom-emoji, .sticker')) return false;
      const src = img.currentSrc || img.src || '';
      if (!/^(blob:|data:image|https:)/.test(src)) return false;
      const r = img.getBoundingClientRect();
      return r.width >= 80 && r.height >= 60;
    });
    if (!imgs.length) return null;
    const img = imgs[0];
    const mid = el.getAttribute('data-mid') || '';
    if (!mid) return null;
    const peer = el.getAttribute('data-peer-id') || (location.hash || '');
    const msg = el.querySelector('.message') || el;
    return { id: 'img:' + peer + ':' + mid, incoming: !el.classList.contains('is-out'), mount: msg, img };
  },

  getChat() {
    // URL hash 是聊天的唯一标识，如 #777000 / #@username / #-100123
    const hash = (location.hash || '').replace(/^#/, '');
    const t =
      document.querySelector('.chat.active .top .peer-title') ||
      document.querySelector('.chat.active .chat-info .peer-title') ||
      document.querySelector('.chat-info .peer-title, .top .peer-title');
    const name = t ? (t.textContent || '').trim() : '';
    if (!hash && !name) return null;
    const aliases = hash && name ? [name] : [];
    return { key: hash ? 'tg:' + hash : name, name: name || hash, aliases };
  },

  getComposer() {
    const list = document.querySelectorAll('.chat.active .chat-input .input-message-input[contenteditable="true"], .chat-input .input-message-input[contenteditable="true"]');
    for (const el of list) if (!el.classList.contains('input-field-input-fake') && el.offsetParent !== null) return el;
    return list[0] || null;
  },

  // 聊天输入框、图片配文框都算；其他 contenteditable（如搜索）不算
  composerFrom(target) {
    const el = target && target.closest ? target.closest('[contenteditable="true"]') : null;
    if (!el) return null;
    if (!el.classList.contains('input-message-input')) return null;
    if (el.classList.contains('input-field-input-fake')) return null;
    return el;
  },

  // 屏幕上“回车 / 确认键会发出去”的输入框：有弹窗时是弹窗里的配文框（此时聊天输入框不会被发送），否则是聊天输入框
  listComposers() {
    const pop = topPopup();
    if (pop) return Array.from(pop.querySelectorAll(COMPOSER_SEL));
    const main = adapter.getComposer();
    return main ? [main] : [];
  },

  // 聊天输入区 / 发图片弹窗里，一个我们不认识的输入框（改版把类名换了？）：护栏按“可能是聊天输入框”处理
  maybeComposer(el) {
    return !!(el && el.closest && el.closest('.chat-input, .popup-new-media, .popup-send-photo'));
  },

  // Telegram 网页版：焦点不在任何输入框里时按回车，也会把输入框里的草稿发出去（源码 appImManager → passEventToInput）
  enterOutsideSends: true,

  // 发送键：聊天输入区的（发送 / 编辑✓ / 定时 / 转发；录音键、视频键、停止键不算），和弹窗里的确认键（弹窗里有配文框才算）
  sendButtonFrom(target) {
    if (!target || !target.closest) return null;
    const b = target.closest('.btn-send');
    if (b) return /(^|\s)(record|record-video|stop)(\s|$)/.test(b.className) ? null : b;
    const pop = target.closest('.popup');
    if (pop && pop.querySelector(COMPOSER_SEL)) return target.closest('button.btn-primary, .simple-message-input-confirm');
    return null;
  },

  // 右键发送键弹出的菜单（不带提示音发送 / 定时发送 / 对方上线时发送）：菜单挂在页面最外层，不在输入区里
  sendMenuItemFrom(target) {
    return target && target.closest ? target.closest('.menu-send .btn-menu-item, .menu-send [role="menuitem"]') : null;
  },

  // 发语音条：Telegram 的录音键是 .btn-send.record，录音中输入区带 is-recording
  voiceSend: {
    input: () => document.querySelector('.chat.active .chat-input') || document.querySelector('.chat-input'),
    micButton() {
      const ci = this.input();
      if (!ci) return null;
      const b = ci.querySelector('.btn-send.record');
      if (b) return b;
      // 录音键被切成了“视频圈”模式（右键录音键可以切回语音）
      if (ci.querySelector('.btn-send.record-video')) throw new Error('Telegram 的录音键现在是「视频」模式，请右键它切换回「语音」再试');
      return null;
    },
    errorToast: '.toast',
    isRecording() {
      const ci = this.input();
      return !!ci && ci.classList.contains('is-recording');
    },
    cancelButton() {
      const ci = this.input();
      return ci ? ci.querySelector('.voice-recording-cancel') : null;
    },
    sendButton() {
      const ci = this.input();
      return ci ? ci.querySelector('.btn-send.send') || ci.querySelector('.btn-send:not(.record)') : null;
    },
  },

  sendArea(el) {
    return el && el.closest ? el.closest('.chat-input, .popup') : null;
  },

  composerForButton(btn) {
    const popup = btn.closest('.popup');
    if (popup) return popup.querySelector(COMPOSER_SEL); // 弹窗里没有配文框 → null：这个按钮发的不是输入框里的字
    return adapter.getComposer();
  },

  findSendButton(box) {
    const popup = box && box.closest('.popup');
    if (popup) return popup.querySelector('.simple-message-input-confirm, button.btn-primary');
    const scope = (box && box.closest('.chat-input')) || document;
    return scope.querySelector('.btn-send');
  },
};

boot(adapter, null);
