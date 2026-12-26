(() => {
  const $ = (id) => document.getElementById(id);
  const state = {
    api: (window.KRIKBUZZ_CONFIG?.apiBaseUrl || localStorage.getItem('krikbuzz_api') || 'http://localhost:4000').replace(/\/$/, ''),
    token: localStorage.getItem('krikbuzz_token') || '',
    user: JSON.parse(localStorage.getItem('krikbuzz_user') || 'null'),
    matchId: 'demo', seq: 0, selectedBucket: '', ws: null, retryTimer: null, match: null,
  };
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const toast = (message) => { $('toast').textContent = message; $('toast').classList.add('show'); setTimeout(() => $('toast').classList.remove('show'), 2600); };
  async function api(path, options = {}) {
    const response = await fetch(state.api + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: 'Bearer ' + state.token } : {}), ...(options.headers || {}) },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error?.message || data.message || (typeof data.error === 'string' ? data.error : '') || 'Request failed (' + response.status + ')');
    return data;
  }
  function setConnection(online, label) {
    $('connection').classList.toggle('offline', !online);
    $('connection').querySelector('span').textContent = label;
    $('apiFootnote').textContent = state.api;
  }
  function setUser(user, token) {
    state.user = user; state.token = token;
    if (user) { localStorage.setItem('krikbuzz_user', JSON.stringify(user)); localStorage.setItem('krikbuzz_token', token); }
    else { localStorage.removeItem('krikbuzz_user'); localStorage.removeItem('krikbuzz_token'); }
    $('authBtn').textContent = user ? user.name.split(' ')[0] + ' · Sign out' : 'Sign in';
    $('submitPrediction').disabled = !user || !state.selectedBucket;
    $('chatInput').placeholder = user ? 'Say something about the game…' : 'Sign in to join the chat…';
    $('predictionFeedback').textContent = user ? 'Choose a run range and lock it in.' : 'Sign in to make your prediction.';
  }
  function formatOver(legalBalls) { return Math.floor(legalBalls / 6) + '.' + legalBalls % 6; }
  function ballResult(ball) {
    if (ball.isWicket) return 'W';
    if (ball.extrasType === 'wide') return 'Wd';
    if (ball.extrasType === 'no_ball') return 'Nb';
    return String(ball.batterRuns);
  }
  function renderBall(ball) {
    if (ball.seq <= state.seq) return;
    state.seq = ball.seq;
    const row = document.createElement('div');
    row.className = 'ball-item'; row.dataset.seq = String(ball.seq);
    const result = ballResult(ball);
    const boundary = ball.batterRuns === 4 || ball.batterRuns === 6;
    row.innerHTML = '<div class="ball-over">' + escapeHtml(ball.overNumber + '.' + ball.ballNumber) + '</div><div class="ball-copy"><strong>' + escapeHtml(ball.bowler) + ' to ' + escapeHtml(ball.batsman) + '</strong><p>' + escapeHtml(ball.commentary || (ball.isWicket ? 'Wicket! ' + (ball.wicketType || '') : (ball.totalRuns + ' run(s) from the delivery'))) + '</p></div><div class="ball-result ' + (ball.isWicket ? 'wicket' : boundary ? 'boundary' : '') + '">' + escapeHtml(result) + '</div>';
    const feed = $('ballFeed');
    const empty = feed.querySelector('.empty-state'); if (empty) empty.remove();
    feed.prepend(row);
    while (feed.children.length > 40) feed.lastElementChild.remove();
    $('lastBall').textContent = result;
    $('lastBallNote').textContent = ball.isWicket ? 'Wicket · ' + (ball.wicketType || 'dismissal') : ball.bowler + ' to ' + ball.batsman;
    updateScorecard();
  }
  async function updateScorecard() {
    try {
      const data = await api('/api/matches/' + encodeURIComponent(state.matchId) + '/scorecard');
      const current = data.innings?.find((item) => item.innings === data.match.currentInnings) || data.innings?.[data.innings.length - 1];
      if (!current) return;
      $('inningsNo').textContent = current.innings;
      $('predictionInnings').textContent = current.innings;
      $('score').textContent = current.runs + '/' + current.wickets;
      $('overs').textContent = formatOver(current.legalBalls) + ' OV';
      $('runRate').textContent = Number(current.runRate || 0).toFixed(2);
      $('wicketCount').textContent = current.wickets;
      $('nextOver').textContent = Math.min(20, Math.floor(current.legalBalls / 6) + 1);
      $('matchStatus').textContent = current.legalBalls ? 'In progress · ' + formatOver(current.legalBalls) + ' overs' : 'Innings underway';
      const balls = await api('/api/matches/' + encodeURIComponent(state.matchId) + '/balls?since=0');
      const fours = balls.balls.filter((b) => b.innings === current.innings && b.batterRuns === 4).length;
      const sixes = balls.balls.filter((b) => b.innings === current.innings && b.batterRuns === 6).length;
      $('boundaries').innerHTML = fours + ' <em>×4</em> / ' + sixes + ' <em>×6</em>';
    } catch (error) { console.warn('[scorecard]', error); }
  }
  async function loadHistory() {
    const data = await api('/api/matches/' + encodeURIComponent(state.matchId) + '/balls?since=0');
    $('ballFeed').innerHTML = '';
    state.seq = 0;
    for (const ball of data.balls) renderBall(ball);
    if (!data.balls.length) $('ballFeed').innerHTML = '<div class="empty-state"><span class="empty-icon">◉</span><strong>Waiting for the first delivery</strong><p>Live commentary will appear here.</p></div>';
    $('feedState').textContent = data.balls.length ? 'Latest ' + data.balls.length + ' deliveries' : 'Waiting for live feed';
  }
  function connectSocket() {
    if (state.ws) state.ws.close();
    const scheme = state.api.startsWith('https:') ? 'wss:' : 'ws:';
    const base = state.api.replace(/^https?:/, scheme);
    const ws = new WebSocket(base + '/ws?matchId=' + encodeURIComponent(state.matchId) + '&since=' + state.seq);
    state.ws = ws;
    ws.onopen = () => { setConnection(true, 'Live connection'); $('feedState').textContent = 'Live · connected'; };
    ws.onmessage = (event) => {
      let message; try { message = JSON.parse(event.data); } catch { return; }
      if (message.type === 'ball') renderBall(message.ball);
      if (message.type === 'commentary') {
        const item = [...$('ballFeed').children].find((el) => el.dataset.seq === String(message.seq));
        if (item) item.querySelector('.ball-copy p').textContent = message.commentary;
      }
      if (message.type === 'chat') appendChat(message.chat);
    };
    ws.onclose = () => {
      setConnection(false, 'Reconnecting');
      clearTimeout(state.retryTimer);
      state.retryTimer = setTimeout(connectSocket, 3500);
    };
    ws.onerror = () => ws.close();
  }
  function appendChat(message) {
    const container = $('chatMessages');
    const empty = container.querySelector('.empty-mini'); if (empty) empty.remove();
    if (message.id && [...container.children].some((el) => el.dataset.messageId === String(message.id))) return;\n    const row = document.createElement('div'); row.className = 'chat-message'; row.dataset.messageId = message.id || '';
    row.innerHTML = '<strong>' + escapeHtml(message.user?.name || 'Fan') + '</strong><span>' + escapeHtml(message.text) + '</span><time>' + new Date(message.createdAt || Date.now()).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) + '</time>';
    container.append(row); container.scrollTop = container.scrollHeight;
    while (container.children.length > 60) container.firstElementChild.remove();
  }
  async function loadChat() {
    const data = await api('/api/matches/' + encodeURIComponent(state.matchId) + '/chat');
    $('chatMessages').innerHTML = '';
    for (const message of data.messages) appendChat(message);
    if (!data.messages.length) $('chatMessages').innerHTML = '<div class="empty-mini">Join the conversation. Keep it respectful.</div>';
  }
  async function loadLeaderboard() {
    try {
      const data = await api('/api/matches/' + encodeURIComponent(state.matchId) + '/leaderboard');
      $('leaderboardList').innerHTML = data.leaderboard.length ? data.leaderboard.slice(0, 8).map((entry) => '<div class="leader-row"><span class="leader-rank">#' + entry.rank + '</span><span class="leader-name">' + escapeHtml(entry.name) + '</span><strong class="leader-points">' + entry.points + ' pts</strong></div>').join('') : '<div class="empty-mini">No points yet. Make the first prediction.</div>';
    } catch (error) { $('leaderboardList').innerHTML = '<div class="empty-mini">' + escapeHtml(error.message) + '</div>'; }
  }
  async function loadMatches() {
    const data = await api('/api/matches');
    $('matchCount').textContent = data.matches.length;
    $('matchSelect').innerHTML = data.matches.map((match) => '<option value="' + escapeHtml(match.id) + '">' + escapeHtml(match.name) + '</option>').join('');
    if (data.matches.some((m) => m.id === state.matchId)) $('matchSelect').value = state.matchId;
    else state.matchId = data.matches[0]?.id || 'demo';
  }
  function clearPrediction() {
    state.selectedBucket = '';
    document.querySelectorAll('.prediction-option').forEach((button) => button.classList.remove('selected'));
    $('submitPrediction').disabled = true;
  }
  async function refreshAll() {
    try {
      const health = await api('/api/health/ready');
      setConnection(true, 'API connected');
      await loadMatches();
      await Promise.all([updateScorecard(), loadHistory(), loadChat(), loadLeaderboard()]);
      connectSocket();
      $('apiFootnote').textContent = 'Connected · ' + state.api;
    } catch (error) {
      setConnection(false, 'API unavailable');
      $('feedState').textContent = 'API unavailable';
      $('apiFootnote').textContent = 'Configure a reachable API endpoint in settings';
      toast('Cannot reach the API: ' + error.message);
    }
  }
  $('settingsBtn').addEventListener('click', () => { $('apiUrlInput').value = state.api; $('settingsDialog').showModal(); });
  $('settingsForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const value = $('apiUrlInput').value.trim().replace(/\/$/, '');
    if (!value) { $('settingsError').textContent = 'Enter a valid API URL.'; return; }
    state.api = value; localStorage.setItem('krikbuzz_api', value);
    $('settingsDialog').close(); refreshAll();
  });
  let signupMode = false;
  function showAuth() {
    $('authTitle').textContent = signupMode ? 'Create account' : 'Sign in';
    $('authDescription').textContent = signupMode ? 'Join the crowd and make your match predictions.' : 'Get in the game. Make predictions and climb the leaderboard.';
    $('nameField').classList.toggle('hidden', !signupMode);
    $('authPassword').autocomplete = signupMode ? 'new-password' : 'current-password';
    $('authSubmit').textContent = signupMode ? 'Create account' : 'Sign in';
    $('toggleAuth').textContent = signupMode ? 'Already have an account? Sign in' : 'New here? Create an account';
    $('authError').textContent = '';
    $('authDialog').showModal();
  }
  $('authBtn').addEventListener('click', () => { if (state.user) { setUser(null, ''); toast('Signed out'); } else showAuth(); });
  $('toggleAuth').addEventListener('click', () => { signupMode = !signupMode; showAuth(); });
  $('authForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = { email: $('authEmail').value, password: $('authPassword').value, ...(signupMode ? { name: $('authName').value } : {}) };
    try {
      const data = await api('/api/auth/' + (signupMode ? 'signup' : 'login'), { method: 'POST', body: JSON.stringify(payload) });
      setUser(data.user, data.token); $('authDialog').close(); toast('Welcome, ' + data.user.name); loadLeaderboard();
    } catch (error) { $('authError').textContent = error.message; }
  });
  document.querySelectorAll('.prediction-option').forEach((button) => button.addEventListener('click', () => {
    if (!state.user) { showAuth(); return; }
    state.selectedBucket = button.dataset.bucket;
    document.querySelectorAll('.prediction-option').forEach((item) => item.classList.toggle('selected', item === button));
    $('submitPrediction').disabled = false;
    $('predictionFeedback').textContent = 'Your pick: ' + state.selectedBucket + ' runs.';
  }));
  $('submitPrediction').addEventListener('click', async () => {
    if (!state.user || !state.selectedBucket) return;
    try {
      await api('/api/matches/' + encodeURIComponent(state.matchId) + '/predictions', {
        method: 'POST', body: JSON.stringify({ innings: Number($('predictionInnings').textContent), over: Number($('nextOver').textContent), bucket: state.selectedBucket }),
      });
      $('predictionFeedback').textContent = 'Prediction locked. Good luck!';
      toast('Prediction locked'); clearPrediction(); loadLeaderboard();
    } catch (error) { $('predictionFeedback').textContent = error.message; }
  });
  $('chatForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!state.user) { showAuth(); return; }
    const input = $('chatInput'); const text = input.value.trim(); if (!text) return;
    input.disabled = true;
    try {
      const data = await api('/api/matches/' + encodeURIComponent(state.matchId) + '/chat', { method: 'POST', body: JSON.stringify({ text }) });
      appendChat(data.message); input.value = '';
    } catch (error) { toast(error.message); }
    finally { input.disabled = false; input.focus(); }
  });
  $('askForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = $('askInput'); const question = input.value.trim(); if (!question) return;
    $('askAnswer').textContent = 'Checking the match data…';
    try { const data = await api('/api/matches/' + encodeURIComponent(state.matchId) + '/ask', { method: 'POST', body: JSON.stringify({ question }) }); $('askAnswer').textContent = data.answer; }
    catch (error) { $('askAnswer').textContent = error.message; }
  });
  $('matchSelect').addEventListener('change', async (event) => {
    state.matchId = event.target.value; state.seq = 0; clearPrediction();
    await Promise.all([updateScorecard(), loadHistory(), loadChat(), loadLeaderboard()]);
    connectSocket();
  });
  $('refreshLeaderboard').addEventListener('click', loadLeaderboard);
  $('todayLabel').textContent = new Date().toLocaleDateString(undefined, {weekday:'short',month:'short',day:'numeric'}).toUpperCase() + ' / MATCH CENTRE';
  setUser(state.user, state.token);
  refreshAll();
  setInterval(() => { if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return; updateScorecard(); }, 15000);
})();