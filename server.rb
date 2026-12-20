#!/usr/bin/env ruby
# encoding: utf-8
# PBA 선수 비교 앱 서버.  ruby server.rb  →  http://localhost:4567
require 'webrick'
require 'json'
require 'sqlite3'
require 'open3'

ROOT = __dir__
DB_PATH = File.join(ROOT, 'data', 'pba.db')
PORT = (ENV['PORT'] || 4567).to_i

# 투어: 요청의 ?tour=dream|challenge 에 따라 자료 폴더 · DB 가 바뀐다 (없으면 PBA · LPBA). 요청 스레드마다 따로
SUB_TOURS = %w[dream challenge].freeze
def cur_tour() Thread.current[:pba_tour] end
def data_dir() cur_tour ? File.join(ROOT, 'data', cur_tour) : File.join(ROOT, 'data') end
def db_path() File.join(data_dir, 'pba.db') end
def db
  path = db_path; mt = File.mtime(path)
  @dbs ||= {}
  hit = @dbs[path]
  return hit[1] if hit && hit[0] == mt             # build_db.rb 로 새로 만들면 다시 연다
  d = SQLite3::Database.new(path, readonly: true).tap { |x| x.results_as_hash = true }
  @dbs[path] = [mt, d]
  d
end

def rows(sql, *args) db.execute(sql, args).map { |r| r.reject { |k, _| k.is_a?(Integer) } } end

def game_json(g)
  g.merge('sets' => JSON.parse(g['sets'] || '[]'), 'tiebreak' => g['tiebreak'] && JSON.parse(g['tiebreak']))
end

# 세트 흐름: 선공 → 후공 순서로 이닝 득점을 쌓아 본다
#  lf: 먼저 N점 차로 앞선 쪽 (1 = 나, -1 = 상대, 0 = 없음) · N = PBA 5점, LPBA 3점
#  lt: 그렇게 리드가 생긴 뒤 동점이 된 적이 있는지 (리드 유지 판정용)
#  cl: 클러치 상황까지 갔는지 = 이닝과 상관없이(매 공격 뒤 점수) 둘 다 목표 점수에 못 미친 채 남은 점수가 N점 이내 (PBA 5점 · LPBA 4점)
LEAD_PTS = { 'PBA' => 5, 'LPBA' => 3 }
CLUTCH_PTS = { 'PBA' => 5, 'LPBA' => 4 }
def set_flow(mine, theirs, first, lead, gp, cln)
  return nil unless mine.is_a?(Array) && theirs.is_a?(Array) && !first.nil? && lead
  a = b = lf = 0; cl = lt = false; gp = gp.to_i; thr = gp > cln ? gp - cln : nil
  first = mine.size > theirs.size if mine.size != theirs.size   # 이닝 수가 다르면 더 많은 쪽이 선공 (선공 표시가 틀린 옛 기록 보정)
  order = first ? [[mine, 0], [theirs, 1]] : [[theirs, 1], [mine, 0]]
  [mine.size, theirs.size].max.times do |k|
    order.each do |arr, who|
      next unless arr[k]
      who.zero? ? a += arr[k].to_i : b += arr[k].to_i
      if lf.zero? then lf = (a - b >= lead ? 1 : b - a >= lead ? -1 : 0) elsif a == b then lt = true end
      cl = true if thr && a >= thr && b >= thr && a < gp && b < gp
    end
  end
  { 'lf' => lf, 'cl' => thr ? cl : nil, 'lt' => lt }
end
# 상대 쪽 세트 기록(JSON 문자열)과 맞춰 세트마다 lf · cl · fin 을 붙인다
#  f5: 5+F = 마지막 이닝에 5점 이상 연속 득점으로 목표 점수를 채워 세트를 끝냈으면 그 마지막 이닝 득점 (끝내기 장타 에버 계산용)
def add_flow!(sets, opp_raw, type)
  opp = (JSON.parse(opp_raw || '[]') rescue [])
  sets.each do |s|
    r = s['runs_list']
    s['f5'] = r.last.to_i if r.is_a?(Array) && !r.empty? && r.last.to_i >= 5 && s['gp'].to_i > 0 && r.sum(&:to_i) >= s['gp'].to_i
    # fin: 마무리 샷 수 = 내 점수가 (목표-2)점에 처음 닿은 뒤 세트가 끝날 때까지 내가 더 친 샷(이닝) 수. 그 이닝에 바로 세트가 끝났으면(서 본 적 없음) 없음
    if r.is_a?(Array) && s['gp'].to_i > 2
      c = 0; k = r.index { |v| c += v.to_i; c >= s['gp'].to_i - 2 }
      s['fin'] = r.size - 1 - k if k && (k < r.size - 1 || !s['win'])   # 도착한 이닝이 내 마지막 이닝인데 진 세트 = 내 샷 없이 상대가 바로 끝냄 (0샷). 이긴 세트면 그 이닝에 바로 끝낸 것이라 뺌
      c = 0; k = r.index { |v| c += v.to_i; c >= s['gp'].to_i - 1 }   # fin1: (목표-1)점 = 세트 포인트 직전에 닿은 뒤
      s['fin1'] = r.size - 1 - k if k && (k < r.size - 1 || !s['win'])
    end
    o = opp.find { |x| x['no'] == s['no'] } or next
    f = set_flow(s['runs_list'], o['runs_list'], s['first'], LEAD_PTS[type], s['gp'], CLUTCH_PTS[type]) or next
    s.merge!(f)
  end
  sets
end

