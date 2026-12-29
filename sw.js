/* 離線快取：裝好之後沒網路也能練（語音辨識除外，那個一定要連網） */
const CACHE = 'jp-kaiwa-v45';

/* 沒有這兩個就沒有離線，所以它們一定要成功 */
const CORE = ['./', './index.html'];

/* 這些少一個也還是能練日文：圖示、manifest、日文字型。
   addAll 只要一個抓不到就整包失敗、install 整個掛掉 ——
   以前圖示沒上傳就是這樣讓離線完全沒生效的，所以改成一個一個來、抓不到就算了。*/
const EXTRA = ['./manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png',
               'https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@400;500;700&display=swap'];

/* EXTRA 不等它：網路慢或被擋住的時候，抓字型可能會卡住好幾十秒，
   install 只要還在等就不會 activate ——「裝好了卻還是不能離線」就是這樣來的。
   所以核心檔案一進快取就馬上 activate，其餘的在背景慢慢補、失敗就算了。*/
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(CORE).then(() => {
        EXTRA.forEach(u => c.add(u).catch(() => {}));   /* 故意不 await */
      }))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* 雲端同步、登入驗證與 AI 助教 Worker 的連線絕對不能經過快取。
   Firestore 的傳輸通道有一部分是 GET，被「快取優先」攔下來之後會一直拿到舊回應，
   同步就會時好時壞、而且很難查。這些網域（含 gstatic 上的 Firebase SDK 與 workers.dev）一律直接走網路，
   只有字型（fonts.googleapis.com、fonts.gstatic.com）例外，那個要快取以便離線顯示日文字形。*/
const LIVE = /(^|\.)googleapis\.com$|(^|\.)firebaseapp\.com$|(^|\.)firebaseio\.com$|(^|\.)google\.com$|(^|\.)gstatic\.com$|(^|\.)workers\.dev$/;

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let host = '';
  try { host = new URL(req.url).hostname; } catch (err) { host = ''; }
  if (LIVE.test(host) && !/^fonts\./.test(host)) return;   /* 字型除外，那個要快取 */

  /* 開啟網頁本身：先走網路、抓不到才用快取。
     反過來（快取優先）的話，萬一哪次上傳忘了改上面的版本號，
     使用者就會一直看到舊版的 App、而且完全沒辦法自己救。
     離線時這裡會 catch 掉，照樣拿快取，所以沒網路還是能練。*/
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put('./index.html', copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('./index.html', { ignoreSearch: true })
                       .then(hit => hit || caches.match('./', { ignoreSearch: true })))
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        /* 字型等外部資源抓到後也存起來，第二次開就離線可用 */
        if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => new Response('', { status: 504, statusText: 'offline' }));
    })
  );
});
