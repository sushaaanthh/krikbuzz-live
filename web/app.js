(() => {
  const $ = (id) => document.getElementById(id);

  function resolveApiBaseUrl() {
    const configured = (window.KRIKBUZZ_CONFIG?.apiBaseUrl || '').trim().replace(/\/$/, '');
    if (configured) return configured;

    const isLocalHost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.protocol === 'file:';

    return isLocalHost ? 'http://localhost:4000' : '';
  }

  function readStoredUser() {
    try {
      const raw = localStorage.getItem('krikbuzz_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      localStorage.removeItem('krikbuzz_user');
      return null;
    }
  }

  const state = {
    api: resolveApiBaseUrl(),
    token: localStorage.getItem('krikbuzz_token') || '',
    user: readStoredUser(),
    matchId: 'demo',
    seq: 0,
    balls: [],
    scorecard: null,
    selectedScorecardInnings: null,
    ballFilter: 'all',
    selectedBucket: '',
    lockedPicks: [],
    ws: null,
    retryTimer: null,
    pollTimer: null,
    chatPollTimer: null,
    retryDelayMs: 4000,
    match: null,
  };

  const escapeHtml = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[char]));

  let toastTimer;
  function toast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove('show'), 2800);
  }

  async function api(path, options = {}) {
    if (!state.api) {
      throw new Error('Live match service is temporarily unavailable.');
    }
    const response = await fetch(state.api + path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        data.error?.message ||
          data.message ||
          (typeof data.error === 'string' ? data.error : '') ||
          `Unable to complete request (${response.status}).`,
      );
    }
    return data;
  }

  function setConnection(online, label) {
    const badge = $('connection');
    if (!badge) return;
    badge.classList.toggle('offline', !online);
    const labelNode = badge.querySelector('span');
    if (labelNode) labelNode.textContent = label;
  }

  function showFeedNotice(show, title, text) {
    const notice = $('feedNotice');
    if (!notice) return;
    notice.classList.toggle('hidden', !show);
    if (title) $('feedNoticeTitle').textContent = title;
    if (text) $('feedNoticeText').textContent = text;
  }

  function updateSimulateVisibility() {
    const canSimulate = state.user?.role === 'admin' && state.matchId === 'demo';
    $('simulateBtn')?.classList.toggle('hidden', !canSimulate);
  }

  function setUser(user, token) {
    state.user = user;
    state.token = token;
    if (user) {
      localStorage.setItem('krikbuzz_user', JSON.stringify(user));
      localStorage.setItem('krikbuzz_token', token);
    } else {
      localStorage.removeItem('krikbuzz_user');
      localStorage.removeItem('krikbuzz_token');
    }
    const firstName = user ? user.name.split(' ')[0] : '';
    $('authBtn').textContent = user
      ? `${firstName}${user.role === 'admin' ? ' (Admin)' : ''} · Sign out`
      : 'Sign in';
    $('submitPrediction').disabled = !user || !state.selectedBucket;
    $('chatInput').placeholder = user ? 'Share your take on the match…' : 'Sign in to join the conversation…';
    $('predictionFeedback').textContent = user
      ? 'Select a run range and lock your prediction.'
      : 'Sign in to lock your prediction before the over starts.';
    updateSimulateVisibility();
  }

  function parseTeamsFromMatchName(name, currentInnings) {
    const title = (name || 'India vs Australia — Demo T20').split('—')[0].trim();
    const parts = title.split(/\s+vs\.?\s+/i);
    const teamA = parts[0]?.trim() || 'Home XI';
    const teamB = parts[1]?.trim() || 'Away XI';
    const crest = (team) =>
      team
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .slice(0, 3)
        .toUpperCase();

    const firstInningsBatting = currentInnings !== 2;
    $('teamAName').textContent = teamA;
    $('teamBName').textContent = teamB;
    $('teamACrest').textContent = crest(teamA);
    $('teamBCrest').textContent = crest(teamB);
    $('teamARole').textContent = firstInningsBatting ? 'Batting' : 'Bowling';
    $('teamBRole').textContent = firstInningsBatting ? 'Bowling' : 'Batting';
    $('predictorPrompt').textContent = `How many runs will ${firstInningsBatting ? teamA : teamB} score in the next over?`;
  }

  function formatOver(legalBalls) {
    return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  }

  function ballResult(ball) {
    if (ball.isWicket) return 'W';
    if (ball.extrasType === 'wide') return 'Wd';
    if (ball.extrasType === 'no_ball') return 'Nb';
    if (ball.batterRuns === 0 && ball.extraRuns === 0) return '•';
    return String(ball.batterRuns);
  }

  function ballToneClass(ball) {
    if (ball.isWicket) return 'wicket';
    if (ball.batterRuns === 6) return 'six';
    if (ball.batterRuns === 4) return 'four';
    if (ball.extrasType === 'wide' || ball.extrasType === 'no_ball') return 'extra';
    return '';
  }

  function renderThisOverStrip() {
    const currentInnings = Number($('inningsNo').textContent) || 1;
    const inningsBalls = state.balls.filter((b) => b.innings === currentInnings);
    const strip = $('thisOverStrip');

    if (!inningsBalls.length) {
      strip.innerHTML = '<span class="ball-chip muted">•</span>';
      return;
    }

    const latestOver = inningsBalls[inningsBalls.length - 1].overNumber;
    const overBalls = inningsBalls.filter((b) => b.overNumber === latestOver);

    strip.innerHTML = overBalls
      .map((ball) => {
        const tone = ballToneClass(ball);
        return `<span class="ball-chip ${tone}" title="Over ${escapeHtml(ball.overNumber)}.${escapeHtml(ball.ballNumber)}: ${escapeHtml(ball.bowler)} to ${escapeHtml(ball.batsman)}">${escapeHtml(ballResult(ball))}</span>`;
      })
      .join('');
  }

  function renderMomentumChart(overSummaries) {
    const chart = $('momentumChart');
    if (!overSummaries || !overSummaries.length) {
      chart.innerHTML = '<div class="momentum-empty">Momentum bars populate automatically once overs are bowled.</div>';
      $('momentumSummary').textContent = '0 overs';
      return;
    }

    const maxRuns = Math.max(12, ...overSummaries.map((o) => o.runs));
    const recent = overSummaries.slice(-20);
    $('momentumSummary').textContent = `${overSummaries.length} over${overSummaries.length === 1 ? '' : 's'}`;

    chart.innerHTML = recent
      .map((over) => {
        const pct = Math.max(8, Math.round((over.runs / maxRuns) * 100));
        const wicketDots = Array.from({ length: Math.min(over.wickets, 3) })
          .map(() => '<span class="momentum-wicket-dot" aria-hidden="true"></span>')
          .join('');
        return `
          <div class="momentum-bar-col" title="Over ${over.overNumber}: ${over.runs} run(s), ${over.wickets} wicket(s)">
            ${wicketDots}
            <div class="momentum-bar ${over.runs >= 11 ? 'big' : ''}" style="height: ${pct}%"></div>
            <span class="momentum-over-label tabular">${over.overNumber}</span>
          </div>
        `;
      })
      .join('');
  }

  function renderBallFeed() {
    const feed = $('ballFeed');
    const filtered = state.balls
      .filter((ball) => {
        if (state.ballFilter === 'boundary') return ball.batterRuns === 4 || ball.batterRuns === 6;
        if (state.ballFilter === 'wicket') return ball.isWicket;
        return true;
      })
      .slice(-50)
      .reverse();

    if (!filtered.length) {
      const emptyLabel =
        state.ballFilter === 'all'
          ? 'Waiting for the first delivery'
          : `No ${state.ballFilter === 'boundary' ? 'boundaries' : 'wickets'} recorded yet`;
      feed.innerHTML = `
        <div class="empty-state">
          <span class="empty-glyph" aria-hidden="true">◎</span>
          <strong>${escapeHtml(emptyLabel)}</strong>
          <p>Ball-by-ball updates, boundaries, and wickets stream here in real time.</p>
        </div>
      `;
      return;
    }

    feed.innerHTML = filtered
      .map((ball) => {
        const result = ballResult(ball);
        const tone = ballToneClass(ball);
        const commentary =
          ball.commentary ||
          (ball.isWicket
            ? `Wicket! ${ball.wicketType || 'Dismissed'} off ${ball.bowler}.`
            : `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} from the delivery.`);

        return `
          <div class="ball-item ${ball.isWicket ? 'is-wicket-row' : ''}" data-seq="${ball.seq}">
            <div class="ball-over tabular">${escapeHtml(ball.overNumber)}.${escapeHtml(ball.ballNumber)}</div>
            <div class="ball-copy">
              <strong>${escapeHtml(ball.bowler)} to ${escapeHtml(ball.batsman)}</strong>
              <p>${escapeHtml(commentary)}</p>
            </div>
            <div class="ball-result tabular ${tone}">${escapeHtml(result)}</div>
          </div>
        `;
      })
      .join('');
  }

  function renderScorecardTables() {
    const tabsWrap = $('scorecardInningsTabs');
    const tablesWrap = $('scorecardTables');
    const inningsList = state.scorecard?.innings || [];

    if (!inningsList.length) {
      tabsWrap.innerHTML = '';
      tablesWrap.innerHTML = `
        <div class="empty-state">
          <span class="empty-glyph" aria-hidden="true">◫</span>
          <strong>Scorecard not started</strong>
          <p>Batting and bowling figures appear once deliveries are recorded.</p>
        </div>
      `;
      return;
    }

    const activeNo = inningsList.some((i) => i.innings === state.selectedScorecardInnings)
      ? state.selectedScorecardInnings
      : inningsList[inningsList.length - 1].innings;

    state.selectedScorecardInnings = activeNo;

    tabsWrap.innerHTML = inningsList
      .map(
        (inn) =>
          `<button class="innings-tab-btn ${inn.innings === activeNo ? 'active' : ''}" data-innings="${inn.innings}" type="button">Innings ${inn.innings} (${inn.runs}/${inn.wickets})</button>`,
      )
      .join('');

    tabsWrap.querySelectorAll('.innings-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedScorecardInnings = Number(btn.dataset.innings);
        renderScorecardTables();
      });
    });

    const inn = inningsList.find((i) => i.innings === activeNo);
    const battingRows = (inn.batting || [])
      .map(
        (b) => `
          <tr>
            <td>${escapeHtml(b.name)}<span class="batter-status ${b.isOut ? 'out' : ''}">${b.isOut ? 'OUT' : 'NOT OUT'}</span></td>
            <td><strong>${b.runs}</strong></td>
            <td>${b.balls}</td>
            <td>${b.fours}</td>
            <td>${b.sixes}</td>
            <td>${Number(b.strikeRate).toFixed(1)}</td>
          </tr>
        `,
      )
      .join('');

    const bowlingRows = (inn.bowling || [])
      .map(
        (bw) => `
          <tr>
            <td>${escapeHtml(bw.name)}</td>
            <td>${escapeHtml(bw.overs)}</td>
            <td>${bw.runs}</td>
            <td><strong>${bw.wickets}</strong></td>
            <td>${Number(bw.economy).toFixed(2)}</td>
          </tr>
        `,
      )
      .join('');

    tablesWrap.innerHTML = `
      <div class="scorecard-section-title">Batting — ${inn.runs}/${inn.wickets} (${escapeHtml(inn.overs)} ov · Extras ${inn.extras ?? 0})</div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr>
          </thead>
          <tbody>${battingRows || '<tr><td colspan="6">No batters recorded</td></tr>'}</tbody>
        </table>
      </div>
      <div class="scorecard-section-title">Bowling</div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>ECON</th></tr>
          </thead>
          <tbody>${bowlingRows || '<tr><td colspan="5">No bowlers recorded</td></tr>'}</tbody>
        </table>
      </div>
    `;
  }

  function applyLatestBallReadout(ball) {
    if (!ball) return;
    $('lastBall').textContent = ballResult(ball);
    $('lastBallNote').textContent = ball.isWicket
      ? `WICKET (${ball.wicketType || 'dismissal'}) · ${ball.bowler} to ${ball.batsman}`
      : `${ball.overNumber}.${ball.ballNumber} · ${ball.bowler} to ${ball.batsman} — ${ball.commentary || `${ball.totalRuns} run(s)`}`;
  }

  function appendBall(ball) {
    if (ball.seq <= state.seq) return;
    state.seq = ball.seq;
    state.balls.push(ball);
    if (state.balls.length > 300) state.balls = state.balls.slice(-300);
    try {
      localStorage.setItem(`krikbuzz_balls_${state.matchId}`, JSON.stringify(state.balls));
    } catch {}
    renderBallFeed();
    const newestBall = $('ballFeed').querySelector(`[data-seq="${ball.seq}"]`);
    if (newestBall) newestBall.classList.add('is-new');
    renderThisOverStrip();
    applyLatestBallReadout(ball);
    void updateScorecard();
  }

  function applyScorecardData(data) {
    state.scorecard = data;
    state.match = data.match;

    $('matchTitle').textContent = data.match.name;
    $('matchId').textContent = `MATCH / ${data.match.id.toUpperCase()}`;
    $('matchStatusBadge').textContent = String(data.match.status || 'live').replace('_', ' ').toUpperCase();
    parseTeamsFromMatchName(data.match.name, data.match.currentInnings);

    const current =
      data.innings?.find((item) => item.innings === data.match.currentInnings) ||
      data.innings?.[data.innings.length - 1];

    const computedNextOver =
      data.nextPredictionOver === null
        ? null
        : typeof data.nextPredictionOver === 'number'
          ? data.nextPredictionOver
          : current?.legalBalls
            ? Math.min(20, Math.ceil(current.legalBalls / 6) + 1)
            : 1;

    $('inningsNo').textContent = String(current?.innings ?? data.match.currentInnings ?? 1);
    $('predictionInnings').textContent = String(data.match.currentInnings ?? 1);
    $('nextOver').textContent = computedNextOver === null ? '—' : String(computedNextOver);
    const predictionsClosed = computedNextOver === null;
    document.querySelectorAll('.prediction-option').forEach((btn) => {
      btn.disabled = predictionsClosed;
    });
    if (predictionsClosed) {
      $('submitPrediction').disabled = true;
      $('predictionFeedback').textContent = 'Over predictions are closed for this innings.';
    }

    if (current) {
      const nextScore = `${current.runs}/${current.wickets}`;
      const scoreNode = $('score');
      if (scoreNode.textContent !== nextScore) {
        scoreNode.textContent = nextScore;
        scoreNode.classList.remove('score-change');
        void scoreNode.offsetWidth;
        scoreNode.classList.add('score-change');
      }
      $('overs').textContent = `${formatOver(current.legalBalls)} OV`;
      const crr = Number(current.runRate || 0);
      $('runRate').textContent = crr.toFixed(2);
      $('projectedScore').textContent = current.legalBalls > 0 ? String(Math.round(crr * 20)) : '—';
      $('wicketCount').textContent = String(current.wickets);
      $('extrasCount').textContent = String(current.extras ?? 0);
      $('matchStatus').textContent = current.legalBalls
        ? `In progress · ${formatOver(current.legalBalls)} overs`
        : 'Innings underway';

      const fours =
        typeof current.fours === 'number'
          ? current.fours
          : state.balls.filter((b) => b.innings === current.innings && b.batterRuns === 4).length;
      const sixes =
        typeof current.sixes === 'number'
          ? current.sixes
          : state.balls.filter((b) => b.innings === current.innings && b.batterRuns === 6).length;
      $('boundaries').innerHTML = `${fours} <em>×4</em> · ${sixes} <em>×6</em>`;
      renderMomentumChart(current.overSummaries || []);
    } else {
      $('score').textContent = '0/0';
      $('overs').textContent = '0.0 OV';
      $('runRate').textContent = '0.00';
      $('projectedScore').textContent = '—';
      $('wicketCount').textContent = '0';
      $('extrasCount').textContent = '0';
      $('boundaries').innerHTML = '0 <em>×4</em> · 0 <em>×6</em>';
      renderMomentumChart([]);
    }

    renderThisOverStrip();
    renderScorecardTables();
  }

  async function updateScorecard() {
    const cacheKey = `krikbuzz_scorecard_${state.matchId}`;
    try {
      const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/scorecard`);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(data));
      } catch {}
      applyScorecardData(data);
    } catch (error) {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        try {
          applyScorecardData(JSON.parse(cached));
          $('feedState').textContent = 'Offline · saved scorecard';
          return;
        } catch {
          localStorage.removeItem(cacheKey);
        }
      }
      console.warn('[scorecard] Unable to refresh scorecard');
    }
  }

  async function loadHistory() {
    const cacheKey = `krikbuzz_balls_${state.matchId}`;
    let balls;
    let fromCache = false;
    try {
      const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/balls?since=0`);
      balls = Array.isArray(data.balls) ? data.balls : [];
      try {
        localStorage.setItem(cacheKey, JSON.stringify(balls.slice(-300)));
      } catch {}
    } catch (error) {
      const cached = localStorage.getItem(cacheKey);
      if (!cached) throw error;
      balls = JSON.parse(cached);
      fromCache = true;
    }

    state.balls = balls.slice(-300);
    state.seq = balls.length ? balls[balls.length - 1].seq : 0;
    renderBallFeed();
    renderThisOverStrip();
    if (state.balls.length) applyLatestBallReadout(state.balls[state.balls.length - 1]);

    if (fromCache || !navigator.onLine) {
      $('feedState').textContent = 'Offline · saved deliveries';
    } else if (state.balls.length) {
      $('feedState').textContent = `${state.balls.length} deliveries`;
    } else {
      $('feedState').textContent = 'Waiting for live feed';
    }
  }

  let pollInFlight = false;
  let chatPollInFlight = false;

  function connectSocket() {
    if (!state.api) return;
    window.clearInterval(state.pollTimer);
    window.clearInterval(state.chatPollTimer);
    if (state.ws) {
      try { state.ws.close(1000, 'Switching to serverless live updates'); } catch {}
      state.ws = null;
    }

    const poll = async () => {
      if (pollInFlight || !navigator.onLine) return;
      pollInFlight = true;
      try {
        const cursor = Math.max(0, state.seq - 1);
        const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/balls?since=${cursor}`);
        const incoming = Array.isArray(data.balls) ? data.balls : [];
        let changed = false;
        for (const ball of incoming) {
          if (ball.seq > state.seq) {
            appendBall(ball);
            changed = true;
          } else {
            const existing = state.balls.find((item) => item.seq === ball.seq);
            if (existing && ball.commentary && existing.commentary !== ball.commentary) {
              existing.commentary = ball.commentary;
              changed = true;
            }
          }
        }
        if (changed) {
          renderBallFeed();
          const latest = state.balls[state.balls.length - 1];
          if (latest) applyLatestBallReadout(latest);
          await updateScorecard();
        }
        setConnection(true, 'Live');
        showFeedNotice(false);
        $('feedState').textContent = incoming.length
          ? 'Live · updated just now'
          : (state.balls.length ? `${state.balls.length} deliveries · live` : 'Waiting for live feed');
      } catch (error) {
        setConnection(false, 'Reconnecting');
        $('feedState').textContent = 'Reconnecting to live feed';
        showFeedNotice(true, 'Live match feed is reconnecting', 'We are retrying automatically.');
      } finally {
        pollInFlight = false;
      }
    };

    const pollChat = async () => {
      if (chatPollInFlight || !navigator.onLine) return;
      chatPollInFlight = true;
      try {
        const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/chat`);
        const messages = Array.isArray(data.messages) ? data.messages : [];
        for (const message of messages) appendChat(message);
      } catch {} finally {
        chatPollInFlight = false;
      }
    };

    void poll();
    void pollChat();
    state.pollTimer = window.setInterval(poll, 3000);
    state.chatPollTimer = window.setInterval(pollChat, 7000);
    setConnection(true, 'Live');
    $('feedState').textContent = 'Live · serverless sync';
  }

  function appendChat(message) {
    const container = $('chatMessages');
    const empty = container.querySelector('.empty-mini');
    if (empty) empty.remove();
    if (message.id && [...container.children].some((el) => el.dataset.messageId === String(message.id))) {
      return;
    }

    const author = message.user?.name || 'Fan';
    const initials = author
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const row = document.createElement('div');
    row.className = 'chat-message';
    row.dataset.messageId = message.id || '';
    row.innerHTML = `
      <div class="chat-avatar" aria-hidden="true">${escapeHtml(initials || 'F')}</div>
      <div>
        <div class="chat-body-top">
          <strong>${escapeHtml(author)}</strong>
          <time>${new Date(message.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
        </div>
        <p class="chat-body-text">${escapeHtml(message.text)}</p>
      </div>
    `;
    container.append(row);
    container.scrollTop = container.scrollHeight;
    while (container.children.length > 60) container.firstElementChild.remove();
  }

  async function loadChat() {
    const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/chat`);
    $('chatMessages').innerHTML = '';
    for (const message of data.messages || []) appendChat(message);
    if (!data.messages?.length) {
      $('chatMessages').innerHTML = '<div class="empty-mini">The stands are open. Share your thoughts on the match.</div>';
    }
  }

  async function loadLeaderboard() {
    try {
      const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/leaderboard`);
      const list = data.leaderboard || [];
      $('leaderboardList').innerHTML = list.length
        ? list
            .slice(0, 8)
            .map(
              (entry) => `
                <div class="leader-row ${state.user?.id === entry.userId ? 'is-me' : ''}">
                  <span class="leader-rank tabular">#${entry.rank}</span>
                  <span class="leader-name">${escapeHtml(entry.name)}</span>
                  <strong class="leader-points tabular">${entry.points} pts</strong>
                </div>
              `,
            )
            .join('')
        : '<div class="empty-mini">No points scored yet. Lock the first prediction.</div>';
    } catch {
      $('leaderboardList').innerHTML = '<div class="empty-mini">Standings will appear once the live match feed reconnects.</div>';
    }
  }

  async function loadMatches() {
    const data = await api('/api/matches');
    const matches = data.matches || [];
    $('matchCount').textContent = String(matches.length);
    const optionsMarkup = matches
      .map((match) => `<option value="${escapeHtml(match.id)}">${escapeHtml(match.name)}</option>`)
      .join('');
    $('matchSelect').innerHTML = optionsMarkup;
    if ($('matchSelectMobile')) $('matchSelectMobile').innerHTML = optionsMarkup;

    if (matches.some((m) => m.id === state.matchId)) {
      $('matchSelect').value = state.matchId;
      if ($('matchSelectMobile')) $('matchSelectMobile').value = state.matchId;
    } else if (matches[0]) {
      state.matchId = matches[0].id;
    }
    updateSimulateVisibility();
  }

  function clearPrediction() {
    state.selectedBucket = '';
    document.querySelectorAll('.prediction-option').forEach((button) => {
      button.classList.remove('selected');
      button.setAttribute('aria-checked', 'false');
    });
    $('submitPrediction').disabled = true;
  }

  function renderLockedPicks() {
    const wrap = $('myPicksWrap');
    const list = $('myPicksList');
    const matchPicks = state.lockedPicks.filter((p) => p.matchId === state.matchId);
    wrap.classList.toggle('hidden', !matchPicks.length);
    list.innerHTML = matchPicks
      .map((p) => `<span class="pick-badge">Inn ${p.innings} · Ov ${p.over}: ${escapeHtml(p.bucket)}</span>`)
      .join('');
  }

  async function refreshAll() {
    if (!state.api) {
      setConnection(false, 'Feed offline');
      $('feedState').textContent = 'Live feed unavailable';
      $('matchStatus').textContent = 'Feed offline';
      showFeedNotice(
        true,
        'Live match feed is currently unavailable',
        'No live broadcast stream is active right now. Check back shortly.',
      );
      return;
    }

    try {
      await api('/api/health/ready');
      showFeedNotice(false);
      setConnection(true, 'Connected');
      await loadMatches();
      await Promise.all([updateScorecard(), loadHistory(), loadChat(), loadLeaderboard()]);
      connectSocket();
    } catch {
      setConnection(false, 'Feed offline');
      $('feedState').textContent = 'Feed temporarily offline';
      $('matchStatus').textContent = 'Reconnecting to live feed';
      showFeedNotice(
        true,
        'Live match feed is temporarily unavailable',
        'The broadcast server is not responding right now. Use Retry or check back in a moment.',
      );
    }
  }

  // Tabs & Filters
  function setActiveTab(tab) {
    const isCommentary = tab === 'commentary';
    $('tabCommentary').classList.toggle('active', isCommentary);
    $('tabCommentary').setAttribute('aria-selected', String(isCommentary));
    $('tabScorecard').classList.toggle('active', !isCommentary);
    $('tabScorecard').setAttribute('aria-selected', String(!isCommentary));
    $('panelCommentary').classList.toggle('hidden', !isCommentary);
    $('panelScorecard').classList.toggle('hidden', isCommentary);
    $('ballFilters').classList.toggle('hidden', !isCommentary);
  }

  $('tabCommentary').addEventListener('click', () => setActiveTab('commentary'));
  $('tabScorecard').addEventListener('click', () => setActiveTab('scorecard'));

  document.querySelectorAll('.filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.ballFilter = pill.dataset.filter || 'all';
      document.querySelectorAll('.filter-pill').forEach((p) => p.classList.toggle('active', p === pill));
      renderBallFeed();
    });
  });

  // Mobile menu
  $('mobileMenuBtn').addEventListener('click', () => {
    const drawer = $('mobileDrawer');
    const isNowHidden = drawer.classList.toggle('hidden');
    $('mobileMenuBtn').setAttribute('aria-expanded', String(!isNowHidden));
  });
  $('mobileDrawer').querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      $('mobileDrawer').classList.add('hidden');
      $('mobileMenuBtn').setAttribute('aria-expanded', 'false');
    });
  });

  // Auth dialog
  let signupMode = false;
  function showAuth() {
    $('authTitle').textContent = signupMode ? 'Create account' : 'Sign in';
    $('authDescription').textContent = signupMode
      ? 'Join the live stands to predict overs and climb the standings.'
      : 'Sign in to predict upcoming overs, earn standings points, and chat with fans.';
    $('nameField').classList.toggle('hidden', !signupMode);
    $('authName').required = signupMode;
    $('authPassword').autocomplete = signupMode ? 'new-password' : 'current-password';
    $('authSubmit').textContent = signupMode ? 'Create account' : 'Sign in';
    $('toggleAuth').textContent = signupMode
      ? 'Already have an account? Sign in'
      : 'New here? Create an account';
    $('authError').textContent = '';
    $('authDialog').showModal();
  }

  $('closeAuthDialog').addEventListener('click', () => $('authDialog').close());
  $('authDialog').addEventListener('click', (event) => {
    if (event.target === $('authDialog')) $('authDialog').close();
  });
  $('authBtn').addEventListener('click', () => {
    if (state.user) {
      setUser(null, '');
      toast('Signed out');
      void loadLeaderboard();
    } else {
      showAuth();
    }
  });
  $('toggleAuth').addEventListener('click', () => {
    signupMode = !signupMode;
    showAuth();
  });
  $('authForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submitBtn = $('authSubmit');
    submitBtn.disabled = true;
    $('authError').textContent = '';
    const payload = {
      email: $('authEmail').value,
      password: $('authPassword').value,
      ...(signupMode ? { name: $('authName').value } : {}),
    };
    try {
      const data = await api(`/api/auth/${signupMode ? 'signup' : 'login'}`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setUser(data.user, data.token);
      $('authDialog').close();
      toast(`Welcome, ${data.user.name}`);
      void loadLeaderboard();
    } catch (error) {
      $('authError').textContent = error.message;
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Predictions
  document.querySelectorAll('.prediction-option').forEach((button) => {
    button.addEventListener('click', () => {
      if (!state.user) {
        showAuth();
        return;
      }
      state.selectedBucket = button.dataset.bucket || '';
      document.querySelectorAll('.prediction-option').forEach((item) => {
        const active = item === button;
        item.classList.toggle('selected', active);
        item.setAttribute('aria-checked', String(active));
      });
      $('submitPrediction').disabled = !state.selectedBucket;
      $('predictionFeedback').textContent = `Selected ${state.selectedBucket} runs for Over ${$('nextOver').textContent}.`;
    });
  });

  $('submitPrediction').addEventListener('click', async () => {
    if (!state.user || !state.selectedBucket) return;
    const innings = Number($('predictionInnings').textContent);
    const over = Number($('nextOver').textContent);
    if (!Number.isInteger(over) || over < 1 || over > 20) {
      $('predictionFeedback').textContent = 'Predictions are closed for this innings.';
      return;
    }
    $('submitPrediction').disabled = true;
    try {
      await api(`/api/matches/${encodeURIComponent(state.matchId)}/predictions`, {
        method: 'POST',
        body: JSON.stringify({ innings, over, bucket: state.selectedBucket }),
      });
      state.lockedPicks.push({ matchId: state.matchId, innings, over, bucket: state.selectedBucket });
      renderLockedPicks();
      $('predictionFeedback').textContent = `Locked ${state.selectedBucket} runs for Innings ${innings}, Over ${over}.`;
      toast('Prediction locked');
      clearPrediction();
      void loadLeaderboard();
    } catch (error) {
      $('predictionFeedback').textContent = error.message;
      $('submitPrediction').disabled = false;
    }
  });

  // Chat
  $('chatForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!state.user) {
      showAuth();
      return;
    }
    const input = $('chatInput');
    const text = input.value.trim();
    if (!text) return;
    input.disabled = true;
    $('chatSubmit').disabled = true;
    try {
      const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/chat`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      appendChat(data.message);
      input.value = '';
    } catch (error) {
      toast(error.message);
    } finally {
      input.disabled = false;
      $('chatSubmit').disabled = false;
      input.focus();
    }
  });

  // Ask the Match
  async function submitQuestion(questionText) {
    const question = questionText.trim();
    if (!question) return;
    const answerEl = $('askAnswer');
    $('askSubmit').disabled = true;
    answerEl.classList.remove('is-error');
    answerEl.classList.add('is-loading');
    answerEl.textContent = 'Analysing live match telemetry…';
    try {
      const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question }),
      });
      answerEl.classList.remove('is-loading');
      answerEl.textContent = data.answer;
    } catch (error) {
      answerEl.classList.remove('is-loading');
      answerEl.classList.add('is-error');
      answerEl.textContent = error.message;
    } finally {
      $('askSubmit').disabled = false;
    }
  }

  $('askForm').addEventListener('submit', (event) => {
    event.preventDefault();
    void submitQuestion($('askInput').value);
  });

  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const q = chip.dataset.question || chip.textContent || '';
      $('askInput').value = q;
      void submitQuestion(q);
    });
  });

  // Admin Manual Simulation
  $('simulateBtn').addEventListener('click', async () => {
    try {
      const data = await api(`/api/matches/${encodeURIComponent(state.matchId)}/simulate`, { method: 'POST' });
      if (data.ball) appendBall(data.ball);
      toast('Simulated next delivery');
    } catch (error) {
      toast(error.message);
    }
  });

  // Match change (desktop + mobile sync)
  async function handleMatchSwitch(matchId) {
    state.matchId = matchId;
    state.seq = 0;
    state.balls = [];
    if ($('matchSelect')) $('matchSelect').value = matchId;
    if ($('matchSelectMobile')) $('matchSelectMobile').value = matchId;
    clearPrediction();
    renderLockedPicks();
    updateSimulateVisibility();
    await Promise.all([updateScorecard(), loadHistory(), loadChat(), loadLeaderboard()]);
    connectSocket();
  }

  $('matchSelect').addEventListener('change', (event) => void handleMatchSwitch(event.target.value));
  $('matchSelectMobile')?.addEventListener('change', (event) => void handleMatchSwitch(event.target.value));

  $('refreshLeaderboard').addEventListener('click', () => void loadLeaderboard());
  $('retryFeedBtn')?.addEventListener('click', () => void refreshAll());

  // Highlight active top nav link cleanly on click
  document.querySelectorAll('.main-nav a').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.main-nav a').forEach((a) => a.classList.remove('active'));
      link.classList.add('active');
    });
  });

  $('todayLabel').textContent = `${new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).toUpperCase()} · MATCH CENTRE`;

  setUser(state.user, state.token);
  renderLockedPicks();
  void refreshAll();

  if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((error) => console.warn('[pwa] Service worker registration failed:', error));
    }, { once: true });
  }

  window.addEventListener('online', () => {
    if (state.api) void refreshAll();
  });

  window.addEventListener('offline', () => {
    setConnection(false, 'Offline');
    $('feedState').textContent = 'Offline · saved scorecard';
  });

  window.setInterval(() => {
    if (!state.api || !navigator.onLine) return;
    void updateScorecard();
  }, 15000);
})();