# 시즌 순위(계산값): 그 시즌 대회별 랭킹 포인트(pbatour 상금 표의 포인트) 합으로 같은 종목 선수끼리 줄 세운다
def season_ranks(type)
  @rank_cache ||= {}
  rkey = [db_path, type]; mt = File.mtime(db_path)
  @rank_cache.delete(rkey) if @rank_cache[rkey] && @rank_cache[rkey][0] != mt
  (@rank_cache[rkey] ||= [mt, begin
    by = Hash.new { |h, k| h[k] = Hash.new(0) }; money = Hash.new { |h, k| h[k] = Hash.new(0) }
    rows('SELECT z.player, z.season, z.points, z.prize FROM prizes z JOIN players p ON p.id = z.player WHERE p.type = ?', type)
      .each { |r| by[r['season']][r['player']] += r['points'].to_i; money[r['season']][r['player']] += r['prize'].to_i }
    # 같은 값이면 같은 순위 (1 + 나보다 큰 사람 수)
    rank_of = ->(h) { vs = h.values.sort.reverse; h.map { |pl, v| [pl, vs.index(v) + 1] }.to_h }
    by.map do |season, h|
      pr = rank_of.(h)
      mr = rank_of.(money[season])
      [season, h.map { |pl, v| [pl, { 'rank' => pr[pl], 'points' => v, 'of' => h.size, 'prize' => money[season][pl], 'prize_rank' => mr[pl] }] }.to_h]
    end.to_h
  end])[1]
end

def player(id)
  p = rows('SELECT * FROM players WHERE id = ?', id).first or return nil
  p['stats'] = p['stats'] && JSON.parse(p['stats'])
  p['site_tours'] = p['site_tours'] && JSON.parse(p['site_tours'])
  # 상대 에버·하이런: 같은 경기(pst)의 상대 쪽 줄에서
  games = rows('SELECT g.*, t.name AS tour_name, o.avg AS opp_avg, o.hr AS opp_hr, o.sets AS opp_raw FROM games g JOIN tours t ON t.code = g.tour LEFT JOIN games o ON o.pst = g.pst AND o.player = g.opp WHERE g.player = ? ORDER BY g.date, g.pst', id)
    .map { |g| raw = g.delete('opp_raw'); x = game_json(g); add_flow!(x['sets'], raw, g['type']); x }
  { player: p, games: games,
    results: rows('SELECT r.tour, r.result FROM results r WHERE r.player = ?', id),
    prizes: rows(%q(SELECT tour, season, title, prize, rank, points FROM prizes WHERE player = ? ORDER BY season, tour), id),
    season_ranks: season_ranks(p['type']).map { |season, h| [season, h[id]] }.select { |_, v| v }.to_h,
    awards: rows('SELECT a.tour, a.avg, a.pst, a.round_desc, t.name, t.season, t.seq FROM awards a JOIN tours t ON t.code = a.tour WHERE a.player = ?', id),
    tours: rows('SELECT * FROM tours WHERE type = ? ORDER BY season, end_date', p['type']),
    affil: affiliation(id), golden: golden(id), entry: entries(id, p, games) }
end

# 대회 출전 상태: 그 대회 출전 명단(홈피 선수 정보의 대회 목록 = results, 진행 중 대회는 site_tours 이름으로)에 있는지와 경기 기록으로
#  'played'  = 경기를 뛰었음 (서바이벌 시절처럼 그 라운드에 1:1 경기 자체가 없던 대회도 여기)
#  'forfeit' = 명단에는 있는데 경기 기록이 없음(또는 기권 0:0 경기뿐) — 그 대회에 탈락 라운드의 1:1 경기가 있었는데 이 선수 경기만 없을 때
#  'pending' = 진행 중 대회 명단에 있고 아직 경기 전
#  명단에 없는 대회는 넣지 않음(화면에서 '불참')
def entries(id, p, games)
  out = {}
  by_tour = games.group_by { |g| g['tour'] }
  played = ->(gs) { gs.any? { |g| g['pts'].to_i > 0 || (g['sets'] || []).any? { |x| x['opp_pts'].to_i > 0 } } }
  results = rows('SELECT r.tour, r.result FROM results r WHERE r.player = ?', id)
  results.each do |r|
    gs = by_tour[r['tour']] || []
    next out[r['tour']] = 'played' if played.(gs)
    next out[r['tour']] = 'forfeit' if gs.any?
    res = r['result'].to_s
    round_has_games = if res =~ /\A\d+\z/ then rows('SELECT 1 FROM games WHERE tour = ? AND round_code = ? LIMIT 1', r['tour'], res.to_i).any?
                      elsif %w[Q PQ PPQ].include?(res) then rows('SELECT 1 FROM games WHERE tour = ? AND round_raw = ? LIMIT 1', r['tour'], res).any?
                      else false
                      end
    out[r['tour']] = round_has_games ? 'forfeit' : 'played'
  end
  # 진행 중 대회: 홈피 목록에 '진행중'으로 있으면 명단에 있는 것
  live = rows("SELECT code, name FROM tours WHERE type = ? AND status != '종료'", p['type'])
  (p['site_tours'] || []).each do |st|
    t = live.find { |x| x['name'].gsub(/\s/, '') == st['name'].to_s.gsub(/\s/, '') } or next
    gs = by_tour[t['code']] || []
    out[t['code']] ||= played.(gs) ? 'played' : gs.any? ? 'forfeit' : 'pending'
  end
  by_tour.each { |code, gs| out[code] ||= played.(gs) ? 'played' : 'forfeit' }
  out
end

# 시즌별 소속: 팀리그 명단(team.db rosters, 회원 코드로 연결)의 팀 + 드림·챌린지투어 경기 수(data/subtours.json, subtours.rb)
#  { 시즌 => { team:, team_name:, dream:, challenge: } } — 화면에서 팀이 없으면 PBA·드림·챌린지 중 그 시즌 가장 많이 뛴 투어로 표시
def affiliation(id)
  out = Hash.new { |h, k| h[k] = {} }
  tdb_path = File.join(ROOT, 'data', 'team.db')
  if File.exist?(tdb_path)
    @team_affil = nil if @team_affil_mtime != File.mtime(tdb_path)
    @team_affil_mtime = File.mtime(tdb_path)
    @team_affil ||= begin
      tdb = SQLite3::Database.new(tdb_path, readonly: true)
      tdb.execute(%q(SELECT r.mem, l.season, r.team, t.name, t.short FROM rosters r JOIN leagues l ON l.league = r.league
                     LEFT JOIN teams t ON t.code = r.team AND t.league = r.league WHERE r.mem IS NOT NULL ORDER BY l.season, r.ord))
         .each_with_object({}) { |(mem, season, team, name, short), h| (h[mem] ||= {})[season] ||= { 'team' => team, 'team_name' => short || name } }
    ensure
      tdb&.close
    end
    (@team_affil[id] || {}).each { |season, v| out[season].merge!(v) }
  end
  sub_path = File.join(ROOT, 'data', 'subtours.json')
  if File.exist?(sub_path)
    @subtours = nil if @subtours_mtime != File.mtime(sub_path)
    @subtours_mtime = File.mtime(sub_path)
    @subtours ||= JSON.parse(File.read(sub_path))
    (@subtours[id] || {}).each { |season, v| out[season.to_i].merge!(v) }
  end
  out
