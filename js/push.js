// Powiadomienia push przez OneSignal (Web SDK v16).
// Obserwowane tytuły trzymamy jako tagi użytkownika: s<ID>=1 (serial), m<ID>=1 (film).
// Skrypt scripts/notify.mjs wysyła powiadomienia filtrując po tych tagach.
import { ONESIGNAL_APP_ID } from '../app-config.js';

const LS_KEY = 'klaps.tags';
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const configured = Boolean(ONESIGNAL_APP_ID);
const supported = configured && 'Notification' in window && 'serviceWorker' in navigator && !(isIOS && !standalone);

let OS = null;
const ready = new Promise((resolve) => {
  if (!supported) return resolve(null);
  window.OneSignalDeferred = window.OneSignalDeferred || [];
  const base = new URL('./', location.href).pathname; // np. /klaps/ na GitHub Pages
  const timer = setTimeout(() => resolve(null), 10000);
  window.OneSignalDeferred.push(async (OneSignal) => {
    try {
      await OneSignal.init({
        appId: ONESIGNAL_APP_ID,
        serviceWorkerPath: `${base}sw.js`,
        serviceWorkerParam: { scope: base },
        allowLocalhostAsSecureOrigin: true,
        notifyButton: { enable: false },
      });
      OS = OneSignal;
      clearTimeout(timer);
      resolve(OneSignal);
    } catch (e) {
      console.warn('OneSignal init:', e);
      resolve(null);
    }
  });
});

/** 'unconfigured' | 'unsupported-ios' | 'unsupported' | 'error' | 'denied' | 'default' | 'on' | 'off' */
export async function status() {
  if (!configured) return 'unconfigured';
  if (isIOS && !standalone) return 'unsupported-ios';
  if (!supported) return 'unsupported';
  const os = await ready;
  if (!os) return 'error';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission === 'granted') return os.User.PushSubscription.optedIn ? 'on' : 'off';
  return 'default';
}

export async function enable() {
  const os = await ready;
  if (!os) return status();
  await os.Notifications.requestPermission();
  if (Notification.permission === 'granted') await os.User.PushSubscription.optIn();
  return status();
}

export async function disable() {
  const os = await ready;
  if (os) await os.User.PushSubscription.optOut();
  return status();
}

/** Synchronizuje tagi OneSignal z listą obserwowanych kluczy (np. ['s1399','m550']). */
export async function syncTags(keys) {
  const os = await ready;
  if (!os) return;
  let prev = [];
  try { prev = JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch { /* brak */ }
  const add = Object.fromEntries(keys.map((k) => [k, '1']));
  const remove = prev.filter((k) => !keys.includes(k));
  if (keys.length) os.User.addTags(add);
  if (remove.length) os.User.removeTags(remove);
  try { localStorage.setItem(LS_KEY, JSON.stringify(keys)); } catch { /* brak */ }
}

export const info = { configured, supported, isIOS, standalone };
