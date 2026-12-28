// Shared by Chromium and WebView2. Only a fixed UI hint leaves the page. No license, media data,
// site-supplied URL or browser command goes through this channel.
(() => {
  'use strict';
  const show = 'rout:widevine-unavailable';
  const hide = 'rout:widevine-clear';
  const isTop = window === window.top;
  const deliver = (signal) => {
    if (window.chrome?.webview) window.chrome.webview.postMessage(signal);
    else console.info(signal);
  };
  const signal = (value) => {
    if (isTop) deliver(value);
    else window.top.postMessage(value, '*');
  };
  if (isTop) {
    // Embedded players can report the same advisory. Never act on a page-provided URL or action.
    window.addEventListener('message', (event) => {
      if (event.source && event.source !== window && (event.data === show || event.data === hide)) deliver(event.data);
    });
  }
  const descriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'requestMediaKeySystemAccess');
  if (typeof descriptor?.value !== 'function') return;

  let route = location.pathname + location.search;
  let page = 0;
  let denied = false;
  // Only Widevine itself makes up for Widevine. ClearKey or PlayReady can be granted to a probe and never used:
  // whether the video then gets keys or plays is what tells.
  let widevineGranted = false;
  let attempts = 0;
  let lastPlay = -Infinity;
  let shown = false;
  let timer;
  const clear = () => {
    if (shown) signal(hide);
    shown = false;
    clearTimeout(timer);
  };
  const samePage = () => {
    const now = location.pathname + location.search;
    if (now !== route) {
      route = now;
      page++;
      clear();
      denied = false;
      widevineGranted = false;
      attempts = 0;
      lastPlay = -Infinity;
    }
    return page;
  };
  const playing = (media) => !media.paused && !media.ended && media.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
  const consider = () => {
    if (!denied || widevineGranted || shown || attempts || performance.now() - lastPlay > 12000) return;
    const from = samePage();
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (from !== samePage() || !denied || widevineGranted || attempts || shown) return;
      if (Array.from(document.querySelectorAll('video,audio')).some((media) => media.mediaKeys || playing(media))) return;
      shown = true;
      signal(show);
    }, 3000);
  };
  const intent = () => {
    samePage();
    lastPlay = performance.now();
    consider();
  };
  const playControl = (event) => {
    if (!event.isTrusted || (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ')) return;
    const path = event.composedPath();
    if (path.some((el) => el instanceof HTMLMediaElement && el.paused)) return intent();
    const button = path.find((el) => el instanceof Element && el.matches('button, [role="button"], a'));
    if (button && /^(?:play|watch|resume|replay)(?:\b|$)/i.test((button.getAttribute('aria-label') || button.title || button.textContent || '').trim())) intent();
  };
  window.addEventListener('click', playControl, true);
  window.addEventListener('keydown', playControl, true);
  for (const type of ['play', 'encrypted', 'waitingforkey']) {
    document.addEventListener(type, (event) => {
      if (event.target instanceof HTMLMediaElement) intent();
    }, true);
  }
  document.addEventListener('playing', (event) => {
    if (event.target instanceof HTMLMediaElement) {
      lastPlay = -Infinity;
      clear();
    }
  }, true);

  // Keep the original arguments, receiver, result promise and error. A probe by itself means nothing;
  // a player may try another configuration or use another key system successfully.
  Object.defineProperty(Navigator.prototype, 'requestMediaKeySystemAccess', {
    ...descriptor,
    value: new Proxy(descriptor.value, {
      apply(original, receiver, args) {
        const from = samePage();
        const answer = Reflect.apply(original, receiver, args);
        attempts++;
        answer.then(() => {
          if (from !== samePage()) return;
          attempts--;
          if (args[0] === 'com.widevine.alpha') {
            widevineGranted = true;
            clear();
          }
        }, (error) => {
          if (from !== samePage()) return;
          attempts--;
          if (args[0] === 'com.widevine.alpha' && error?.name === 'NotSupportedError') denied = true;
          consider();
        });
        return answer;
      },
    }),
  });
})();