end

# 시즌 끝 골든큐 시상식 수상(data/golden.json, golden.rb). 선수 칸(XXX_CODE)에 이 회원 코드가 있는 상만
#  [{ season: 시작 연도, cat: tour|team, award:, partner: 베스트 복식상 짝 이름 }] — 팀이 받는 상(팀 대상 · 프런트 · 서포터즈 · 넥스트 챔프)은 회원 코드가 아니라 빠진다
GOLDEN_AWARDS = {
  'tour' => [%w[BIG_PRIZE 대상], %w[MONEY_KING 상금왕], %w[BEST_AVERAGE 베스트\ 에버리지상], %w[BANK_SHOT 뱅크샷상], %w[YOUNG_STAR 영스타상], %w[NEW_PLAYER 신인상],
             %w[DREAM_TOUR 드림투어\ MVP], %w[CHALLENGE_TOUR 챌린지투어\ MVP], %w[BEST_PERFORMANCE 베스트\ 퍼포먼스상], %w[BEST_DRESSER 베스트\ 드레서상], %w[GOOD_PRIZE 모범상], %w[SPORTSMANSHIP 특별상(스포츠맨십상)]],
  'team' => [%w[BEST_SOLO 베스트\ 단식상], %w[BEST_DOUBLE 베스트\ 복식상], %w[BEST_SEXUAL 베스트\ 혼복상], %w[BEST_TEAMWORK 베스트\ 팀워크상]]
}.freeze
def golden(id)
  path = File.join(ROOT, 'data', 'golden.json')
  return [] unless File.exist?(path)
  @golden = nil if @golden_mtime != File.mtime(path)
  @golden_mtime = File.mtime(path)
  @golden ||= JSON.parse(File.read(path))
  GOLDEN_AWARDS.flat_map do |cat, defs|
    (@golden[cat] || []).flat_map do |r|
      defs.each_with_index.map do |(key, label), ord|
        codes = r["#{key}_CODE"].to_s.split(','); names = r[key].to_s.split(',').map(&:strip)
        i = codes.index(id) or next
        partner = key == 'BEST_DOUBLE' && codes.size == 4 ? ((rows('SELECT name FROM players WHERE id = ?', codes[i ^ 1]).first || {})['name'] || names[i ^ 1]) : nil
        { 'season' => r['SEASON'].to_i, 'cat' => cat, 'award' => label, 'ord' => ord, 'partner' => partner }
      end.compact
    end
  end
end

srv = WEBrick::HTTPServer.new(Port: PORT, BindAddress: '127.0.0.1', AccessLog: [], Logger: WEBrick::Log.new($stderr, WEBrick::Log::WARN))
# 태블릿(아이패드)에서 집 맥으로 들어오기: Tailscale(비공개 연결)이 켜져 있으면 이 맥의 Tailscale 주소(100.x.x.x)에서도 받는다.
#  집 와이파이 · 인터넷에는 열지 않고 Tailscale 에 같은 계정으로 로그인한 내 기기만 닿는다. 끄려면 PBA_TAILSCALE=0
require 'socket'
unless ENV['PBA_TAILSCALE'] == '0'
  begin
    Socket.getifaddrs.map(&:addr).compact.select { |ad| ad.ipv4? && ad.ip_address =~ /\A100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./ }.map(&:ip_address).uniq.each do |ip|
      srv.listen(ip, PORT)
      $stderr.puts "태블릿용 주소 (Tailscale): http://#{ip}:#{PORT}"
    end
  rescue StandardError => e
    $stderr.puts "Tailscale 주소 열기 실패: #{e.message}"
  end
end
json = ->(res, obj) { res['Content-Type'] = 'application/json; charset=utf-8'; res.body = JSON.generate(obj) }
# 모든 /api 요청: 처리 전에 그 요청의 투어를 정한다
srv.define_singleton_method(:mount_proc) do |dir, proc = nil, &block|
  h = proc || block
  super(dir) do |req, res|
    t = (req.query['sub'] || req.query['tour']).to_s   # sub= 가 먼저: /api/official 은 tour= 를 대회 번호로 쓴다
    Thread.current[:pba_tour] = SUB_TOURS.include?(t) && File.exist?(File.join(ROOT, 'data', t, 'pba.db')) ? t : nil
    h.call(req, res)
  end
end

# 이름 검색: 글자 또는 초성이 이어서 맞으면 찾음 (ㅈㄱㅎ, 조ㄱㅎ, 건휘 모두) — 화면(index.html · board.js)과 같은 규칙
CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'.chars
cho_of = ->(c) { n = c.ord - 0xAC00; n >= 0 && n < 11172 ? CHO[n / 588] : c }
name_hit = lambda do |name, q|
  n = name.to_s.gsub(/\s/, '').downcase.chars; s = q.gsub(/\s/, '').downcase.chars
  (0..n.length - s.length).any? { |i| s.each_with_index.all? { |c, j| CHO.include?(c) ? cho_of.(n[i + j]) == c : n[i + j] == c } }
