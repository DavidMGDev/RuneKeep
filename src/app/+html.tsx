import { ScrollViewStyleReset } from 'expo-router/html';
import { type ReactNode } from 'react';

/**
 * The web build's HTML shell (v0.24.3). Web only: this file is never bundled into the native app.
 *
 * It exists because a browser brings default behaviours a phone does not, and three of them made the
 * web build feel broken rather than merely different:
 *
 * 1. **Images are draggable.** Every `<Image>` becomes an `<img>`, and an `<img>` in a browser starts
 *    an HTML5 drag on mousedown. Since RuneKeep is made of card art, dragging a card handed you a
 *    translucent ghost of the PNG instead of scrolling the list or moving the card. `user-drag: none`
 *    turns every drag back into an ordinary gesture the app's own handlers see.
 * 2. **Text selects.** Dragging across a card selected its title and body, which fought the carousel.
 *    Selection is disabled everywhere and re-enabled for inputs, where it is the point.
 * 3. **The page itself scrolls and bounces.** `overscroll-behavior: none` stops pull-to-refresh and
 *    the rubber band, so a scroll that reaches the end of a list stops there instead of moving the
 *    whole app.
 *
 * `ScrollViewStyleReset` is Expo's own fix for `ScrollView` on web and must stay.
 */
export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        {/* Installable from Chrome and Edge: its own window, its own icon, no browser chrome. */}
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#0B0E13" />
        {/* iOS ignores the manifest's display mode. These three are what make an iPhone open it
            full screen from the home screen instead of inside Safari. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="RuneKeep" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <meta name="description" content="A Daggerheart companion app. Your character, as cards." />
        <title>RuneKeep</title>
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: WEB_RESET + BOOT_STYLE }} />
        <script dangerouslySetInnerHTML={{ __html: NO_NATIVE_DRAG }} />
        <script dangerouslySetInnerHTML={{ __html: RELEASE_ANYWHERE }} />
        <script dangerouslySetInnerHTML={{ __html: MOUSE_SCROLL }} />
        <script dangerouslySetInnerHTML={{ __html: SERVICE_WORKER }} />
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCREEN }} />
      </head>
      <body>
        {/* v0.26.0: the boot screen, in the HTML itself.
            The app's own LoadingScreen cannot cover this: it lives inside the bundle, and the gap
            being covered is the wait for that bundle. So a browser opening RuneKeep sat on a blank
            page and then had the whole interface appear at once, which is what "assets load in your
            face" describes. This is plain markup, so it is on screen with the first byte, and the
            app removes it once it has painted. */}
        <div id="rk-boot" aria-hidden="true">
          <div id="rk-boot-mark" />
          <div id="rk-boot-label">Opening the keep</div>
        </div>
        {children}
      </body>
    </html>
  );
}

const WEB_RESET = `
/* The app is a fixed 412x892 stage and nothing outside it is content (v0.27.3).
   Several things are deliberately laid out PAST that stage -- the sheet's dim sits 240px beyond it on
   every side, the float menu's scrim is 852x1332, and carousel cards rest off-screen -- so the
   document acquires a real scrollable area around the app. Expo's own reset puts overflow:hidden on
   the body, which stops the scrollbar but leaves the region scrollable programmatically: any
   scrollIntoView (the card editor focusing a field) then slid the whole app off-screen and left the
   player looking at the ink background. It must be clip, not hidden: hidden only moves the scroll
   container down to #root, which slides just as far. */
html, body, #root {
  height: 100%;
  background-color: #0B0E13;
  overscroll-behavior: none;
  overflow: clip;
}
body {
  margin: 0;
  -webkit-tap-highlight-color: transparent;
}
/* No image is ever a drag source: a drag on card art belongs to the app, not to the browser.
   This handles WebKit and Blink. Gecko never implemented the property, whatever the -moz- prefix
   below suggests, so Firefox needs the dragstart handler in NO_NATIVE_DRAG. Both are kept: the CSS
   stops the drag before it starts, the handler catches what the CSS cannot reach. */
img, svg, canvas, video {
  -webkit-user-drag: none;
  -khtml-user-drag: none;
  -moz-user-drag: none;
  user-drag: none;
  -webkit-touch-callout: none;
}
/* No accidental selection while swiping a card, but keep it where typing happens. */
* {
  -webkit-user-select: none;
  -moz-user-select: none;
  -ms-user-select: none;
  user-select: none;
}
input, textarea, [contenteditable="true"] {
  -webkit-user-select: text;
  -moz-user-select: text;
  -ms-user-select: text;
  user-select: text;
}
/* Focus rings are drawn by the app's own art, and the browser's outline cuts across the chamfers. */
:focus, :focus-visible {
  outline: none;
}
`;

