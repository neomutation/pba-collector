// 대진 현황 (일반 · 캐스터 앱 공통, 개인투어): 머리줄 '🆚 대진' → 진행 중(없으면 최근) PBA · LPBA 투어의 라운드별 대진
//  대진 = 끝난 경기(DB league) + 진행 중 경기(홈피 live) + 남은 경기(홈피 대진표 일정, 서버 /api/draw) — 라운드가 진행되며 비는 칸 없이 채워진다
//  선수마다: 시즌 에버 · 이번 대회 에버 · 그 라운드 통산 에버 · 뱅킹 승률 · 초구 성공률 (뱅킹 · 초구는 이번 시즌, 아래 작은 글씨 통산)
//  방송 요약 · 기록지처럼 '↗ 새 창으로'(?drawwin) — 맥 앱에서는 버튼이 기본으로 새 창 (⌥ 누르고 누르면 이 창 안에서)
(function () {
  const DRAWWIN = new URLSearchParams(location.search).has('drawwin');
  const RN = rc => rc === 2 ? '결승' : rc === 4 ? '준결승' : rc === 256 ? 'Q' : rc + '강';
  const V = { data: null, err: null, round: {}, loading: false, timer: null };
  const cache = {}, leagueNow = {};   // 'pid|tour|rc' → 선수 기록 (DB 가 바뀌면 화면이 새로 고쳐지므로 그대로 둔다)

  const css = document.createElement('style');
  css.textContent = `
#draw { position: fixed; z-index: 56; left: 50%; top: 46px; transform: translateX(-50%); width: calc(100vw - 12px); height: calc(100vh - 56px); display: flex; flex-direction: column; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 24px 70px rgba(0,0,0,.5); font-variant-numeric: tabular-nums; }
#draw[hidden] { display: none; }
body.drawwin #draw { position: static; transform: none; width: auto; height: 100vh; border: 0; border-radius: 0; box-shadow: none; }
body.drawwin > :not(#draw):not(script):not(style) { display: none !important; }
body.teammode #drawBtn, html.static #drawBtn { display: none !important; }
#drawBtn.on { background: #fff; color: var(--head); }
#draw .dhead { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
#draw .dhead h3 { margin: 0; font-size: 15px; white-space: nowrap; }
#draw .dhead .dat { color: var(--sub); font-size: 12px; white-space: nowrap; }
#draw .dhead .dbtns { margin-left: auto; display: flex; gap: 5px; }
#draw button.db { border: 1px solid var(--line); background: var(--chip); color: var(--ink); border-radius: 7px; padding: 4px 11px; font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap; }
#draw .dbody { flex: 1; overflow: auto; padding: 8px 10px 20px; }
#draw .dgrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 640px), 1fr)); gap: 10px; align-items: start; }
#draw .dtour { border: 1px solid var(--line); border-radius: 10px; padding: 6px 8px 8px; min-width: 0; }
#draw .dth { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 2px 2px 6px; }
#draw .dth b.ty { font-size: 15px; font-weight: 800; }
#draw .dth .tn { color: var(--sub); font-size: 12px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 8em; }
#draw .drs { display: flex; gap: 2px; flex-wrap: wrap; }
#draw .drs button { border: 1px solid var(--line); background: var(--chip); color: var(--sub); border-radius: 6px; padding: 2px 8px; font: inherit; font-size: 12px; font-weight: 700; cursor: pointer; white-space: nowrap; }
#draw .drs button.cur { box-shadow: inset 0 0 0 1px #ffd60a; color: var(--ink); }
#draw .drs button.on { background: var(--accent); border-color: var(--accent); color: #fff; }
#draw table.dwt { width: 100%; border-collapse: collapse; font-size: 13.5px; }
#draw table.dwt th { color: var(--sub); font-size: 11.5px; font-weight: 600; padding: 3px 5px; text-align: right; white-space: nowrap; border-bottom: 1px solid var(--line); position: sticky; top: -8px; background: var(--panel); z-index: 1; }
#draw table.dwt th:nth-child(-n+2) { text-align: left; }
#draw table.dwt td { padding: 3px 5px; text-align: right; white-space: nowrap; vertical-align: top; line-height: 1.25; }
#draw table.dwt td small { display: block; color: var(--sub); font-size: 10.5px; font-weight: 500; }
#draw table.dwt tbody + tbody tr:first-child td { border-top: 1px solid var(--line); }
#draw table.dwt tbody tr:first-child td { padding-top: 6px; } #draw table.dwt tbody tr:last-child td { padding-bottom: 6px; }
#draw td.dno { text-align: left !important; cursor: pointer; width: 1%; }
#draw td.dno b { font-size: 12px; } #draw td.dno:hover b { color: var(--accent); }
#draw td.dno .st { display: inline-block; margin-top: 2px; font-size: 10.5px; font-weight: 800; border-radius: 4px; padding: 0 5px; }
#draw .st.sched { background: var(--chip); color: var(--sub); } #draw .st.live { background: #e5484d; color: #fff; } #draw .st.done { background: color-mix(in srgb, #34c759 22%, transparent); color: #34c759; }
#draw td.dnm { text-align: left !important; font-weight: 800; font-size: 14px; cursor: pointer; }
#draw td.dnm:hover { color: var(--accent); }
#draw td.dnm.win { color: #34c759; } #draw td.dnm.lose { opacity: .55; }
#draw td .hi { color: #34c759; font-weight: 800; }
#draw td .nil { color: var(--sub); }
#draw .dmsg { color: var(--sub); padding: 14px 4px; font-size: 13px; }
@media (max-width: 760px) { #draw table.dwt { font-size: 12.5px; } #draw table.dwt td, #draw table.dwt th { padding: 3px 3px; } #draw td.dnm { font-size: 13px; } }
`;
  document.head.appendChild(css);

  const btn = document.createElement('button');
  btn.id = 'drawBtn'; btn.className = 'bcbtn'; btn.innerHTML = '🆚 대진<span class="hl"> 현황</span>';
  const bcBtnEl = document.getElementById('bcBtn');
  bcBtnEl.parentNode.insertBefore(btn, bcBtnEl);
  const box = document.createElement('div');
  box.id = 'draw'; box.hidden = true;
  document.body.appendChild(box);

  // ── 자료 ──
  async function load() {
    if (V.loading) return;
    V.loading = true;
    try {
      const d = await api('/api/draw');
      if (!d || !d.tours) throw new Error('none');
      await Promise.all(d.tours.map(async t => { leagueNow[t.type] = await league(t.type); }));
      V.data = d; V.err = null;
    } catch (e) { V.err = STATIC ? '웹 버전에서는 대진을 받을 수 없습니다 (맥 앱에서 열어 주세요).' : '홈피에서 대진을 받지 못했습니다. 잠시 뒤 ↻ 를 눌러 주세요.'; }
    V.loading = false;
    render();
  }
  const byPlayer = L => {
    if (L._byP) return L._byP;
    const m = {}; L.games.forEach(g => (m[g.player] || (m[g.player] = [])).push(g));
    return (L._byP = m);
  };
  function stat(L, pid, t, rc) {
    const k = pid + '|' + t.code + '|' + rc;
    if (cache[k]) return cache[k];
    const gs = byPlayer(L)[pid] || [];
    const S = gs.filter(g => g.season === t.season), T = gs.filter(g => g.tour === t.code), R = gs.filter(g => g.round_code === rc);
    const oS = calc(S), oA = calc(gs), oT = calc(T), oR = calc(R), w = xs => xs.filter(g => g.win).length;
    return (cache[k] = {
      sAvg: oS.avg, sN: S.length, sW: w(S),
      tAvg: oT.avg, tN: T.length, tW: w(T),
      rAvg: oR.avg, rN: R.length, rW: w(R),
      bk: oS.bankWinRate, bkW: oS.bankWin, bkN: oS.bankWin + oS.bankLose, bkA: oA.bankWinRate,
      fb: oS.fbSuccess, fbH: oS.fbHit, fbN: oS.fbN, fbA: oA.fbSuccess,
    });
  }
  // 그 라운드 경기: 끝난 경기(DB) > 진행 중(live) > 남은 경기(일정). 같은 두 선수면 앞의 것을 쓴다
  function matchesOf(t, L, rc) {
    const out = [], seen = new Set(), key = (a, b) => [a, b].sort().join('|');
    const done = {};
    L.games.forEach(g => { if (g.tour === t.code && g.round_code === rc && !done[g.pst]) done[g.pst] = g; });
    Object.values(done).sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')) || a.pst - b.pst).forEach(g => {
      seen.add(key(g.player, g.opp));
      out.push({ st: 'done', p: [{ code: g.player, name: g.player_name }, { code: g.opp, name: g.opp_name }], score: [g.sw, g.sl], win: g.win ? 0 : 1, date: g.date, time: g.time });
    });
    (t.live || []).filter(m => m.rc === rc).sort((a, b) => (a.no || 0) - (b.no || 0)).forEach(m => {
      const k = key(m.players[0].code, m.players[1].code); if (seen.has(k)) return; seen.add(k);
      out.push({ st: 'live', no: m.no, p: m.players, score: m.players.map(p => p.sets) });
    });
    (t.sched || []).filter(m => m.rc === rc).sort((a, b) => (a.no || 0) - (b.no || 0)).forEach(m => {
      const k = key(m.players[0].code, m.players[1].code); if (seen.has(k)) return; seen.add(k);
      out.push({ st: 'sched', no: m.no, p: m.players, date: m.date, time: m.time, sets: m.sets });
    });
    return out;
  }
  function roundsOf(t, L) {
    const s = new Set();
    L.games.forEach(g => { if (g.tour === t.code && g.round_code) s.add(g.round_code); });
    const up = (t.live || []).concat(t.sched || []).map(m => m.rc).filter(Boolean);
    up.forEach(rc => s.add(rc));
    const list = [...s].sort((a, b) => b - a);
    const cur = up.length ? Math.max(...up) : list[list.length - 1];   // 진행 중 · 남은 경기가 있는 가장 앞 라운드, 없으면 마지막 라운드
    return { list, cur };
  }

  // ── 그리기 ──
  const num = v => v == null ? '<span class="nil">–</span>' : v.toFixed(3);
  const pc = v => v == null ? '<span class="nil">–</span>' : pct(v);
  const wl = (n, w) => n ? `${n}경기 ${w}승 ${n - w}패` : '';
  const cell = (v, sub, hi) => `<td>${hi ? `<span class="hi">${v}</span>` : v}${sub ? `<small>${sub}</small>` : '<small>&nbsp;</small>'}</td>`;
  const KEYS = ['sAvg', 'tAvg', 'rAvg', 'bk', 'fb'];
  function matchHtml(m, t, L, rc) {
    const S = m.p.map(p => p.code ? stat(L, p.code, t, rc) : {});
    const better = k => { const a = S[0][k], b = S[1][k]; return a == null || b == null || a === b ? [false, false] : [a > b, b > a]; };
    const hi = Object.fromEntries(KEYS.map(k => [k, better(k)]));
    const stHtml = m.st === 'done' ? `<span class="st done">종료 ${m.score[0]}:${m.score[1]}</span>`
      : m.st === 'live' ? `<span class="st live">진행 중${m.score[0] != null ? ` ${m.score[0]}:${m.score[1]}` : ''}</span>`
      : `<span class="st sched">예정</span>`;
    const when = m.st === 'sched' ? [m.time, m.sets ? `${m.sets}세트` : ''].filter(Boolean).join(' · ') : m.st === 'done' && m.time ? String(m.time).slice(-5) : '';
    const noCell = `<td class="dno" rowspan="2" data-pair="${esc(m.p.map(p => p.code || '').join(','))}"><b>${m.no ? 'No ' + m.no : RN(rc)}</b>${when ? `<small>${esc(when)}</small>` : ''}${stHtml}</td>`;
    return '<tbody>' + m.p.map((p, i) => {
      const s = S[i], cls = m.st === 'done' ? (m.win === i ? ' win' : ' lose') : '';
      return `<tr>${i ? '' : noCell}<td class="dnm${cls}" data-pid="${esc(p.code || '')}">${esc(p.name || '')}</td>`
        + cell(num(s.sAvg), wl(s.sN, s.sW), hi.sAvg[i])
        + cell(num(s.tAvg), s.tN ? `${s.tN}경기` : '', hi.tAvg[i])
        + cell(num(s.rAvg), wl(s.rN, s.rW), hi.rAvg[i])
        + cell(pc(s.bk), s.bkN ? `${s.bkW}/${s.bkN} · 통산 ${pct(s.bkA)}` : '', hi.bk[i])
        + cell(pc(s.fb), s.fbN ? `${s.fbH}/${s.fbN} · 통산 ${pct(s.fbA)}` : '', hi.fb[i]) + '</tr>';
    }).join('') + '</tbody>';
  }
  function tourHtml(t) {
    const L = leagueNow[t.type];
    if (!L) return '';
    const { list, cur } = roundsOf(t, L);
    let rc = V.round[t.type];
    if (!list.includes(rc)) rc = cur;
    const ms = rc ? matchesOf(t, L, rc) : [];
    const head = `<div class="dth"><b class="ty">${esc(t.type)}</b><span class="tn" title="${esc(t.name)}">${esc(t.name)}</span><span class="drs">${list.map(r => `<button data-rc="${r}" data-ty="${esc(t.type)}" class="${r === rc ? 'on' : ''}${r === cur ? ' cur' : ''}">${RN(r)}</button>`).join('')}</span></div>`;
    if (!ms.length) return `<div class="dtour" data-ty="${esc(t.type)}">${head}<div class="dmsg">대진이 아직 없습니다.</div></div>`;
    return `<div class="dtour" data-ty="${esc(t.type)}">${head}<table class="dwt"><thead><tr><th>경기</th><th>선수</th><th>시즌 에버</th><th>이번 대회 에버</th><th>${RN(rc)} 통산 에버</th><th>뱅킹 승률</th><th>초구 성공률</th></tr></thead>${ms.map(m => matchHtml(m, t, L, rc)).join('')}</table></div>`;
  }
  function render() {
    const top = `<div class="dhead"><h3>🆚 대진 현황</h3><span class="dat">${V.data ? `홈피 ${esc(V.data.at)} 기준 · 뱅킹 · 초구는 이번 시즌` : ''}</span><span class="dbtns">${window.pbaAutoDraw || (DRAWWIN && window.opener && window.opener.pbaAutoDraw) ? '<button class="db" data-act="save" title="다음 라운드 대진 · 경기마다 맞춤요약을 대진 데이터 폴더(구글 드라이브)에 저장">📸 대진 데이터 저장</button>' : ''}<button class="db" data-act="reload">↻</button>${DRAWWIN ? '<button class="db" data-act="close">창 닫기</button>' : '<button class="db" data-act="pop">↗ 새 창으로</button><button class="db" data-act="close">✕</button>'}</span></div>`;
    const body = V.err ? `<div class="dmsg">${esc(V.err)}</div>` : !V.data ? '<div class="dmsg">대진을 받는 중…</div>' : `<div class="dgrid">${V.data.tours.map(tourHtml).join('')}</div>`;
    const sc = box.querySelector('.dbody'), y = sc ? sc.scrollTop : 0;   // 다시 그려도 보던 자리 그대로
    box.innerHTML = top + `<div class="dbody">${body}</div>`;
    box.querySelector('.dbody').scrollTop = y;
  }
  const refresh = load;

  // ── 열기 · 닫기 ──
  function show(on) {
    box.hidden = !on; btn.classList.toggle('on', on);
    clearInterval(V.timer);
    if (on) { render(); refresh(); V.timer = setInterval(() => { if (!box.hidden && !document.hidden) refresh(); }, 60000); }
  }
  function popOut() {
    const s = location.search.slice(1);
    const w = window.open('/?' + (s ? s + '&' : '') + 'drawwin', 'pbadraw', 'width=1300,height=900');
    if (!w) { alert('새 창을 열지 못했습니다. 바탕화면 앱을 껐다가 다시 켜 주세요.'); return; }
    try { webkit.messageHandlers.pba.postMessage('drawfocus'); } catch (e) { w.focus(); }
    show(false);
  }
  btn.addEventListener('click', e => {
    if (!box.hidden) { show(false); return; }
    if (typeof NATIVE !== 'undefined' && NATIVE && !e.altKey) popOut(); else show(true);
  });
  // 두 선수 · 한 선수를 본 창 개인투어 칸에 띄운다 (새 창이면 그 창을 연 본 창에)
  function openPlayers(ids) {
    let host = window;
    try { if (DRAWWIN && window.opener && !window.opener.closed && window.opener.indivPanes) host = window.opener; } catch (e) {}
    const P = host.indivPanes; if (!P) return;
    try { host.setApp && host.setApp('indiv'); } catch (e) {}
    if (ids[0]) P.a.load(ids[0]);
    if (ids[1]) P.b.load(ids[1]);
    if (DRAWWIN) { try { host.focus(); } catch (e) {} } else show(false);
  }
  box.addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    if (a) { const k = a.dataset.act; if (k === 'reload') refresh(); else if (k === 'save') { const host = DRAWWIN && window.opener && window.opener.pbaAutoDraw ? window.opener : window; if (confirm('다음 라운드 대진을 지금 저장할까요? (경기마다 맞춤요약 캡쳐 · 잠시 화면이 바뀝니다)')) host.pbaAutoDraw(true); } else if (k === 'pop') popOut(); else if (k === 'close') { if (DRAWWIN) window.close(); else show(false); } return; }
    const r = e.target.closest('[data-rc]');
    if (r) { V.round[r.dataset.ty] = +r.dataset.rc; render(); return; }
    const pr = e.target.closest('[data-pair]');
    if (pr) { openPlayers(pr.dataset.pair.split(',')); return; }
    const p = e.target.closest('[data-pid]');
    if (p && p.dataset.pid) {
      // 선수 이름: 그 경기 두 선수 중 이 선수를 왼쪽 칸에
      const tb = p.closest('tbody'), ids = [...tb.querySelectorAll('[data-pid]')].map(x => x.dataset.pid);
      openPlayers(ids[0] === p.dataset.pid ? ids : ids.slice().reverse());
    }
  });
  // ── 밤 자동 저장(autodraw.js)에 쓰는 것 ──
  const lineOf = (m, t, L, rc) => {
    const S = m.p.map(p => p.code ? stat(L, p.code, t, rc) : {});
    const head = [m.no ? `No ${m.no}` : RN(rc), m.date, m.time, m.sets ? `${m.sets}세트` : '', m.st === 'done' ? `종료 ${m.score[0]}:${m.score[1]}` : m.st === 'live' ? '진행 중' : ''].filter(Boolean).join(' · ');
    const f = v => v == null ? '-' : v.toFixed(3), p = v => v == null ? '-' : pct(v);
    return head + '\n' + m.p.map((pl, i) => { const s = S[i]; return `  ${pl.name}: 시즌 에버 ${f(s.sAvg)} (${wl(s.sN, s.sW) || '0경기'}) · 이번 대회 에버 ${f(s.tAvg)} (${s.tN || 0}경기) · ${RN(rc)} 통산 에버 ${f(s.rAvg)} (${wl(s.rN, s.rW) || '0경기'}) · 뱅킹 승률 시즌 ${p(s.bk)} (${s.bkW || 0}/${s.bkN || 0}) 통산 ${p(s.bkA)} · 초구 성공률 시즌 ${p(s.fb)} (${s.fbH || 0}/${s.fbN || 0}) 통산 ${p(s.fbA)}`; }).join('\n');
  };
  window.DrawView = {
    RN,
    async load() { await load(); return V.err ? null : V.data; },
    league: type => leagueNow[type],
    matches(type, rc) { const t = V.data && V.data.tours.find(x => x.type === type), L = leagueNow[type]; return t && L ? matchesOf(t, L, rc) : []; },
    // 패널을 열고 그 종목 · 라운드를 보이게 → 그 종목 칸(.dtour)
    show(type, rc) { box.hidden = false; btn.classList.add('on'); V.round[type] = rc; render(); return box.querySelector(`.dtour[data-ty="${type}"]`); },
    hide() { show(false); },
    text(type, rc) {
      const t = V.data.tours.find(x => x.type === type), L = leagueNow[type];
      return `${t.name} · ${type} ${RN(rc)}\n홈피 ${V.data.at} 기준 · 뱅킹 승률 · 초구 성공률은 이번 시즌(통산 함께)\n\n` + matchesOf(t, L, rc).map(m => lineOf(m, t, L, rc)).join('\n\n') + '\n';
    },
  };
  if (DRAWWIN) { document.body.classList.add('drawwin'); document.title = '대진 현황'; show(true); }
})();