end
srv.mount_proc('/api/search') do |req, res|
  q = req.query['q'].to_s.strip.force_encoding('utf-8')
  sel = 'SELECT p.id, p.name, p.type, p.birth, p.photo, COUNT(g.pst) AS n, MAX(g.season) AS last FROM players p LEFT JOIN games g ON g.player = p.id'
  list = if q.empty? then []
         elsif q.chars.any? { |c| CHO.include?(c) }   # 초성이 섞이면 모든 선수에서 골라낸다
           rows("#{sel} GROUP BY p.id ORDER BY n DESC").select { |p| name_hit.(p['name'], q) }.first(20)
         else rows("#{sel} WHERE REPLACE(p.name, ' ', '') LIKE ? GROUP BY p.id ORDER BY n DESC LIMIT 20", "%#{q.gsub(/\s/, '')}%")
         end
  json.(res, list)
end
srv.mount_proc('/api/player') { |req, res| json.(res, player(req.query['id'].to_s.force_encoding('utf-8'))) }
srv.mount_proc('/api/h2h') do |req, res|
  a = req.query['a'].to_s.force_encoding('utf-8'); b = req.query['b'].to_s.force_encoding('utf-8')
  mine = rows(%q(SELECT g.*, t.name AS tour_name, o.sets AS opp_raw FROM games g JOIN tours t ON t.code = g.tour LEFT JOIN games o ON o.pst = g.pst AND o.player = g.opp WHERE g.player = ? AND g.opp = ? ORDER BY g.date, g.pst), a, b)
    .map { |g| raw = g.delete('opp_raw'); x = game_json(g); add_flow!(x['sets'], raw, g['type']); x }
  theirs = rows(%q(SELECT * FROM games WHERE player = ? AND opp = ?), b, a).map { |g| game_json(g) }.each_with_object({}) { |g, h| h[g['pst']] = g }
  json.(res, mine.map { |g| o = theirs[g['pst']] || {}; g.merge('opp_sets' => o['sets'], 'opp_avg' => o['avg'], 'opp_hr' => o['hr'], 'opp_tiebreak' => o['tiebreak']) })
end
# 공식 시즌 순위·기록 (pbatour 선수 정보 → 이번 시즌 기록의 '순위' 칸과 같은 자료). 선수를 열 때 받아서 10분 동안 다시 쓴다
#  rank: 포인트·상금 순위 / season: 그 시즌 기록과 항목별 순위 / tour: 그 대회 기록과 대회 안 순위
official_cache = {}
pba_json = lambda do |path|
  out, st = Open3.capture2('curl', '-sL', '--max-time', '12', '-A', 'Mozilla/5.0', '-e', 'https://www.pbatour.org/ko/stats/player/index', "https://www.pbatour.org/ko/stats/service/#{path}")
  st.success? && out.start_with?('{') ? ((JSON.parse(out.force_encoding('utf-8'))['result'] || {})['list'] || [])[0] : nil
rescue
  nil
end
srv.mount_proc('/api/official') do |req, res|
  id = req.query['id'].to_s.force_encoding('utf-8')[/\AM\d+\z/].to_s
  season = req.query['season'].to_i; tour = req.query['tour'].to_i
  type = { 'dream' => 'PBA2', 'challenge' => 'PBA3' }[cur_tour] || (req.query['type'].to_s == 'LPBA' ? 'LPBA1' : 'PBA1')
  key = [cur_tour, id, season, tour, type]
  hit = official_cache[key]
  if !hit || Time.now - hit[0] > 600
    v = { rank: pba_json.("rank?seasonCode=#{season}&pbaType=#{type}&memCode=#{id}"),
          season: pba_json.("season?seasonCode=#{season}&tourCode=0&memCode=#{id}&pbaType=#{type}"),
          tour: tour > 0 ? pba_json.("season?seasonCode=#{season}&tourCode=#{tour}&memCode=#{id}&pbaType=#{type}") : nil }
    official_cache[key] = hit = [Time.now, v]
  end
  json.(res, hit[1])
end
# 웰컴톱랭킹(계산값) 전체 기록: 수상자·에버·달성 라운드
srv.mount_proc('/api/awards') do |req, res|
  type = req.query['type'].to_s.force_encoding('utf-8')
  json.(res, rows(<<~SQL, type))
    SELECT a.tour, a.player, a.avg, a.pst, a.round_desc, t.name AS tour_name, t.season, t.seq, COALESCE(p.name, a.site_name) AS player_name,
           g.round_raw, g.round_code, g.opp_name, g.win, g.sw, g.sl, g.date
    FROM awards a JOIN tours t ON t.code = a.tour LEFT JOIN players p ON p.id = a.player
    LEFT JOIN games g ON g.pst = a.pst AND g.player = a.player
    WHERE t.type = ? ORDER BY a.avg DESC
  SQL
end
# 리그 평균 계산용: 한 종목의 모든 경기 (이닝별 득점 목록은 빼서 가볍게)
league_cache = {}
srv.mount_proc('/api/league') do |req, res|
  type = req.query['type'].to_s.force_encoding('utf-8')   # 바이너리 문자열은 SQLite 에 BLOB 으로 넘어가 비교가 안 된다
  key = [type, db_path, File.mtime(db_path)]
  league_cache.delete_if { |k, _| k[0, 2] == key[0, 2] && k != key }   # DB 가 새로 만들어지면 옛 응답(수십 MB)은 버린다
  league_cache[key] ||= begin
    list = rows('SELECT g.pst, g.date, g.opp, g.opp_name, g.player, g.player_name, g.tour, g.season, g.seq, g.round_raw, g.round_code, g.single, g.win, g.sw, g.sl, g.avg, g.hr, g.pts, g.inn, g.ball, g.shutout, g.tiebreak, g.sets, g.target, g.time, o.sets AS opp_raw FROM games g LEFT JOIN games o ON o.pst = g.pst AND o.player = g.opp WHERE g.type = ?', type)
    list = list.map { |g| raw = g.delete('opp_raw'); g.merge('sets' => add_flow!(JSON.parse(g['sets'] || '[]'), raw, type).map { |s| s.reject { |k, _| k == 'runs_list' } }, 'tiebreak' => g['tiebreak'] && JSON.parse(g['tiebreak'])) }
    $stderr.puts "league #{type}: #{list.size}"
    JSON.generate(list)
  end
  res['Content-Type'] = 'application/json; charset=utf-8'
  res.body = league_cache[key]