const BOOT_STYLE = `
#rk-boot {
  position: fixed; inset: 0; z-index: 99999;
  background: #0B0E13;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px;
  transition: opacity .28s ease;
  font-family: system-ui, "Segoe UI", sans-serif;
}
#rk-boot.gone { opacity: 0; pointer-events: none; }
/* The app's own loader is a breathing chamfered diamond; this is the same idea in plain CSS, so the
   handover from the boot screen to the app is not a change of visual language. */
#rk-boot-mark {
  width: 46px; height: 46px; background: #DAA249;
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
  animation: rk-breathe 1.5s ease-in-out infinite;
}
#rk-boot-label {
  color: #8C7A55; font-size: 11px; letter-spacing: 2.4px; text-transform: uppercase;
}
@keyframes rk-breathe { 0%,100% { opacity:.35; transform: scale(.86); } 50% { opacity:1; transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { #rk-boot-mark { animation: none; opacity: .85; } }
`;

/**
 * Take the boot screen away once the app has actually painted something (v0.26.0).
 *
 * Watching for the root to gain children is the honest signal: a timer would either uncover a blank
 * page on a slow phone or linger on a fast one. The timeout is a backstop, because a boot screen that
 * never lifts is far worse than one that lifts early.
 */
const BOOT_SCREEN = `
(function () {
  // This script sits in <head>, so the boot markup in <body> does not exist yet. Wait for the
  // document before looking for it, or the lift never arms and the splash stays up forever.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', arm);
  } else {
    arm();
  }
  function arm() {
  var boot = document.getElementById('rk-boot');
  if (!boot) return;
  var done = false;
  function lift() {
    if (done) return;
    done = true;
    boot.className = 'gone';
    setTimeout(function () { boot.parentNode && boot.parentNode.removeChild(boot); }, 320);
  }
  function ready() {
    var root = document.getElementById('root');
    return root && root.firstElementChild;
  }
  var poll = setInterval(function () { if (ready()) { clearInterval(poll); lift(); } }, 60);
  setTimeout(function () { clearInterval(poll); lift(); }, 12000);
  }
})();
`;

/**
 * No native drags, in any engine (v0.25.0).
 *
 * `user-drag: none` is a WebKit invention. Blink took it, Gecko never did, so in Firefox every card
 * was still an HTML5 drag source: pressing a card and moving produced a translucent ghost of the
 * artwork and no scroll, while Chrome behaved. It read as "Firefox is broken", and the reported
 * symptom was that subclass cards could not be scrolled at all.
 *
 * Cancelling `dragstart` in the capture phase is the cross-engine version of the same rule: nothing in
 * this app is ever a drag source, because every drag belongs to the app's own gesture handlers.
 *
 * v0.27.3: the same rule for `contextmenu`. Holding is how this app equips a card, spends a token and
 * opens the float menu, but react-native-web renders every icon as a real <img>, so a hold on one
 * offered the browser's copy-image menu instead and killed the gesture. Text inputs keep their menu,
 * which is where paste lives.
 */
const NO_NATIVE_DRAG = `
document.addEventListener('dragstart', function (e) {
  if (!e.target.closest?.('[data-rk-native-drag]')) e.preventDefault();
}, true);
document.addEventListener('contextmenu', function (e) {
  var t = e.target, n = t && t.tagName;
  if (n === 'INPUT' || n === 'TEXTAREA' || (t && t.isContentEditable)) return;
  e.preventDefault();
}, true);
`;

