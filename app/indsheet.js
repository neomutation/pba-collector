// 캐스터 기록지 · 개인투어 경기 브리핑과 라이브 정보 (팀리그 기록지와 같은 모양, team.js 의 TeamApp.sheet* 에 해당)
//  자료 = 같은 종목 전체 경기(/api/league, 기권 제외)의 1:1 세트 경기. 이번 시즌 · 통산, 순위는 같은 종목 선수 중 (시즌 3 · 통산 5번 이상, 초구는 5 · 20번)
//  세트 스코어 · 세트 번호 · 스코어별 초구는 선승 세트 수(경기 target)가 같은 경기끼리 센다 (3선승의 2:2 와 4선승의 2:2 는 다르다, 7세트 경기는 7세트 경기 기록만)
//  합 · 세 · 단 (기록지 설정 줄, setKind): 합 = 세트제 + 25점 단판(경기 승패 · 에버 · 초구 · 선후공 · 뱅킹 · 공격 성공률은 단판 포함, 세트 승률 · 스코어별 · 흐름은 세트제만),
//   세 = 세트제만, 단 = 25점 단판만(한 세트짜리 경기로). 세트 승률은 홈피처럼 옛 월드챔피언십 조별예선 세트를 뺀다
(function () {
  const C = {}, P = {};   // 종목 → 집계 / 불러오는 중
  const z = () => ({ w: 0, n: 0 }), add = (x, w) => { x.n++; if (w) x.w++; }, addK = (m, k, w) => add(m[k] || (m[k] = z()), w);
  // 세트 결과 순서별 다음 세트 기록: 에버 · 세트 승률 · 초구 성공률
  const addX = (m, k, s) => { const o = m[k] || (m[k] = { w: 0, n: 0, p: 0, i: 0, fbN: 0, fbH: 0 }); add(o, s.win); o.p += s.pts || 0; o.i += s.inn || 0; if (s.first && s.first_ball != null) { o.fbN++; if (s.first_ball > 0) o.fbH++; } };
  const blank = () => ({ f2: {}, f1: {}, st: {}, tr: {}, sq: {}, gsq: {}, no: {}, gs: {}, gtr: {}, fbSt: {}, game: z(), set: z(), fst: z(), snd: z(), fb: z(), fbN: 0, fbP: 0, fbM: 0, fbOk: z(), fbMiss: z(), fb3: z(),
    ofbOk: z(), ofbMiss: z(), al3: z(), tie: z(), keep: z(), back: z(), cl: z(), bank: z(), wh: z(), ye: z(), pts: 0, inn: 0, recent: [], tb: tbNew(), tbSq: {}, tbWh: z(), tbYe: z(), sh: 0, sa: 0, tfb: z(), tfbOk: z(), tfbMiss: z(), tofbOk: z(), tofbMiss: z() });
  const FB_KEYS = new Set(['fb', 'avg', 'multi', 'fbOk', 'fbMiss', 'fb3', 'ofbOk', 'ofbMiss', 'al3']), FB_MIN = [3, 5];   // 선수 화면 뱅킹 · 초구 칩 순위(ITEM_MIN)와 같은 횟수
  const rt = x => x && x.n ? x.w / x.n : null, cn = x => x ? x.n : 0;
  // 순위 자격 = 선수 화면 순위와 같게: 경기 수(rankMin: 시즌 5 · 통산 30경기, 단판 보기 통산 20) + 그 항목 횟수(mins). 본인도 자격이 안 되면 순위 없음
  //  승부치기 칩(noG)은 경기 수를 보지 않는다 (순위 창 승부치기 순위와 같은 기준)
  let noG = false;
  const gOk = (x, sc) => noG || typeof rankMin !== 'function' || (x[sc] && x[sc].game ? x[sc].game.n : 0) >= rankMin(kind)[sc === 's' ? 'season' : 'all'];
  const qual = (x, sc, cnt, min, val) => x && x[sc] && cnt(x[sc]) >= min && val(x[sc]) != null && gOk(x, sc);
  const rankIn = (pool, me, sc, val, cnt, mins = [3, 5]) => { const min = sc === 's' ? mins[0] : mins[1]; if (!qual(me, sc, cnt, min, val)) return ''; const mv = val(me[sc]); return `${1 + pool.filter(x => x !== me && qual(x, sc, cnt, min, val) && val(x[sc]) > mv).length}위`; };
  const rk2 = (D, me, val, cnt, mins) => ['s', 'a'].map(sc => rankIn(D.pool, me, sc, val, cnt, mins));
  const UI = () => window.TeamApp && TeamApp.sheetUI;
  // 순위가 보이는 칩 · 줄 = 커서 말풍선(data-stip)으로 이번 시즌 · 통산 TOP20 (topTip)
  const tipOn = (h, tip) => h.replace(/<span class="(ti xt|frw)/, m => `<span data-stip="${esc(tip)}" ${m.slice(6)}`);
  // 초구 성공률 · 다득률은 성공/시도 (fr), 승률은 승-패
  const frS = x => x && x.n ? `${pct(x.w / x.n)} <small>${x.w}/${x.n}</small>` : '–';
  const wrTip = (D, me, l, f, mins, fr = false) => topTip(D, me, l, x => rt(f(x)), x => (fr ? frS : wlS)(f(x)), x => cn(f(x)), mins);

  let kind = 'sum';
  const wcOld = g => typeof wcGroupOld === 'function' && wcGroupOld(g);
  function build(type, L, kind) {
    const all = L.games.filter(g => g.sets && g.sets.length);
    const gs = kind === 'set' ? all.filter(g => !g.single) : kind === 'single' ? all.filter(g => g.single).map(g => ({ ...g, single: false })) : all;
    const cur = Math.max(...all.map(g => g.season));
    const idx = {}; gs.forEach(g => { idx[`${g.tour}|${g.round_code}|${g.player}|${g.opp}`] = g; });
    const cg = all.filter(g => g.season === cur).reduce((m, g) => !m || String(g.date) > String(m.date) ? g : m, null), curTour = cg ? cg.tour : null;   // 이번 대회 = 이번 시즌 가장 최근 경기의 대회
    const E = {}, byName = {}, last = {}, lg = { fst: z(), after: {} };   // lg = 리그 전체 승부치기: 선공 승률 · 선공 초구 n점 뒤 후공 승률 (선공 쪽 기록으로 한 번씩)
    gs.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(g => {
      const e = E[g.player] || (E[g.player] = { id: g.player, name: g.player_name, s: blank(), a: blank(), h2h: {}, tourFb: z(), tourBank: z() });
      if (!last[g.player_name] || g.season >= last[g.player_name]) { byName[g.player_name] = g.player; last[g.player_name] = g.season; }
      const og = idx[`${g.tour}|${g.round_code}|${g.opp}|${g.player}`], T = g.target || Math.max(g.sw, g.sl), xs = g.season === cur ? [e.s, e.a] : [e.a];
      const hx = e.h2h[g.opp] || (e.h2h[g.opp] = { s: { w: 0, sw: 0, n: 0 }, a: { w: 0, sw: 0, n: 0 } });
      (g.season === cur ? [hx.s, hx.a] : [hx.a]).forEach(h => { h.n++; if (g.win) h.w++; h.sw += g.sw || 0; });
      xs.forEach(x => { add(x.game, g.win); if (g.ball === 'ㅎ' || g.ball === 'ㄴ') { add(x.bank, g.ball === 'ㅎ'); add(g.ball === 'ㅎ' ? x.wh : x.ye, g.win); } });
      if ((g.ball === 'ㅎ' || g.ball === 'ㄴ') && g.tour === curTour) add(e.tourBank, g.ball === 'ㅎ');   // 이번 대회 뱅킹 (성공/시도)
      e.a.recent.push(g); if (g.season === cur) e.s.recent.push(g);
      // 승부치기 초구: 내가 선공 = 초구 성공률 · 초성/초실 승률, 후공 = 상대 초구(상대 쪽 기록) 성공/실패 뒤 승률
      //  일반 초구 성공률 · 다득률 · 에버에도 승부치기 초구를 넣는다 (초성 · 초실 · 초3+ 승률, 스코어별 초구는 세트만)
      if (g.tiebreak) { const t0 = g.tiebreak, ofb = og && og.tiebreak ? og.tiebreak.first_ball : null;
        xs.forEach(x => { if (t0.first && t0.first_ball != null) { const r = t0.first_ball; add(x.tfb, r > 0); add(r > 0 ? x.tfbOk : x.tfbMiss, t0.win);
          x.fbN++; x.fbP += r; if (r >= 2) x.fbM++; add(x.fb, r > 0); if (x === e.a && g.tour === curTour) add(e.tourFb, r > 0); }
          if (!t0.first && ofb != null) add(ofb > 0 ? x.tofbOk : x.tofbMiss, t0.win); }); }
      // 승부치기 직전 세트 결과 순서('승패승패')별 승부치기 승패 (기록지 흐름 줄)
      if (g.tiebreak) { const q = g.sets.map(s => s.win ? '승' : '패').join(''); xs.forEach(x => { addK(x.tbSq, q, g.tiebreak.win); if (g.ball === 'ㅎ') add(x.tbWh, g.tiebreak.win); else if (g.ball === 'ㄴ') add(x.tbYe, g.tiebreak.win); }); }   // 승치 흰공 · 노란공 승률 (그 경기 내 공)
      if (g.tiebreak) { xs.forEach(x => tbAdd(x.tb, g)); const t = g.tiebreak; if (t.first) { add(lg.fst, t.win); if (t.first_ball != null) addK(lg.after, Math.min(t.first_ball, 5), !t.win); } }
      let a = 0, b = 0, prev = null, sq = '';   // sq = 앞 세트 결과 순서 ('패승' = 1세트 패 · 2세트 승)
      const setG = !g.single, old = wcOld(g);   // setG = 세트 항목에 넣는 경기 (합 보기의 단판은 빼고)
      g.sets.forEach((s, i) => {
        const sk = `${a}:${b}`, tk = prev ? `${prev}>${sk}` : null, sq0 = sq; prev = sk; s.win ? a++ : b++; sq += s.win ? '승' : '패';
        const os = og && og.sets[i];
        // 마무리%: 목표-2점(13) · 목표-1점(14)에 닿은 세트의 총 샷 · 이긴 세트 (목표 점수별로 따로: 15점 세트 13 · 11점 세트 9)
        if (setG && !old && s.gp) xs.forEach(x => [['f2', s.fin], ['f1', s.fin1]].forEach(([k, n]) => { if (typeof n !== 'number') return; const f = x[k][s.gp] || (x[k][s.gp] = { n: 0, w: 0, sh: 0, d: [0, 0, 0, 0] }); f.n++; if (s.win) f.w++; f.sh += n; f.d[Math.min(n, 3)]++; }));
        xs.forEach(x => {
          if (setG) { if (!old) add(x.set, s.win); addK(x.st, `${T}|${sk}`, s.win); if (tk) addK(x.tr, `${T}|${tk}`, s.win);
          if (sq0) addX(x.sq, `${T}|${sq0}`, s); if (sq.length > 1) addK(x.gsq, `${T}|${sq}`, g.win); addK(x.no, `${T}|${s.no}`, s.win);   // 세트 결과 순서별: 다음 세트 승패 · 초구 / 경기 승패
          addK(x.gs, `${T}|${a}:${b}`, g.win); addK(x.gtr, `${T}|${sk}>${a}:${b}`, g.win); }
          x.pts += s.pts || 0; x.inn += s.inn || 0;
          if (s.p1 != null && s.inn) { const h = s.p1 + (s.p2 || 0); x.sh += h; x.sa += h + s.inn - (s.win && setG && !old ? 1 : 0); }   // 일반 세트 공격 성공률 (승부치기 성공률과 비교). 홈피처럼 단판 · 옛 WC 조별 세트는 마지막 이닝도 시도로
          if (s.first === true) add(x.fst, s.win); else if (s.first === false) add(x.snd, s.win);
          if (s.first && s.first_ball != null && x === e.a && g.tour === curTour) add(e.tourFb, s.first_ball > 0);   // 이번 대회 초구
          if (s.first && s.first_ball != null) { const r = s.first_ball; x.fbN++; x.fbP += r; if (r >= 2) x.fbM++; add(x.fb, r > 0); addK(x.fbSt, `${T}|${sk}`, r > 0); add(r > 0 ? x.fbOk : x.fbMiss, s.win); if (r >= 3) add(x.fb3, s.win); }
          if (s.first === false && os && os.first_ball != null) { add(os.first_ball > 0 ? x.ofbOk : x.ofbMiss, s.win); if (os.first_ball >= 3) add(x.al3, s.win); }
          if (setG) { if (s.lf === 0) add(x.tie, s.win); else if (s.lf === 1) add(x.keep, s.win); else if (s.lf === -1) add(x.back, s.win);
          if (s.cl) add(x.cl, s.win); }
        });
      });
    });
    // 퍼펙트큐(한 이닝에 세트 점수를 모두 친 세트): 종목 전체 · 선수별 { 시즌 s, 통산 a } (보기(합 · 세 · 단)와 상관없이 전체 경기)
    const pf = { s: 0, a: 0, by: {}, nm: {} };
    all.forEach(g => { pf.nm[g.player_name] = g.player; g.sets.forEach(s => { if (s.perfect !== 'made') return;
      const o = pf.by[g.player] || (pf.by[g.player] = { s: 0, a: 0 }); pf.a++; o.a++; if (g.season === cur) { pf.s++; o.s++; } }); });
    return { type, cur, E, byName, pool: Object.values(E), lg, pf };
  }
  // 불러오기: 다 받으면 then (기록지가 다시 그린다)
  //  집계는 종목 · 보기(합 · 세 · 단)마다 따로 (kind = 기록지가 setKind 로 정한 보기)
  const load = type => { const k = type + '|' + kind, kd = kind; return C[k] ? Promise.resolve(C[k]) : P[k] || (P[k] = (typeof league === 'function' ? league(type) : Promise.reject()).then(L => (C[k] = build(type, L, kd))).catch(() => { P[k] = null; return null; })); };
  const get = type => C[type + '|' + kind] || null;
  const setKind = k => { kind = k === 'set' || k === 'single' ? k : 'sum'; };
  const who = (D, name) => { const id = D && D.byName[name]; return id ? D.E[id] : null; };
  // 기록지 퍼펙트큐 도전 알림: 지금 이닝에서 치면 몇 호인지 (팀리그 TeamApp.sheetPerfectNo 와 같은 모양) — 선수 { 시즌 · 통산 }, 종목 전체 { 시즌 · 통산 }
  const perfectNo = (name, type) => { const D = get(type); if (!D || !name) return ''; const id = D.byName[name] || D.pf.nm[name], me = id && D.pf.by[id] || { s: 0, a: 0 };
    return { per: [{ n: name, s: me.s + 1, a: me.a + 1 }], lg: D.pf.s + 1, all: D.pf.a + 1 }; };

  // ── 선수 칸 브리핑 (팀 칩 자리): 경기 승-패 · 세트 승률 · 에버 · 흰공 · 노란공 · 뱅킹 승률 (이번 시즌 값(순위), 말풍선 = 시즌 · 통산 값과 순위) ──
  const avgOf = x => x.inn ? x.pts / x.inn : null;
  function brief(names, type, hideBank) {
    const D = get(type); if (!D) return null;
    const M = names.map(n => who(D, n)); if (!M[0] || !M[1]) return null;
    const tipT = (l, f, val, cnt, me) => topTip(D, me, l, val, f, cnt);
    const wl = x => x.n ? `${x.w}-${x.n - x.w}` : '–';
    const met = (me, l, k, f = x => x && x.n ? pct(x.w / x.n) : '–', val = x => rt(x[k]), cnt = x => cn(x[k]), sub = x => x[k] && x[k].n ? wl(x[k]) : '') => {
      const r = rk2(D, me, val, cnt)[0];
      return [l, `${f(me.s[k], me.s)}${r ? `<small class="rkn">(${r})</small>` : ''}`, sub(me.s), val(me.s), tipT(l, x => `${f(x[k], x)} ${sub(x)}`, val, cnt, me)];
    };
    const items = me => [
      met(me, '경기 승-패', 'game', x => x && x.n ? `${x.w}-${x.n - x.w}` : '–', x => rt(x.game), x => cn(x.game), x => x.game.n ? pct(x.game.w / x.game.n) : ''),
      met(me, '세트 승률', 'set'),
      met(me, '에버', 'pts', (v, x) => x.inn ? f3(x.pts / x.inn) : '–', avgOf, x => x.set.n, () => ''),
      met(me, '흰공 승률', 'wh'),
      // 두 칸씩이라 노란공은 흰공 바로 아래: 왼쪽 칸 = 뱅킹 (선공을 정하면 빠지고 빈칸)
      hideBank ? null : met(me, '뱅킹 승률', 'bank'),
      met(me, '노란공 승률', 'ye'),
    ];
    const I = M.map(items);
    const chips = (mine, other) => mine.map((x, i) => { if (!x) return '<span class="ti" style="visibility:hidden"></span>'; const v = x[3], w = other[i][3], hi = v != null && w != null && v > w;
      return `<span class="ti${hi ? ' hi' : ''}" data-stip="${esc(x[4])}"><small>${x[0]}</small><b>${x[1]}</b>${x[2] ? `<i>${x[2]}</i>` : ''}</span>`; }).join('');
    // 최근 5경기 (이번 시즌 아니어도 가장 최근 5경기): 말풍선 = 날짜 · 대회 · 라운드 · 상대 · 세트 스코어
    const recent = me => { const xs = me.a.recent.slice(-5); if (!xs.length) return '';
      const tip = `<div class="rkh0">최근 5경기 <small>왼쪽 칩부터</small></div><table class="rdtip r5t">${xs.map(g => `<tr><td>${esc(String(g.date || '').slice(2, 10).replace(/-/g, '.'))}</td><td>${esc(typeof tourShort === 'function' ? `${seasonLabel(g.season)} ${tourShort(g.seq)}` : '')}</td><td>${esc(typeof roundName === 'function' ? roundName(g) : '')}</td><td><b>vs ${esc(g.opp_name || '')}</b></td><td class="${g.win ? 'w' : 'l'}"><b>${g.win ? '승' : '패'}</b> ${g.sw}:${g.sl}</td></tr>`).join('')}</table>`;
      return `<span class="r5" data-stip="${esc(tip)}">${xs.map(g => `<span class="${g.win ? 'w' : 'l'}">${g.win ? '승' : '패'}</span>`).join('')}</span>`; };
    // 가운데 상대 전적 2줄 (경기 승 · 세트): 선수마다 [이번 시즌, 통산]
    const H = [M[0].h2h[M[1].id], M[1].h2h[M[0].id]];
    const h2hRows = H[0] && H[0].a.n ? [['전적', h => h.w], ['세트', h => h.sw]].map(([l, f]) => [l, H.map(h => [f(h.s), f(h.a)])]) : null;
    return { kind: type === 'LPBA' ? '여자단식' : '남자단식', recent: M.map(recent), stars: ['', ''], h2hRows, h2hPost: false, teams: [chips(I[0], I[1]), chips(I[1], I[0])] };
  }

  // ── 이름 아랫줄 1: 지금 세트 스코어 a:b 의 게임 승률(버튼, 펴면 지금 스코어가 된 두 길의 게임 승률). 1세트 전엔 없음 ── (팀 sheetTeamFlow 와 같은 모양)
  //  seq = 지금까지 세트 결과 순서 ('패승'). 펼친 줄 = 그 순서를 지난 경기의 게임 승률 (2세트가 끝난 뒤부터, 오른쪽 들여쓰기)
  function flow(name, type, T, a, b, seq, btn, open) {
    const D = get(type), me = who(D, name); if (!me) return '';
    const n = a + b, no = n + 1, r = x => x && x.n ? `${Math.round(x.w / x.n * 100)}%` : '–', d = x => x && x.n ? `${x.w}-${x.n - x.w}` : '';
    const line = (l, m, kk, cls = '', lab = '') => { const s = me.s[m][kk], A = me.a[m][kk], rk = rk2(D, me, x => rt(x[m][kk]), x => cn(x[m][kk]));
      return `<span class="tfl${cls}" data-stip="${esc(wrTip(D, me, l, x => x[m][kk]))}">${lab || `<small>${l}</small>`}<b>${r(s)}${rk[0] ? `<small class="rkn">(${rk[0]})</small>` : ''}</b><small>${d(s)}</small><em>(${r(A)}${rk[1] ? `<small class="rkn">(${rk[1]})</small>` : ''}</em><small>${d(A)}<em class="frp">)</em></small></span>`; };
    if (!n) return '';
    const head = btn && seq.length > 1 ? `<small class="flb${open ? ' on' : ''}" data-flt="${btn}">${a}:${b} 게임 승률 <span class="dni"></span></small>` : '';
    const br = seq.length > 1 ? line(seqH(seq), 'gsq', `${T}|${seq}`, ' tfx now') : '';
    return `<div class="tflw${open ? ' open' : ''}">` + line(`${a}:${b} 게임 승률`, 'gs', `${T}|${a}:${b}`, '', head) + br + '</div>';
  }
  // ── 이름 아랫줄 2: N세트 승률(버튼) > 지금 세트 스코어로 시작한 세트 승률 > (펴면) 지금까지 세트 결과 순서('패승')로 시작한 세트 승률 ── (팀 sheetSetNoInfo · sheetStateInfo 자리)
  function state(name, type, T, a, b, seq, ny, btn, open) {
    const D = get(type), me = who(D, name); if (!me) return '';
    const no = a + b + 1;
    const row = (l, m, k, lab = '', cls = '') => tipOn(frRow(l, me.s[m][k], me.a[m][k], rk2(D, me, x => rt(x[m][k]), x => cn(x[m][k])), ny, lab, cls), wrTip(D, me, l, x => x[m][k]));
    const lab = btn && seq.length > 1 ? `<small class="flb${open ? ' on' : ''}" data-flt="${btn}">${no}세트 승률 <span class="dni"></span></small>` : '';
    return `<div class="frg${open ? ' open' : ''}">` + row(`${no}세트 승률`, 'no', `${T}|${no}`, lab) + (a + b ? row(`${a}:${b} 세트 승률`, 'st', `${T}|${a}:${b}`)
      + (seq.length > 1 ? row(seqH(seq), 'sq', `${T}|${seq}`, '', ' frx now') : '') : '') + '</div>';
  }
  // ── 이름 아랫줄 3: ① 경기 시작 = 뱅킹 승률 ② 선공 = 초구 묶음 · 초구 뒤 승률 ③ 후공 = 상대 초구 뒤 승률 ──
  function bankInfo(name, type) {
    const D = get(type), me = who(D, name), U = UI(); if (!me || !U) return '';
    return U.xtHead(`뱅킹 ${esc(me.name)}`) + tipOn(U.xtChip('뱅킹 승률', me.s.bank, me.a.bank, true, rk2(D, me, x => rt(x.bank), x => cn(x.bank)), '', { lab: '대회', x: me.tourBank, cnt: true }), wrTip(D, me, '뱅킹 승률', x => x.bank));
  }
  //  sc = 지금 세트 스코어 'a:b', seq = 지금까지 세트 결과 순서, T = 선승 세트 수 → 'a:b 초구 성공률' 아래 '패승' 줄 (3세트부터)
  function firstInfo(name, type, ny, sc, p, seq, T) {
    const D = get(type), me = who(D, name), U = UI(); if (!me || !U) return '';
    const c = (l, k) => { const mn = FB_KEYS.has(k) ? FB_MIN : undefined; return tipOn(U.xtChip(l, me.s[k], me.a[k], ny, rk2(D, me, x => rt(x[k]), x => cn(x[k]), mn)), wrTip(D, me, l, x => x[k], mn)); };
    const avgV = x => x.fbN ? f3(x.fbP / x.fbN) : '–', avgR = rk2(D, me, x => x.fbN ? x.fbP / x.fbN : null, x => x.fbN, FB_MIN);
    const multi = x => ({ w: x.fbM, n: x.fbN });
    const sk = `${T}|${sc}`, scChip = sc ? tipOn(U.xtChip(`${sc} 초구 성공률`, me.s.fbSt[sk], me.a.fbSt[sk], ny, rk2(D, me, x => rt(x.fbSt[sk]), x => cn(x.fbSt[sk]))), wrTip(D, me, `${sc} 초구 성공률`, x => x.fbSt[sk], undefined, true)) : '';
    const pk = seq && seq.length > 1 ? `${T}|${seq}` : '';
    const fbX = x => x && x.fbN ? { w: x.fbH, n: x.fbN } : null;
    const pathChip = pk ? tipOn(U.xtChip(seqH(seq), fbX(me.s.sq[pk]), fbX(me.a.sq[pk]), ny, rk2(D, me, x => rt(fbX(x.sq[pk])), x => x.sq[pk] ? x.sq[pk].fbN : 0)), topTip(D, me, `${seqH(seq)} 뒤 초구 성공률`, x => rt(fbX(x.sq[pk])), x => frS(fbX(x.sq[pk])), x => x.sq[pk] ? x.sq[pk].fbN : 0)).replace('<span class="ti xt', '<span class="ti xt fbp') : '';
    const fbChip = tipOn(U.xtChip('초구 성공률', me.s.fb, me.a.fb, ny, rk2(D, me, x => rt(x.fb), x => cn(x.fb), FB_MIN), '', { lab: '대회', x: me.tourFb, cnt: true }), wrTip(D, me, '초구 성공률', x => x.fb, FB_MIN, true));   // 이번 대회는 성공/시도 횟수
    return U.grp([fbChip, scChip, pathChip,
      `<span class="ti xt${ny ? ' ny' : ''}" data-stip="${esc(topTip(D, me, '초구 에버', x => x.fbN ? x.fbP / x.fbN : null, x => x.fbN ? `${f3(x.fbP / x.fbN)} <small>${x.fbP}/${x.fbN}</small>` : '–', x => x.fbN, FB_MIN))}"><small>초구 에버</small><b>${U.xtVal(avgV(me.s), avgV(me.a), avgR)}</b><i>${me.s.fbN} / ${me.a.fbN}회</i></span>`,
      tipOn(U.xtChip('초구 다득률', multi(me.s), multi(me.a), ny, rk2(D, me, x => rt(multi(x)), x => x.fbN, FB_MIN)), topTip(D, me, '초구 다득률', x => rt(multi(x)), x => frS(multi(x)), x => x.fbN, FB_MIN))], 'gfb', 'gfb' + p)
      + U.grp([c('초성 승률', 'fbOk'), c('초실 승률', 'fbMiss'), c('초3+ 승률', 'fb3'), c('선공 세트 승률', 'fst')], 'gwr', 'gwr' + p);
  }
  function secondInfo(name, type, ny, p) {
    const D = get(type), me = who(D, name), U = UI(); if (!me || !U) return '';
    const c = (l, k) => { const mn = FB_KEYS.has(k) ? FB_MIN : undefined; return tipOn(U.xtChip(l, me.s[k], me.a[k], ny, rk2(D, me, x => rt(x[k]), x => cn(x[k]), mn)), wrTip(D, me, l, x => x[k], mn)); };
    return U.grp([c('상대 초성 승률', 'ofbOk'), c('상대 초실 승률', 'ofbMiss'), c('초3+ 허용 승률', 'al3'), c('후공 세트 승률', 'snd')], 'gwr', 'gwr' + p);
  }
  // ── 이닝 위 라이브 정보 { ratio, state }: 우세 · 박빙 · 열세 비율 (지금 상황 강조) + 지금 상황 승률 · 클러치 승률 ── (팀 sheetTiming 과 같은 모양, 끝내기 장타 줄 없음)
  //  sc = { T, seq, first }: 지금까지 세트 결과 순서(seq '승패')로 시작한 세트의 에버 · 세트 승률 · 초성(초구 성공률, 이번 세트 선공일 때만) 한 줄 (sx 줄)
  function timing(name, type, st, cl, fresh, sc) {
    const D = get(type), me = who(D, name); if (!me) return { ratio: '', state: '', f5: '', sx: '' };
    const S2 = me.s, A = me.a, lead = type === 'LPBA' ? 3 : 5, cln = type === 'LPBA' ? 4 : 5;
    const lv = (l, v, sub, ny, tip = '') => `<span class="lv${ny ? ' ny' : ''}"${tip ? ` data-stip="${esc(tip)}"` : ''}><small>${l}</small><b>${v}</b>${sub ? `<i>${sub}</i>` : ''}</span>`;
    const DESC = { keep: `이닝과 상관없이 점수로 먼저 ${lead}점 이상 앞선 세트`, tie: `끝까지 ${lead}점 차가 나지 않은 세트`, back: `이닝과 상관없이 점수로 먼저 ${lead}점 이상 뒤진 세트`, cl: `둘 다 목표 점수까지 ${cln}점 이내로 남은 채 이어진 세트` };
    const tipOf = (l, k) => { const row = (lab, x) => { const T = x.tie.n + x.keep.n + x.back.n, y = x[k]; return `<tr><td>${lab}</td><td>${k === 'cl' ? '' : `<b>${y.n}</b>/${T}세트 (${T ? Math.round(y.n / T * 100) : 0}%) · `}${y.n ? `${y.w}승 ${y.n - y.w}패 <b>${pct(y.w / y.n)}</b>` : '기록 없음'}</td></tr>`; };
      return `<div class="rkh0">${l} <small>${DESC[k]}</small></div><table class="rdtip">${row('이번 시즌', S2)}${row('통산', A)}</table>`; };
    const r2 = x => x && x.n ? pct(x.w / x.n) : '–', d2 = x => x && x.n ? `${x.w}-${x.n - x.w}` : '–';
    const sa = (s, a) => `<span class="vs">${s}</span> / <span class="va">${a}</span>`;
    const wr = (l, k) => lv(l, sa(r2(S2[k]), r2(A[k])), `${d2(S2[k])} / ${d2(A[k])}`, fresh, tipOf(l.replace(' 승률', ''), k));
    const tot = x => x.tie.n + x.keep.n + x.back.n, r0 = (x, k) => tot(x) ? `${Math.round(x[k].n / tot(x) * 100)}%` : '–';
    return {
      ratio: `<span class="tsr rt">${[['우세', 'keep'], ['박빙', 'tie'], ['열세', 'back']].map(([l, k]) => `<span class="lv${k === { up: 'keep', dn: 'back' }[st] || (st === 'tie' && k === 'tie') ? ' on' : ''}" data-stip="${esc(tipOf(l, k))}"><b>${l}(${sa(r0(S2, k), r0(A, k))})</b></span>`).join('')}</span>`,
      state: (st === 'up' ? wr('우세 승률', 'keep') : st === 'dn' ? wr('열세 승률', 'back') : wr('박빙 승률', 'tie')) + (cl ? wr('클러치 승률', 'cl') : '') + finChips(me, sc, lv, sa, fresh),
      f5: '',
      sx: scoreX(me, sc, lv, sa, fresh),
    };
  }
  // 마무리%: 내 점수가 목표-2점(PBA 15점 세트 13점)에 닿으면 13마무리%, 목표-1점(14점)에 닿으면 14마무리%도 — 그 뒤 내가 친 총 샷당 세트를 끝낸(이긴) 비율 (이번 시즌 / 통산)
  function finChips(me, sc, lv, sa, ny) {
    if (!sc || !sc.gp || sc.pt == null || sc.pt < sc.gp - 2 || sc.pt >= sc.gp) return '';
    const per = x => x && x.sh ? pct(x.w / x.sh) : '–', sub = x => x && x.n ? `${x.w}승/${x.sh}샷` : '–';
    const one = (k, lvl) => { const s = me.s[k][sc.gp], a = me.a[k][sc.gp]; if (!a || !a.n) return '';
      const row = (l, x) => `<tr><td>${l}</td><td>${x && x.n ? `${x.n}세트 · ${x.w}승 ${x.n - x.w}패 · 총 ${x.sh}샷 (평균 ${(x.sh / x.n).toFixed(2)}) · 내 샷 없이 ${x.d[0]} · 1샷 ${x.d[1]} · 2샷 ${x.d[2]} · 3샷+ ${x.d[3]}` : '기록 없음'}</td></tr>`;
      const tip = `<div class="rkh0">${lvl}마무리% <small>${sc.gp}점 세트에서 ${lvl}점에 닿은 뒤 내가 친 총 샷당 세트를 끝낸(이긴) 비율</small></div><table class="rdtip">${row('이번 시즌', s)}${row('통산', a)}</table>`;
      return lv(`${lvl}마무리%`, sa(per(s), per(a)), `${sub(s)} / ${sub(a)}`, ny, tip); };
    return one('f2', sc.gp - 2) + (sc.pt >= sc.gp - 1 ? one('f1', sc.gp - 1) : '');
  }
  function scoreX(me, sc, lv, sa, ny) {
    if (!sc || !sc.seq) return '';
    const { T, seq, first } = sc, k = `${T}|${seq}`, S2 = me.s.sq[k], A = me.a.sq[k];
    if (!A) return '';
    const av = x => x && x.i ? f3(x.p / x.i) : '–', wr = x => x && x.n ? pct(x.w / x.n) : '–', wl = x => x && x.n ? `${x.w}-${x.n - x.w}` : '–', fb = x => x && x.fbN ? pct(x.fbH / x.fbN) : '–', fbs = x => x && x.fbN ? `${x.fbH}/${x.fbN}` : '–';
    const tip = `<div class="rkh0">${seqH(seq)} <small>세트 결과가 ${seq} 순서로 온 뒤 친 ${seq.length + 1}세트</small></div><table class="rdtip">${[['이번 시즌', S2], ['통산', A]].map(([l, x]) => `<tr><td>${l}</td><td>${x ? x.n : 0}세트 · 에버 ${av(x)} · ${wl(x)}${first ? ` · 초성 ${fbs(x)}` : ''}</td></tr>`).join('')}</table>`;
    return `<span class="lv${ny ? ' ny' : ''}" data-stip="${esc(tip)}"><small>${seqH(seq)}</small><small>에버</small><b>${sa(av(S2), av(A))}</b><small>승률</small><b>${sa(wr(S2), wr(A))}</b>${first ? `<small>초성</small><b>${sa(fb(S2), fb(A))}</b>` : ''}</span>`;
  }
  // ── 승부치기 순위 말풍선: 이번 시즌 · 통산 TOP20 (팀리그 칩 말풍선과 같은 모양). val = 값(높은 순), txt = 표에 보일 값, cnt · mins = 순위 자격(횟수, 기본 시즌 3 · 통산 5) ──
  //  내 순위는 rk2 처럼 자격과 상관없이 (기록만 있으면) 다른 선수 중 몇 위
  function topTip(D, me, label, val, txt, cnt, mins = [3, 5]) {
    const col = (sc, min) => { const has = qual(me, sc, cnt, min, val);
      const L = D.pool.filter(x => x !== me && qual(x, sc, cnt, min, val)), all = (has ? L.concat([me]) : L).sort((x, y) => val(y[sc]) - val(x[sc]));
      const rkOf = x => 1 + all.filter(y => y !== x && val(y[sc]) > val(x[sc])).length;
      const row = (x, cls = '') => `<tr class="${cls}${x === me ? ' mine' : ''}"><td>${rkOf(x)}</td><td>${esc(x.name)}</td><td>${txt(x[sc])}</td></tr>`;
      return `<div><div class="rsub">${sc === 's' ? '이번 시즌' : '통산'} TOP20 <small>${noG ? '' : `${rankMin(kind)[sc === 's' ? 'season' : 'all']}경기 · `}${min}번 이상 ${all.length}명</small></div><table>${has ? row(me, 'me') : `<tr class="me"><td>–</td><td>${esc(me.name)}</td><td>${me[sc] && cnt(me[sc]) && val(me[sc]) != null ? `${txt(me[sc])} · 기준 미달` : '기록 없음'}</td></tr>`}${all.slice(0, 20).map(x => row(x)).join('')}</table></div>`; };
    return `<div class="rkh0">${esc(me.name)} ${label} <small>높은 순</small></div><div class="cols">${col('s', mins[0]) + col('a', mins[1])}</div>`;
  }
  const wlS = x => x && x.n ? `${pct(x.w / x.n)} <small>${x.w}-${x.n - x.w}</small>` : '–';
  // ── 승부치기 (기록지에서 '승부치기'로 돌입한 세트): role = null(선공 고르기 전) · 'first' · 'second', oppFb = 상대(선공) 1이닝 득점(끝났으면) ──
  //  모두: 승치 초구 성공률 · 흰공 · 노란공 승률 · 승치 하이런 · 초구 하이런 · 후구 하이런 · 평균 득점 · 공격 성공률(본인 일반 세트 평균 대비)
  //  선공: + 초성 · 초실 승률 · 초구 평균, 후공: + 상대 초성 · 초실 승률, 상대 초구가 끝나면 '선공 n점 뒤 후공 승률'(리그 전체)
  //  칩마다 값 옆 순위(시즌 / 통산), 커서를 올리면 순위 말풍선
  function tbInfo(name, type, role, oppFb) {
    const D = get(type), me = who(D, name), U = UI(); if (!me || !U) return '';
    const S2 = me.s.tb, A = me.a.tb;
    const tipOn = (h, tip) => h.replace('<span class="ti xt', `<span data-stip="${esc(tip)}" class="ti xt`);
    // 승률 칩: f = 선수 기록(시즌 · 통산 칸) → { w, n }
    const rc = (l, f, mins) => tipOn(U.xtChip(l, f(me.s), f(me.a), true, rk2(D, me, x => rt(f(x)), x => cn(f(x)), mins)), topTip(D, me, l, x => rt(f(x)), x => wlS(f(x)), x => cn(f(x)), mins));
    // 수치 칩: f = 값(높을수록 위), fmt = 보이는 값, cnt = 순위 자격 횟수
    const nc = (l, f, fmt, cnt, mins, sub = '') => { const v = x => { const y = f(x); return y == null || isNaN(y) ? null : y; }, show = x => v(x) == null ? '–' : fmt(v(x));
      return `<span class="ti xt ny" data-stip="${esc(topTip(D, me, l, v, show, cnt, mins))}"><small>${l}</small><b>${U.xtVal(show(me.s), show(me.a), rk2(D, me, v, cnt, mins))}</b>${sub ? `<i>${sub}</i>` : ''}</span>`; };
    const av = (a, b) => b ? a / b : null, f2 = v => v.toFixed(2), pts = v => `${v}점`, hi = k => x => x.tb[k] ? x.tb[k].v : null;
    const own = x => x.sa ? x.sh / x.sa : null, srV = x => x.tb.att ? x.tb.hits / x.tb.att : null;
    const srT = v => pct(v), srSub = [me.s, me.a].map(x => { const v = srV(x), o = own(x); return v == null || o == null ? '–' : `${v >= o ? '+' : ''}${((v - o) * 100).toFixed(1)}`; }).join(' / ');
    const ch = [rc('승치 초구 성공률', x => x.tfb)];
    if (role !== 'second') ch.push(rc('승치 초성 승률', x => x.tfbOk), rc('승치 초실 승률', x => x.tfbMiss));
    if (role !== 'first') ch.push(rc('상대 초성 승률', x => x.tofbOk), rc('상대 초실 승률', x => x.tofbMiss));
    if (role === 'second' && oppFb != null) { const k = Math.min(oppFb, 5), x = D.lg.after[k];
      ch.push(`<span class="ti xt ny"><small>상대 초구 ${k}점${k === 5 ? '+' : ''} 뒤</small><b>후공 승률 ${x && x.n ? pct(x.w / x.n) : '–'}</b><i>리그 ${x ? `${x.w}-${x.n - x.w}` : ''}</i></span>`); }
    ch.push(rc('승치 흰공 승률', x => x.tbWh), rc('승치 노란공 승률', x => x.tbYe));
    ch.push(nc('승치 하이런', hi('maxRun'), pts, x => x.tb.n, [1, 1]), nc('승치 초구 하이런', hi('maxFb'), pts, x => x.tb.fbN, [1, 1]), nc('후구 하이런', hi('maxSnd'), pts, x => x.tb.snd.n, [1, 1]));
    if (role === 'first') ch.push(nc('승치 초구 평균', x => av(x.tb.fbP, x.tb.fbN), f2, x => x.tb.fbN, [1, 3]));
    ch.push(nc('승치 평균 득점', x => av(x.tb.pts, x.tb.n), f2, x => x.tb.n, [1, 3], `평균 ${av(S2.inn, S2.n) == null ? '–' : f2(av(S2.inn, S2.n))} / ${av(A.inn, A.n) == null ? '–' : f2(av(A.inn, A.n))}이닝`));
    ch.push(nc('승치 공격 성공률', srV, srT, x => x.tb.n, [1, 3], `본인 평균 대비 ${srSub}%p`));
    const lab = role === 'first' ? '선공' : role === 'second' ? '후공' : '';
    return U.xtHead(`승부치기${lab ? ' ' + lab : ''} ${esc(me.name)} <small>${S2.n} / ${A.n}회 · 리그 통산 선공 승률 ${D.lg.fst.n ? pct(D.lg.fst.w / D.lg.fst.n) : '–'}</small>`) + ch.join('');
  }
  // ── 승부치기 이름 아랫줄 1 (flow 자리): 승부치기 승률 이번 시즌(통산) (버튼, 펴면 앞 세트 결과 순서 '승패승패'로 간 승부치기 승률) ──
  function tbFlow(name, type, seq, btn, open) {
    const D = get(type), me = who(D, name); if (!me) return '';
    const r = x => x && x.n ? `${Math.round(x.w / x.n * 100)}%` : '–', d = x => x && x.n ? `${x.w}-${x.n - x.w}` : '';
    const line = (l, f, cls = '', lab = '') => { const s = f(me.s), A = f(me.a), rk = rk2(D, me, x => rt(f(x)), x => cn(f(x))), tip = topTip(D, me, l, x => rt(f(x)), x => wlS(f(x)), x => cn(f(x)));
      return `<span class="tfl${cls}" data-stip="${esc(tip)}">${lab || `<small>${l}</small>`}<b>${r(s)}${rk[0] ? `<small class="rkn">(${rk[0]})</small>` : ''}</b><small>${d(s)}</small><em>(${r(A)}${rk[1] ? `<small class="rkn">(${rk[1]})</small>` : ''}</em><small>${d(A)}<em class="frp">)</em></small></span>`; };
    const head = btn && seq ? `<small class="flb${open ? ' on' : ''}" data-flt="${btn}">승부치기 승률 <span class="dni"></span></small>` : '';
    return `<div class="tflw${open ? ' open' : ''}">` + line('승부치기 승률', x => x.tb, '', head) + (seq ? line(seqH(seq), x => x.tbSq[seq], ' tfx now') : '') + '</div>';
  }
  // ── 승부치기 이름 아랫줄 2 (state 자리): 승치 선공 · 후공 승률 (선공을 정하면 내 쪽만) ──
  function tbState(name, type, role, ny) {
    const D = get(type), me = who(D, name); if (!me) return '';
    const row = (l, k) => frRow(l, me.s.tb[k], me.a.tb[k], rk2(D, me, x => rt(x.tb[k]), x => cn(x.tb[k])), ny)
      .replace('<span class="frw', `<span data-stip="${esc(topTip(D, me, l, x => rt(x.tb[k]), x => wlS(x.tb[k]), x => cn(x.tb[k])))}" class="frw`);
    return '<div class="frg">' + (role !== 'second' ? row('승치 선공 승률', 'fst') : '') + (role !== 'first' ? row('승치 후공 승률', 'snd') : '') + '</div>';
  }
  // ── 실시간 승부치기 승률: 선공이 이길 확률 (리그 통산). fb = 이번 차례 선공 이닝 득점(끝났으면) → 그 뒤 후공 승률의 반대, 아직이면 선공 승률 ──
  function tbProb(type, fb) {
    const D = get(type); if (!D) return null;
    if (fb == null) return D.lg.fst.n ? D.lg.fst.w / D.lg.fst.n : null;
    const x = D.lg.after[Math.min(fb, 5)]; return x && x.n ? 1 - x.w / x.n : null;
  }
  const tbRun = fn => (...a) => { noG = true; try { return fn(...a); } finally { noG = false; } };
  window.IndSheet = { setKind, load, get, brief, flow, state, bankInfo, firstInfo, secondInfo, timing, tbInfo: tbRun(tbInfo), tbFlow: tbRun(tbFlow), tbState: tbRun(tbState), tbProb, perfectNo };
})();