end
# 상단 순위 창: 그 종목의 대회 · 대회별 포인트/상금 [선수, 대회, 상금, 순위, 포인트] · 선수 이름 · 공식 웰컴톱랭킹
srv.mount_proc('/api/board') do |req, res|
  type = req.query['type'].to_s.force_encoding('utf-8')
  json.(res, { tours: rows('SELECT code, season, seq, name, start, end_date, status, winner FROM tours WHERE type = ? ORDER BY start', type),
               prizes: db.execute('SELECT z.player, z.tour, z.prize, z.rank, z.points FROM prizes z JOIN tours t ON t.code = z.tour WHERE t.type = ?', [type]).map { |x| x.values_at('player', 'tour', 'prize', 'rank', 'points') },
               names: db.execute('SELECT id, name FROM players WHERE type = ?', [type]).map { |x| x.values_at('id', 'name') }.to_h,
               awards: rows('SELECT a.tour, a.pst, a.player, a.avg, COALESCE(p.name, a.site_name) AS player_name FROM awards a JOIN tours t ON t.code = a.tour LEFT JOIN players p ON p.id = a.player WHERE t.type = ?', type) })
end
# 팀리그 출전 오더 (캐스터 기록지): 고른 팀의 다음 경기(또는 진행 중 경기)를 일정에서 찾아 홈피 '상세경기'의 세트별 선수 · 점수를 준다. 1분 캐시
#  /api/team/order?teams=T00020,T00002 → { t1, t2, names, date, time, round, sets: [{ no, gp, kind, p: [[왼쪽 선수들], [오른쪽 선수들]] }] }
team_order_cache = {}
team_game_no = {}   # 찾아 둔 경기 번호 (라운드, 두 팀, 날짜)
team_post = lambda do |path, form|
  args = ['curl', '-sL', '--max-time', '20', '-A', 'Mozilla/5.0', '-e', 'https://team.pbatour.org/mob/ko/plan.asp']
  form.each { |k, v| args += ['--data-urlencode', "#{k}=#{v}"] }
  out, st = Open3.capture2(*args, "https://team.pbatour.org#{path}")
  st.success? ? out.force_encoding('utf-8') : ''
end
srv.mount_proc('/api/team/order') do |req, res|
  require 'nokogiri'
  teams = req.query['teams'].to_s.split(',').select { |x| x =~ /\AT\d+\z/ }
  hit = team_order_cache[teams]
  if !hit || Time.now - hit[0] > 60
    sched = JSON.parse(File.read(File.join(ROOT, 'data', 'team_schedule.json'))) rescue []
    left = sched.reject { |g| g['done'] }.sort_by { |g| [g['date'].to_s, g['time'].to_s] }
    g = left.find { |x| teams.size >= 2 && teams.all? { |c| [x['t1'], x['t2']].include?(c) } } || left.find { |x| teams.include?(x['t1']) || teams.include?(x['t2']) }
    v = { sets: [] }
    allive = (Live.team rescue [])
    live = allive.find { |m| teams.size >= 2 && teams.all? { |c| [m[:t1], m[:t2]].include?(c) } } || allive.find { |m| teams.include?(m[:t1]) || teams.include?(m[:t2]) }
    if live && live[:order].any?
      # 지금 진행 중인 경기: 홈피 '전체보기'(live.asp)에 세트별 오더가 다 있다
      today = Time.now.strftime('%F'); s = sched.find { |x| [x['t1'], x['t2']].sort == [live[:t1], live[:t2]].sort && (x['date'] == today || !x['done']) } || {}
      # 진행 중 경기는 일정 수집에서 빠질 수 있어, 없으면 일정의 가장 최근 시즌 · 남은 첫 라운드로 채운다
      v = { t1: live[:t1], t2: live[:t2], league: s['league'] || sched.map { |x| x['league'] }.compact.max, date: Time.now.strftime('%F'), time: s['time'], round: s['round'] || (left.first || {})['round'], sets: live[:order], live: true }
    elsif g
      rn = "#{g['round'][/\d+/]} Round"
      v = { t1: g['t1'], t2: g['t2'], league: g['league'], date: g['date'], time: g['time'], round: g['round'], sets: [] }
      memo_key = [g['round_code'], g['t1'], g['t2'], g['date']]
      no = team_game_no[memo_key]
      %w[N Y].each do |d|
        break if no
        h = team_post.('/mob/code_behind/getPlanDetailEnd_new2.asp', RoundCode: g['round_code'], RoundNumber: rn, LCTCode: '', LangCode: 'ko', IsCompleted: d)
        blk = h.split(/<div class="proud_box(?:_set)?">/).find { |b| b.include?("viewRanktOther('#{g['t1']}','#{g['t2']}')") }
        no = blk && blk[/viewResult\('?(\d+)'?\)/, 1]
      end
      # 경기가 시작되면 대진표(예정 · 종료)에서 사라진다 → 그 라운드 경기 번호를 차례로 열어 날짜가 같고 두 팀 로고가 있는 경기를 찾는다 (시작 후엔 실제 시각으로 바뀜)
      unless no
        (1..sched.count { |x| x['round_code'] == g['round_code'] }).each do |n|
          h = team_post.('/mob/code_behind/getPlanResult_new.asp', RoundCode: g['round_code'], RoundNumber: rn, TeamGameNO: n, LangCode: 'ko')
          if h.include?("team/#{g['t1']}_") && h.include?("team/#{g['t2']}_") && h[/<span class="t14">\s*([\d-]+)/, 1] == g['date']
            no = n.to_s
            break
          end
        end
      end
      team_game_no[memo_key] = no if no
      if no
        h = team_post.('/mob/code_behind/getPlanResult_new.asp', RoundCode: g['round_code'], RoundNumber: rn, TeamGameNO: no, LangCode: 'ko')
        v[:names] = Nokogiri::HTML(h).css('th.bg01 .player_name').map { |x| x.text.strip }.first(2)
        v[:sets] = h.split('<div class="set_box">')[1..-1].to_a.map do |chunk|
          sd = Nokogiri::HTML('<div>' + chunk)
          lis = sd.css('ul.win_lost_block01 > li').select { |li| li.at_css('.t_name') && !li.text.include?('Player') && !li.text.include?('Result') }   # 진행 · 종료 세트는 칸 구성이 다르다
          { no: sd.at_css('.no_order')&.text.to_s[/\d+/].to_i, gp: chunk[/GP\s*(\d+)/, 1]&.to_i,
            p: begin
                 names = ->(node) { node.inner_html.split(/<br\s*\/?>/).map { |x| Nokogiri::HTML(x).text.strip }.reject(&:empty?) }
                 # 진행 중인 세트는 표 대신 현황판(왼쪽 선수 | PLAYER | 오른쪽 선수)으로 나온다
                 live = sd.at_css('.teamleague-status-box')
                 live ? live.css('span p').to_a.values_at(0, 2).compact.map(&names) : lis.first(2).map { |li| names.(li.at_css('.t_name')) }
               end }
        end.select { |s| s[:no] > 0 }
      end
    end
    team_order_cache[teams] = hit = [Time.now, v]
  end
  json.(res, hit[1])