/**
 * A press ALWAYS gets its release, wherever the mouse lets go (v0.37.1, owner).
 *
 * On a desktop the app is a phone-shaped column in the middle of a much bigger window, so a drag that
 * starts on a card very often ends somewhere that is not the app: the margin beside it, the page around
 * it, another window. When that happened the press was never released, and everything downstream of it
 * stayed stuck: a card kept following the pointer, a button stayed pressed, the next tap went nowhere.
 *
 * Why it happens: react-native-gesture-handler calls `setPointerCapture` on whatever element the press
 * landed on, and while that holds, every later pointer event is retargeted to it however far the mouse
 * travels. When it does NOT hold, and there are several ordinary ways for it not to (the element is an
 * input, it was replaced by a re-render, the browser dropped the capture), the release is delivered to
 * whatever is under the pointer instead, and nothing in the app's subtree ever hears it.
 *
 * So: watch the release at the window, in the BUBBLE phase, by which point the browser has already
 * delivered it everywhere it was going to. If the element the press started on is in that event's path,
 * the app has its release and this does nothing at all, which is the overwhelmingly common case. Only
 * when it is NOT in the path is the release re-sent to that element, as both a pointer event and the
 * mouse event react-native-web's own responder system listens for.
 *
 * MOUSE ONLY. A finger cannot leave the column, touch input has never had this problem, and a phone
 * must not pay for a desktop's geometry.
 */
const RELEASE_ANYWHERE = `
(function () {
  var el = null, id = -1;
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'touch') return;
    el = e.target; id = e.pointerId;
  }, true);
  function send(target, type, e, mouseType) {
    var init = {
      bubbles: true, cancelable: true, composed: true,
      clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
      button: e.button, buttons: 0, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
    };
    try {
      target.dispatchEvent(new PointerEvent(type, Object.assign({ pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: true }, init)));
      if (mouseType) target.dispatchEvent(new MouseEvent(mouseType, init));
    } catch (err) { /* a browser without the constructors simply keeps the old behaviour */ }
  }
  function release(e) {
    var target = el;
    el = null;
    if (!target || e.pointerType === 'touch' || e.pointerId !== id) return;
    if (!target.isConnected) return;
    var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    if (path.indexOf(target) !== -1) return; // the app already got it
    send(target, e.type === 'pointercancel' ? 'pointercancel' : 'pointerup', e, e.type === 'pointercancel' ? null : 'mouseup');
  }
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  // Losing the window mid-drag (alt-tab, a devtools break, a dragged file) ends the press too. There is
  // no event to copy here, so it is cancelled rather than completed: a gesture that was interrupted
  // should not also count as a tap.
  window.addEventListener('blur', function () {
    var target = el;
    el = null;
    if (!target || !target.isConnected) return;
    send(target, 'pointercancel', { clientX: 0, clientY: 0, screenX: 0, screenY: 0, button: 0, pointerId: id, pointerType: 'mouse' }, null);
  });
})();
`;

/**
 * Drag to scroll, with a mouse (v0.24.3).
 *
 * A `ScrollView` on web is a div with `overflow: auto`. A browser scrolls one of those with the wheel
 * or a scrollbar, never with a press-and-drag, because that gesture belongs to text selection and
 * image dragging on the web. So every list in RuneKeep looked frozen on a desktop: the card-category
 * strip and the creation tab strip are horizontal, their scrollbars are hidden by design, and a
 * vertical wheel does not move them at all. The app felt broken rather than merely mouse-driven.
 *
 * This restores the phone gesture for a mouse. Two rules keep it out of the app's way:
 *
 * - **Gestures win.** react-native-gesture-handler marks its own targets `touch-action: none`. If one
 *   of those sits between the pointer and the scroll container, the drag belongs to the carousel (or
 *   a card, or the float menu) and this does nothing.
 * - **Axis must match.** The axis is chosen from the first few pixels of movement and must be one the
 *   container can actually scroll, so a sideways flick never nudges the page up and down.
 *
 * A drag that scrolled also swallows the click that follows it, or letting go would open whatever
 * card the pointer happened to land on. Touch input is untouched: it already worked.
 *
 * Plain DOM, in the HTML shell, so it applies to every scroller at once and cannot reach native.
 */
