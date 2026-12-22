void (async function () {
  const origin = 'https://donderhiroba.jp';
  const listPath = '/score_list.php';
  const detailPath = '/score_detail.php';
  const title = 'ドンだーひろば クレジット集計';
  const dialogId = 'donder-credit-bookmarklet';
  const wrongPage = 'ドンだーひろばにログインし「スコアデータ一覧 → 個人プレイ成績」の曲一覧を開いてから実行してください。';
  const current = new URL(location.href);
  const levels = ['かんたん', 'ふつう', 'むずかしい', 'おに', 'おに裏'];

  if (current.origin === 'https://toraz009.github.io' && current.pathname.startsWith('/donder-credit/')) {
    alert('起動テスト成功。次はドンだーひろばの曲一覧で同じブックマークを実行してください。');
    return;
  }
  if (current.origin !== origin) {
    alert(wrongPage);
    return;
  }
  const existing = document.getElementById(dialogId);
  if (existing) {
    const panel = existing.shadowRoot?.querySelector('dialog');
    if (panel?.open) {
      panel.scrollTop = 0;
      panel.focus();
      return;
    }
    existing.remove();
  }

  const host = document.createElement('div');
  host.id = dialogId;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    dialog::backdrop{background:#0a284c55;backdrop-filter:blur(5px)}
    dialog{position:fixed;inset:0;margin:auto;width:min(30rem,92vw);max-height:85vh;padding:24px;box-sizing:border-box;overflow:auto;border:1px solid white;border-radius:28px;background:linear-gradient(130deg,#ffffffea,#e3f6ffce);color:#102f48;font:15px/1.65 system-ui,sans-serif;box-shadow:inset 0 1px 5px white,0 24px 60px #082a5044;text-align:left;-webkit-backdrop-filter:blur(26px) saturate(155%);backdrop-filter:blur(26px) saturate(155%)}
    button,a{font:inherit;cursor:pointer}
    button,input,fieldset,a[download]{box-sizing:border-box;border-radius:15px;border:1px solid #fffe;background:#ffffff80;color:inherit;padding:10px 14px}
    button{margin:5px 5px 0 0}
    button[type=submit],a[download]{display:block;width:100%;background:linear-gradient(#116b8c,#064865);color:white;text-align:center;font-weight:700;box-shadow:0 5px 14px #00446622,inset 0 1px 2px #fff8}
    fieldset{margin:0;min-width:0}
    label{padding:6px 0}
    input,progress{accent-color:#056784;font:inherit}
    input[type=checkbox]{width:18px;height:18px;vertical-align:middle;margin:0}
    progress{width:100%}
    strong{display:block;font-size:1.55em;color:#064765;font-variant-numeric:tabular-nums}
    summary{cursor:pointer;font-weight:bold}
    ul,ol{padding-left:1.45em}
    ul{list-style:none;padding:0}
    li{padding:5px 0;border-bottom:1px solid #19456120;font-variant-numeric:tabular-nums}
    a{color:#095270}
    p{margin:14px 0}
    @media(max-width:400px){dialog{padding:17px;font-size:14px}}
  `;
  const dialog = document.createElement('dialog');
  shadow.append(style, dialog);
  dialog.setAttribute('aria-labelledby', dialogId + '-title');
  document.body.append(host);

  function element(tag, text, parent = dialog) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }

  const heading = element('h2', title);
  heading.id = dialogId + '-title';
  heading.style.cssText = 'font-size:1.2rem;margin:0 0 .6rem;color:inherit';
  const status = element('p', '集計条件を選んでください。');
  status.setAttribute('role', 'status');
  const results = element('div', '');
  const close = element('button', '閉じる');
  close.type = 'button';
  const controller = new AbortController();
  const format = new Intl.NumberFormat('ja-JP');
  const pageKey = Symbol.for('donder-credit.records.v3');
  let cache = window[pageKey] ??= new Map();
  let storageKey = '';
  let savedAt = 0;
  let dirty = false;
  function saveProgress() {
    if (!dirty || !storageKey) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ savedAt, entries: [...cache] }));
      dirty = false;
    } catch {
      storageKey = '';
    }
  }
  window.addEventListener('pagehide', saveProgress);
  let csvURL = '';
  dialog.addEventListener('close', () => {
    controller.abort();
    saveProgress();
    window.removeEventListener('pagehide', saveProgress);
    if (csvURL) URL.revokeObjectURL(csvURL);
    host.remove();
  });
  close.onclick = () => {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.dispatchEvent(new Event('close'));
  };
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
    dialog.style.display = 'block';
    dialog.style.zIndex = '2147483647';
    dialog.style.height = 'fit-content';
  }

  function sameSiteURL(href, base) {
    if (!href) return null;
    try {
      const url = new URL(href, base);
      return url.origin === origin && !url.username && !url.password ? url : null;
    } catch {
      return null;
    }
  }

  function chartFromURL(url, unplayed = false) {
    if (url?.pathname !== detailPath) return null;
    const song = url.searchParams.get('song_no');
    const level = url.searchParams.get('level');
    if (!/^\d+$/.test(song ?? '') || !/^[1-5]$/.test(level ?? '')) return null;

    // Keep only the parameters used for personal song details.
    const address = new URL(detailPath, origin);
    address.searchParams.set('song_no', song);
    address.searchParams.set('level', level);
    const genre = url.searchParams.get('genre');
    if (/^\d+$/.test(genre ?? '')) address.searchParams.set('genre', genre);
    return { song: String(Number(song)), level, address, unplayed };
  }

  function songTitle(root) {
    return root?.querySelector('.songNameTitleScore,.songNameFontScore,.songName,.songNameArea span')?.textContent.replace(/\s+/g, ' ').trim() ?? '';
  }

  function chartsIn(root, base) {
    const charts = [];
    for (const link of root.querySelectorAll('.buttonList a[href], a[href*="score_detail.php"]')) {
      const url = sameSiteURL(link.getAttribute('href'), base);
      const crown = link.querySelector('img.crown, img[src*="crown_button_"]');
      const unplayed = /\/crown_button_none(?:_[\w-]+)?\.(?:png|gif|webp)(?:[?#]|$)/i.test(crown?.getAttribute('src') ?? '');
      const chart = chartFromURL(url, unplayed);
      if (chart) {
        chart.title = songTitle(link.closest('.contentBox'));
        charts.push(chart);
      }
    }
    // Some listings expose a song link and separate difficulty icons.
    for (const box of root.querySelectorAll('.contentBox')) {
      const link = box.querySelector('a[href*="song_no="]');
      const url = sameSiteURL(link?.getAttribute('href'), base);
      if (!url || !/^\d+$/.test(url.searchParams.get('song_no'))) continue;
      for (const icon of box.querySelectorAll('.buttonList img')) {
        const href = icon.closest('a')?.getAttribute('href');
        if (chartFromURL(sameSiteURL(href, base))) continue;
        const level = ['easy','normal','hard','oni','oni_ura'].findLastIndex(name => icon.className.includes(name)) + 1;
        if (!level) continue;
        const detail = new URL(detailPath, origin);
        detail.searchParams.set('song_no', url.searchParams.get('song_no'));
        detail.searchParams.set('level', level);
        const chart = chartFromURL(detail, /crown_button_none[_.]/.test(icon.getAttribute('src') ?? ''));
        chart.title = songTitle(box);
        charts.push(chart);
      }
    }
    return charts;
  }

  function playCount(root) {
    const label = 'プレイ(?:した)?回数';
    const number = '([0-9]+(?:,[0-9]{3})*)';
    const pattern = new RegExp('(?:^|[^\\p{L}\\p{N}])' + label + '\\s*:?\\s*' + number + '\\s*回', 'gu');
    const counts = new Set();
    const addCount = (value) => counts.add(Number(value.replace(/,/g, '')));
    const normalize = (value) => value.normalize('NFKC').replace(/\s+/g, ' ').trim();
    const labelOnly = new RegExp('^' + label + '\\s*:?$');
    const valueOnly = new RegExp('^' + number + '\\s*回?$');
    const stage = root.querySelector('.stage_cnt');
    if (stage) {
      // Existing Hiroba bookmarklets find the number in this score counter.
      const stageText = normalize(stage.textContent);
      const values = stageText.match(/[0-9]+(?:,[0-9]{3})*/g);
      const count = values?.length === 1 ? values[0] : undefined;
      if (count !== undefined) {
        const parsed = Number(count.replace(/,/g, ''));
        if (Number.isSafeInteger(parsed)) return parsed;
      }
    }

    // Handle both inline counters and label/value pairs in tables or lists.
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/プレイ/.test(node.data) || node.parentElement?.closest('script,style,noscript,template')) continue;
      for (let field = node.parentElement, depth = 0; field && depth < 4; field = field.parentElement, depth++) {
        const value = normalize(field.textContent);
        if (value.length > 250) break;
        const inline = [...value.matchAll(pattern)];
        if (inline.length) {
          inline.forEach(match => addCount(match[1]));
          break;
        }
        if (labelOnly.test(value)) {
          const adjacent = normalize(field.nextElementSibling?.textContent ?? '').match(valueOnly);
          if (adjacent) {
            addCount(adjacent[1]);
            break;
          }
        }
      }
    }

    if (counts.size !== 1) return null;
    const [count] = counts;
    return Number.isSafeInteger(count) ? count : null;
  }

  let lastRequest = 0;
  class StopCollection extends Error {}

  async function readPage(url) {
    const delay = 400 - (Date.now() - lastRequest);
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    if (controller.signal.aborted) throw new StopCollection('集計を中止しました。');
    lastRequest = Date.now();
    const timeout = new AbortController();
    const abort = () => timeout.abort();
    controller.signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 12000);
    try {
      const response = await fetch(url.href, {
        method: 'GET',
        credentials: 'same-origin',
        redirect: 'manual',
        signal: timeout.signal
      });
      if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
        throw new StopCollection('ログイン状態を確認できません。ログインし直してからお試しください。');
      }
      if (response.status === 429 || response.status === 503) {
        throw new StopCollection('サイトが混み合っているため、取得を中断しました。');
      }
      if (!response.ok) throw new Error('HTTP ' + response.status);

      // Template contents are inert, including scripts and linked images.
      const template = document.createElement('template');
      template.innerHTML = await response.text();
      const root = template.content;
      if (root.querySelector('form[action*="login"], input[type="password"]')) {
        throw new StopCollection('ログイン画面が返されました。ログインし直してからお試しください。');
      }
      return root;
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', abort);
    }
  }

  const songs = new Map();
  const totalsByLevel = [0, 0, 0, 0, 0];
  let counted = 0;
  let zeroFromList = 0;
  let listPages = 0;
  let missingList = 0;
  let missingDetails = 0;
  let stopped = '';
  let targetCharts = 0;
  const detailOnly = current.pathname === detailPath && chartFromURL(current);
  const fromList = current.pathname === listPath;
  const charts = new Map();
  if (current.searchParams.has('taiko_no') || current.pathname.includes('login')) {
    status.textContent = wrongPage;
    return;
  }
  if (!detailOnly) {
    status.textContent = '再開用データを確認しています…';
    try {
      const profile = await readPage(new URL('/mypage_top.php', origin));
      const card = profile.querySelector('#mydon_area')?.textContent.match(/太鼓番\s*[:：]\s*(\d{12})(?!\d)/)?.[1];
      if (card) {
        storageKey = 'donder-credit.v3.' + card;
        const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
        if (saved && Date.now() - saved.savedAt < 86400000) {
          cache = new Map(saved.entries.filter(([key, value]) =>
            /^\d+\/[1-5]$/.test(key) && Number.isSafeInteger(value?.count) && value.count >= 0 && typeof value.name === 'string'));
          savedAt = saved.savedAt;
        } else {
          cache = new Map();
          sessionStorage.removeItem(storageKey);
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof StopCollection) {
        status.textContent = error.message;
        return;
      }
      storageKey = '';
    }
  }
  status.textContent = detailOnly ? '表示中の1譜面を確認します。全曲の集計は個人プレイ成績の曲一覧で実行してください。' : '集計する難易度を選んでください。';
  const settings = element('form', '');
  dialog.insertBefore(settings, close);
  const difficultyField = element('fieldset', '', settings);
  element('legend', '集計する難易度', difficultyField);
  const choices = levels.map((name, index) => {
    const label = element('label', '', difficultyField);
    label.style.cssText = 'display:inline-block;margin-right:.65rem';
    const box = element('input', '', label);
    box.type = 'checkbox';
    box.checked = !detailOnly || Number(detailOnly.level) === index + 1;
    box.disabled = !!detailOnly;
    label.append(' ' + name);
    return box;
  });
  const averageLabel = element('label', '1クレジットあたりの曲数（任意） ', element('p', '', settings));
  const averageInput = element('input', '', averageLabel);
  averageInput.type = 'number';
  averageInput.min = '1';
  averageInput.step = 'any';
  averageInput.placeholder = '例 3';
  averageInput.style.width = '5rem';
  let reset;
  if (cache.size && !detailOnly) {
    const label = element('label', '', element('p', '', settings));
    reset = element('input', '', label);
    reset.type = 'checkbox';
    label.append(' 保存した回数を消して最初から集計する');
    element('p', (savedAt ? new Date(savedAt).toLocaleString('ja-JP') + ' 開始・' : '') + format.format(cache.size) + '譜面を取得済みです。新しく遊んだ分を反映するには最初から集計してください。', settings);
  }
  if (!detailOnly) element('p', storageKey ? '同じタブ・同じ太鼓番で開始から24時間以内なら、再読み込み後も再開できます。' : '途中データはこのページを開いている間だけ再利用できます。', settings);
  const start = element('button', '集計開始', settings);
  start.type = 'submit';
  const selection = await new Promise(resolve => {
    controller.signal.addEventListener('abort', () => resolve(null), { once: true });
    settings.onsubmit = event => {
      event.preventDefault();
      const selected = new Set(choices.flatMap((box, index) => box.checked ? [String(index + 1)] : []));
      if (!selected.size) {
        status.textContent = '難易度を1つ以上選んでください。';
        return;
      }
      resolve({ selected, average: averageInput.valueAsNumber });
    };
  });
  if (!selection) return;
  if (reset?.checked) {
    cache.clear();
    savedAt = 0;
    dirty = true;
    saveProgress();
  }
  savedAt ||= Date.now();
  close.textContent = '中止して閉じる';
  settings.remove();
  status.textContent = '曲一覧を確認しています…';
  const failures = [];
  const progress = element('progress', '');
  dialog.insertBefore(progress, close);
  const stop = element('button', '中断して結果を見る');
  dialog.insertBefore(stop, close);
  stop.type = 'button';
  let interrupted = false;
  stop.onclick = () => {
    interrupted = true;
    stop.disabled = true;
    status.textContent = '取得中のページを処理して集計を中断します…';
  };

  function record(chart, count, name = '') {
    const song = songs.get(chart.song) ?? { id: chart.song, title: '', counts: [], total: 0 };
    song.title ||= chart.title || name;
    song.counts[Number(chart.level) - 1] = count;
    song.total += count;
    songs.set(chart.song, song);
    totalsByLevel[Number(chart.level) - 1] += count;
    counted++;
  }

  try {
    if (detailOnly) {
      targetCharts = 1;
      const count = playCount(document.body);
      if (count === null) missingDetails++;
      else record(detailOnly, count, songTitle(document));
    } else {
      if (current.pathname.includes('login')) throw new StopCollection(wrongPage);
      const currentGenre = fromList ? current.searchParams.get('genre') : null;
      const initialCharts = fromList ? chartsIn(document, current) : [];

      const listQueue = new Map();
      function enqueueList(url, root = null) {
        const address = new URL(url);
        address.hash = '';
        address.searchParams.sort();
        if (!listQueue.has(address.href)) listQueue.set(address.href, { address, root });
      }
      if (initialCharts.length) enqueueList(current, document);
      const onFirstPage = !['page', 'p', 'offset'].some(key => current.searchParams.has(key));
      for (let genre = 1; genre <= 8; genre++) {
        if (initialCharts.length && onFirstPage && String(genre) === currentGenre && current.searchParams.size === 1) continue;
        enqueueList(origin + listPath + '?genre=' + genre);
      }

      for (const { address, root } of listQueue.values()) {
        if (interrupted) break;
        if (listPages + missingList >= 100) throw new StopCollection('曲一覧の取得を100ページで中断しました。');
        status.textContent = '曲一覧を確認中… ' + (listPages + missingList + 1) + 'ページ目';
        try {
          const page = root ?? await readPage(address);
          const entries = root === document ? initialCharts : chartsIn(page, address);
          if (!entries.length) throw new Error('曲の成績リンクがありません');
          for (const chart of entries) {
            if (!selection.selected.has(chart.level)) continue;
            const key = chart.song + '/' + chart.level;
            const previous = charts.get(key);
            if (!previous || (previous.unplayed && !chart.unplayed)) charts.set(key, chart);
            else if (!previous.title && chart.title) previous.title = chart.title;
          }
          for (const link of page.querySelectorAll('a[href]')) {
            const next = sameSiteURL(link.getAttribute('href'), address);
            if (next?.pathname !== listPath) continue;
            const keys = [...next.searchParams.keys()];
            if (!keys.length) continue;
            if (!keys.every(key => ['genre', 'page', 'p', 'offset'].includes(key) && /^\d+$/.test(next.searchParams.get(key)))) continue;
            enqueueList(next);
          }
          listPages++;
        } catch (error) {
          if (error instanceof StopCollection || controller.signal.aborted) throw error;
          failures.push([address, '曲一覧 ' + address.search, error.message]);
          missingList++;
        }
      }

      targetCharts = charts.size;
      progress.max = Math.max(targetCharts, 1);
      let consecutiveFailures = 0;
      for (const [key, chart] of charts) {
        progress.value = counted + missingDetails + zeroFromList;
        if (chart.unplayed) {
          zeroFromList++;
          continue;
        }
        const saved = cache.get(key);
        if (saved) {
          record(chart, saved.count, saved.name);
          continue;
        }
        if (interrupted) continue;
        status.textContent = '成績詳細を取得中… ' + format.format(counted + missingDetails + zeroFromList + 1) + ' / ' + format.format(targetCharts) + '譜面';
        try {
          const root = await readPage(chart.address);
          const level = root.querySelector('.level')?.getAttribute('src')?.match(/level_icon_([1-5])_/)?.[1];
          if (level && level !== chart.level) throw new Error('難易度が一致しません');
          const count = playCount(root);
          if (count === null) throw new Error('プレイ回数を確認できません');
          const name = chart.title || songTitle(root);
          record(chart, count, name);
          cache.set(key, { count, name });
          dirty = true;
          if (cache.size % 10 === 0) saveProgress();
          consecutiveFailures = 0;
        } catch (error) {
          if (error instanceof StopCollection || controller.signal.aborted) throw error;
          failures.push([chart.address, (chart.title || '曲番号 ' + chart.song) + '・' + levels[chart.level - 1], error.message]);
          missingDetails++;
          consecutiveFailures++;
          if (consecutiveFailures >= 5) {
            throw new StopCollection('5件続けてプレイ回数を確認できなかったため、取得を中断しました。');
          }
        }
      }
    }
    if (interrupted) stopped = '取得を中断しました。このページで再実行すると取得済みの譜面から再開できます。';
  } catch (error) {
    if (controller.signal.aborted) return;
    stopped = error instanceof StopCollection ? error.message : '集計中にエラーが発生しました。';
  }

  if (controller.signal.aborted) return;
  saveProgress();
  progress.remove();
  stop.remove();
  close.textContent = '閉じる';
  const unprocessed = Math.max(targetCharts, charts.size) - counted - missingDetails - zeroFromList;
  if (!counted && (!zeroFromList || stopped || missingDetails || missingList)) {
    status.textContent = stopped || 'プレイ回数を読み取れませんでした。個人プレイ成績の画面を確認してください。';
  } else {
    const partial = !!(stopped || missingList || missingDetails || unprocessed);
    status.textContent = detailOnly ? '表示中の譜面のみの集計です。' :
      partial ? '取得できた範囲の集計です。' : '曲一覧で確認できた範囲の集計です。';
    const total = totalsByLevel.reduce((sum, count) => sum + count, 0);
    const played = [...songs.values()].filter(song => song.total > 0).sort((left, right) => right.total - left.total);
    const totalLine = element('p', '', results);
    element('strong', '合計 ' + format.format(total) + 'プレイ', totalLine);
    totalLine.append('プレイした曲 ' + format.format(played.length) + '曲');

    const estimates = element('ul', '', results);
    const assumptions = new Set([2, 3, 4]);
    if (Number.isFinite(selection.average) && selection.average >= 1) assumptions.add(selection.average);
    for (const perCredit of assumptions) {
      element('li', '1クレジット ' + perCredit + '曲の場合　約 ' + format.format(Math.ceil(total / perCredit)) + 'クレジット', estimates);
    }
    element('p', '合計プレイ回数を1クレジットあたりの曲数で割り、切り上げています。途中終了や一覧に残っていないプレイによって、実際のクレジット数と差が出ます。', results);
    if (stopped) element('p', stopped, results);

    const breakdown = element('ul', '', results);
    for (const level of selection.selected) {
      const index = Number(level) - 1;
      element('li', levels[index] + '　' + format.format(totalsByLevel[index]) + 'プレイ', breakdown);
    }
    if (played.length) {
      const top = element('details', '', results);
      element('summary', 'よく遊んだ曲 TOP30', top);
      const rankings = element('ol', '', top);
      for (const song of played.slice(0, 30)) {
        element('li', (song.title || '曲番号 ' + song.id) + '　' + format.format(song.total) + 'プレイ', rankings);
      }
      const csv = element('a', '曲別の集計をCSVで保存', element('p', '', results));
      const quote = value => {
        const title = /^[=+@-]/.test(value.trimStart()) ? "'" + value : value;
        return '"' + title.replaceAll('"', '""') + '"';
      };
      const rows = [['曲番号', '曲名', ...levels, '合計'].join(',')];
      for (const song of played) {
        rows.push([song.id, quote(song.title), ...levels.map((_, index) => song.counts[index] ?? ''), song.total].join(','));
      }
      csvURL = URL.createObjectURL(new Blob(['\ufeff', rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
      csv.href = csvURL;
      csv.download = 'donder_playcount.csv';
    }
  }

  if (failures.length) {
    const details = element('details', '', results);
    element('summary', '取得できなかったページ ' + failures.length + '件', details);
    const list = element('ul', '', details);
    for (const [url, name, reason] of failures) {
      const item = element('li', '', list);
      const link = element('a', name, item);
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener';
      item.append('　' + reason);
    }
  }
  if (!detailOnly && (listPages || missingList || charts.size)) {
    element('p', '曲一覧 ' + listPages + 'ページ取得・' + missingList + 'ページ取得失敗。譜面 ' +
      format.format(counted) + '件取得・' + format.format(zeroFromList) + '件は一覧で未プレイ・' +
      format.format(missingDetails) + '件取得失敗・' + format.format(unprocessed) + '件未処理。', results);
  }
  dialog.scrollTop = 0;
})().catch(error => {
  alert('クレジット集計を起動・実行できませんでした。' + error.message);
});