end
# ── 실시간: 진행 중인 개인투어 경기(끝난 세트 포함)와 팀리그 경기 ──
require_relative 'lib/live'
# players= 로 받은 선수가 뛰는 경기만 세트 상세를 받는다 (나머지는 목록만: 홈피 요청을 줄이려고). team=0 이면 팀리그는 안 본다
# 진행 중 경기의 세트제(몇 세트 선승): 그 시즌 같은 라운드 경기에서 가장 많은 값 (없으면 전 시즌). 선수 개인 옛 기록으로 짐작하면 틀린다
#  (예: 준결승은 21-22 시즌까지 3선승, 22-23 시즌부터 4선승)
def live_target(type, round, season)
  code = round.to_s == '결승' ? '2' : round.to_s =~ /준결승|4강/ ? '4' : round.to_s[/\d+/]
  return nil unless code
  [season, season.to_i - 1].each do |ss|
    r = rows('SELECT target, COUNT(*) AS n FROM games WHERE type = ? AND round = ? AND season = ? AND target IS NOT NULL GROUP BY target ORDER BY n DESC LIMIT 1', type, code, ss).first
    return r['target'] if r
  end
  nil
end
srv.mount_proc('/api/live') do |req, res|
  out = { at: Time.now.strftime('%H:%M:%S'), indiv: [], team: [] }
  want = req.query['players'].to_s.split(',')
  begin
    tours = JSON.parse(File.read(File.join(data_dir, 'tours.json'))).select { |t| t['status'] == '진행중' }
    season_of = tours.map { |t| [t['code'], t['season']] }.to_h
    out[:indiv] = Live.individual(tours).map do |m|
      m = m.merge(target: live_target(m[:type], m[:round], season_of[m[:tour]]))
      next m.merge(done_sets: []) unless m[:players].any? { |p| want.include?(p[:code]) }
      d = Live.detail(m[:tour], m[:pst])
      names = m[:players].map { |p| p[:name] }
      # 세트마다 기록지(이닝별 1P·2P)에서 이닝 점수(1P + 2P×2)와 뱅크샷 수를 뽑는다. 진행 중인 세트도 기록지는 이닝마다 채워진다.
      #  홈피는 세트를 최근 것부터 주고 진행 중 세트 이름이 틀릴 때가 있어, 순서로 세트 번호를 붙인다
      list = d[:sets] || []
      all = list.each_with_index.map do |s, i|
        by = ->(n) { s[:players].find { |p| p[:name] == n } || {} }
        rec = s[:record] || {}
        side = ->(n) { k = (rec[:names] || []).index(n); k && (k.zero? ? :a : :b) }
        rows = names.map { |n| (key = side.(n)) ? (rec[:innings] || []).map { |x| x[key] }.reject { |x| x.nil? || x[0].nil? } : [] }
        { no: list.size - i, label: s[:label], pts: names.map { |n| by.(n)[:pts] }, inn: by.(names[0])[:inn], win: names.map { |n| by.(n)[:win] },
          first: rec[:first], runs: rows.map { |r| r.map { |x| x[0].to_i + 2 * x[1].to_i } }, bank: rows.map { |r| r.sum { |x| x[1].to_i } },
          done: s[:players].any? { |p| p[:win] } }
      end
      m.merge(done_sets: all.select { |x| x[:done] }, cur_set: all.find { |x| !x[:done] }, round_name: d[:round])
    end
  rescue => e
    out[:indiv_error] = e.message
  end
  out[:team] = req.query['team'] == '0' ? [] : (Live.team rescue [])
  json.(res, out)
