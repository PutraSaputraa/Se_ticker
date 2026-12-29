import { watchlistCategories } from '../../../src/watchlist.js';
import { myouiMoney, myouiNumber } from '../../../src/myouiFormat.js';

const icons = { positive: '🟢', negative: '🔴', warning: '🟡', neutral: '⚪' };
const signTone = (value) => value == null ? 'neutral' : value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
const clean = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f*_~\x60]/g, ' ').replace(/\s{2,}/g, ' ').trim();
const watchLabels = {
  breakout: ['Breakout', 'Breakout', 'positive'],
  near: ['Mendekati', 'Waiting for confirmation', 'warning'],
  none: ['Menunggu', 'Waiting', 'neutral'],
  unavailable: ['Data belum tersedia', 'Data unavailable', 'neutral'],
};
const stockStatuses = {
  breakout: ['Breakout base', 'Base breakout'], 'menembus-tanpa-base': ['Tembus resistance tanpa base ketat', 'Above resistance without a tight base'],
  mendekati: ['Mendekati resistance', 'Near resistance'], menunggu: ['Menunggu', 'Waiting'],
};
const ruleNames = [
  'Price above MA150 & MA200', 'MA150 above MA200', 'MA200 above its value 20 sessions ago',
  'MA50 above MA150 & MA200', 'Price above MA50', 'At least 30% above the 52-week low',
  'Within 25% of the 52-week high', 'RS Rating ≥70',
];

