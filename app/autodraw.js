// 대진 데이터 밤 자동 저장 (맥 캐스터 앱 본 창에서만): 그날 경기가 다 끝나면 다음 라운드 대진으로
//   ① 대진 현황 표(00_대진표.png) ② 숫자 정리 글(00_대진_데이터.txt) ③ 경기마다 두 선수를 불러 방송 요약 '맞춤요약' 칸 캡쳐
//   → /Users/당구/대진 데이터/<첫 경기 날짜>_<대회>_<종목>_<라운드>/  (구글 드라이브 '내 드라이브/대진 데이터/' 에도 같은 폴더로 복사 — main.swift)
//   확인: 밤 21시 ~ 새벽 4시, 10분마다. 조건 = 그 종목 진행 중 경기 없음 · 오늘(새벽은 전날) 날짜 남은 경기 없음 · 다음 라운드 대진이 홈피에 있음
//         · 다음 라운드 선수들의 앞 라운드 결과가 DB 에 들어옴(자동 업데이트가 아직이면 다음 확인 때). 한 번 저장한 라운드는 다시 안 함
//   대진 현황 창 '📸 대진 데이터 저장' = 지금 바로(조건 없이 다음 라운드)
(function () {
  if (window.PBA_TOUR) return;   // 드림 · 챌린지 화면에서는 돌지 않는다
  const q = new URLSearchParams(location.search);
  if (!(window.webkit && webkit.messageHandlers && webkit.messageHandlers.pba) || !q.has('caster') || ['bcwin', 'sheetwin', 'drawwin'].some(k => q.has(k))) return;
  const KEY = 'pba_autodraw_done', LOG = 'pba_autodraw_log';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const post = m => { try { webkit.messageHandlers.pba.postMessage(m); } catch (e) {} };
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => ymd(new Date(Date.now() - 6 * 3600e3));   // 새벽 6시 전은 전날 경기일로
  const doneMap = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  const log = msg => {
    const l = (() => { try { return JSON.parse(localStorage.getItem(LOG) || '[]'); } catch (e) { return []; } })();
    l.push(`${new Date().toLocaleString('ko-KR')} ${msg}`); localStorage.setItem(LOG, JSON.stringify(l.slice(-50)));
    console.log('[대진 데이터]', msg);
  };
  const safe = s => String(s || '').replace(/[\/:\\?*"<>|]/g, '-').trim();

  // 저장할 라운드 찾기 → [{ t, rc, ms(일정 경기들) }]
  async function jobs(force) {
    const d = await DrawView.load(); if (!d) return [];
    const out = [], done = doneMap(), day = today();
    for (const t of d.tours) {
      const sched = (t.sched || []).filter(m => m.rc && m.players.every(p => p.code));
      if (!sched.length) continue;
      const rc = Math.max(...sched.map(m => m.rc)), ms = sched.filter(m => m.rc === rc);
      if (!force) {
        if (done[`${t.code}|${rc}`]) continue;
        if ((t.live || []).length) continue;                                   // 경기 중
        if (sched.some(m => !m.date || m.date <= day)) continue;               // 오늘 경기가 남음
        // 다음 라운드 선수의 이 대회 마지막 경기가 바로 앞 라운드여야(= DB 에 오늘 결과가 들어옴). 이 대회 경기가 없으면 시드 · 첫 라운드
        const L = DrawView.league(t.type), last = {};
        L.games.forEach(g => { if (g.tour === t.code && (!last[g.player] || g.round_code < last[g.player])) last[g.player] = g.round_code; });
        //  기권승은 DB 에 경기가 없어 영영 안 맞을 수 있으므로 새벽 2시가 넘으면 그대로 진행
        const late = new Date().getHours() >= 2 && new Date().getHours() < 6;
        if (!late && ms.some(m => m.players.some(p => last[p.code] && last[p.code] !== rc * 2))) continue;
      }
      out.push({ t, rc, ms });
    }
    return out;
  }
  // 방송 요약이 두 선수로 다 그려질 때까지
  async function waitBroadcast(a, b) {
    for (let i = 0; i < 80; i++) {
      const bc = document.getElementById('bc'), r = bc && bc.querySelector('.rcpsec');
      if (r && panes.a.data && panes.b.data && panes.a.data.player.id === a && panes.b.data.player.id === b && !bc.querySelector('.empty')) return r;
      await sleep(250);
    }
    return null;
  }
  let running = false;
  async function run(force) {
    if (running) return;
    running = true;
    let list = [];
    try { list = await jobs(force); } catch (e) { log('대진 확인 실패 ' + e.message); }
    if (!list.length) { running = false; if (force) alert('저장할 다음 라운드 대진이 아직 없습니다 (홈피에 다음 경기 일정이 올라오면 저장할 수 있어요).'); return; }
    window.__autoBusy = true;   // 이 동안은 새 자료가 와도 화면을 다시 불러오지 않는다 (index.html checkMeta)
    post('autostart');
    const keep = { a: panes.a.data && panes.a.data.player.id, b: panes.b.data && panes.b.data.player.id, bc: document.body.classList.contains('bcmode'), team: document.body.classList.contains('teammode') };
    if (keep.team) setApp('indiv');
    const report = [];
    try {
      for (const { t, rc, ms } of list) {
        const RN = DrawView.RN(rc), first = ms.map(m => m.date).filter(Boolean).sort()[0] || today();
        const dir = safe(`${first}_${t.name.split(/\s+/)[0]}_${t.type}_${RN}`);
        let ok = 0, n = 0;
        // ① 대진표 ② 숫자 정리
        setBroadcast(false);
        const el = DrawView.show(t.type, rc); await sleep(800);
        if (el && await pbaShootTo(el, dir, '00_대진표.png')) ok++; n++;
        const whole = document.querySelector('#draw .dgrid');   // PBA · LPBA 함께 보이는 대진 현황 전체
        if (whole && await pbaShootTo(whole, dir, '00_대진현황_전체.png')) ok++; n++;
        if (await pbaSaveText(dir, '00_대진_데이터.txt', DrawView.text(t.type, rc))) ok++; n++;
        DrawView.hide();
        // ③ 경기마다 맞춤요약
        for (const [i, m] of ms.entries()) {
          const [A, B] = m.players;
          await panes.a.load(A.code); await panes.b.load(B.code);
          setBroadcast(true);
          let sec = await waitBroadcast(A.code, B.code);
          n++;
          if (!sec) { log(`${dir} ${A.name} vs ${B.name}: 방송 요약을 못 그림`); continue; }
          if (sec.classList.contains('folded')) { const h = sec.querySelector('h3'); if (h) h.click(); }
          await sleep(1200);   // 표 글자 맞춤(fitBc3) · 글꼴이 자리 잡을 시간
          sec = document.querySelector('#bc .rcpsec') || sec;
          const file = safe(`${String(i + 1).padStart(2, '0')}_${m.no ? 'No' + m.no + '_' : ''}${A.name} vs ${B.name} 맞춤요약`) + '.png';
          if (await pbaShootTo(sec, dir, file)) ok++; else log(`${dir} ${file}: 캡쳐 실패`);
        }
        // 다 저장했으면 끝. 자동 실행에서 일부 실패하면 다음 확인(10분 뒤) 때 다시 — 3번째에도 안 되면 그만
        const d = doneMap(), k = `${t.code}|${rc}`, tries = (d['try:' + k] || 0) + 1;
        if (ok === n || tries >= 3) d[k] = new Date().toISOString(); else if (!force) d['try:' + k] = tries;
        localStorage.setItem(KEY, JSON.stringify(d));
        log(`${dir}: ${ok}/${n} 저장`);
        report.push(`${dir}  ${ok}/${n}`);
      }
    } catch (e) { log('오류 ' + e.message); report.push('오류 ' + e.message); }
    // 원래 화면으로
    setBroadcast(false);
    if (keep.a) await panes.a.load(keep.a);
    if (keep.b) await panes.b.load(keep.b);
    if (keep.bc) setBroadcast(true);
    if (keep.team) setApp('team');
    post('autoend');
    window.__autoBusy = false;
    running = false;
    if (force) alert('대진 데이터 저장\n' + report.join('\n') + '\n\n/Users/당구/대진 데이터 · 구글 드라이브 \'대진 데이터\' 폴더');
  }
  window.pbaAutoDraw = run;
  // 밤 21시 ~ 새벽 4시: 10분마다 확인
  const tick = () => { const h = new Date().getHours(); if (h >= 21 || h < 4) run(false); };
  setTimeout(tick, 60 * 1000);
  setInterval(tick, 10 * 60 * 1000);
})();