end
# ── 대진 현황 (draw.js): 진행 중(없으면 가장 최근) PBA · LPBA 투어의 홈피 '대진표' 일정 + 진행 중 경기. 끝난 경기는 화면이 DB(league)에서 채운다 ──
#  /api/draw → { tours: [{ code, type, season, name, status, sched: [{ no, round, date, time, sets, players: [{ code, name }] }], live: [...] }] }  1분 캐시
draw_cache = {}
DRAW_ROUND = ->(s) { s = s.to_s; s == '결승' ? 2 : s =~ /준결승|4강/ ? 4 : s =~ /(\d+)강/ ? $1.to_i : s == 'Q' ? 256 : nil }
draw_sched = lambda do |code|
  jar = File.join(ROOT, 'tmp', "draw_cookie_#{Process.pid}_#{Thread.current.object_id}_#{code}.txt")   # 동시에 받을 때 쿠키가 섞이지 않게 요청마다 따로
  base = 'https://pba.billiboard.co.kr/mob/contest_new'
  curl = ->(url, ref) { out, = Open3.capture2('curl', '-sL', '--max-time', '20', '-c', jar, '-b', jar, '-A', 'Mozilla/5.0', '-e', ref, url); out.force_encoding('utf-8') }
  curl.("#{base}/admin/contest_schedule.asp?TourCode=#{code}", "#{base}/admin/")   # 쿠키 (없으면 목록이 빈 채로 온다)
  list, round = [], nil
  (1..5).each do |pg|
    html = curl.("#{base}/code_behind/contest_schedule.asp?TourCode=#{code}&sel_GameType=&iPage=#{pg}&txt_Search=", "#{base}/admin/contest_schedule.asp?TourCode=#{code}")
    break if html.strip.empty?
    html.split('<div class="set_box">')[1..-1].to_a.each do |chunk|
      d = Nokogiri::HTML('<div>' + chunk)
      round = Live.clean(d.at_css('.tit_round strong')&.text).then { |x| x.empty? ? round : x }
      codes = chunk[/comGameResultSet\([^)]*'(M\d+)',\s*'(M\d+)'\)/] ? [$1, $2] : []
      names = d.css('ul.win_lost_block01 > li').map { |li| Live.clean(li.at_css('.t_name')&.text) }.reject { |x| x.empty? || x == 'Player' }
      next if names.size < 2
      dd = Live.clean(d.at_css('.d_day')&.text)
      list << { no: Live.clean(d.at_css('.no_order')&.text)[/\d+/]&.to_i, round: round, rc: DRAW_ROUND.(round),
                date: dd[/\d{4}-\d\d-\d\d/], time: dd[/\d{1,2}:\d\d/], sets: d.css('.t_set').map { |x| x.text[/\d+/] }.compact.first&.to_i,
                players: names.first(2).each_with_index.map { |n, i| { code: codes[i], name: n } } }
    end
  end
  File.delete(jar) rescue nil
  list
end
srv.mount_proc('/api/draw') do |_req, res|
  require 'nokogiri'
  dkey = cur_tour || :all
  hit = draw_cache[dkey]
  if hit && Time.now - hit[0] < 60
    json.(res, hit[1]); next
  end
  all = JSON.parse(File.read(File.join(data_dir, 'tours.json'))) rescue []
  tours = %w[PBA LPBA].map do |ty|
    mine = all.select { |t| t['type'] == ty }
    mine.find { |t| t['status'] == '진행중' } || mine.max_by { |t| t['start'].to_s }
  end.compact
  live = (Live.individual(tours.select { |t| t['status'] == '진행중' }) rescue [])
  out = { at: Time.now.strftime('%H:%M:%S'), tours: tours.map do |t|
    sched = (draw_sched.(t['code']) rescue [])
    t.slice('code', 'type', 'season', 'name', 'status', 'start').merge(sched: sched,
      live: live.select { |m| m[:tour] == t['code'] }.map { |m| { no: m[:no], round: m[:round], rc: DRAW_ROUND.(m[:round]), players: m[:players].map { |p| p.slice(:code, :name, :sets) } } })
  end }
  draw_cache[dkey] = [Time.now, out] if out[:tours].any? { |t| t[:sched].any? || t[:live].any? }   # 비어 있으면(홈피 일시 오류일 수 있음) 다음 요청 때 다시
  json.(res, out)
end
# ── 팀리그 (data/team.db): 화면이 한 번에 전부 받아서 계산한다 ──
TEAM_DB = File.join(ROOT, 'data', 'team.db')
team_cache = {}
srv.mount_proc('/api/team/all') do |_req, res|
  res['Content-Type'] = 'application/json; charset=utf-8'
  unless File.exist?(TEAM_DB)
    res.body = JSON.generate(leagues: [], teams: [], players: [], games: [])
    next
  end
  sched_path = File.join(ROOT, 'data', 'team_schedule.json')
  key = [File.mtime(TEAM_DB), File.exist?(sched_path) ? File.mtime(sched_path) : nil]
  team_cache.clear unless team_cache[key]
  team_cache[key] ||= begin
    tdb = SQLite3::Database.new(TEAM_DB, readonly: true); tdb.results_as_hash = true
    q = ->(sql) { tdb.execute(sql).map { |r| r.reject { |k, _| k.is_a?(Integer) } } }
    out = JSON.generate(leagues: q.('SELECT * FROM leagues ORDER BY season DESC'), teams: q.('SELECT * FROM teams'),
                        players: q.('SELECT * FROM players'),
                        standings: q.('SELECT * FROM standings ORDER BY league, rank').map { |s| s.merge('stats' => JSON.parse(s['stats'] || '{}')) },
                        post_standings: q.('SELECT * FROM post_standings ORDER BY league, rank'),
                        rosters: q.('SELECT * FROM rosters ORDER BY league, team, ord'),
                        games: q.('SELECT * FROM games ORDER BY date, no').map { |g| g.merge('sets' => JSON.parse(g['sets'])) },
                        schedule: File.exist?(sched_path) ? JSON.parse(File.read(sched_path)) : [],   # 이번 시즌 일정 (team_schedule.rb)
                        built: File.mtime(TEAM_DB).strftime('%Y-%m-%d %H:%M'))
    tdb.close
    out
  end
  res.body = team_cache[key]
end
# 화면(앱 창)에서 난 오류·느린 동작을 data/app_ui.log 에 남긴다 (먹통 원인 찾기용)
srv.mount_proc('/api/uilog') do |req, res|
  msg = req.body.to_s.force_encoding('utf-8').scrub[0, 2000]
  File.open(File.join(ROOT, 'data', 'app_ui.log'), 'a') { |f| f.puts "[#{Time.now.strftime('%F %T')}] #{msg}" } unless msg.empty?
  res.body = ''
