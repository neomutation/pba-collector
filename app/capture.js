// 앱 영역 캡쳐 (맥 앱에서만 · 프바 앱 · 캐스터 앱 모두): 찍은 그림은 클립보드로 → 다른 앱에 ⌘V
//   ⌘C  커서가 있는 칩·항목 (바로 다시 누르면 한 단계 위 항목)   글자를 골라 놓았거나 입력칸에서는 원래 복사
//       커서가 떠 있는 말풍선 안이면 그 말풍선 (바로 다시 누르면 말풍선 + 아래 항목)
//   ⌘1 / ⌘2  1번 / 2번 선수(팀) 칸의 모든 상위·하위 키워드를 전부 펼쳐 위아래 안 잘리게 한 장으로 (찍은 뒤 원래 켜 둔 키워드로 되돌림)
//   ⌘T  두 선수(팀) 칸을 전부 펼쳐 표 · 글자 위주 Markdown 텍스트로 (AI 에게 넘길 용도): 클립보드 + 캡쳐 폴더에 .md (그래프 · 그림은 뺌, 찍은 뒤 원래대로)
//   ⌘Y  커서가 있는 항목(칩 · 표 · 말풍선)만 같은 방식의 Markdown 텍스트로 (바로 다시 누르면 한 단계 위 항목, 펼치지 않고 지금 보이는 그대로)
//   ⌘0  메인 화면에서 두 선수(팀) 모두 전부 펼쳐 한 장으로 (방송 요약 아님)
//   ⌘A  지금 앱 화면 전체   입력칸에서는 원래 전체 선택
//   찍은 그림은 /Users/당구/캡쳐 폴더에도 PNG 로 저장 (맥 앱이 저장)
//   방송 요약(본 창 · 새 창 모두): 위쪽 '📷 캡쳐' = 보이는 요약 전체, 칸 제목 옆 📷 = 그 칸 전체
//   ⌘C · 📷 칸은 화면보다 길어도 위아래 안 잘리게 스크롤하며 나눠 찍어 이어 붙인다 (⌘1·⌘2·⌘A · 위쪽 캡쳐는 보이는 화면만)
(() => {
  if (!(window.webkit && webkit.messageHandlers && webkit.messageHandlers.pba)) return;
  document.body.classList.add('cancap');
  let mx = -1, my = -1, last = null;   // last: 바로 전 ⌘C 로 찍은 항목 (다시 누르면 그 위 항목)
  addEventListener('mousemove', e => { mx = e.clientX; my = e.clientY; }, true);

  // 항목 상자: 배경 · 테두리 · 둥근 모서리가 있거나 표 · 카드
  const isBox = n => {
    if (n.matches('td, th, tr, tbody, thead')) return false;
    const r = n.getBoundingClientRect(); if (r.width < 14 || r.height < 12) return false;
    if (n.matches('table, .card, .sec, .kpi, .tile')) return true;
    const s = getComputedStyle(n), bg = s.backgroundColor;
    return (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderRadius) > 0 || s.boxShadow !== 'none';
  };
  const TOP = '.pane, #bc, #tbc, #board, #sheet, body';
  const boxAbove = n => { for (n = n && n.parentElement; n && n !== document.body; n = n.parentElement) { if (isBox(n)) return n; if (n.matches(TOP)) return n; } return null; };
  const boxAt = el => { for (let n = el; n && n !== document.body; n = n.parentElement) { if (n.matches(TOP) || isBox(n)) return n; } return null; };

  // 보이는 부분만: 화면 · 스크롤 칸 밖은 잘라낸다
  const visRect = el => {
    let { left: l, top: t, right: r, bottom: b } = el.getBoundingClientRect();
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p); if (!/(auto|scroll|hidden)/.test(s.overflow + s.overflowY + s.overflowX)) continue;
      const q = p.getBoundingClientRect(); l = Math.max(l, q.left); t = Math.max(t, q.top); r = Math.min(r, q.right); b = Math.min(b, q.bottom);
    }
    l = Math.max(l, 0); t = Math.max(t, 0); r = Math.min(r, innerWidth); b = Math.min(b, innerHeight);
    return r - l >= 4 && b - t >= 4 ? { l, t, w: r - l, h: b - t } : null;
  };

  let tip, tipT;
  const say = (msg, rc) => {
    if (!tip) { tip = document.createElement('div'); tip.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;background:rgba(20,24,30,.92);color:#fff;font:600 13px -apple-system,sans-serif;padding:8px 14px;border-radius:8px;pointer-events:none;white-space:nowrap'; document.body.appendChild(tip); }
    tip.textContent = msg; tip.hidden = false;
    if (rc) { const f = document.createElement('div'); f.style.cssText = `position:fixed;left:${rc.l}px;top:${rc.t}px;width:${rc.w}px;height:${rc.h}px;z-index:99998;outline:2px solid #4aa3ff;outline-offset:-2px;background:rgba(74,163,255,.12);pointer-events:none;transition:opacity .5s`; document.body.appendChild(f); setTimeout(() => { f.style.opacity = '0'; }, 250); setTimeout(() => f.remove(), 800); }
    clearTimeout(tipT); tipT = setTimeout(() => { tip.hidden = true; }, 1400);
  };

  // 저장 파일 이름 = 선수 이름 + 항목 이름 (앞에 날짜는 맥 앱이 붙인다: '2026-12-10 김가영 세부 기록.png')
  const txt = n => (n ? n.textContent : '').replace(/[▾✕📷]/gu, '').replace(/^\s*\p{Extended_Pictographic}️?\s*/u, '').replace(/\s+/g, ' ').trim();
  const h2Of = p => { const h = p && p.querySelector('h2'); return !h ? '' : h.children.length ? [...h.children].map(txt).filter(Boolean).join(' ') : txt(h); };   // 팀 이름은 두 줄(span) → 띄어 쓴다
  const bcWho = root => [...root.querySelectorAll('.bchead .bp b')].map(x => txt(x)).filter(Boolean).join(' vs ');
  const whoOf = el => {
    if (el && el.closest && el.closest('#board')) { const q = document.querySelector('#board input'); return q && q.value.trim() ? q.value.trim() : ''; }   // 순위 창: 검색한 이름 (아래 선수 칸 이름이 아님)
    const pane = el && el.closest && el.closest('.pane'); if (pane) return h2Of(pane);
    const bc = el && el.closest && el.closest('#bc, #tbc'); if (bc) return bcWho(bc);
    return ['A', 'B'].map(k => h2Of(paneOf(k))).filter(Boolean).join(' vs ');   // 화면 전체 등: 보이는 두 선수(팀)
  };
  const itemOf = el => {
    if (!el || !el.closest) return '화면';
    if (el.closest('#board')) { const on = [...document.querySelectorAll('#board button.on')].map(b => txt(b).replace(/[▴▾]/g, '').trim()).filter(Boolean); return ['순위', ...new Set(on)].join(' '); }   // 순위 창: 켜진 탭 · 종목 · 묶음 · 항목
    const bsec = el.closest('#bc section, #tbc section'), bh = bsec && bsec.querySelector('h3');
    if (bh) return [...bh.childNodes].filter(n => n.nodeType === 3 || !n.matches('.n, small, button, .fgrp')).map(n => n.textContent).join('').replace(/\s+/g, ' ').trim() || '방송 요약';
    if (el.closest('#bc, #tbc')) return '방송 요약';
    const lab = el.closest('[data-label]');
    const sec = el.closest('.sec'), st = sec && txt(sec.querySelector('.sechead b'));
    const pl = el.closest('[data-plabel]'), pt = pl && sec && sec.contains(pl) ? pl.dataset.plabel : '';
    if (lab) { const l = lab.dataset.label.replace(/\s+/g, ' ').trim(); return st && !l.includes(st) ? `${st} ${l}` : l; }
    if (st) return pt ? `${st} ${pt}` : st;
    if (el.closest('.profile') || el.querySelector(':scope > .profile')) return '프로필';
    if (el.closest('.tilecard')) return '항목 칸';
    if (el.closest('#sheet')) return '경기 기록지';
    if (el.closest('.pane')) return '선수 영역';
    return '화면';
  };
  const nameOf = (el, item) => [whoOf(el), item || itemOf(el)].filter(Boolean).join(' ');
  // 지금 떠 있는 말풍선: 순위 · 기록 말풍선(.rkbub)은 커서 위나 옆에 떠서 커서가 그 안에 들어가지 않으므로, 화면에 보이면 그것을 대상으로 (⌘C ⌘Y)
  //  글자만 있는 작은 말풍선(.tipbox)은 커서가 그 안에 있을 때만
  const vis = b => { if (b.hidden) return false; const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; };
  const bubNow = () => {
    const inside = [...document.querySelectorAll('.rkbub, .tipbox')].find(b => { if (!vis(b)) return false; const r = b.getBoundingClientRect(); return mx >= r.left && mx <= r.right && my >= r.top && my <= r.bottom; });
    if (inside) return inside;
    const rb = document.querySelector('.rkbub'); return rb && vis(rb) && rb.textContent.trim() ? rb : null;
  };
  // 저장 파일 이름용 말풍선 이름: 맨 위 제목 줄
  const bubName = (b, at) => { const t = b.querySelector('.rkh0'), tt = t ? txt(t) : ''; return nameOf(at, `${tt ? tt.slice(0, 40) : itemOf(at)} 말풍선`); };

  let busy = false;
  const shoot = (rc, label, fname, after) => {   // after: 끝나면(성공 · 실패 · 시간 초과) 한 번   // fname: 저장 파일 이름 (당구/캡쳐 폴더, 앞에 날짜)
    if (!rc) { say('찍을 영역이 화면에 없습니다'); return; }
    if (busy) return; busy = true;
    if (tip) tip.hidden = true;
    document.body.classList.add('capshot');   // 마우스 올림 표시가 그림에 찍히지 않게
    const cb = window.pbaCapDone = ok => { if (cb.fired) return; cb.fired = true; if (after) after(); busy = false; document.body.classList.remove('capshot'); say(ok ? `📋 ${label} 복사 · 캡쳐 폴더에 저장됨` : '캡쳐하지 못했습니다', ok ? rc : null); };
    requestAnimationFrame(() => webkit.messageHandlers.pba.postMessage(`cap:${[rc.l, rc.t, rc.w, rc.h, innerWidth].map(v => Math.round(v * 100) / 100).join(',')}|${fname || label}`));
    setTimeout(() => cb(false), 4000);   // 앞 캡쳐의 시간 초과가 다음 캡쳐를 끝내지 않게 자기 함수만
  };

  // 항목 전체 찍기: 화면보다 긴 항목도 위아래 안 잘리게 — 스크롤 칸을 조금씩 내리며 조각을 찍고 맥 앱이 이어 붙인다
  //  찍는 동안 스크롤 칸 안의 '붙어 다니는 머리줄'(sticky)은 제자리로 돌려 내용을 덮지 않게 한다 (끝나면 원래대로)
  const scrollerOf = el => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 2) return p;
    }
    return document.scrollingElement;
  };
  // 그림이 바뀔 때까지 기다림 (창이 가려져 requestAnimationFrame 이 멈춰도 0.25초 뒤엔 넘어간다)
  const frame = () => new Promise(r => { let d = false; const go = () => { if (!d) { d = true; r(); } }; requestAnimationFrame(() => requestAnimationFrame(go)); setTimeout(go, 250); });
  //  to = { dir, file }: 밤 자동 저장(autodraw.js) — 한 장이어도 조각 방식으로 찍어 '대진 데이터/폴더' 에 저장 (클립보드 · 캡쳐 폴더 안 씀)
  async function shootFull(el, label, fname, to) {
    if (!el || el === document.body) { shoot(visRect(document.documentElement), label, fname); return; }
    if (busy) return;
    const sc = scrollerOf(el), isDoc = sc === document.scrollingElement;
    const sticky = [];
    (isDoc ? document.body : sc).querySelectorAll('*').forEach(n => { if (getComputedStyle(n).position === 'sticky' && !n.contains(el)) { sticky.push([n, n.style.position]); n.style.position = 'static'; } });
    // 스크롤하면 따라 내려오는 표 머리줄(index.html stickHeads, transform)도 찍는 동안은 제자리에
    document.body.classList.add('capfull');
    (isDoc ? document : sc).querySelectorAll('table[data-hdy]').forEach(t => { t.dataset.hdy = 0; t.classList.remove('hfloat'); if (t.tHead) t.tHead.querySelectorAll('th, td').forEach(c => { c.style.transform = ''; }); });
    const y0 = sc.scrollTop;
    const restore = () => { sticky.forEach(([n, p]) => { n.style.position = p; }); document.body.classList.remove('capfull'); sc.scrollTop = y0; if (typeof stickHeads === 'function') stickHeads(isDoc ? null : sc); };
    // 스크롤 칸이 화면에 보이는 범위 (다른 스크롤 칸 · 화면 밖은 잘라냄)
    const view = () => {
      let t = 0, b = innerHeight, l = 0, r = innerWidth;
      for (let p = isDoc ? null : sc; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p); if (p !== sc && !/(auto|scroll|hidden)/.test(s.overflow + s.overflowY)) continue;
        const q = p.getBoundingClientRect(); t = Math.max(t, q.top); b = Math.min(b, q.bottom); l = Math.max(l, q.left); r = Math.min(r, q.right);
      }
      return { t, b, l, r };
    };
    await frame();
    let R = el.getBoundingClientRect(), V = view();
    const H = R.height;
    // 한 화면에 다 들어가면 한 장
    if (!to && H <= V.b - V.t) {
      if (R.top < V.t || R.bottom > V.b) { sc.scrollTop += R.top - V.t - Math.max(0, (V.b - V.t - H) / 2); await frame(); }
      const rc = visRect(el);
      if (!rc) { restore(); shoot(null); return; }
      shoot(rc, label, fname, restore);
      return;
    }
    busy = true; if (tip) tip.hidden = true;
    document.body.classList.add('capshot');
    const finish = (ok, rc) => { busy = false; document.body.classList.remove('capshot'); restore(); if (to) { to.done && to.done(ok); return; } say(ok ? `📋 ${label} 복사 · 캡쳐 폴더에 저장됨` : '캡쳐하지 못했습니다', ok ? rc : null); };
    const part = rc => new Promise(res => {
      window.pbaCapPart = res;
      webkit.messageHandlers.pba.postMessage(`cappart:${[rc.l, rc.t, rc.w, rc.h, innerWidth].map(v => Math.round(v * 100) / 100).join(',')}`);
      setTimeout(() => res(false), 4000);
    });
    webkit.messageHandlers.pba.postMessage('capbegin');
    let y = 0, n = 0, ok = true;
    while (H - y >= 1 && n++ < 60) {   // 1px 미만 남은 소수점은 버린다
      sc.scrollTop += el.getBoundingClientRect().top + y - V.t;   // 아직 안 찍은 부분 첫 줄을 보이는 맨 위로
      await frame();
      R = el.getBoundingClientRect(); V = view();
      const top = Math.max(R.top + y, V.t), bot = Math.min(R.bottom, V.b);
      // 스크롤이 끝까지 내려가 더 못 올리면, 이미 찍은 부분은 빼고 남은 부분만
      const l = Math.max(R.left, V.l, 0), r = Math.min(R.right, V.r, innerWidth);
      const h = Math.floor(bot - top);
      if (h < 1 || r - l < 4) { ok = false; break; }
      // 조각 경계가 소수점이면 이음매가 생기므로 정수 px 로
      const t = Math.round(top);
      if (!(await part({ l, t, w: r - l, h }))) { ok = false; break; }
      y = t + h - R.top;
    }
    if (!ok) { webkit.messageHandlers.pba.postMessage('capbegin'); finish(false); return; }
    const rc = visRect(el);
    const cb = window.pbaCapDone = okk => { if (cb.fired) return; cb.fired = true; finish(okk, rc); };
    webkit.messageHandlers.pba.postMessage(to ? `capsave:${to.dir}|${to.file}` : `capend:${fname || label}`);
    setTimeout(() => cb(false), 6000);
  }

  // 밤 자동 저장용: 항목 전체를 '대진 데이터/<dir>/<file>' 로 → 성공 여부 Promise
  window.pbaShootTo = (el, dir, file) => new Promise(res => { if (busy) { res(false); return; } shootFull(el, file, file, { dir, file, done: res }); setTimeout(() => res(false), 60000); });
  window.pbaSaveText = (dir, file, text) => new Promise(res => { window.pbaTextDone = res; webkit.messageHandlers.pba.postMessage(`savetext:${dir}|${file}\n${text}`); setTimeout(() => res(false), 5000); });

  // 방송 요약 캡쳐 버튼 (제목 줄 클릭 = 접기가 되지 않게 먼저 받는다)
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-bccap]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const root = b.closest('#bc, #tbc'), top = root && root.querySelector('.bctop'); if (!root) return;
    const who = [...root.querySelectorAll('.bchead .bp b')].map(x => x.textContent.trim()).join(' vs ');
    const below = rc => { const tb = top ? top.getBoundingClientRect().bottom : 0; if (!rc || rc.t >= tb) return rc; const h = rc.h - (tb - rc.t); return h >= 4 ? { ...rc, t: tb, h } : null; };
    if (b.dataset.bccap === 'all') { shoot(below(visRect(root)), '방송 요약', [who, '방송 요약'].filter(Boolean).join(' ')); return; }
    const sec = b.closest('section'), h3 = sec.querySelector('h3');
    const name = h3 ? [...h3.childNodes].filter(n => n.nodeType === 3 || !n.matches('.n, small, button, .fgrp')).map(n => n.textContent).join('').trim() : '';
    // 접힌 칸이면 펼치고, 칸 머리를 맨 위 막대 바로 아래로 올린 뒤 찍는다 (화면보다 긴 칸은 보이는 데까지)
    //  화면보다 긴 칸도 위아래 안 잘리게 나눠 찍어 이어 붙인다 (shootFull)
    if (sec.classList.contains('folded') && h3) h3.click();
    requestAnimationFrame(() => requestAnimationFrame(() => shootFull(sec, `'${name}' 칸`, [who, name || '방송 요약'].filter(Boolean).join(' '))));
  }, true);

  const paneOf = k => {
    const id = document.body.classList.contains('teammode') ? `#tpane${k}` : `#pane${k}`;
    const p = document.querySelector(id); return p && p.offsetParent ? p : null;
  };

  // ── ⌘1 ⌘2 ⌘0: 모든 상위 · 하위 키워드를 켜 전부 펼친 채 한 장으로 ──
  //  켜 둔 키워드 · 버튼과 상관없이: 세부 기록 칩 전부 → 칸마다 하위 키워드 전부 → 라운드별 · 세트별 보기 버튼 전부. 찍고 나면 원래 상태로 되돌린다
  //  찍는 동안만 두 칸이 안에서 스크롤하지 않고 위아래로 쭉 늘어나게 해 페이지를 나눠 찍는다 (shootFull)
  const st = document.createElement('style');
  st.textContent = 'html.capexpand, html.capexpand body { height: auto !important; } body.capexpand .panes { flex: none !important; height: auto !important; } body.capexpand .pane { overflow: visible !important; }';
  document.head.appendChild(st);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const instOf = p => { const m = /^(t?)pane([AB])$/.exec(p.id); return m ? ((m[1] ? window.teamPanes : window.indivPanes) || {})[m[2].toLowerCase()] : null; };
  const KEEP = /^pba_(t?tiles_|secparts$|t?roundshow$|t?setshow$)/;
  const snapOf = p => { const inst = instOf(p), ls = {}; Object.keys(localStorage).filter(k => KEEP.test(k)).forEach(k => { ls[k] = localStorage.getItem(k); });
    return { inst, ls, opened: inst && inst.opened ? inst.opened.slice() : null, round: inst && inst.roundShow ? { ...inst.roundShow } : null, set: inst && inst.setShow ? { ...inst.setShow } : null }; };
  const restoreOf = s => {
    Object.keys(localStorage).filter(k => KEEP.test(k) && !(k in s.ls)).forEach(k => localStorage.removeItem(k));
    Object.entries(s.ls).forEach(([k, v]) => localStorage.setItem(k, v));
    const i = s.inst; if (!i) return;
    if (s.opened) i.opened = s.opened; if (s.round) i.roundShow = s.round; if (s.set) i.setShow = s.set;
    try { i.renderSecs(); } catch (e) {}
  };
  async function expandAll(p) {
    p.querySelectorAll('[data-tile], [data-ttile]').forEach(t => { if (!t.classList.contains('on')) t.click(); });   // 상위 키워드(칩) 전부 열기
    await frame();
    for (let r = 0; r < 5; r++) {   // 하위 키워드: 칸의 스위치는 '켠 게 있으면 모두 끄기'라서 안 켜진 게 남으면 한 번 더
      let did = false;
      p.querySelectorAll('.sec').forEach(sec => {
        const bs = [...sec.querySelectorAll('button[data-part]')]; if (!bs.length || bs.every(b => b.classList.contains('on'))) return;
        const sw = sec.querySelector('[data-pswitch]'); if (sw) { sw.click(); did = true; }
      });
      await frame(); if (!did) break;
    }
    for (let r = 0; r < 6; r++) {   // 라운드별 · 세트별 보기 버튼(승률 · 에버 · 탈락 횟수 …) 전부 켜기 — 누르면 칸이 다시 그려지므로 하나씩
      const b = [...p.querySelectorAll('[data-rs], [data-ss]')].find(x => !x.classList.contains('on')); if (!b) break;
      b.click(); await frame();
    }
    await frame();
  }
  let dumping = false;
  async function fullDump(k) {
    if (busy || dumping) return;
    const ps = (k === '0' ? ['A', 'B'] : [k === '1' ? 'A' : 'B']).map(paneOf).filter(Boolean);
    if (!ps.length) { say('찍을 영역이 화면에 없습니다'); return; }
    dumping = true; say('모든 키워드를 펼쳐서 찍는 중…');
    const snaps = ps.map(snapOf), y0 = document.scrollingElement.scrollTop, team = document.body.classList.contains('teammode');
    try {
      for (const p of ps) await expandAll(p);
      document.documentElement.classList.add('capexpand'); document.body.classList.add('capexpand');
      document.scrollingElement.scrollTop = 0; await frame(); await frame();
      const who = ps.map(h2Of).filter(Boolean).join(' vs '), kind = team ? '팀' : '선수';
      await shootFull(k === '0' ? ps[0].parentElement : ps[0], k === '0' ? `두 ${kind} 전체` : `${kind} 전체`, [who, '전체 기록'].filter(Boolean).join(' '));
      for (let i = 0; i < 100 && busy; i++) await sleep(100);   // 조각 이어 붙이기가 끝날 때까지
      await sleep(300);
    } finally {
      document.documentElement.classList.remove('capexpand'); document.body.classList.remove('capexpand');
      snaps.forEach(restoreOf);
      await frame(); document.scrollingElement.scrollTop = y0; dumping = false;
    }
  }

  // ── ⌘T: 전부 펼친 두 칸을 Markdown 표 · 글자로 (그래프 · 그림 · 버튼은 뺌) ──
  const hid = el => { if (el.hidden) return true; const c = getComputedStyle(el); return c.display === 'none' || c.visibility === 'hidden'; };
  const SKIP = 'button, input, select, textarea, svg, canvas, script, style, .parts, .qa, .qabtn, .tilecard, .rkbub, .tipbox, .secx, .ordbtn, .bcseg, .modes, .fgrp, .pswitch, .capnote';
  const tx = n => {   // 칸 글자: 안쪽 요소 사이엔 한 칸 (값 + 작은 글씨 순위 등)
    if (n.nodeType === 3) return n.textContent;
    if (n.nodeType !== 1 || n.matches('script, style, svg, canvas, button') || hid(n)) return '';
    if (n.matches('.mvs')) { const v = [...n.querySelectorAll('i')].map(i => i.textContent.trim()); return v.length > 1 ? `(리그 평균 ${v[0]}, 차이 ${v[1]})` : v.length ? `(리그 평균 ${v[0]})` : ''; }   // 기본 기록 칸 옆 작은 글씨
    return [...n.childNodes].map(tx).join(n.children.length ? ' ' : '');
  };
  const clean = t => t.replace(/\s+/g, ' ').replace(/(\d) (회|%p|%|점|위|경기|세트|승|패|이닝|명|개)/g, '$1$2').replace(/\|/g, '／').trim();
  const MKIND = { all: '종합', set: '세트제', single: '25점 단판' };
  function tableMd(t, out, title) {
    const rows = [...t.rows].filter(r => !hid(r)).map(r => { const a = []; [...r.cells].forEach(c => { if (hid(c)) return; a.push(clean(tx(c))); for (let i = 1; i < (c.colSpan || 1); i++) a.push(''); }); return a; }).filter(a => a.some(x => x));
    if (!rows.length) return;
    const w = Math.max(...rows.map(a => a.length)); rows.forEach(a => { while (a.length < w) a.push(''); });
    out.push(''); if (title) out.push(`#### ${title}`);
    out.push('| ' + rows[0].join(' | ') + ' |'); out.push('|' + ' --- |'.repeat(w)); rows.slice(1).forEach(a => out.push('| ' + a.join(' | ') + ' |')); out.push('');
  }
  function mdOf(root, inner) {
    const out = []; let line = '';
    const flush = () => { const t = clean(line); if (t) out.push(t); line = ''; };
    const walk = n => {
      if (n.nodeType === 3) { line += n.textContent; return; }
      if (n.nodeType !== 1) return;
      if (n.matches('table.musttab[data-mkind]')) { flush(); tableMd(n, out, `기본 기록 (${MKIND[n.dataset.mkind] || n.dataset.mkind})`); return; }   // 종합 · 세트 · 단판 표는 안 보이는 것도 모두
      if (n.matches(SKIP) || hid(n)) return;
      if (n.tagName === 'TABLE') { flush(); tableMd(n, out); return; }
      if (n.matches('.sechead')) { flush(); const b = n.querySelector('b'); out.push('', `## ${clean(tx(b || n))}`); return; }
      if (n.matches('.mtitle, .subhead')) { flush(); out.push('', `#### ${clean(tx(n))}`); return; }
      if (n.hasAttribute('data-plabel')) { flush(); out.push('', `### ${clean(n.dataset.plabel)}`); }
      const blk = /^(DIV|SECTION|P|LI|UL|OL|H1|H2|H3|H4|TR|BR|HEADER|DETAILS|SUMMARY)$/.test(n.tagName);
      if (blk) flush(); [...n.childNodes].forEach(walk); if (blk) flush();
    };
    if (inner) [...root.childNodes].forEach(walk); else walk(root); flush(); return out.join('\n').replace(/\n{3,}/g, '\n\n');
  }
  async function textDump() {
    if (busy || dumping) return;
    const ps = ['A', 'B'].map(paneOf).filter(Boolean);
    if (!ps.length) { say('읽을 영역이 화면에 없습니다'); return; }
    dumping = true; say('모든 키워드를 펼쳐서 표로 읽는 중…');
    const snaps = ps.map(snapOf), team = document.body.classList.contains('teammode');
    try {
      for (const p of ps) await expandAll(p);
      await frame(); await frame();
      const who = ps.map(h2Of).filter(Boolean).join(' vs '), kind = team ? '팀' : '선수', d = new Date(), ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const body = ps.map((p, i) => `# ${h2Of(p) || kind + (i + 1)} (${i + 1}번 ${kind})\n${mdOf(p).replace(/^# .*\n?/, '')}`).join('\n\n---\n\n');
      const text = `<!-- 프바 ${team ? '팀리그' : '개인투어'} 기록 · ${who} · ${ds} · 표는 화면에 보이는 값 그대로, 그래프 · 그림은 뺌 -->\n\n${body}\n`;
      const ok = await new Promise(res => { window.pbaTextCopyDone = res; webkit.messageHandlers.pba.postMessage(`textcopy:${who} 기록 데이터\n${text}`); setTimeout(() => res(false), 6000); });
      say(ok ? `📋 표 텍스트 ${Math.round(text.length / 1000)}K자 복사 · 캡쳐 폴더에 .md 저장됨` : '텍스트를 저장하지 못했습니다');
    } finally { snaps.forEach(restoreOf); dumping = false; }
  }

  // ── ⌘Y: 커서가 있는 항목만 Markdown 으로 (⌘C 와 같은 항목 고르기: 말풍선 위면 그 말풍선, 같은 자리에서 다시 누르면 한 단계 위) ──
  let lastY = null;
  async function textItem() {
    if (busy || dumping) return;
    const at = document.elementFromPoint(mx, my); if (!at) { say('읽을 항목이 없습니다'); return; }
    const bub = bubNow();
    let box, inner = false, name;
    if (bub) { box = bub; inner = true; lastY = null; name = `${bubName(bub, at)} 데이터`; }
    else {
      box = lastY && Date.now() - lastY.t < 2500 && lastY.x === mx && lastY.y === my && lastY.el && lastY.el.isConnected ? boxAbove(lastY.el) : boxAt(at);
      if (!box) box = boxAt(at); if (!box) { say('읽을 항목이 없습니다'); return; }
      lastY = { el: box, t: Date.now(), x: mx, y: my };
      name = `${nameOf(box === document.body ? at : box)} 데이터`;
    }
    const d = new Date(), ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const text = `<!-- 프바 · ${name.replace(/ 데이터$/, '')} · ${ds} · 표는 화면에 보이는 값 그대로, 그래프 · 그림은 뺌 -->\n\n${mdOf(box, inner)}\n`;
    const ok = await new Promise(res => { window.pbaTextCopyDone = res; webkit.messageHandlers.pba.postMessage(`textcopy:${name}\n${text}`); setTimeout(() => res(false), 6000); });
    say(ok ? `📋 ${name.replace(/ 데이터$/, '')} 텍스트 복사 · 캡쳐 폴더에 .md 저장됨` : '텍스트를 저장하지 못했습니다');
  }

  document.addEventListener('keydown', e => {
    if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return;
    const k = e.code === 'KeyC' ? 'c' : e.code === 'KeyA' ? 'a' : e.code === 'KeyT' ? 't' : e.code === 'KeyY' ? 'y' : /^(Digit|Numpad)[012]$/.test(e.code) ? e.code.slice(-1) : null;
    if (!k) return;
    const typing = e.target.closest && e.target.closest('input, select, textarea, [contenteditable]');
    // 입력칸에서도: 글자를 골라 놓았을 때만 글자 복사 · 전체 선택으로 두고, 그냥 커서만 있으면(순위 창 검색칸은 늘 선택된 상태) 캡쳐로 쓴다
    const picked = typing && typeof typing.selectionStart === 'number' && typing.selectionStart !== typing.selectionEnd;
    const allPicked = picked && typing.selectionStart === 0 && typing.selectionEnd === typing.value.length;
    if (k === 'c') {
      const sel = getSelection(); if (picked || (!typing && sel && !sel.isCollapsed && String(sel).trim())) return;   // 글자 복사는 그대로
      const at = document.elementFromPoint(mx, my); if (!at) return;
      e.preventDefault();
      // 커서가 떠 있는 말풍선(.rkbub · .tipbox, 마우스가 통과해 elementFromPoint 로는 안 잡힘) 안이면 그 말풍선을 찍는다
      //  같은 자리에서 바로 다시 누르면 말풍선 + 그 아래 항목을 한 장에
      const bub = bubNow();
      if (bub) {
        const again = last && last.bub === bub && Date.now() - last.t < 2500 && last.x === mx && last.y === my;
        let rc = visRect(bub); const under = again && boxAt(at), ur = under && visRect(under === document.body ? document.documentElement : under);
        if (rc && ur) { const l = Math.min(rc.l, ur.l), t = Math.min(rc.t, ur.t); rc = { l, t, w: Math.max(rc.l + rc.w, ur.l + ur.w) - l, h: Math.max(rc.t + rc.h, ur.t + ur.h) - t }; }
        last = again ? null : { bub, t: Date.now(), x: mx, y: my };
        shoot(rc, again ? '말풍선 + 항목' : '말풍선', bubName(bub, at));
        return;
      }
      // 같은 자리에서 바로 다시 누르면 한 단계 위 항목
      let box = last && Date.now() - last.t < 2500 && last.x === mx && last.y === my && last.el && last.el.isConnected ? boxAbove(last.el) : boxAt(at);
      if (!box) box = boxAt(at);
      last = { el: box, t: Date.now(), x: mx, y: my };
      shootFull(box, '항목', nameOf(box === document.body ? at : box));
      return;
    }
    if (k === 't') { e.preventDefault(); textDump(); return; }
    if (k === 'y') { e.preventDefault(); textItem(); return; }
    if (k === 'a') { if (typing && typing.value && !allPicked) return; e.preventDefault(); shoot({ l: 0, t: 0, w: innerWidth, h: innerHeight }, '화면 전체', nameOf(null, '화면 전체')); return; }
    e.preventDefault(); fullDump(k);
  }, true);
})();