const MOUSE_SCROLL = `
(function () {
  var START = 5;
  var down = null, box = null, axis = '', dragged = false;

  function scroller(target, wantX) {
    for (var n = target; n && n !== document.body; n = n.parentElement) {
      // ONE style read per node. This runs on every wheel tick, in a non-passive listener, walking a
      // tree that react-native-web nests deeply, and each getComputedStyle forces the engine to
      // resolve style for that node. Asking twice doubled the cost of every scroll for nothing.
      var s = getComputedStyle(n);
      // A gesture handler owns this pointer: leave it alone.
      if (s.touchAction === 'none') return null;
      var flow = wantX ? s.overflowX : s.overflowY;
      if (flow !== 'auto' && flow !== 'scroll') continue;
      var room = wantX ? n.scrollWidth - n.clientWidth : n.scrollHeight - n.clientHeight;
      if (room > 2) return n;
    }
    return null;
  }

  function typing(el) {
    var t = el && el.tagName;
    return t === 'INPUT' || t === 'TEXTAREA' || (el && el.isContentEditable);
  }

  document.addEventListener('pointerdown', function (e) {
    // Cleared FIRST (v0.37.1): a drag whose release landed somewhere that fires no click leaves this
    // set, and the next press would then have its click swallowed instead. Every new press starts clean.
    dragged = false;
    if (e.pointerType !== 'mouse' || e.button !== 0 || typing(e.target)) return;
    down = { x: e.clientX, y: e.clientY, target: e.target };
    box = null; axis = '';
  }, true);

  document.addEventListener('pointermove', function (e) {
    if (!down) return;
    var dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!box) {
      if (Math.abs(dx) < START && Math.abs(dy) < START) return;
      axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      box = scroller(down.target, axis === 'x');
      if (!box) { down = null; return; }
    }
    if (axis === 'x') box.scrollLeft -= e.clientX - down.x;
    else box.scrollTop -= e.clientY - down.y;
    down.x = e.clientX; down.y = e.clientY;
    dragged = true;
    e.preventDefault();
  }, true);

  function end() { down = null; box = null; }
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
  // A drag is not a tap: don't also press whatever is under the pointer when it stops.
  document.addEventListener('click', function (e) {
    if (!dragged) return;
    dragged = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);

  // A wheel over a strip that only scrolls sideways should move it sideways. Without this a mouse
  // with no horizontal wheel cannot reach the end of the category strip at all.
  //
  // The answer is remembered per element. A wheel fires in bursts of dozens over the same target, and
  // working it out means walking to the root twice reading styles as it goes: cheap once, expensive
  // sixty times a second. It is re-resolved the moment the pointer is over something else.
  var wheelOn = null, wheelBox = null;
  document.addEventListener('wheel', function (e) {
    if (!e.deltaY || e.shiftKey) return;
    if (e.target !== wheelOn) {
      wheelOn = e.target;
      var sideways = scroller(e.target, true);
      wheelBox = sideways && !scroller(e.target, false) ? sideways : null;
    }
    if (!wheelBox) return;
    wheelBox.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { capture: true, passive: false });
})();
`;

/**
 * Register the service worker (see `public/sw.js` for what it does and why). Deferred to `load` so it
 * never competes with the first paint, and wrapped because a browser with service workers disabled
 * must still get a working app, just without offline or a real install.
 */
const SERVICE_WORKER = `
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  });
}
// Chrome fires beforeinstallprompt within a moment of load, well before React has mounted, and the
// event is only usable if it was captured when it fired. So it is stashed here and the app reads it
// out of the global; preventDefault stops the browser's own mini-infobar so the offer is ours to make.
window.__rkInstall = null;
window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  window.__rkInstall = e;
  window.dispatchEvent(new Event('rk-installable'));
});
window.addEventListener('appinstalled', function () {
  window.__rkInstall = null;
  window.dispatchEvent(new Event('rk-installed'));
});
`;