end
srv.mount_proc('/api/meta') do |_req, res|
  json.(res, rows("SELECT MAX(date) AS last_date, COUNT(*) / 2 AS matches FROM games").first.merge('built' => [File.mtime(db_path), File.exist?(TEAM_DB) ? File.mtime(TEAM_DB) : Time.at(0)].max.strftime('%Y-%m-%d %H:%M'),
                                                                                                       # 화면 파일이 바뀐 시각: 바뀌면 화면이 스스로 새로고침한다
                                                                                                       'subtours' => SUB_TOURS.select { |t| File.exist?(File.join(ROOT, 'data', t, 'pba.db')) }, 'ui' => Dir[File.join(ROOT, 'app', '*')].map { |f| File.mtime(f) }.max.to_f))
end
# 머리줄 '업데이트' 버튼: POST = 지금 바로 update_app.sh (자동 업데이트가 돌고 있으면 새로 띄우지 않고 그것을 기다림)
#  GET = 업데이트 중인지 · 버튼으로 띄운 마지막 업데이트가 잘 끝났는지
$upd_thr = nil
srv.mount_proc('/api/update') do |req, res|
  lock = File.join(ROOT, 'data', '.update.lock')
  if req.request_method == 'POST' && !Dir.exist?(lock) && !$upd_thr&.alive?
    $upd_thr = Process.detach(spawn('/bin/zsh', File.join(ROOT, 'update_app.sh'), out: File::NULL, err: File::NULL))
  end
  running = Dir.exist?(lock) || !!$upd_thr&.alive?
  json.(res, { running: running, ok: running || !$upd_thr || $upd_thr.value.success? })
end
# 화면 파일은 캐시하지 말라고 알려서(앱 창이 옛 화면을 붙잡지 않게) 그대로 내준다
class NoCacheFiles < WEBrick::HTTPServlet::FileHandler
  def do_GET(req, res)
    super
    res['Cache-Control'] = 'no-cache, no-store'
  end
end
srv.mount('/', NoCacheFiles, File.join(ROOT, 'app'))
trap('INT') { srv.shutdown }
trap('TERM') { srv.shutdown }
$stderr.puts "PBA 앱: http://localhost:#{PORT}"
# 바탕화면 앱(포트 4580)으로 켜졌을 때: 켜자마자 새 경기 결과를 한 번 받고 (update_app.sh, 겹치면 스스로 건너뜀),
#  대회가 열리는 날은 낮 12시부터 밤 12시까지 30분마다(:00 · :30), 그 밖에는 3시간마다
# 개발용 서버(4567)는 업데이트를 돌리지 않는다. AUTO_UPDATE=1 로 강제로 켤 수 있다.
# 앱을 쓰는 동안(화면이 보이면 30초마다 /api/active 를 보냄)에는 30초마다 진행 중 경기 목록(실시간 정보, 투어마다 한 번 요청)을 보고,
#  목록에서 사라진 경기(= 방금 끝난 경기)가 있으면 그 투어만 빠른 업데이트(quick_update.sh). 홈피에 부담이 적은 방식.
$last_active = Time.at(0)
srv.mount_proc('/api/active') { |_req, res| $last_active = Time.now; json.(res, { ok: true }) }
if PORT == 4580 || ENV['AUTO_UPDATE'] == '1'
  # 대회가 열리는 날: 개인투어 대회 기간(또는 홈피 '진행중')이거나, 팀리그 라운드의 첫 경기일~마지막 경기일 사이
  match_day = lambda do |d|
    tours = [nil, *SUB_TOURS].flat_map { |t| JSON.parse(File.read(File.join(ROOT, 'data', *t, 'tours.json'))) rescue [] }
    sched = (JSON.parse(File.read(File.join(ROOT, 'data', 'team_schedule.json'))) rescue [])
    tours.any? { |t| t['status'] == '진행중' || (t['start'].to_s <= d && d <= t['end'].to_s) } ||
      sched.group_by { |g| [g['league'], g['round']] }.any? { |_, gs| ds = gs.map { |g| g['date'].to_s }; ds.min <= d && d <= ds.max }
  end
  Thread.new do
    last = nil
    loop do
      now = Time.now
      half = Time.at(now.to_i / 1800 * 1800)   # 가장 최근 :00 · :30
      busy = (half.hour >= 12 || (half.hour == 0 && half.min == 0)) && match_day.((half - 60).strftime('%F'))   # 밤 12시 정각은 전날 기준
      if last.nil? || (busy ? last < half : now - last >= 3 * 3600)
        last = now
        system('/bin/zsh', File.join(ROOT, 'update_app.sh'), out: File::NULL, err: File::NULL)
      end
      sleep 60
    end
  end
  Thread.new do
    prev_i = prev_t = prev_d = nil
    quick = ->(*args) { Process.detach(spawn('/bin/zsh', File.join(ROOT, 'quick_update.sh'), *args, out: File::NULL, err: File::NULL)) }
    loop do
      sleep 30
      next (prev_i = prev_t = prev_d = nil) if Time.now - $last_active > 75   # 앱을 안 쓰는 동안은 쉰다 (다시 쓰기 시작하면 처음부터 비교)
      begin
        tours = JSON.parse(File.read(File.join(ROOT, 'data', 'tours.json'))).select { |t| t['status'] == '진행중' }
        cur = tours.empty? ? [] : Live.individual(tours).map { |m| [m[:tour], m[:pst]] }
        done = prev_i ? prev_i - cur : []
        quick.('indiv', done.map(&:first).uniq.join(',')) unless done.empty?
        prev_i = cur
        dt =(JSON.parse(File.read(File.join(ROOT, 'data', 'dream', 'tours.json'))).select { |t| t['status'] == '진행중' } rescue [])
        curd = dt.empty? ? [] : Live.individual(dt).map { |m| [m[:tour], m[:pst]] }
        dd = prev_d ? prev_d - curd : []
        quick.('dream', dd.map(&:first).uniq.join(',')) unless dd.empty?
        prev_d = curd
        curt = (Live.team rescue []).map { |m| "#{m[:t1]}-#{m[:t2]}" }
        quick.('team') if prev_t && !(prev_t - curt).empty?
        prev_t = curt
      rescue => e
        $stderr.puts "빠른 업데이트 확인 실패: #{e.message}"
      end
    end
  end
end
srv.start