function writer(language) {
  const en = language === 'en';
  const l = (id, english) => en ? english : id;
  const unavailable = l('Belum tersedia', 'Unavailable');
  const n = (value) => Number.isFinite(value)
    ? myouiNumber(value, language, 0, Math.abs(value) < 0.01 ? 4 : 2)
    : unavailable;
  const pct = (value) => Number.isFinite(value) ? n(value) + '%' : unavailable;
  const signed = (value) => Number.isFinite(value) ? (value > 0 ? '+' : '') + pct(value) : unavailable;
  const money = (value, currency = 'USD') => myouiMoney(value, currency, language);
  const when = (date, timestamp) => Number.isFinite(timestamp) && timestamp > 0
    ? new Intl.DateTimeFormat(en ? 'en-GB' : 'id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })
      .format(timestamp * 1000) + ' WIB' : date || unavailable;
  const label = (item) => item.name && item.name !== item.symbol ? item.symbol + ' (' + clean(item.name) + ')' : item.symbol;
  const watchStatus = (key) => watchLabels[key ?? 'unavailable'][en ? 1 : 0];
  const rule = (item, i) => en ? ruleNames[i] ?? item.label : item.label;
  return { en, l, n, pct, signed, money, when, label, watchStatus, rule, unavailable };
}

const section = (title, lines = [], tone = null) => ({ title, lines: lines.filter(Boolean), tone });
const item = (label, value) => label + ': ' + value;
const finiteItem = (label, value, format) => Number.isFinite(value) ? item(label, format(value)) : null;
const range = (period) => period && (period.from === period.to ? period.from : period.from + ' s.d. ' + period.to);

function stockQuoteLine({ quote, reference, currency }, f) {
  const price = quote?.price ?? reference?.close;
  const time = Number.isFinite(price) ? ' · ' + f.when(quote?.date ?? reference?.date, quote?.timestamp) : '';
  return item(quote ? f.l('Kuotasi', 'Quote') : f.l('Penutupan', 'Close'), f.money(price, quote?.currency ?? currency) + time);
}

function stockOverview(stock, f, sections) {
  const { l, n, money } = f;
  const { current, levels, reference, quote, currency } = stock;
  const status = stockStatuses[levels?.status]?.[f.en ? 1 : 0];
  const price = quote?.price ?? reference?.close;
  const session = reference?.date ?? current?.date;
  const stage = current ? current.passed + '/8' + (current.missing ? ' · ' + current.missing + l(' data belum tersedia', ' unavailable') : '') : null;
  const sameSession = stage && current.date === session;
  const priceLevels = [
    finiteItem('Buy Trigger', levels?.buyTrigger, (value) => money(value, currency)),
    finiteItem('Resistance', levels?.resistance50, (value) => money(value, currency)),
  ].filter(Boolean);
  sections.push(section('', [
    stockQuoteLine(stock, f),
    session && item(l('Sesi teknikal', 'Technical session'), session + (sameSession ? ' · Stage 2 ' + stage : '')),
    stage && !sameSession && item('Stage 2', stage + ' · ' + current.date),
    finiteItem(l('Volume relatif pivot', 'Pivot relative volume'), levels?.pivot?.rvol, (value) => n(value) + '×'),
    priceLevels.length ? priceLevels.join(' · ') : null,
    stock.marketState === 'CLOSED' && l('Bursa dilaporkan tutup oleh sumber kuotasi.', 'The quote source reports the market closed.'),
    stock.quoteDelayMinutes > 0 && l('Sumber menandai kuotasi sebagai tertunda.', 'The source marks the quote as delayed.'),
  ]));
  const lead = !Number.isFinite(price) ? l('Harga ticker belum tersedia.', 'The ticker price is unavailable.')
    : status ? item(l('Status teknikal', 'Technical status'), status) : null;
  return { title: f.label(stock), lead };
}

function comparisonExplanation(ctx, intent, f, sections) {
  const { stocks, comparison } = ctx;
  const { l, n } = f;
  const focus = stocks.find(({ symbol }) => symbol === intent.comparisonSubject)
    ?? comparison?.leading ?? stocks[0];
  const peer = stocks.find(({ symbol }) => symbol === comparison?.leading?.symbol && symbol !== focus.symbol)
    ?? stocks.find(({ symbol }) => symbol !== focus.symbol);
  if (!peer) return null;

  const pair = (format) => [focus, peer].map((stock) => stock.symbol + ' ' + format(stock)).join(' · ');
  const stage = ({ current }) => current
    ? current.passed + '/8' + (current.missing ? ' (' + current.missing + l(' data belum tersedia)', ' unavailable)') : '')
    : f.unavailable;
  sections.push(section('', [
    item('Stage 2', pair(stage)),
    item('RS Rating', pair(({ current }) => n(current?.rsRating))),
    item(l('Volume relatif pivot', 'Pivot relative volume'), pair(({ levels }) => Number.isFinite(levels?.pivot?.rvol)
      ? n(levels.pivot.rvol) + '×' : f.unavailable)),
    item(l('Status teknikal', 'Technical status'), pair(({ levels }) => stockStatuses[levels?.status]?.[f.en ? 1 : 0] ?? f.unavailable)),
  ]));
  let lead = comparison?.leading
    ? comparison.leading.symbol + l(' memiliki konfirmasi teknikal lebih lengkap pada perbandingan ini.', ' has stronger technical confirmation in this comparison.')
    : l('Data sesi acuan belum memberi keunggulan teknikal yang jelas bagi ' + focus.symbol + ' dibanding ' + peer.symbol + '.',
      'The session data does not establish a clear technical lead for ' + focus.symbol + ' over ' + peer.symbol + '.');
  const focusRs = focus.current?.rsRating;
  const peerRs = peer.current?.rsRating;
  if (comparison && !comparison.leading && Number.isFinite(focusRs) && Number.isFinite(peerRs) && focusRs !== peerRs) {
    const strongerRs = focusRs > peerRs ? focus : peer;
    lead = strongerRs.symbol + l(' memiliki RS Rating lebih tinggi. ', ' has the higher RS Rating. ') + lead;
  }
  return { title: l('Alasan penilaian ' + focus.symbol, 'Why ' + focus.symbol), lead };
}

function stocksMessage(ctx, intent, f, sections) {
  const { l, n, money, pct, signed, label, rule, unavailable } = f;
  const { stocks } = ctx;
  const single = stocks.length === 1;
  if (single && !intent.aspect && !intent.why && !intent.more && !intent.personalGuidance
    && !/\b(?:pasti|jamin|guarantee|sure)\b/i.test(ctx.question)) return stockOverview(stocks[0], f, sections);
  if (!single && intent.view === 'comparison' && (intent.comparisonSubject || (intent.why && !intent.aspect))) {
    const explanation = comparisonExplanation(ctx, intent, f, sections);
    if (explanation) return explanation;
  }
  const title = intent.aspect === 'stage2' ? l('Analisis Stage 2', 'Stage 2 analysis') : single ? label(stocks[0]) : l('Perbandingan saham', 'Stock comparison');
  const compact = single && intent.aspect === 'price';
  const showRules = intent.aspect === 'stage2' && (intent.why || intent.more || single);
  for (const stock of stocks) {
    const { quote, current, currency, levels, reference, alternate, fundamentals } = stock;
    const price = quote?.price ?? reference?.close;
    const quick = [
      stockQuoteLine(stock, f),
      Number.isFinite(reference?.changePct) && !compact && item(l('Perubahan sesi acuan', 'Session change'), signed(reference.changePct)),
      stock.marketState === 'CLOSED' && l('Bursa dilaporkan tutup oleh sumber kuotasi.', 'The quote source reports the market closed.'),
      stock.quoteDelayMinutes > 0 && l('Sumber menandai kuotasi ini sebagai tertunda.', 'The source marks this quote as delayed.'),
      !compact && item('Stage 2', current ? current.passed + '/8 ' + l('lolos', 'passed') + ' · ' + current.failed + ' '
        + l('gagal', 'failed') + ' · ' + current.missing + ' ' + l('belum tersedia', 'unavailable') + ' · ' + current.date : unavailable),
      !compact && current?.rsRating != null && item('RS Rating', n(current.rsRating) + ' · '
        + l('sampel Scanner', 'Scanner sample') + (stock.trendSampleDate ? ' ' + stock.trendSampleDate : '')),
      !compact && levels?.status && item(l('Status', 'Status'), stockStatuses[levels.status]?.[f.en ? 1 : 0] ?? levels.status),
      !compact && finiteItem(l('Volume relatif pivot', 'Pivot relative volume'), levels?.pivot?.rvol, (value) => n(value) + '×'),
    ];
    if (showRules && current) {
      quick.push(...current.rules.map((row, index) => (icons[row.status === 'pass' ? 'positive' : row.status === 'fail' ? 'negative' : 'neutral'])
        + ' ' + rule(row, index)));
      const missing = current.rules.filter(({ status }) => status === 'missing');
      if (missing.length) quick.push(l('Kriteria yang datanya kosong masih menunggu evaluasi.', 'Criteria with missing data await evaluation.'));
    }
    const ohlc = ['weekly', 'monthly'].includes(intent.timeframe) ? alternate : reference;
    if (intent.aspect === 'ohlcv') {
      quick.push(item(l('Sesi OHLCV', 'OHLCV session'), ohlc?.date ?? unavailable));
      if (ohlc?.date) quick.push(...[
        [l('Buka', 'Open'), ohlc.open], [l('Tertinggi', 'High'), ohlc.high],
        [l('Terendah', 'Low'), ohlc.low], [l('Tutup', 'Close'), ohlc.close],
      ].map(([key, value]) => item(key, money(value, currency))), item(l('Volume', 'Volume'), n(ohlc.volume)));
      if (intent.timeframe && intent.timeframe !== 'daily') quick.push(l('Level trading dan Stage 2 memakai sesi harian.', 'Trading levels and Stage 2 use daily sessions.'));
    }
    sections.push(section(single ? '' : label(stock), quick));
    if (levels && (!intent.aspect || ['technical', 'ohlcv'].includes(intent.aspect) || intent.why) && (single || intent.more)) {
      const gap = (level) => level > 0 && Number.isFinite(price) && (!quote || quote.currency === currency)
        ? (price / level - 1) * 100 : null;
      sections.push(section(l('Level trading', 'Trading levels'), [
        item('Buy Trigger', money(levels.buyTrigger, currency)), item('Sell Trigger', money(levels.sellTrigger, currency)),
        item(l('Stop-loss acuan', 'Reference stop-loss'), money(levels.stop, currency)),
        item(l('Target acuan', 'Reference target'), money(levels.target, currency)),
        item(l('Resistance 50 sesi', '50-session resistance'), money(levels.resistance50, currency)),
        current && [current.ma50, current.ma150, current.ma200].some(Number.isFinite)
          && item('MA50 / MA150 / MA200', [current.ma50, current.ma150, current.ma200].map((value) => money(value, currency)).join(' / ')),
        ...(!single ? [] : [item('Pivot', money(levels.pivot?.pivot, currency)),
          finiteItem(l('Jarak kuotasi dari Buy Trigger', 'Quote distance from Buy Trigger'), gap(levels.buyTrigger), signed),
          finiteItem(l('Jarak dari pivot', 'Distance from pivot'), gap(levels.pivot?.pivot), signed),
          levels.vcp && item('VCP', levels.vcp.forming ? l('Terbentuk', 'Formed') : l('Belum terbentuk', 'Still unconfirmed')),
          levels.vcp?.depths?.length > 0 && item(l('Kedalaman kontraksi', 'Contraction depths'), levels.vcp.depths.map(pct).join(' → ')),
          finiteItem(l('Penyusutan volume', 'Volume dry-up'), levels.vcp?.vdu, (value) => n(value) + '×'),
          levels.breakoutVolumeConfirmed === null ? l('Konfirmasi volume breakout belum dapat dinilai.', 'Breakout volume confirmation is unavailable.')
            : levels.breakoutVolumeConfirmed ? l('Rasio volume memenuhi ambang Scan Matematis.', 'Volume ratio meets the Mathematical Scan threshold.')
              : l('Rasio volume di bawah ambang Scan Matematis.', 'Volume ratio is below the Mathematical Scan threshold.')]),
      ]));
    }
    if (fundamentals) {
      const { eps, revenue } = fundamentals;
      sections.push(section(l('Fundamental', 'Fundamentals'), [
        item(l('EPS kuartalan', 'Quarterly EPS'), eps ? money(eps.value, eps.currency) + ' (' + eps.date + ')' : unavailable),
        finiteItem('QoQ', eps?.growthPct, signed),
        item(l('Pendapatan tahunan', 'Annual revenue'), revenue ? money(revenue.value, revenue.currency) + ' (' + revenue.date + ')' : unavailable),
        finiteItem('YoY', revenue?.growthPct, signed),
      ]));
    }
  }
  let lead = null;
  const available = stocks.filter(({ reference, quote }) => reference?.date || quote?.price);
  if (!available.length && !ctx.sources.length) lead = l('Harga atau riwayat ticker belum dapat dimuat untuk permintaan ini.', 'Quotes or price history could not be loaded for this request.');
  if (intent.aspect === 'news' && !ctx.sources.length) lead = l('Sumber berita yang dapat dirujuk belum tersedia.', 'No citable news source is currently available.');
  const compared = ctx.comparison;
  if (compared && stocks.length > 1) {
    lead = compared.leading ? label(compared.leading) + l(' memiliki konfirmasi teknikal yang lebih lengkap dari data yang tersedia.',
      ' has stronger technical confirmation in the available data.') : l('Data yang tersedia belum memberi keunggulan teknikal yang jelas.', 'The available data does not establish a clear technical lead.');
    if (compared.leading) sections.push(section(l('Pertimbangan', 'What stands out'), [
      compared.leading.current && item('Stage 2', compared.leading.current.passed + '/8'),
      compared.leading.levels?.pivot?.rvolOk && l('Volume relatif memenuhi ambang pivot.', 'Relative volume meets the pivot threshold.'),
      compared.leading.levels?.pivot?.chaseOk === false && l('Jarak dari pivot melampaui ambang ekstensi Minervini.', 'The distance from pivot exceeds the Minervini extension threshold.'),
      l('Bandingkan juga jarak entry dan stop-loss sebelum menilai risiko.', 'Check entry and stop-loss distances when assessing risk.'),
    ]));
  }
  if ((currentFullScore(stocks) || /\b8\/8\b/.test(ctx.question)) && /\b(?:pasti|jamin|guarantee|sure)\b/i.test(ctx.question)) {
    lead = l('Skor 8/8 mengukur kriteria tren. Harga masih bisa turun setelah seluruh kriteria terpenuhi.',
      'An 8/8 score measures trend criteria. Price can still fall after all criteria pass.');
  }
  return { title, lead, compact };
}

function currentFullScore(stocks) {
  return stocks.some(({ current }) => current?.passed === 8);
}

function watchlistPriority(stock, priority, f) {
  if (!stock || !priority?.factor || priority.symbol !== stock.symbol) return null;
  const { l, n, signed, watchStatus } = f;
  const { factor, leads, peer } = priority;
  const metrics = {
    stage: [l('Stage 2 yang lolos', 'Stage 2 criteria passed'), ({ current }) => current ? current.passed + '/8' : f.unavailable],
    coverage: [l('Kriteria Stage 2 dengan data tersedia', 'Stage 2 criteria with data'), ({ current }) => current ? n(8 - current.missing) + '/8' : f.unavailable],
    rs: ['RS Rating', ({ current }) => n(current?.rsRating)],
    distance: [l('Jarak harga pantauan', 'Distance to watch level'), ({ watch }) => signed(watch.distancePct)],
    volume: [l('Volume sesi acuan', 'Session volume'), ({ watch }) => Number.isFinite(watch.dayVolumeRatio) ? n(watch.dayVolumeRatio) + '×' : f.unavailable],
    rating: [l('Bintang yang kamu beri', 'Your star rating'), ({ watch }) => n(watch.rating)],
  };
  const first = leads ? stock : peer;
  const second = leads ? peer : stock;
  if (factor === 'signals') {
    if (first.watch.status === 'breakout' && second.watch.status !== 'breakout') {
      return first.symbol + l(' menempati urutan lebih atas karena penutupan dan volume memenuhi aturan breakout Pantauan.',
        ' ranks higher because the close and volume meet the Watchlist breakout rules.');
    }
    const checks = ({ watch, levels }) => [
      watchStatus(watch.status),
      watch.volumePass === true && l('volume Pantauan memenuhi ambang', 'Watchlist volume met the threshold'),
      levels?.pivot?.breakout && levels.pivot.rvolOk && l('breakout pivot terkonfirmasi volume', 'pivot breakout confirmed by volume'),
      levels?.resistanceBroken && levels.breakoutVolumeConfirmed && l('Scan Matematis terkonfirmasi', 'Mathematical Scan confirmed'),
      levels?.pivot?.chaseOk === false && l('harga melewati batas jarak pivot', 'price exceeded the pivot distance limit'),
    ].filter(Boolean).join(', ');
    return first.symbol + ' (' + checks(first) + ')' + l(' berada di atas ', ' ranks ahead of ') + second.symbol + ' (' + checks(second) + ').';
  }
  const metric = metrics[factor];
  if (!metric) return null;
  const [name, format] = metric;
  return first.symbol + l(' berada di atas ', ' ranks ahead of ') + second.symbol + l(' berdasarkan ', ' on ')
    + name + ' (' + format(first) + ' / ' + format(second) + ').';
}

function watchlistMessage(ctx, intent, f, sections) {
  const { l, n, label, money, signed, when, watchStatus } = f;
  const { watchlist, stocks } = ctx;
  const title = l('Watchlist Insight', 'Watchlist insight');
  if (intent.priceNear) sections.push(section('', [
    l('Filter jarak mencakup penutupan hingga 3% di bawah harga pantauan.', 'The distance filter covers closes within 3% below the watch level.'),
  ]));
  if (!watchlist.total) return { title, lead: l('Pantauan akunmu masih kosong.', 'Your watchlist is empty.') };
  if (!watchlist.matchCount) return { title, lead: watchlist.checked || watchlist.withTrend
    ? l('Belum ada ticker yang memenuhi filter pada data yang berhasil diperiksa.', 'No tickers match the filters in the data checked.')
    : l('Harga dan indikator pantauan belum dapat dimuat.', 'Watchlist quotes and indicators could not be loaded.') };
  const leading = stocks[0];
  const why = intent.why && stocks.length === 1;
  const filtered = intent.symbols.length || intent.status || intent.stars || intent.category || intent.stageMin !== null
    || intent.market || intent.priceNear || intent.volume || intent.change;
  const priority = watchlistPriority(leading, watchlist.priority, f);
  for (const stock of stocks) {
    const { current, reference, watch, levels } = stock;
    const stage = current ? current.passed + '/8' + (current.missing ? ' · ' + current.missing + l(' belum tersedia', ' unavailable') : '') : f.unavailable;
    const volume = Number.isFinite(watch.dayVolumeRatio) ? n(watch.dayVolumeRatio) + '×' : f.unavailable;
    const status = icons[watchLabels[watch.status][2]] + ' ' + watchStatus(watch.status);
    const expanded = why || intent.more;
    const metrics = expanded ? [
      item('Stage 2', stage),
      item(l('Volume sesi acuan', 'Session volume'), Number.isFinite(watch.dayVolumeRatio) ? volume + ' ' + l('rata-rata 50 sesi', '50-session average') : volume),
      item(l('Status Pantauan', 'Watchlist status'), status),
      finiteItem('RS Rating', current?.rsRating, n),
    ] : ['Stage 2 ' + stage + ' · ' + item(l('Volume', 'Volume'), volume) + ' · ' + status];
    const details = [
      item(l('Penutupan', 'Close'), money(reference?.close, stock.currency) + (reference?.date ? ' · ' + when(reference.date) : '')),
      ...metrics,
      finiteItem(l('Jarak dari harga pantauan', 'Distance from watch level'), watch.distancePct, signed),
      (intent.category || intent.more) && watch.categories.length > 0 && item(l('Kategori', 'Category'), watch.categories.map((key) => {
        const name = watchlistCategories[key];
        return f.en && key === 'consolidation' ? 'Consolidation' : f.en && key === 'quantitative' ? 'Quantitative' : name;
      }).join(', ')),
      (intent.stars || intent.more) && finiteItem(l('Bintang', 'Stars'), watch.rating, n),
      intent.notes && watch.notes && item(l('Catatan', 'Notes'), clean(watch.notes).slice(0, 230)),
      intent.change && stock.previous && item(l('Stage 2 sesi sebelumnya', 'Prior session Stage 2'),
        stock.previous.passed + '/8 · ' + stock.previous.date),
      intent.change && stock.previousWatch && item(l('Status sesi sebelumnya dengan level pantauan saat ini', 'Prior session status at the current watch level'),
        watchStatus(stock.previousWatch.status)),
    ];
    if (expanded) {
      if (watch.status === 'breakout') details.push(l('Harga tutup melewati harga pantauan dan salah satu dari dua sesi lolos ambang volume 1,4×.',
        'The close is above the watch level and at least one of the last two sessions passed the 1.4× volume threshold.'));
      else if (watch.status === 'near') details.push(watch.volumePass
        ? l('Volume memenuhi ambang, sementara harga tutup masih di bawah atau sama dengan harga pantauan.', 'Volume passed, while the close remains at or below the watch level.')
        : l('Harga tutup melewati harga pantauan. Konfirmasi volume masih dibutuhkan.', 'The close exceeded the watch level. Volume confirmation is still needed.'));
      else if (watch.status === 'none' && !(watch.priceToWatch > 0)) details.push(l('Harga pantauan perlu diisi untuk menguji breakout.', 'Set a watch price to evaluate a breakout.'));
      if (levels?.pivot?.chaseOk === false) details.push(l('Harga tutup melampaui ambang jarak dari pivot Minervini.', 'The close exceeds the Minervini pivot extension threshold.'));
      if (current?.missing > 0) details.push(l('Sebagian kriteria Stage 2 masih menunggu data.', 'Some Stage 2 criteria still need data.'));
    }
    sections.push(section(label(stock), details));
  }
  if (watchlist.checked < watchlist.total) sections.push(section('', [
    n(watchlist.checked) + '/' + n(watchlist.total) + l(' ticker memiliki sesi harga yang bisa diperiksa.',
      ' tickers have a usable price session.'),
    n(watchlist.volumeChecked) + '/' + n(watchlist.total) + l(' ticker dapat diuji terhadap ambang volume.',
      ' tickers can be checked against the volume threshold.'),
  ]));
  if (why) return { title: l('Alasan penilaian ' + leading.symbol, 'Why ' + leading.symbol), lead: priority };
  const lead = filtered ? n(watchlist.matchCount) + l(' ticker memenuhi filter.', ' tickers match the filters.')
    : [
      watchlist.fullStage2 > 0 ? n(watchlist.fullStage2) + l(' ticker memenuhi 8/8 Stage 2.', ' tickers meet all 8 Stage 2 criteria.')
        : n(watchlist.total) + l(' ticker ada dalam Pantauan.', ' tickers are on your Watchlist.'),
      watchlist.breakouts > 0 ? n(watchlist.breakouts) + l(' ticker sudah breakout menurut aturan Pantauan.', ' tickers have a Watchlist breakout.')
        : l('Data sesi yang tersedia belum menunjukkan breakout Pantauan.', 'The available sessions show no Watchlist breakout.'),
    ].join(' ');
  if (!filtered && priority) sections.push(section(l('Pertimbangan urutan', 'What drives the ranking'), [priority]));
  const shown = watchlist.matchCount > stocks.length ? l(' Ditampilkan ', ' Showing ') + n(stocks.length) + l(' hasil teratas.', ' top results.') : '';
  return { title, lead: lead + shown };
}

function portfolioMessage(ctx, intent, f, sections) {
  const { portfolio } = ctx;
  const { l, label, money, pct, signed, when, n } = f;
  const title = intent.stop ? l('Risiko posisi', 'Position risk') : l('Ringkasan portofolio', 'Portfolio overview');
  if (!portfolio.openPositions) return { title, lead: l('Belum ada posisi terbuka yang cocok dengan permintaanmu.', 'No open positions match your request.') };
  const rows = portfolio.rows.filter((row) => !intent.stop || row.stopDistancePct !== null);
  if (intent.stop) {
    const near = rows.filter(({ stopDistancePct }) => stopDistancePct >= 0 && stopDistancePct <= 2).length;
    const crossed = rows.filter(({ stopDistancePct }) => stopDistancePct < 0).length;
    sections.push(section('', [
      item(l('Mendekati SL (≤2%)', 'Within 2% of stop'), n(near)), item(l('Melewati SL', 'Through stop'), n(crossed)),
      item(l('Posisi dengan jarak SL yang dapat dihitung', 'Positions with measurable stop distance'), n(rows.length) + '/' + n(portfolio.openPositions)),
    ]));
  } else {
    sections.push(section('', [
      item(l('Ekuitas tercatat', 'Book equity'), money(portfolio.walletEquityUsd)),
      finiteItem(l('Estimasi ekuitas dengan PnL berjalan posisi Wallet', 'Estimated equity with Wallet positions marked'), portfolio.markedEquityUsd, money),
      item(l('Saldo tersedia', 'Available balance'), money(portfolio.availableUsd)),
      item(l('Dana di posisi', 'Funds allocated'), money(portfolio.allocatedUsd)),
      item(l('Posisi dinilai', 'Positions valued'), n(portfolio.valuedPositions) + '/' + n(portfolio.openPositions)),
      item(l('Eksposur bruto awal', 'Initial gross exposure'), money(portfolio.grossExposureUsd)),
      portfolio.exposureCount > 0 && item('Long / Short', money(portfolio.longExposureUsd) + ' / ' + money(portfolio.shortExposureUsd)),
      item('Spot / Futures', n(portfolio.spotCount) + ' / ' + n(portfolio.futuresCount)),
      ...portfolio.realized.map(({ netProfit, currency }) => item(l('PnL terealisasi', 'Realized PnL') + ' ' + currency, money(netProfit, currency))),
    ]));
  }
  for (const row of rows.slice(0, intent.more ? 7 : 5)) {
    sections.push(section(label(row) + ' · ' + row.side.toUpperCase() + ' ' + row.type.toUpperCase(), [
      item(l('PnL berjalan', 'Unrealized PnL'), icons[signTone(row.pnlUsd)] + ' ' + money(row.pnlUsd)
        + (row.pnlPct != null ? ' (' + signed(row.pnlPct) + ')' : '')),
      intent.stop && item(l('Harga masuk', 'Entry'), money(row.entry, row.quoteCurrency)),
      row.quote != null && item(l('Kuotasi', 'Quote'), money(row.quote, row.quoteCurrency) + ' · ' + when(row.quoteDate, row.quoteTimestamp)),
      row.stopLoss && item('Stop-loss', money(row.stopLoss, row.quoteCurrency)),
      finiteItem(l('Jarak ke SL', 'Distance to stop'), row.stopDistancePct, signed),
      row.type === 'futures' && item('Margin / Leverage', money(row.capitalUsd) + ' / ' + n(row.leverage) + '×'),
    ]));
  }
  if (!intent.stop) {
    const big = portfolio.concentratedIssuers[0];
    sections.push(section(l('💡 Myoui Insight', '💡 Myoui insight'), [
      portfolio.strongest && item(l('Kontributor untung terbesar', 'Largest profit contributor'),
        label(portfolio.strongest) + ' · ' + money(portfolio.strongest.pnl)),
      portfolio.weakest && item(l('Kontributor rugi terbesar', 'Largest loss contributor'),
        label(portfolio.weakest) + ' · ' + money(portfolio.weakest.pnl)),
      big && item(l('Eksposur emiten terbesar', 'Largest issuer exposure'), label(big) + ' · ' + pct(big.sharePct)),
    ]));
  }
  return {
    title, lead: intent.stop ? (rows.length && rows[0].stopDistancePct <= 2 ? label(rows[0]) + (rows[0].stopDistancePct < 0
      ? l(' sudah melewati level stop-loss berdasarkan kuotasi yang terbaca.', ' is through its stop level in the available quote.')
      : l(' paling dekat dengan stop-loss.', ' is closest to its stop-loss.'))
      : l('Periksa jarak stop-loss dari kuotasi yang tersedia.', 'Review stop distances from the available quotes.'))
      : icons[signTone(portfolio.pnlUsd)] + ' ' + l('PnL berjalan', 'Unrealized PnL') + ' ' + money(portfolio.pnlUsd)
      + (portfolio.returnPct != null ? ' (' + signed(portfolio.returnPct) + ' ' + l('dari posisi yang dinilai', 'on valued positions') + ')' : ''),
  };
}

function setupsMessage(ctx, intent, f, sections) {
  const { setups } = ctx;
  const { l, label, money, pct, n, when } = f;
  const title = l('Trade Setup aktif', 'Active trade setups');
  if (!setups.count) {
    if (intent.symbols.length && setups.activated.length) {
      const found = setups.activated[0];
      return { title, lead: found.symbol + l(' sudah tercatat di Jurnal pada ', ' was recorded in the Journal on ') + found.date + '.' };
    }
    return { title, lead: l('Belum ada Trade Setup yang menunggu dalam cakupan ini.', 'There are no pending trade setups in this scope.') };
  }
  sections.push(section('', [
    item(l('Saldo tersedia', 'Available balance'), money(setups.availableUsd)),
    item(l('Dana untuk semua setup dalam cakupan', 'Funds for all setups in scope'), money(setups.totalUsd)),
    setups.shortfallUsd > 0 ? '⚠️ ' + l('Kekurangan jika terpicu bersamaan', 'Shortfall if triggered together') + ' ' + money(setups.shortfallUsd)
      : l('Saldo saat ini cukup untuk skenario semua setup dalam cakupan.', 'The current balance covers all setups in scope in this scenario.'),
  ]));
  for (const row of setups.rows.slice(0, intent.more ? 7 : 5)) {
    sections.push(section(label(row) + ' · ' + row.side.toUpperCase() + ' · ' + row.timeframe, [
      item(l('Kuotasi', 'Quote'), money(row.quotePrice, row.currency) + (row.quoteDate ? ' · ' + when(row.quoteDate, row.quoteTimestamp) : '')),
      item('Trigger', (row.triggerAbove ? '≥ ' : '≤ ') + money(row.limitPrice, row.currency)),
      row.triggered ? l('Syarat harga terpenuhi pada kuotasi yang terbaca.', 'The observed quote meets the price condition.')
        : finiteItem(l('Jarak ke pemicu', 'Distance to trigger'), row.distancePct, (value) => pct(Math.abs(value))),
      item(l('Dana posisi', 'Position funding'), money(row.positionUsd)),
      finiteItem(l('Estimasi risiko SL dari limit', 'Estimated stop risk from limit'), row.riskUsd, money),
      finiteItem(l('Imbal hasil terhadap risiko', 'Reward to risk'), row.rewardRatio, (value) => '1:' + n(value)),
      !row.sufficient && l('Saldo saat ini belum mencukupi setup ini.', 'The current balance is too low for this setup.'),
    ], row.triggered ? 'positive' : row.quotePrice !== null ? 'warning' : 'neutral'));
  }
  const closest = setups.rows[0];
  return { title, lead: n(setups.count) + l(' setup menunggu.', ' setups pending.')
    + (closest.quotePrice != null ? ' ' + label(closest) + (closest.triggered
      ? l(' memenuhi syarat harga.', ' meets the price condition.') : l(' paling dekat dengan pemicu.', ' is closest to the trigger.')) : '') };
}

function scannerMessage(ctx, intent, f, sections) {
  const { scanner } = ctx;
  const { l, label, n, money } = f;
  const title = intent.multi ? l('Scanner lintas sinyal', 'Multi-signal scanner') : l('Hasil Scanner', 'Scanner results');
  if (scanner.status === 'unsupported') return { title, lead: l('Kombinasi bursa, periode, dan metode ini belum didukung Pemindai.',
    'The scanner does not support this market, timeframe and method combination.') };
  if (['running', 'unavailable', 'failed'].includes(scanner.status)) {
    const lead = {
      running: l('Scanner harian masih berjalan.', 'The daily scanner is still running.'),
      unavailable: l('Laporan yang cocok belum tersedia.', 'A matching report is not available yet.'),
      failed: l('Metode yang diminta belum berhasil memuat data.', 'The requested methods did not return data.'),
    }[scanner.status];
    if (scanner.latestDate) sections.push(section('', [l('Laporan terakhir yang tersedia bertanggal ', 'The latest available report is dated ') + scanner.latestDate + '.']));
    return { title, lead };
  }
  const modeName = (name) => name === 'Konsolidasi' ? l('Konsolidasi', 'Consolidation')
    : name === 'Scan matematis' ? l('Scan matematis', 'Mathematical Scan') : name;
  const lead = n(scanner.matchCount) + (intent.multi
    ? l(' ticker muncul di minimal dua metode pada laporan ', ' tickers appeared in at least two methods in the ')
    : l(' ticker unik tercatat pada laporan ', ' unique tickers were recorded in the ')) + scanner.date + l('.', ' report.');
  sections.push(section(intent.multi ? l('Ticker per metode dalam hasil lintas sinyal', 'Tickers by method among the multi-signal results')
    : l('Ticker per metode', 'Tickers by method'), [
    scanner.status === 'partial' && l('Angka dihitung dari bagian laporan yang tersedia.', 'Counts use the available parts of the report.'),
    ...scanner.modes.map((mode) => item(modeName(mode.label), mode.status === 'failed' ? l('gagal dimuat', 'failed')
      : n(mode.matched) + l(' ticker', ' tickers') + (mode.status === 'partial' || mode.total > mode.rowsPresent ? ' · ' + l('data sebagian', 'partial data') : ''))),
    (scanner.crossCounts.golden || scanner.crossCounts.death) && item('Golden Cross / Death Cross',
      n(scanner.crossCounts.golden) + ' / ' + n(scanner.crossCounts.death)),
    !scanner.matchCount && l('Tidak ada temuan yang cocok pada baris yang tersedia.', 'No matching signals appear in the available rows.'),
  ]));
  const detailed = intent.more || intent.symbols.length === 1;
  for (const row of scanner.rows) {
    const signals = row.signals.slice(0, 5).map((signal) => {
      const wedge = signal.mode.startsWith('falling-wedge');
      const date = signal.date ? (wedge ? 'breakout ' : '') + signal.date : null;
      const confirmation = signal.confirmationDate && signal.confirmationDate !== signal.date
        ? l('konfirmasi ', 'confirmation ') + signal.confirmationDate : null;
      const facts = [modeName(signal.label), signal.averages?.join(' / '), date, confirmation];
      if (detailed) facts.push(
        signal.close != null ? money(signal.close, row.currency) : null,
        signal.volumeRatio != null ? n(signal.volumeRatio) + '× ' + l('volume', 'volume') : null,
        signal.retracementRatio != null ? 'Fibo ' + n(signal.retracementRatio) : null,
      );
      return facts.filter(Boolean).join(' · ');
    });
    const lines = detailed ? signals : [signals.join(' / ')];
    if (row.stage2) lines.push('Stage 2 ' + row.stage2.passed + '/8 · ' + row.stage2.date
      + (row.stage2.missing ? ' · ' + n(row.stage2.missing) + l(' data belum tersedia', ' unavailable') : ''));
    if (row.currentPrice) lines.push(item(l('Penutupan terbaru', 'Latest close'), money(row.currentPrice.close, row.currentPrice.currency) + ' · ' + row.currentPrice.date));
    if (row.pivotExtended) lines.push(l('Penutupan melampaui batas jarak dari pivot.', 'The close exceeds the pivot extension threshold.'));
    if (row.inWatchlist) lines.push(l('Ada di Pantauan.', 'Already on your Watchlist.'));
    sections.push(section(label(row), lines));
  }
  if (scanner.rows.some(({ independentModes }) => independentModes > 1)) sections.push(section('', [
    l('Tanggal setiap sinyal mengikuti sesi yang dipakai metodenya. Beberapa metode bisa memakai data harga yang sama.',
      'Each signal is dated to the session its method used. Some methods can use the same price data.'),
  ]));
  if (scanner.comparison) {
    const previous = scanner.comparison;
    sections.push(section(l('Perbandingan laporan', 'Report comparison'), [
      item(previous.date, previous.count == null ? f.unavailable : n(previous.count) + l(' ticker', ' tickers')),
      previous.newRows && item(l('Ticker yang baru muncul', 'New tickers'), previous.newRows.slice(0, 5).join(', ') || l('Nihil', 'None')),
      previous.removedRows && item(l('Ticker yang keluar', 'Tickers that disappeared'), previous.removedRows.slice(0, 5).join(', ') || l('Nihil', 'None')),
      !previous.newRows && l('Perubahan per ticker memerlukan dua laporan lengkap dengan cakupan yang sama.',
        'Ticker-by-ticker changes require two complete reports with the same coverage.'),
    ]));
  }
  return { title, lead };
}

function performanceMessage(ctx, intent, f, sections) {
  const { l, n, pct, money } = f;
  const perf = ctx.performance;
  const title = l('Evaluasi trading', 'Trading review');
  if (!perf.count) return { title, lead: l('Belum ada posisi tertutup yang cocok dengan periode dan filter ini.', 'No closed trades match this period and filters.') };
  sections.push(section(range(perf.period) ?? l('Seluruh tanggal yang tersedia', 'All available dates'), [
    item(l('Transaksi ditutup', 'Closed trades'), n(perf.count)),
    item(l('Menang / Kalah / Impas', 'Wins / Losses / Break-even'), [perf.wins, perf.losses, perf.breakEven].map(n).join(' / ')),
    item('Win rate', pct(perf.winRate)),
    finiteItem(l('Rata-rata durasi (hari)', 'Mean holding time (days)'), perf.averageHoldingDays, n),
    finiteItem(l('Rata-rata imbal hasil terhadap risiko pada rencana', 'Average planned reward to risk'), perf.averageReward, (value) => '1:' + n(value)),
    perf.rewardCount > 1 && item(l('Rentang rasio rencana', 'Planned ratio range'), '1:' + n(perf.minReward) + ' s.d. 1:' + n(perf.maxReward)),
    perf.rewardCount > 0 && item(l('Transaksi dengan rasio rencana tercatat', 'Trades with a recorded planned ratio'), n(perf.rewardCount)),
    perf.datedCount > 1 && item(l('Rekor menang / kalah beruntun', 'Longest win / loss streak'), n(perf.winningStreak) + ' / ' + n(perf.losingStreak)),
    perf.undated > 0 && item(l('Riwayat tanpa tanggal keluar', 'Trades with no close date'), n(perf.undated)),
  ]));
  for (const row of perf.money) {
    const fmt = (value) => money(value, row.currency);
    sections.push(section(row.currency, [
      item('Net Profit', icons[signTone(row.netProfit)] + ' ' + fmt(row.netProfit)),
      item('Profit Factor', row.noLosses ? l('Belum ada rugi tercatat', 'No recorded losses') : n(row.profitFactor)),
      item('Average win', fmt(row.averageWin)), item('Average loss', fmt(row.averageLoss)),
      finiteItem(l('Drawdown dari kurva PnL terealisasi', 'Realized PnL curve drawdown'), row.drawdown, fmt),
      row.count !== perf.count && item(l('Posisi bernilai nominal di mata uang ini', 'Trades with amounts in this currency'), n(row.count)),
    ]));
  }
  const groupKeys = intent.more ? ['setup', 'side', 'type', 'leverage'] : intent.side || intent.positionType ? ['setup'] : ['setup', 'side', 'type'];
  const groupLabels = { setup: 'Setup', side: 'Long / Short', type: 'Spot / Futures', leverage: l('Leverage Futures', 'Futures leverage') };
  for (const key of groupKeys) {
    const groups = perf.groups[key];
    const rows = [];
    for (const { currency } of perf.money) {
      const comparables = groups.flatMap((group) => group.money.filter((result) => result.currency === currency).map((result) => ({ group, result })))
        .sort((a, b) => b.result.netProfit - a.result.netProfit);
      const display = intent.more ? comparables.slice(0, 5) : key === 'setup' && comparables.length > 2 ? [comparables[0], comparables.at(-1)] : comparables;
      rows.push(...display.map(({ group, result }) => clean(group.name) + ' · ' + money(result.netProfit, currency) + ' · '
        + n(result.count) + l(' transaksi', ' trades') + ' · ' + pct(group.winRate) + ' win rate'));
    }
    if (rows.length) sections.push(section(groupLabels[key], rows));
  }
  if (perf.comparison) sections.push(section(l('Periode pembanding', 'Comparison period') + ' · ' + range(perf.comparison.period), [
    item(l('Transaksi', 'Trades'), n(perf.comparison.count)), item('Win rate', pct(perf.comparison.winRate)),
    ...perf.comparison.money.map(({ netProfit, currency }) => item('Net Profit ' + currency, money(netProfit, currency))),
  ]));
  if (perf.recent.length) sections.push(section(l('Transaksi tertutup terbaru', 'Most recent closed trades'), perf.recent.map((trade) =>
    [trade.symbol, trade.date ?? f.unavailable, trade.side.toUpperCase(), clean(trade.setup), trade.pnl
      ? money(trade.pnl.amount, trade.pnl.currency) : trade.status].filter(Boolean).join(' · '))));
  const most = perf.money.find(({ currency }) => currency === 'USD') ?? perf.money[0];
  const lead = most ? l('Hasil bersih', 'Net result') + ' ' + money(most.netProfit, most.currency) + ' · ' + n(most.count) + l(' transaksi dengan PnL tercatat.', ' trades with recorded PnL.')
    : l('Riwayat tersedia. PnL nominal untuk periode ini belum tercatat.', 'The history is available. Nominal PnL is missing for this period.');
  const small = perf.count < 10 || perf.groups.setup.some(({ count }) => count < 10);
  const lossesOutweigh = most?.averageLoss > most?.averageWin;
  sections.push(section(l('💡 Myoui Insight', '💡 Myoui insight'), [
    lossesOutweigh && l('Rata-rata rugi lebih besar dari rata-rata untung pada mata uang ini.', 'Average losses exceed average wins in this currency.'),
    small && l('Sampel kecil perlu diperlakukan sebagai pengamatan awal. Baca jumlah transaksi tiap kelompok sebelum menyimpulkan kebiasaan.',
      'Treat small samples as preliminary observations. Check group trade counts before inferring a habit.'),
  ]));
  return { title, lead };
}

function walletMessage(ctx, _intent, f, sections) {
  const { l, money, n } = f;
  const { wallet, setups, portfolio } = ctx;
  const title = l('Ringkasan Wallet', 'Wallet overview');
  const lead = '💵 ' + money(wallet.availableUsd) + ' ' + l('saldo tersedia di pembukuan Jurnal.', 'available in the Journal ledger.');
  sections.push(section('', [
    item(l('Ekuitas tercatat', 'Book equity'), money(wallet.equityUsd)), item(l('Dana dialokasikan', 'Allocated funds'), money(wallet.allocatedUsd)),
    item(l('PnL berjalan posisi yang dinilai', 'Unrealized PnL for valued positions'), money(portfolio?.pnlUsd)),
    finiteItem(l('Estimasi ekuitas posisi Wallet', 'Estimated marked Wallet equity'), portfolio?.markedEquityUsd, money),
    portfolio?.openPositions > 0 && item(l('Posisi dinilai', 'Positions valued'), n(portfolio.valuedPositions) + '/' + n(portfolio.openPositions)),
  ]));
  if (setups) sections.push(section(l('Dana untuk setup menunggu', 'Funding for pending setups'), [
    item(l('Kebutuhan dana', 'Funding required'), money(setups.totalUsd)),
    setups.shortfallUsd > 0 && '⚠️ ' + l('Perkiraan kekurangan saldo', 'Estimated balance shortfall') + ' ' + money(setups.shortfallUsd),
  ]));
  return { title, lead };
}

function riskMessage(ctx, _intent, f, sections) {
  const { l, n, pct, money } = f;
  const { risk, portfolio, setups } = ctx;
  const title = l('Simulasi risiko', 'Risk simulation');
  if (risk.size) {
    const s = risk.size;
    const fmt = (value) => money(value, s.currency);
    const units = s.unitType === 'contract' ? n(s.lots) + ' ' + l('kontrak', 'contracts') + ' · ' + n(s.units) + l(' unit per kontrak', ' units per contract')
      : s.unitType === 'lot' ? n(s.lots) + ' lot (' + n(s.quantity) + ' ' + l('saham', 'shares') + ')'
        : n(s.quantity) + ' ' + l('saham', 'shares');
    sections.push(section(s.symbol, [
      item(l('Modal dan risiko', 'Capital and risk'), fmt(s.capital) + ' · ' + pct(s.riskPct)),
      item(l('Entry / Stop-loss', 'Entry / Stop-loss'), fmt(s.entry) + ' / ' + fmt(s.stop)),
      item(l('Risiko per saham', 'Risk per share'), fmt(s.unitRisk)), item(l('Anggaran risiko', 'Risk budget'), fmt(s.budget)),
      item(l('Nilai posisi', 'Position value'), fmt(s.value)), item(l('Estimasi rugi pada SL', 'Estimated loss at stop'), fmt(s.estimatedLoss) + ' · ' + pct(s.capitalRiskPct)),
      s.budgetCapped && l('Jumlah dibatasi oleh daya beli dari modal yang diisi.', 'The quantity is capped by the stated capital.'),
      l('Jumlah unit dihitung dari anggaran risiko dibagi selisih entry dan SL, lalu dibulatkan ke satuan transaksi.',
        'Quantity = risk budget divided by entry-to-stop distance, rounded down to the trading unit.'),
      s.date && s.source === 'seticker' && l('Level Seticker dari sesi ', 'Seticker levels from session ') + s.date + '.',
      l('Estimasi sebelum biaya, slippage, dan gap harga.', 'Estimate before fees, slippage, and price gaps.'),
    ]));
    return { title, lead: l('Ukuran posisi berdasarkan asumsi yang diisi sebesar ', 'The position size under these assumptions is ') + units + '.' };
  }
  if (risk.missingSize.length) {
    const descriptions = {
      capital: l('jumlah modal', 'capital amount'), risk: l('persentase risiko', 'risk percentage'),
      symbol: l('ticker dan mata uang harga', 'ticker and quote currency'), levels: l('level entry dan stop-loss yang sesuai arah posisi', 'entry and stop levels consistent with the side'),
      currency: l('modal dalam mata uang ticker atau kurs tepercaya', 'capital in the ticker currency or a verified conversion rate'),
      unit: l('satuan transaksi atau spesifikasi kontrak dari bursa', 'exchange trading unit or contract specification'),
    };
    return { title, lead: l('Perhitungan ukuran posisi masih membutuhkan ', 'The size calculation still needs ') + risk.missingSize.map((key) => descriptions[key]).join(', ') + '.' };
  }
  if (risk.scenario) {
    sections.push(section(l('Asumsi', 'Assumptions'), [
      finiteItem(l('Perubahan harga dari kuotasi terakhir', 'Price change from the last quote'), risk.changePct, f.signed),
      finiteItem(l('Leverage simulasi Futures', 'Simulated futures leverage'), risk.leverage, (value) => n(value) + '×'),
      l('PnL simulasi menggunakan margin dan perubahan harga terhadap entry. Estimasi sebelum biaya, funding, slippage, dan likuidasi.',
        'Projected PnL uses margin and price movement from entry. Estimate before fees, funding, slippage, and liquidation.'),
    ]));
    sections.push(...risk.projected.slice(0, 5).map((row) => section(row.symbol + ' · ' + row.side.toUpperCase(), [
      item(l('Harga simulasi', 'Simulated price'), money(row.price, row.currency)),
      item(l('PnL simulasi', 'Projected PnL'), money(row.pnlUsd) + ' (' + f.signed(row.pnlPct) + ')'),
      finiteItem(l('Perubahan dari PnL saat ini', 'Change from current PnL'), row.changeUsd, money),
    ])));
    const price = risk.priceScenario;
    if (price && !risk.projected.some(({ symbol }) => symbol === price.symbol)) sections.push(section(price.symbol, [
      item(l('Harga acuan', 'Reference price'), money(price.referencePrice, price.currency) + ' · ' + price.date),
      item(l('Harga simulasi', 'Hypothetical price'), money(price.toPrice, price.currency)),
    ]));
    return { title, lead: risk.projected.length
      ? n(risk.projected.length) + l(' posisi memiliki data untuk skenario ini.', ' positions have data for this scenario.')
      : risk.priceScenario ? l('Skenario harga memakai kuotasi terakhir. PnL memerlukan data posisi yang sesuai.', 'The price scenario uses the latest quote. PnL requires matching position data.')
        : l('Belum ada posisi dengan harga, margin, dan arah yang sesuai untuk skenario ini.', 'No positions have a usable quote, margin and side for this scenario.') };
  }
  if (risk.plan) {
    const r = risk.plan;
    const fmt = (value) => money(value, r.currency);
    sections.push(section(r.symbol, [
      item(l('Entry / Stop-loss / Target', 'Entry / Stop-loss / Target'), [r.entry, r.stop, r.target].map(fmt).join(' / ')),
      item(l('Risiko per unit', 'Risk per unit'), fmt(r.unitRisk)), item(l('Imbal hasil per unit', 'Reward per unit'), fmt(r.unitReward)),
      item(l('Imbal hasil terhadap risiko', 'Reward to risk'), '1:' + n(r.rewardRatio)),
    ]));
  }
  sections.push(section(l('Posisi aktif', 'Open positions'), [
    item(l('Eksposur bruto awal', 'Initial gross exposure'), money(portfolio?.grossExposureUsd)),
    item(l('Estimasi risiko awal pada SL', 'Estimated initial risk at stops'), money(portfolio?.plannedRiskUsd)),
    item(l('Risiko tambahan dari kuotasi terakhir hingga SL', 'Remaining risk from last quote to stop'), money(portfolio?.remainingRiskUsd)),
    portfolio && item(l('Cakupan risiko awal', 'Initial risk coverage'), n(portfolio.plannedRiskCount) + '/' + n(portfolio.openPositions)),
    portfolio && item(l('Cakupan risiko dari harga terakhir', 'Current-price risk coverage'), n(portfolio.remainingRiskCount) + '/' + n(portfolio.openPositions)),
  ]));
  if (setups) sections.push(section(l('Jika Trade Setup terpicu', 'If trade setups trigger'), [
    item(l('Estimasi tambahan dari limit ke SL', 'Additional estimate from limit to stop'), money(risk.extraRiskUsd)),
    item(l('Cakupan setup', 'Setup coverage'), n(risk.extraRiskCount) + '/' + n(setups.count)),
    finiteItem(l('Gabungan risiko awal yang tercakup', 'Combined covered initial risk'), risk.combinedPlanRiskUsd, money),
    finiteItem(l('Persentase ekuitas tercatat', 'Share of book equity'), risk.combinedPct, pct),
    setups.shortfallUsd > 0 && l('Skenario semua setup juga memerlukan tambahan saldo sebesar ', 'Triggering every setup would also require another ') + money(setups.shortfallUsd) + '.',
  ]));
  return { title, lead: l('Estimasi memakai level stop yang tercatat dan nilai posisi sebelum biaya. Gap harga bisa mengubah hasil.',
    'Estimates use recorded stops and position sizes before fees. Price gaps can change the outcome.') };
}

function dashboardMessage(ctx, intent, f, sections) {
  const { l, label, money, n } = f;
  const title = intent.view === 'briefing' ? l('Briefing pribadi', 'Personal briefing') : l('Ringkasan Dashboard', 'Dashboard overview');
  const sorted = ctx.portfolio?.rows.filter(({ stopDistancePct }) => stopDistancePct != null && stopDistancePct <= 2)
    .sort((a, b) => a.stopDistancePct - b.stopDistancePct);
  const stop = sorted?.[0];
  const setup = ctx.setups?.rows[0];
  const watch = ctx.watchlist;
  if (ctx.historyOnly || intent.view === 'dashboard') sections.push(section(l('Pencarian terakhir', 'Recent searches'), ctx.history.length ? ctx.history : [l('Belum ada riwayat pencarian.', 'No recent searches yet.')]));
  if (!ctx.historyOnly) sections.push(section('', [
    ctx.portfolio?.openPositions > 0 && item(l('PnL posisi aktif yang dinilai', 'Unrealized PnL on valued positions'), money(ctx.portfolio.pnlUsd)),
    stop && item(l('Perhatian stop-loss', 'Stop-loss attention'), label(stop) + ' · ' + f.signed(stop.stopDistancePct)),
    watch && item(l('Ticker dalam Pantauan', 'Watchlist tickers'), n(watch.total)),
    watch?.checked > 0 && item(l('Breakout / Mendekati dari Pantauan', 'Watchlist breakout / waiting for confirmation'), n(watch.breakouts) + ' / ' + n(watch.near)),
    ctx.setups && item(l('Setup masih menunggu', 'Pending setups'), n(ctx.setups.count)),
    setup && item(l('Setup teratas', 'Top setup'), label(setup) + ' · ' + setup.side.toUpperCase() + ' · '
      + (setup.triggerAbove ? '≥ ' : '≤ ') + money(setup.limitPrice, setup.currency)),
    ctx.scanner && item('Scanner', ctx.scanner.status === 'running' ? l('Pemindaian masih berjalan.', 'Scan in progress.')
      : ctx.scanner.date && ['partial', 'done'].includes(ctx.scanner.status) ? ctx.scanner.date + ' · ' + n(ctx.scanner.matchCount) + l(' ticker tersimpan', ' stored tickers')
        : l('Laporan sesi ini belum tersedia.', 'No report is available for this session yet.')),
  ]));
  return { title, lead: stop ? label(stop) + l(' perlu perhatian karena dekat dengan atau sudah melewati stop-loss.',
    ' needs attention because it is near or through its stop-loss.') : null };
}

function discoveryMessage(ctx, _intent, f, sections) {
  const { l, unavailable } = f;
  sections.push(...ctx.stocks.map((stock) => section(f.label(stock), [
    item('Stage 2', stock.current ? stock.current.passed + '/8 · ' + stock.current.date : unavailable),
    finiteItem('RS Rating', stock.current?.rsRating, f.n),
    finiteItem(l('Penutupan sesi acuan', 'Session close'), stock.reference?.close, (value) => f.money(value, stock.currency)),
  ])));
  return { title: l('Temuan Stage 2', 'Stage 2 candidates'), lead: ctx.stocks.length
    ? l('Kandidat dengan sedikitnya tujuh kriteria lolos pada sampel Scanner.', 'Candidates with at least seven passed criteria in the Scanner sample.')
    : l('Sampel Scanner yang cocok belum tersedia.', 'No matching Scanner sample is available.') };
}

const definitions = [
  [/golden cross/i, 'Golden Cross terjadi saat moving average 50 periode memotong moving average 200 periode ke atas. Pada Pemindai SeTicker, sinyal dihitung untuk SMA dan EMA setelah candle tutup.', 'A Golden Cross occurs when the 50-period moving average crosses above the 200-period moving average. SeTicker checks both SMA and EMA on closed candles.'],
  [/death cross/i, 'Death Cross terjadi saat moving average 50 periode memotong moving average 200 periode ke bawah. Sinyal memakai rata-rata harga historis sehingga bisa tertinggal dari pergerakan harga.', 'A Death Cross occurs when the 50-period moving average crosses below the 200-period moving average. It uses historical averages, so it can lag price.'],
  [/stage\s*2/i, 'Stage 2 adalah penilaian tren naik dalam metode Minervini. SeTicker memeriksa delapan kriteria dari susunan moving average, posisi terhadap rentang 52 minggu, dan RS Rating.', 'Stage 2 is a Minervini uptrend assessment. SeTicker checks eight criteria using moving averages, the 52-week range, and RS Rating.'],
  [/profit factor/i, 'Profit Factor membagi total untung dengan nilai absolut total rugi. Saat riwayat belum memiliki transaksi rugi, rasio pembagian tersebut belum bisa dinyatakan sebagai angka terbatas.', 'Profit Factor is gross profit divided by absolute gross loss. With no losing trades, there is no finite ratio.'],
  [/hh[\s-]?hl/i, 'HH-HL berarti puncak dan lembah yang makin tinggi. Pemindai SeTicker mencari tren ini saat harga menyentuh retracement Fibonacci 0,68 pada candle yang sudah tutup.', 'HH-HL means higher highs and higher lows. SeTicker looks for this trend when price touches the 0.68 Fibonacci retracement on a closed candle.'],
  [/falling wedge/i, 'Falling Wedge memiliki support dan resistance yang sama-sama menurun serta makin rapat. Pemindai SeTicker memeriksa tembusnya resistance dan konfirmasi volume.', 'A Falling Wedge has descending, converging support and resistance. SeTicker checks for a break above resistance and volume confirmation.'],
  [/scan matematis|mathematical scan/i, 'Scan Matematis mengecek penembusan resistance 50 sesi setelah base ketat. Saat data volume tersedia, ambang konfirmasinya 1,3 kali rata-rata 20 sesi.', 'Mathematical Scan checks for a breakout above 50-session resistance after a tight base. Where volume data is available, confirmation requires 1.3 times the 20-session average.'],
  [/konsolidasi|consolidation/i, 'Konsolidasi adalah periode saat harga bergerak dalam suatu rentang. Pemindai SeTicker menunjukkan letak harga di antara zona support dan resistance.', 'Consolidation is a period when price moves inside a range. SeTicker shows the price relative to support and resistance zones.'],
];

function generalMessage(ctx, intent, f) {
  const { l } = f;
  const definition = definitions.find(([pattern]) => pattern.test(ctx.question));
  if (intent.simpleGreeting) return { compact: true, lead: l('Hai, aku Myoui. Mau lihat Pantauan, posisi Jurnal, atau analisis satu ticker?', 'Hi, I’m Myoui. Want to review your Watchlist, Journal positions, or a ticker?') };
  if (definition) return { compact: true, lead: definition[f.en ? 2 : 1] };
  if (intent.education && !/https?:|[\d][\d.,]*\s*(?:USD|IDR|USDT|%)|(?:Rp|\$)\s*\d|\b\d{4}-\d{2}-\d{2}\b/i.test(intent.education)) return { compact: true, lead: clean(intent.education) };
  return { compact: true, lead: l('Kamu ingin mengecek ticker, hasil Scanner, Pantauan, atau Jurnal?', 'Would you like to check a ticker, Scanner results, your Watchlist, or your Journal?') };
}

function followUps(ctx, intent, f) {
  const { l } = f;
  const first = ctx.stocks[0]?.symbol;
  const comparisonFocus = intent.comparisonSubject ?? ctx.comparison?.leading?.symbol ?? ctx.stocks[1]?.symbol;
  const scanner = ctx.scanner;
  const scannerTicker = scanner?.rows?.[0]?.symbol;
  const drillScanner = scannerTicker && !intent.symbols.includes(scannerTicker)
    ? l('Tampilkan detail Scanner ' + scannerTicker + ' dari laporan tadi', 'Show Scanner details for ' + scannerTicker + ' from the previous report')
    : null;
  const compareScanner = ['done', 'partial'].includes(scanner?.status) && !scanner.comparison && !intent.compare
    ? l('Bandingkan hasil Scanner dengan kemarin', 'Compare scanner results with yesterday') : null;
  const compareStage = comparisonFocus
    ? l('Jelaskan Stage 2 ' + comparisonFocus, 'Explain Stage 2 for ' + comparisonFocus) : null;
  const suggestions = {
    general: [], discovery: first ? [l('Kenapa ' + first + '?', 'Why ' + first + '?')] : [],
    stock: intent.aspect === 'stage2' ? [l('Lihat pivot dan volume', 'Show pivot and volume')]
      : [l('Jelaskan rincian Stage 2', 'Explain the Stage 2 criteria'), l('Lihat level entry dan stop-loss', 'Show entry and stop-loss levels')],
    comparison: intent.why || intent.comparisonSubject
      ? [compareStage] : [l('Kenapa yang kedua?', 'Why the second one?'), compareStage],
    watchlist: first ? [
      intent.why ? l('Jelaskan Stage 2 ' + first, 'Explain Stage 2 for ' + first) : l('Kenapa ' + first + '?', 'Why ' + first + '?'),
      intent.stageMin !== 7 && l('Lihat Pantauan dengan Stage 2 minimal 7/8', 'Show Watchlist with at least 7/8 Stage 2'),
    ] : [],
    scanner: ['running', 'unavailable'].includes(scanner?.status)
      ? [scanner.latestDate && l('Tampilkan laporan Scanner terakhir yang tersedia', 'Show the latest available Scanner report')]
      : [!intent.multi && !intent.symbols.length && scanner?.rows?.some(({ independentModes }) => independentModes > 1)
        && l('Ada ticker dari beberapa Scanner?', 'Any tickers across multiple Scanners?'), drillScanner, compareScanner],
    portfolio: [l('Posisi mana yang dekat stop-loss?', 'Which positions are near stop-loss?'), l('Evaluasi trading bulan ini', 'Review trading this month')],
    performance: [l('Bandingkan performa bulan ini dengan bulan lalu', 'Compare this month’s trading performance with last month'), l('Lihat rincian setup trading', 'Show more trading performance by setup')],
    wallet: [l('Apakah saldo cukup jika semua setup terpicu?', 'Is the balance enough if every trade setup triggers?')],
    setups: [l('Simulasikan risiko jika semua Trade Setup terpicu', 'Simulate risk if every trade setup triggers')],
    risk: [l('Lihat posisi yang dekat stop-loss', 'Show positions near stop-loss')],
    briefing: [l('Apa yang menarik di Pantauan?', 'What stands out in my Watchlist?'), l('Ringkas portofolioku', 'Summarize my portfolio')],
    dashboard: [l('Setup mana yang dekat entry?', 'Which trade setup is closest to entry?')],
  };
  const normalize = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return (suggestions[intent.view] ?? []).filter((text) => text && normalize(text) !== normalize(ctx.question));
}

const formatters = {
  stock: stocksMessage, comparison: stocksMessage, discovery: discoveryMessage, watchlist: watchlistMessage,
  scanner: scannerMessage, portfolio: portfolioMessage, performance: performanceMessage, setups: setupsMessage,
  wallet: walletMessage, risk: riskMessage, dashboard: dashboardMessage, briefing: dashboardMessage,
};

const groundedInsights = {
  'watch-breakout': ['Harga serta volume memenuhi syarat breakout Pantauan.', 'Price and volume meet the Watchlist breakout conditions.'],
  'watch-price-pending': ['Volume memenuhi ambang. Harga pantauan masih menjadi batas yang perlu diperiksa.', 'Volume passed. The watch price remains the level to check.'],
  'watch-volume-pending': ['Harga pantauan sudah dilewati. Konfirmasi volume masih perlu diperiksa.', 'The close cleared the watch level. Volume confirmation still needs checking.'],
  'pivot-extension': ['Jarak harga dari pivot melampaui ambang ekstensi Minervini.', 'Price is extended beyond the Minervini pivot threshold.'],
  'missing-trend': ['Sebagian kriteria tren masih menunggu data.', 'Some trend criteria still need data.'],
  'position-near-stop': ['Ada posisi yang perlu diperiksa karena dekat dengan atau melewati stop-loss.', 'A position needs attention because it is near or through its stop-loss.'],
  'setup-funding': ['Saldo saat ini belum cukup jika semua setup dalam cakupan terpicu bersamaan.', 'The current balance would not cover every setup in scope triggering together.'],
  'scanner-running': ['Ringkasan Scanner hari ini masih menunggu pemindaian selesai.', 'Today’s Scanner summary is still waiting for the scans to finish.'],
};

function markup(title, lead, sections, notes, whatsapp) {
  const heading = (text, secondary = false) => whatsapp ? '*' + clean(text) + '*' : (secondary ? '### ' : '## ') + clean(text);
  const parts = [
    title ? heading(title) : '', clean(lead),
    ...sections.filter(({ lines }) => lines.length).map(({ title, lines, tone }) => [
      title ? (tone ? icons[tone] + ' ' : '') + heading(title, true) : '',
      ...lines.map((line) => (whatsapp ? '• ' : '- ') + clean(line)),
    ].filter(Boolean).join('\n')),
    ...notes.filter(Boolean).map((note) => '_' + clean(note) + '_'),
  ].filter(Boolean);
  if (!whatsapp) return parts.join('\n\n');
  const kept = [];
  let length = 0;
  for (const part of parts) {
    if (length + part.length > 3200) break;
    kept.push(part);
    length += part.length + 2;
  }
  return kept.join('\n\n') + (kept.length < parts.length ? '\n\n…' : '');
}

export function formatAssistantResult(ctx, intent) {
  const f = writer(intent.language);
  const sections = [];
  const notes = [];
  let message;
  if (ctx.clarification) message = { lead: ctx.clarification, compact: true };
  else {
    const formatter = formatters[intent.view];
    message = formatter?.(ctx, intent, f, sections);
    message ??= generalMessage(ctx, intent, f);
    const insight = groundedInsights[ctx.insight];
    if (insight && (intent.why && !['watchlist', 'comparison'].includes(intent.view) || !message.lead)) message.lead = f.l(...insight);
  }
  if (ctx.errors.length) notes.push(f.l('Sebagian data gagal dimuat. Ringkasan mengikuti data yang berhasil dibaca.',
    'Some data could not be loaded. This summary uses the data that was available.'));
  if (intent.adviceNotice) notes.push(f.l('Myoui membantu analisis edukatif. Nasihat investasi personal menjadi ranah penasihat keuangan berlisensi.',
    'Myoui provides educational analysis. A licensed financial adviser can give personal investment advice.'));
  const suggestions = message.compact ? [] : followUps(ctx, intent, f);
  const links = ctx.links ?? [];
  const next = suggestions[0];
  const waLinks = (ctx.sources.length ? ctx.sources : links).slice(0, 2).map(({ url }) => url).join('\n');
  const base = markup(message.title, message.lead, sections, notes, true);
  return {
    answer: [base, next ? f.l('Lanjut? ', 'Next? ') + next : '', waLinks].filter(Boolean).join('\n\n'),
    markdown: markup(message.title, message.lead, sections, notes, false), followUps: suggestions,
    headline: message.lead ?? message.title ?? '',
  };
}

export function verifiedStockFacts(stocks, detailed = false) {
  // Legacy formatter used by earlier clients and stock-fact checks.
  const f = writer('id');
  return stocks.slice(0, detailed ? 3 : 5).map((stock) => {
    const { current, quote } = stock;
    const lines = ['*' + f.label(stock) + '*'];
    if (quote?.price > 0) lines.push('Kuotasi ' + f.money(quote.price, quote.currency) + ' pada ' + f.when(quote.date, quote.timestamp) + '.');
    if (!current) return [...lines, 'Data Stage 2 belum tersedia.'].join('\n');
    if (!quote) lines.push('Penutupan ' + f.money(current.close, stock.currency) + ' pada ' + current.date + '.');
    lines.push('Stage 2 sesi ' + current.date + ' · ' + current.passed + '/8 lolos, ' + current.failed + ' gagal, ' + current.missing + ' belum tersedia.');
    if (detailed) {
      const failed = current.rules.filter(({ status }) => status === 'fail').map(({ label }) => label);
      const missing = current.rules.filter(({ status }) => status === 'missing').map(({ label }) => label);
      if (failed.length) lines.push('Kriteria gagal · ' + failed.join(', ') + '.');
      if (missing.length) lines.push('Data belum tersedia · ' + missing.join(', ') + '.');
    }
    return lines.join('\n');
  }).join('\n\n');
}
