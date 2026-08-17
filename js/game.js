/**
 * game.js
 * Controla toda a interface e o estado do jogo: navegação entre telas,
 * geração/roteamento de puzzles (Modo Normal e Desafio assíncrono via
 * link), notas/lápis, dicas, desfazer, pontuação, favoritos, tema e
 * configurações.
 */

(() => {
  const HINT_LIMIT = 3;
  const CORRECT_POINTS = 10;
  const ERROR_PENALTY = 5;
  const HINT_PENALTY = 5;
  const BONUS_SECONDS_CAP = 600;

  const DIFFICULTY_LABELS = {
    facil: "Fácil",
    medio: "Médio",
    dificil: "Difícil",
    radical: "Radical",
  };

  const DIFFICULTY_BONUS_MULTIPLIER = {
    facil: 1,
    medio: 1.5,
    dificil: 2,
    radical: 3,
  };

  // ------------------------------------------------------------------
  // Estado global do jogo
  // ------------------------------------------------------------------
  const state = {
    mode: "normal", // 'normal' | 'challenge'
    role: null, // 'creator' | 'invitee' (somente no modo desafio)
    difficulty: "medio",
    seedId: null,
    puzzle: null,
    solution: null,
    current: null,
    given: null,
    notes: null, // 9x9 de arrays booleanos [idx 0..8] = dígitos 1..9
    selected: null,
    pencilMode: false,
    quickFillMode: false, // toggle "Número Fixo"
    selectedNumber: null, // número atualmente em foco (painel ou célula preenchida) — usado para destaque e, com o Número Fixo ligado, também trava o preenchimento automático
    mistakes: 0,
    hintsLeft: HINT_LIMIT,
    scoreCorrect: 0,
    scoreBonus: 0,
    undoStack: [],
    timerId: null,
    startTime: 0,
    elapsedSeconds: 0,
    paused: false,
    gameOver: false,
    cellEls: null, // cache de elementos DOM [r][c]
    originTab: "home", // para qual aba voltar ao sair do jogo/telas de resultado
    challengeOutcomeRecorded: false,
  };

  let pendingSelection = "normal"; // o que fazer depois de escolher dificuldade
  let pendingInvite = null; // {seedId, difficulty} vindo de um link de desafio
  let pendingCompareCode = null; // código de resultado embutido no link (?r=)
  let toastTimeoutId = null;
  let personalFilter = "todos";

  // ------------------------------------------------------------------
  // Configurações (localStorage)
  // ------------------------------------------------------------------
  const SETTINGS_KEY = "sudoku-settings";
  const DEFAULT_SETTINGS = { theme: "auto", highlightSame: true, mistakeLimitEnabled: true };

  let settings = loadSettings();

  function loadSettings() {
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  // ------------------------------------------------------------------
  // Helpers de DOM
  // ------------------------------------------------------------------
  const $ = (sel) => document.querySelector(sel);
  const $all = (sel) => Array.from(document.querySelectorAll(sel));

  function showScreen(id) {
    $all(".screen").forEach((el) => el.classList.remove("active"));
    $(`#${id}`).classList.add("active");
    $("#bottom-nav").classList.toggle("visible", id.startsWith("screen-tab-"));
  }

  function formatTime(totalSeconds) {
    const m = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
    const s = Math.floor(totalSeconds % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  }

  function showToast(message, duration = 2400) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(toastTimeoutId);
    toastTimeoutId = setTimeout(() => toast.classList.remove("visible"), duration);
  }

  // ------------------------------------------------------------------
  // Compartilhamento (Web Share API com fallback para clipboard)
  // ------------------------------------------------------------------
  async function shareText({ title, text, url }) {
    if (navigator.share) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
        // segue para o fallback abaixo
      }
    }
    const payload = url ? `${text}\n${url}` : text;
    try {
      await navigator.clipboard.writeText(payload);
      showToast("Link copiado! Cole numa mensagem para enviar. 📋");
    } catch {
      showToast(payload, 6000);
    }
  }

  function buildChallengeUrl(seedId, difficulty, resultCode) {
    const url = new URL(location.href);
    url.search = "";
    url.searchParams.set("challenge", seedId);
    url.searchParams.set("diff", difficulty);
    if (resultCode) url.searchParams.set("r", resultCode);
    return url.toString();
  }

  function shortCode(seedId) {
    return `#${seedId.slice(-6)}`;
  }

  // ------------------------------------------------------------------
  // Recordes, sequência e favoritos (localStorage)
  // ------------------------------------------------------------------
  const RECORDS_KEY = "sudoku-best-times";
  const SEQUENCE_KEY = "sudoku-sequence";
  const FAVORITES_KEY = "sudoku-favorites";

  function loadJSON(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function loadRecords() {
    return loadJSON(RECORDS_KEY, {});
  }

  function saveRecord(difficulty, seconds) {
    const records = loadRecords();
    const isNewRecord = !records[difficulty] || seconds < records[difficulty];
    if (isNewRecord) {
      records[difficulty] = seconds;
      localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
    }
    return isNewRecord;
  }

  function renderRecords() {
    const records = loadRecords();
    $all("[data-best]").forEach((el) => {
      const diff = el.dataset.best;
      el.textContent = records[diff] ? `⏱ ${formatTime(records[diff])}` : "";
    });
  }

  function nextSequenceNumber(difficulty) {
    const seq = loadJSON(SEQUENCE_KEY, {});
    seq[difficulty] = (seq[difficulty] || 0) + 1;
    localStorage.setItem(SEQUENCE_KEY, JSON.stringify(seq));
    return seq[difficulty];
  }

  function loadFavorites() {
    return loadJSON(FAVORITES_KEY, []);
  }

  function saveFavorites(list) {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list));
  }

  function isFavorited(seedId) {
    return loadFavorites().some((f) => f.seedId === seedId);
  }

  function toggleFavorite() {
    if (!state.seedId) return;
    const favorites = loadFavorites();
    const idx = favorites.findIndex((f) => f.seedId === state.seedId);
    if (idx >= 0) {
      favorites.splice(idx, 1);
      showToast("Removido dos favoritos");
    } else {
      favorites.unshift({
        seedId: state.seedId,
        difficulty: state.difficulty,
        savedAt: Date.now(),
      });
      showToast("Puzzle favoritado ⭐");
    }
    saveFavorites(favorites);
    updateFavoriteButton();
  }

  function updateFavoriteButton() {
    const btn = $("#btn-favorite");
    const favorited = state.seedId ? isFavorited(state.seedId) : false;
    btn.textContent = favorited ? "★" : "☆";
    btn.classList.toggle("active", favorited);
  }

  function renderFavoritesList() {
    const favorites = loadFavorites();
    const list = $("#favorites-list");
    const empty = $("#favorites-empty");
    list.innerHTML = "";
    empty.style.display = favorites.length ? "none" : "block";

    favorites.forEach((fav) => {
      const item = document.createElement("div");
      item.className = "favorite-item";
      const date = new Date(fav.savedAt).toLocaleDateString("pt-BR");
      item.innerHTML = `
        <div class="favorite-info">
          <span class="favorite-difficulty">${DIFFICULTY_LABELS[fav.difficulty] || fav.difficulty}</span>
          <span class="favorite-date">Salvo em ${date}</span>
        </div>
        <button class="favorite-play-btn">Jogar</button>
        <button class="favorite-remove-btn" aria-label="Remover">✕</button>
      `;
      item.querySelector(".favorite-play-btn").addEventListener("click", () => {
        closeModal("modal-favorites");
        state.originTab = "personal";
        beginPuzzle("normal", null, fav.difficulty, fav.seedId);
      });
      item.querySelector(".favorite-remove-btn").addEventListener("click", () => {
        saveFavorites(loadFavorites().filter((f) => f.seedId !== fav.seedId));
        renderFavoritesList();
        updateFavoriteButton();
      });
      list.appendChild(item);
    });
  }

  // ------------------------------------------------------------------
  // Streak de dias jogados, estatísticas pessoais e desafios (localStorage)
  // ------------------------------------------------------------------
  const STREAK_KEY = "sudoku-streak";
  const STATS_KEY = "sudoku-stats";
  const CHALLENGE_STATS_KEY = "sudoku-challenge-stats";
  const INPROGRESS_KEY = "sudoku-in-progress";

  function updateDailyStreak() {
    const todayStr = new Date().toDateString();
    const data = loadJSON(STREAK_KEY, { count: 0, lastPlayedDate: null });
    if (data.lastPlayedDate === todayStr) return data.count;

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    data.count = data.lastPlayedDate === yesterday.toDateString() ? data.count + 1 : 1;
    data.lastPlayedDate = todayStr;
    localStorage.setItem(STREAK_KEY, JSON.stringify(data));
    return data.count;
  }

  function getStreakCount() {
    return loadJSON(STREAK_KEY, { count: 0 }).count;
  }

  function loadStats() {
    return loadJSON(STATS_KEY, {});
  }

  function updateDifficultyStats(difficulty, success, mistakes) {
    const stats = loadStats();
    const d = stats[difficulty] || { completed: 0, winsNoMistakes: 0, currentStreak: 0, bestStreak: 0 };
    if (success) {
      d.completed += 1;
      if (mistakes === 0) d.winsNoMistakes += 1;
      d.currentStreak += 1;
      if (d.currentStreak > d.bestStreak) d.bestStreak = d.currentStreak;
    } else {
      d.currentStreak = 0;
    }
    stats[difficulty] = d;
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  }

  function loadChallengeStats() {
    return loadJSON(CHALLENGE_STATS_KEY, {});
  }

  function recordChallengeOutcome(difficulty, outcome) {
    const stats = loadChallengeStats();
    const d = stats[difficulty] || { wins: 0, losses: 0, draws: 0 };
    if (outcome === "win") d.wins += 1;
    else if (outcome === "loss") d.losses += 1;
    else d.draws += 1;
    stats[difficulty] = d;
    localStorage.setItem(CHALLENGE_STATS_KEY, JSON.stringify(stats));
  }

  function saveInProgressGame() {
    if (state.mode !== "normal" || state.gameOver) return;
    const data = {
      difficulty: state.difficulty,
      seedId: state.seedId,
      current: state.current,
      notes: state.notes,
      mistakes: state.mistakes,
      hintsLeft: state.hintsLeft,
      scoreCorrect: state.scoreCorrect,
      elapsedSeconds: state.elapsedSeconds,
      savedAt: Date.now(),
    };
    localStorage.setItem(INPROGRESS_KEY, JSON.stringify(data));
  }

  function clearInProgressGame() {
    localStorage.removeItem(INPROGRESS_KEY);
  }

  function loadInProgressGame() {
    return loadJSON(INPROGRESS_KEY, null);
  }

  function resumeInProgressGame() {
    const saved = loadInProgressGame();
    if (!saved) return;

    state.originTab = "home";
    showScreen("screen-game");
    const boardEl = $("#board");
    boardEl.innerHTML = '<div class="loading">Carregando…</div>';

    setTimeout(() => {
      const { puzzle, solution } = SudokuEngine.generatePuzzle(saved.difficulty, saved.seedId);
      state.mode = "normal";
      state.role = null;
      state.difficulty = saved.difficulty;
      state.seedId = saved.seedId;
      state.puzzle = puzzle;
      state.solution = solution;
      state.current = saved.current;
      state.given = puzzle.map((row) => row.map((v) => v !== 0));
      state.notes = saved.notes;
      state.selected = null;
      state.pencilMode = false;
      state.quickFillMode = false;
      state.selectedNumber = null;
      state.mistakes = saved.mistakes;
      state.hintsLeft = saved.hintsLeft;
      state.scoreCorrect = saved.scoreCorrect;
      state.scoreBonus = 0;
      state.undoStack = [];
      state.elapsedSeconds = saved.elapsedSeconds;
      state.paused = false;
      state.gameOver = false;
      setupGameUI({ isResume: true });
    }, 30);
  }

  // ------------------------------------------------------------------
  // Tema
  // ------------------------------------------------------------------
  function applyTheme() {
    if (settings.theme === "auto") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", settings.theme);
    }
    const icon = { auto: "🌗", light: "☀️", dark: "🌙" }[settings.theme];
    $("#btn-toggle-theme").textContent = icon;
    $all("#theme-segmented .segmented-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.themeChoice === settings.theme);
    });
  }

  function cycleTheme() {
    const order = ["auto", "light", "dark"];
    settings.theme = order[(order.indexOf(settings.theme) + 1) % order.length];
    saveSettings();
    applyTheme();
    const label = { auto: "Automático", light: "Claro", dark: "Escuro" }[settings.theme];
    showToast(`Tema: ${label}`);
  }

  // ------------------------------------------------------------------
  // Cronômetro
  // ------------------------------------------------------------------
  function startTimer() {
    stopTimer();
    state.startTime = Date.now() - state.elapsedSeconds * 1000;
    state.timerId = setInterval(() => {
      state.elapsedSeconds = Math.floor((Date.now() - state.startTime) / 1000);
      $("#stat-timer").textContent = formatTime(state.elapsedSeconds);
    }, 1000);
  }

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function pauseGame() {
    if (state.gameOver || state.paused) return;
    state.paused = true;
    stopTimer();
    $("#pause-overlay").classList.add("visible");
  }

  function resumeGame() {
    if (state.gameOver || !state.paused) return;
    state.paused = false;
    $("#pause-overlay").classList.remove("visible");
    startTimer();
  }

  // ------------------------------------------------------------------
  // Navegação por abas
  // ------------------------------------------------------------------
  function showTab(tab) {
    showScreen(`screen-tab-${tab}`);
    $all(".nav-tab").forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tab));
    if (tab === "home") renderHomeTab();
    else if (tab === "battle") renderBattleTab();
    else if (tab === "personal") renderPersonalTab(personalFilter);
  }

  function renderHomeTab() {
    const bestTimes = loadRecords();
    const times = Object.values(bestTimes);
    const overallBest = times.length ? Math.min(...times) : null;
    $("#home-best-time").textContent = overallBest != null ? formatTime(overallBest) : "—";

    const saved = loadInProgressGame();
    const continueCard = $("#home-continue-card");
    if (saved) {
      continueCard.style.display = "flex";
      $("#home-continue-difficulty").textContent = DIFFICULTY_LABELS[saved.difficulty] || saved.difficulty;
      $("#home-continue-time").textContent = formatTime(saved.elapsedSeconds);
      $("#home-streak-badge").textContent = `🔥 ${getStreakCount()}`;
    } else {
      continueCard.style.display = "none";
    }
  }

  function renderBattleTab() {
    const challengeStats = loadChallengeStats();
    const diffs = Object.keys(DIFFICULTY_LABELS);
    const wins = diffs.reduce((sum, d) => sum + (challengeStats[d]?.wins || 0), 0);
    const losses = diffs.reduce((sum, d) => sum + (challengeStats[d]?.losses || 0), 0);
    $("#battle-wins").textContent = wins;
    $("#battle-losses").textContent = losses;
  }

  function renderPersonalTab(filter) {
    personalFilter = filter;
    $all(".filter-pill").forEach((btn) => btn.classList.toggle("active", btn.dataset.filter === filter));

    const stats = loadStats();
    const bestTimes = loadRecords();
    const challengeStats = loadChallengeStats();
    const diffs = Object.keys(DIFFICULTY_LABELS);

    let completed, winsNoMistakes, bestStreak, bestTime, chWins, chLosses;

    if (filter === "todos") {
      completed = diffs.reduce((sum, d) => sum + (stats[d]?.completed || 0), 0);
      winsNoMistakes = diffs.reduce((sum, d) => sum + (stats[d]?.winsNoMistakes || 0), 0);
      bestStreak = Math.max(0, ...diffs.map((d) => stats[d]?.bestStreak || 0));
      const times = diffs.map((d) => bestTimes[d]).filter((t) => t != null);
      bestTime = times.length ? Math.min(...times) : null;
      chWins = diffs.reduce((sum, d) => sum + (challengeStats[d]?.wins || 0), 0);
      chLosses = diffs.reduce((sum, d) => sum + (challengeStats[d]?.losses || 0), 0);
    } else {
      const d = stats[filter] || {};
      completed = d.completed || 0;
      winsNoMistakes = d.winsNoMistakes || 0;
      bestStreak = d.bestStreak || 0;
      bestTime = bestTimes[filter] ?? null;
      const cs = challengeStats[filter] || {};
      chWins = cs.wins || 0;
      chLosses = cs.losses || 0;
    }

    $("#stat-completed").textContent = completed;
    $("#stat-wins-clean").textContent = winsNoMistakes;
    $("#stat-best-streak").textContent = bestStreak;
    $("#stat-best-time").textContent = bestTime != null ? formatTime(bestTime) : "—";
    $("#stat-challenge-record").textContent = `${chWins}V / ${chLosses}D`;
  }

  function goToMenu() {
    stopTimer();
    showTab(state.originTab || "home");
  }

  function goToDifficultySelection(selection) {
    pendingSelection = selection;
    state.originTab = selection === "challenge" ? "battle" : "home";
    $("#difficulty-screen-title").textContent =
      selection === "challenge" ? "Dificuldade do desafio" : "Escolha a dificuldade";
    renderRecords();
    showScreen("screen-difficulty");
  }

  function confirmLeaveGame() {
    if (state.gameOver) return true;
    return confirm("Deseja mesmo sair? O progresso desta partida será perdido.");
  }

  // ------------------------------------------------------------------
  // Geração / carregamento de puzzle
  // ------------------------------------------------------------------
  function initPuzzleData(mode, role, difficulty, seedId) {
    const { puzzle, solution } = SudokuEngine.generatePuzzle(difficulty, seedId);

    state.mode = mode;
    state.role = role;
    state.difficulty = difficulty;
    state.seedId = seedId;
    state.puzzle = puzzle;
    state.solution = solution;
    state.current = SudokuEngine.cloneBoard(puzzle);
    state.given = puzzle.map((row) => row.map((v) => v !== 0));
    state.notes = Array.from({ length: 9 }, () =>
      Array.from({ length: 9 }, () => Array(9).fill(false))
    );
    state.selected = null;
    state.pencilMode = false;
    state.quickFillMode = false;
    state.selectedNumber = null;
    state.mistakes = 0;
    state.hintsLeft = HINT_LIMIT;
    state.scoreCorrect = 0;
    state.scoreBonus = 0;
    state.undoStack = [];
    state.elapsedSeconds = 0;
    state.paused = false;
    state.gameOver = false;
  }

  function setupGameUI(options = {}) {
    const { isResume = false } = options;

    $("#stat-difficulty").textContent = DIFFICULTY_LABELS[state.difficulty];
    $("#stat-timer").textContent = formatTime(state.elapsedSeconds);
    $("#stat-mistakes").textContent = `${state.mistakes}/3`;
    $all(".stat").forEach((el) => el.classList.remove("limit-close"));
    if (state.mistakes >= 2) $("#stat-mistakes").closest(".stat").classList.add("limit-close");
    $("#hint-count").textContent = `(${state.hintsLeft})`;
    $("#btn-hint").disabled = state.hintsLeft <= 0;
    $("#btn-undo").disabled = true;
    $("#btn-pencil").classList.remove("active");
    $("#btn-quick-fill").classList.remove("active");
    $("#btn-quick-fill").setAttribute("aria-pressed", "false");
    $("#pause-overlay").classList.remove("visible");
    $("#score-breakdown").classList.remove("open");
    $("#score-row").classList.remove("open");

    if (state.mode === "challenge") {
      const roleLabel = state.role === "creator" ? "Seu desafio" : "Desafio recebido";
      $("#game-title").textContent = `${roleLabel} · ${DIFFICULTY_LABELS[state.difficulty]}`;
    } else if (isResume) {
      $("#game-title").textContent = `Continuando · ${DIFFICULTY_LABELS[state.difficulty]}`;
    } else {
      const seq = nextSequenceNumber(state.difficulty);
      $("#game-title").textContent = `Sequência ${seq}`;
    }

    updateDailyStreak();
    updateFavoriteButton();
    renderBoard();
    updateScoreUI();
    updateAllCells();
    startTimer();
  }

  function beginPuzzle(mode, role, difficulty, seedId) {
    showScreen("screen-game");
    const boardEl = $("#board");
    boardEl.innerHTML = '<div class="loading">Gerando puzzle…</div>';

    setTimeout(() => {
      initPuzzleData(mode, role, difficulty, seedId || SudokuEngine.generateRandomSeedId());
      setupGameUI();
    }, 30);
  }

  function beginNormalGame(difficulty) {
    beginPuzzle("normal", null, difficulty, SudokuEngine.generateRandomSeedId());
  }

  function createChallenge(difficulty) {
    const seedId = SudokuEngine.generateRandomSeedId();
    showToast("Gerando desafio…", 1500);
    setTimeout(() => {
      initPuzzleData("challenge", "creator", difficulty, seedId);
      $("#challenge-created-difficulty").textContent = DIFFICULTY_LABELS[difficulty];
      $("#challenge-created-code").textContent = shortCode(seedId);
      showScreen("screen-challenge-created");
    }, 20);
  }

  function openInvite(seedId, difficulty) {
    pendingInvite = { seedId, difficulty };
    $("#invite-difficulty").textContent = DIFFICULTY_LABELS[difficulty] || difficulty;
    showScreen("screen-challenge-invite");
  }

  // ------------------------------------------------------------------
  // Renderização do tabuleiro
  // ------------------------------------------------------------------
  function renderBoard() {
    const boardEl = $("#board");
    boardEl.innerHTML = "";
    const frag = document.createDocumentFragment();
    state.cellEls = Array.from({ length: 9 }, () => Array(9));

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const cell = document.createElement("div");
        cell.className = "cell";
        cell.dataset.row = r;
        cell.dataset.col = c;
        cell.setAttribute("role", "gridcell");
        state.cellEls[r][c] = cell;
        frag.appendChild(cell);
      }
    }
    boardEl.appendChild(frag);
    boardEl.addEventListener("click", onBoardClick);
  }

  function onBoardClick(e) {
    const cell = e.target.closest(".cell");
    if (!cell || state.gameOver || state.paused) return;
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    selectCell(row, col);

    if (
      state.quickFillMode &&
      state.selectedNumber &&
      isCellEditable(row, col) &&
      state.current[row][col] === 0
    ) {
      // Com o Lápis ligado, o número travado vira anotação em vez de valor
      // definitivo — assim dá pra marcar candidatos rapidamente célula a
      // célula sem perder o modo de anotação. Tocar de novo na mesma
      // anotação remove ela (toggleNote já inverte o bit).
      if (state.pencilMode) {
        toggleNote(row, col, state.selectedNumber);
      } else {
        placeNumberNormal(row, col, state.selectedNumber);
      }
    }
  }

  function selectCell(row, col) {
    state.selected = { row, col };
    // Selecionar uma célula já preenchida "adota" o número dela para fins
    // de destaque (e também trava esse número se o Número Fixo estiver
    // ligado). Selecionar uma célula vazia mantém o número em foco atual.
    const value = state.current[row][col];
    if (value !== 0) state.selectedNumber = value;
    updateAllCells();
  }

  function buildNotesHTML(noteArr, highlightValue) {
    let html = '<div class="cell-notes">';
    for (let n = 1; n <= 9; n++) {
      if (!noteArr[n - 1]) {
        html += "<span></span>";
      } else {
        const cls = n === highlightValue ? ' class="note-highlight"' : "";
        html += `<span${cls}>${n}</span>`;
      }
    }
    html += "</div>";
    return html;
  }

  function updateAllCells() {
    const selected = state.selected;
    // O número em foco (state.selectedNumber) manda no destaque de "mesmo
    // número" — vem de tocar um número no painel ou de selecionar uma
    // célula já preenchida, e funciona em qualquer modo (normal ou com o
    // Número Fixo ligado), mesmo sem nenhuma célula selecionada.
    const highlightValue = state.selectedNumber || 0;

    // Quais dos 9 quadrantes 3x3 já contêm o número em foco — soma-se ao
    // destaque de linha/coluna existente, não o substitui.
    let boxHasHighlight = null;
    if (settings.highlightSame && highlightValue !== 0) {
      boxHasHighlight = Array.from({ length: 3 }, () => Array(3).fill(false));
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          if (state.current[r][c] === highlightValue) {
            boxHasHighlight[Math.floor(r / 3)][Math.floor(c / 3)] = true;
          }
        }
      }
    }

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const cell = state.cellEls[r][c];
        const value = state.current[r][c];
        const isGiven = state.given[r][c];
        const isSelectedCell = !!selected && r === selected.row && c === selected.col;

        cell.classList.remove(
          "selected",
          "related",
          "same-number",
          "number-blocked",
          "number-box",
          "error"
        );
        cell.classList.toggle("given", isGiven);

        if (boxHasHighlight && boxHasHighlight[Math.floor(r / 3)][Math.floor(c / 3)]) {
          cell.classList.add("number-box");
        }

        if (value !== 0) {
          cell.textContent = value;
          if (SudokuEngine.hasConflict(state.current, r, c, value)) {
            cell.classList.add("error");
          }
        } else {
          const noteArr = state.notes[r][c];
          const noteHighlight = settings.highlightSame ? highlightValue : 0;
          cell.innerHTML = noteArr.some(Boolean) ? buildNotesHTML(noteArr, noteHighlight) : "";
        }

        if (selected) {
          const sameBox =
            Math.floor(r / 3) === Math.floor(selected.row / 3) &&
            Math.floor(c / 3) === Math.floor(selected.col / 3);
          const related = r === selected.row || c === selected.col || sameBox;

          if (related) cell.classList.add("related");

          // O destaque sólido só faz sentido enquanto a célula selecionada
          // "concorda" com o número em foco (está vazia, ou já contém esse
          // número). Se o jogador trocar de número no painel e a célula
          // selecionada tiver outro valor, esse resquício não fica mais
          // marcado em azul sólido — some, sem deixar rastro.
          const staleSelection =
            isSelectedCell && highlightValue !== 0 && value !== 0 && value !== highlightValue;
          if (isSelectedCell && !staleSelection) cell.classList.add("selected");
        }

        if (settings.highlightSame && highlightValue !== 0) {
          const boxHasNumber = !!(boxHasHighlight && boxHasHighlight[Math.floor(r / 3)][Math.floor(c / 3)]);

          if (value === highlightValue && !isSelectedCell) {
            // já contém o número em foco
            cell.classList.add("same-number");
          } else if (
            value === 0 &&
            boxHasNumber &&
            SudokuEngine.hasConflict(state.current, r, c, highlightValue)
          ) {
            // célula vazia, dentro de um quadrante que já tem esse número,
            // onde ele não pode entrar. Restrito ao quadrante em cinza —
            // não espalha a sombra pra fora dele via linha/coluna.
            cell.classList.add("number-blocked");
          }
        }
      }
    }

    updateNumberPadCounts();
  }

  function updateNumberPadCounts() {
    const counts = Array(10).fill(0);
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const v = state.current[r][c];
        if (v !== 0) counts[v]++;
      }
    }
    if (state.selectedNumber && counts[state.selectedNumber] >= 9) {
      state.selectedNumber = null; // número esgotado: solta o foco automaticamente
    }

    $all(".num-btn").forEach((btn) => {
      const num = Number(btn.dataset.num);
      const remaining = Math.max(0, 9 - counts[num]);
      btn.querySelector(".num-remaining").textContent = remaining;
      btn.classList.toggle("disabled", remaining === 0);
      btn.classList.toggle("locked", num === state.selectedNumber);
    });
  }

  // ------------------------------------------------------------------
  // Snapshot / desfazer
  // ------------------------------------------------------------------
  function cloneNotes(notes) {
    return notes.map((row) => row.map((cell) => cell.slice()));
  }

  function pushSnapshot() {
    state.undoStack.push({
      current: SudokuEngine.cloneBoard(state.current),
      notes: cloneNotes(state.notes),
      mistakes: state.mistakes,
      hintsLeft: state.hintsLeft,
      scoreCorrect: state.scoreCorrect,
    });
    if (state.undoStack.length > 200) state.undoStack.shift();
    $("#btn-undo").disabled = false;
  }

  function undo() {
    if (state.undoStack.length === 0 || state.gameOver) return;
    const snap = state.undoStack.pop();
    state.current = snap.current;
    state.notes = snap.notes;
    state.mistakes = snap.mistakes;
    state.hintsLeft = snap.hintsLeft;
    state.scoreCorrect = snap.scoreCorrect;

    $("#hint-count").textContent = `(${state.hintsLeft})`;
    $("#btn-hint").disabled = state.hintsLeft <= 0;
    $("#btn-undo").disabled = state.undoStack.length === 0;
    updateMistakesUI();
    updateScoreUI();
    updateAllCells();
    saveInProgressGame();
  }

  // ------------------------------------------------------------------
  // Jogadas
  // ------------------------------------------------------------------
  function isCellEditable(row, col) {
    return !state.given[row][col];
  }

  function clearNumberFromPeerNotes(row, col, num) {
    const idx = num - 1;
    for (let i = 0; i < 9; i++) {
      if (i !== col) state.notes[row][i][idx] = false;
      if (i !== row) state.notes[i][col][idx] = false;
    }
    const boxRow = row - (row % 3);
    const boxCol = col - (col % 3);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const rr = boxRow + r;
        const cc = boxCol + c;
        if (rr !== row || cc !== col) state.notes[rr][cc][idx] = false;
      }
    }
  }

  function placeNumber(num) {
    if (state.gameOver || state.paused || !state.selected) return;
    const { row, col } = state.selected;
    if (!isCellEditable(row, col)) return;

    if (state.pencilMode) {
      if (state.current[row][col] !== 0) return;
      toggleNote(row, col, num);
      return;
    }

    placeNumberNormal(row, col, num);
  }

  function toggleNote(row, col, num) {
    pushSnapshot();
    state.notes[row][col][num - 1] = !state.notes[row][col][num - 1];
    updateAllCells();
    saveInProgressGame();
  }

  function placeNumberNormal(row, col, num) {
    pushSnapshot();
    state.current[row][col] = num;
    state.notes[row][col] = Array(9).fill(false);

    const isConflict = SudokuEngine.hasConflict(state.current, row, col, num);
    if (isConflict) {
      state.mistakes++;
    } else {
      state.scoreCorrect++;
      clearNumberFromPeerNotes(row, col, num);
    }

    updateMistakesUI();
    updateScoreUI();
    flashCell(row, col);
    updateAllCells();
    saveInProgressGame();

    if (settings.mistakeLimitEnabled && state.mistakes >= 3) {
      finishGame(false);
      return;
    }
    checkWin();
  }

  function eraseCell() {
    if (state.gameOver || state.paused || !state.selected) return;
    const { row, col } = state.selected;
    if (!isCellEditable(row, col)) return;

    const hasValue = state.current[row][col] !== 0;
    const hasNotes = state.notes[row][col].some(Boolean);
    if (!hasValue && !hasNotes) return;

    pushSnapshot();
    if (hasValue) {
      state.current[row][col] = 0;
    } else {
      state.notes[row][col] = Array(9).fill(false);
    }
    updateAllCells();
    saveInProgressGame();
  }

  function quickNotes() {
    if (state.gameOver || state.paused) return;
    pushSnapshot();
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (state.given[r][c] || state.current[r][c] !== 0) continue;
        const candidates = SudokuEngine.candidatesFor(state.current, r, c);
        const noteArr = Array(9).fill(false);
        candidates.forEach((n) => (noteArr[n - 1] = true));
        state.notes[r][c] = noteArr;
      }
    }
    updateAllCells();
    saveInProgressGame();
    showToast("Anotações rápidas preenchidas ✏️");
  }

  function togglePencilMode() {
    state.pencilMode = !state.pencilMode;
    $("#btn-pencil").classList.toggle("active", state.pencilMode);
    // Sem isso o tabuleiro só é redesenhado na próxima jogada — até lá,
    // qualquer destaque que dependa do estado atual (ex: nota vs valor
    // definitivo) fica um passo atrasado em relação ao toggle.
    updateAllCells();
  }

  function toggleQuickFillMode() {
    state.quickFillMode = !state.quickFillMode;
    // Não limpa o número em foco: o destaque de "mesmo número" continua
    // funcionando no modo normal, só o preenchimento automático ao tocar
    // uma célula é que depende do toggle estar ligado.
    $("#btn-quick-fill").classList.toggle("active", state.quickFillMode);
    $("#btn-quick-fill").setAttribute("aria-pressed", String(state.quickFillMode));
    updateAllCells();
  }

  // Tratamento de um toque no painel de números: sempre coloca esse número
  // em foco (destacando todas as ocorrências dele no tabuleiro, mesmo sem
  // nenhuma célula selecionada); com o Número Fixo desligado, também
  // preenche/anota normalmente na célula selecionada, se houver uma.
  function onNumberPadTap(num) {
    state.selectedNumber = num;
    updateAllCells();
    if (state.quickFillMode) return;
    placeNumber(num);
  }

  function useHint() {
    if (state.gameOver || state.paused || state.hintsLeft <= 0) return;

    let target = state.selected;
    if (!target || !isCellEditable(target.row, target.col) || state.current[target.row][target.col] !== 0) {
      target = findSmartHintCell();
    }
    if (!target) return;

    const { row, col } = target;
    pushSnapshot();
    const correctValue = state.solution[row][col];
    state.current[row][col] = correctValue;
    state.notes[row][col] = Array(9).fill(false);
    clearNumberFromPeerNotes(row, col, correctValue);
    state.hintsLeft--;
    state.selected = { row, col };

    $("#hint-count").textContent = `(${state.hintsLeft})`;
    if (state.hintsLeft <= 0) $("#btn-hint").disabled = true;

    updateScoreUI();
    const cell = state.cellEls[row][col];
    if (cell) {
      cell.classList.add("hinted");
      setTimeout(() => cell.classList.remove("hinted"), 400);
    }

    updateAllCells();
    saveInProgressGame();
    checkWin();
  }

  function findSmartHintCell() {
    let best = null;
    let bestCount = 10;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (state.given[r][c] || state.current[r][c] !== 0) continue;
        const count = SudokuEngine.candidatesFor(state.current, r, c).length;
        if (count < bestCount) {
          bestCount = count;
          best = { row: r, col: c };
        }
      }
    }
    return best;
  }

  function flashCell(row, col) {
    const cell = state.cellEls[row][col];
    if (!cell) return;
    cell.classList.add("pop");
    setTimeout(() => cell.classList.remove("pop"), 200);
  }

  function updateMistakesUI() {
    $("#stat-mistakes").textContent = `${state.mistakes}/3`;
    $("#stat-mistakes").closest(".stat").classList.toggle("limit-close", state.mistakes >= 2);
  }

  // ------------------------------------------------------------------
  // Pontuação
  // ------------------------------------------------------------------
  function computeScoreParts() {
    const hintsUsed = HINT_LIMIT - state.hintsLeft;
    const correctPoints = state.scoreCorrect * CORRECT_POINTS;
    const errorPenalty = state.mistakes * ERROR_PENALTY;
    const hintPenalty = hintsUsed * HINT_PENALTY;
    const total = Math.max(0, correctPoints - errorPenalty - hintPenalty + state.scoreBonus);
    return { correctPoints, errorPenalty, hintPenalty, total };
  }

  function updateScoreUI() {
    const parts = computeScoreParts();
    $("#stat-score").textContent = parts.total;
    $("#score-line-correct").textContent = `+${parts.correctPoints}`;
    $("#score-line-errors").textContent = parts.errorPenalty ? `-${parts.errorPenalty}` : "0";
    $("#score-line-hints").textContent = parts.hintPenalty ? `-${parts.hintPenalty}` : "0";
    $("#score-line-bonus").textContent = `+${state.scoreBonus}`;
    return parts.total;
  }

  function toggleScoreBreakdown() {
    $("#score-row").classList.toggle("open");
    $("#score-breakdown").classList.toggle("open");
  }

  // ------------------------------------------------------------------
  // Fim de jogo
  // ------------------------------------------------------------------
  function boardIsFullyCorrect() {
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const v = state.current[r][c];
        if (v === 0 || SudokuEngine.hasConflict(state.current, r, c, v)) return false;
      }
    }
    return true;
  }

  function checkWin() {
    if (!SudokuEngine.isBoardComplete(state.current)) return;
    if (!boardIsFullyCorrect()) return;
    finishGame(true);
  }

  function finishGame(success) {
    state.gameOver = true;
    stopTimer();
    clearInProgressGame();
    updateDifficultyStats(state.difficulty, success, state.mistakes);

    if (success) {
      const multiplier = DIFFICULTY_BONUS_MULTIPLIER[state.difficulty] ?? 1;
      state.scoreBonus = Math.round(multiplier * Math.max(0, BONUS_SECONDS_CAP - state.elapsedSeconds));
    }
    const finalScore = updateScoreUI();

    if (state.mode === "normal") {
      if (success) {
        showWinScreen(finalScore);
      } else {
        showScreen("screen-gameover");
      }
      return;
    }

    // Modo desafio: sempre vai para a tela de resultado, com sucesso ou não
    showChallengeResult(success, finalScore);
  }

  function showWinScreen(finalScore) {
    $("#win-time").textContent = formatTime(state.elapsedSeconds);
    $("#win-score").textContent = finalScore;
    $("#win-mistakes").textContent = String(state.mistakes);
    $("#win-difficulty").textContent = DIFFICULTY_LABELS[state.difficulty];

    const isNewRecord = saveRecord(state.difficulty, state.elapsedSeconds);
    $("#win-record").textContent = isNewRecord ? "🏆 Novo recorde!" : "";

    showScreen("screen-win");
  }

  function countFilledCorrect() {
    let filledCorrect = 0;
    let totalToFill = 0;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (state.given[r][c]) continue;
        totalToFill++;
        if (state.current[r][c] === state.solution[r][c]) filledCorrect++;
      }
    }
    return { filledCorrect, totalToFill };
  }

  function showChallengeResult(success, finalScore) {
    const { filledCorrect, totalToFill } = countFilledCorrect();

    const result = {
      seedId: state.seedId,
      difficulty: state.difficulty,
      time: state.elapsedSeconds,
      mistakes: state.mistakes,
      score: finalScore,
      finished: success,
      filledCorrect,
      totalToFill,
      finishedAt: Date.now(),
    };
    localStorage.setItem(`sudoku-challenge-result-${state.seedId}`, JSON.stringify(result));
    state.lastChallengeResult = result;
    state.challengeOutcomeRecorded = false;

    $("#challenge-result-emoji").textContent = success ? "🏁" : "😕";
    $("#challenge-result-title").textContent = success
      ? "Desafio concluído!"
      : "Fim de jogo no desafio";
    $("#challenge-result-subtitle").textContent = `Dificuldade: ${DIFFICULTY_LABELS[state.difficulty]}`;
    $("#challenge-my-time").textContent = success ? formatTime(state.elapsedSeconds) : "—";
    $("#challenge-my-score").textContent = finalScore;
    $("#challenge-my-mistakes").textContent = String(state.mistakes);
    $("#challenge-my-correct").textContent = `${filledCorrect}/${totalToFill}`;

    $("#compare-result").innerHTML = "";
    $("#compare-code-input").value = "";

    showScreen("screen-challenge-result");

    if (pendingCompareCode) {
      const decoded = decodeResult(pendingCompareCode);
      if (decoded && decoded.seedId === state.seedId) {
        const code = pendingCompareCode;
        pendingCompareCode = null;
        $("#compare-code-input").value = code;
        runCompare(code);
      }
    }
  }

  // ------------------------------------------------------------------
  // Comparar resultado com o amigo
  // ------------------------------------------------------------------
  function encodeResult(result) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(result)))).replace(/=+$/, "");
  }

  function decodeResult(code) {
    try {
      return JSON.parse(decodeURIComponent(escape(atob(code))));
    } catch {
      return null;
    }
  }

  function shareMyResult() {
    const result = state.lastChallengeResult;
    if (!result) return;
    const code = encodeResult(result);
    const url = buildChallengeUrl(result.seedId, result.difficulty, code);
    const summary = result.finished
      ? `terminei em ${formatTime(result.time)}`
      : `acertei ${result.filledCorrect}/${result.totalToFill} números`;
    shareText({
      title: "Resultado do desafio de Sudoku",
      text: `No nosso desafio de Sudoku (${DIFFICULTY_LABELS[result.difficulty]}), ${summary}. Bora ver quem ganha?`,
      url,
    });
  }

  function runCompare(code) {
    const box = $("#compare-result");
    const mine = state.lastChallengeResult;
    if (!mine) return;

    const theirs = decodeResult(code.trim());
    if (!theirs || typeof theirs.time !== "number") {
      box.innerHTML = `<span>Código inválido. Peça pro seu amigo reenviar.</span>`;
      return;
    }

    let warning = "";
    if (theirs.seedId && mine.seedId && theirs.seedId !== mine.seedId) {
      warning = `<div>⚠️ Esses resultados parecem ser de desafios diferentes.</div>`;
    }

    let winnerText;
    let outcome; // 'win' | 'loss' | 'draw' (do ponto de vista de "mine")
    if (mine.finished && theirs.finished) {
      if (mine.time < theirs.time) { winnerText = "🏆 Você venceu! Terminou mais rápido."; outcome = "win"; }
      else if (theirs.time < mine.time) { winnerText = "🏆 Seu amigo venceu! Terminou mais rápido."; outcome = "loss"; }
      else { winnerText = "🤝 Empate! Mesmo tempo."; outcome = "draw"; }
    } else if (mine.finished && !theirs.finished) {
      winnerText = "🏆 Você venceu! Foi o único a terminar.";
      outcome = "win";
    } else if (!mine.finished && theirs.finished) {
      winnerText = "🏆 Seu amigo venceu! Foi o único a terminar.";
      outcome = "loss";
    } else {
      const myRatio = mine.filledCorrect / Math.max(1, mine.totalToFill);
      const theirRatio = theirs.filledCorrect / Math.max(1, theirs.totalToFill);
      if (myRatio > theirRatio) { winnerText = "🏆 Você venceu! Acertou mais números."; outcome = "win"; }
      else if (theirRatio > myRatio) { winnerText = "🏆 Seu amigo venceu! Acertou mais números."; outcome = "loss"; }
      else { winnerText = "🤝 Empate! Mesmo número de acertos."; outcome = "draw"; }
    }

    if (!state.challengeOutcomeRecorded) {
      recordChallengeOutcome(mine.difficulty, outcome);
      state.challengeOutcomeRecorded = true;
    }

    box.innerHTML = `
      ${warning}
      <div>Você: ${mine.finished ? `terminou em ${formatTime(mine.time)}` : `${mine.filledCorrect}/${mine.totalToFill} corretas`}, ${mine.mistakes} erro(s)</div>
      <div>Seu amigo: ${theirs.finished ? `terminou em ${formatTime(theirs.time)}` : `${theirs.filledCorrect}/${theirs.totalToFill} corretas`}, ${theirs.mistakes ?? 0} erro(s)</div>
      <div class="winner-line">${winnerText}</div>
    `;
  }

  // ------------------------------------------------------------------
  // Modais
  // ------------------------------------------------------------------
  function openModal(id) {
    $(`#${id}`).classList.add("visible");
  }

  function closeModal(id) {
    $(`#${id}`).classList.remove("visible");
  }

  // ------------------------------------------------------------------
  // Roteamento inicial (link de desafio)
  // ------------------------------------------------------------------
  function parseUrlRoute() {
    const params = new URLSearchParams(location.search);
    const seedId = params.get("challenge");
    const difficulty = params.get("diff");
    const resultCode = params.get("r");

    if (resultCode) pendingCompareCode = resultCode;

    if (seedId && difficulty && DIFFICULTY_LABELS[difficulty]) {
      state.originTab = "battle";
      openInvite(seedId, difficulty);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------
  // Event listeners
  // ------------------------------------------------------------------
  function attachEvents() {
    // Navegação por abas
    $all(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => showTab(btn.dataset.tab));
    });

    // Aba Início
    $("#btn-new-game").addEventListener("click", () => goToDifficultySelection("normal"));
    $("#btn-continue-game").addEventListener("click", resumeInProgressGame);
    $("#btn-how-to-play").addEventListener("click", () => openModal("modal-how-to-play"));
    $("#btn-close-how-to-play").addEventListener("click", () => closeModal("modal-how-to-play"));

    // Aba Batalha
    $("#btn-new-challenge").addEventListener("click", () => goToDifficultySelection("challenge"));

    // Aba Pessoal
    $all(".filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => renderPersonalTab(btn.dataset.filter));
    });

    $("#btn-back-from-difficulty").addEventListener("click", goToMenu);

    $all(".difficulty-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const difficulty = btn.dataset.difficulty;
        if (pendingSelection === "challenge") createChallenge(difficulty);
        else beginNormalGame(difficulty);
      });
    });

    // Tela: desafio criado
    $("#btn-share-challenge").addEventListener("click", () => {
      const url = buildChallengeUrl(state.seedId, state.difficulty);
      shareText({
        title: "Desafio de Sudoku",
        text: `Te desafiei num Sudoku (${DIFFICULTY_LABELS[state.difficulty]})! Bora ver quem termina primeiro?`,
        url,
      });
    });
    $("#btn-play-challenge-now").addEventListener("click", () => {
      showScreen("screen-game");
      setupGameUI();
    });
    $("#btn-challenge-created-menu").addEventListener("click", goToMenu);

    // Tela: convite de desafio
    $("#btn-play-invite").addEventListener("click", () => {
      if (!pendingInvite) return goToMenu();
      beginPuzzle("challenge", "invitee", pendingInvite.difficulty, pendingInvite.seedId);
    });
    $("#btn-invite-menu").addEventListener("click", goToMenu);

    // Jogo
    $("#btn-back-from-game").addEventListener("click", () => {
      if (confirmLeaveGame()) goToMenu();
    });
    $("#number-pad").addEventListener("click", (e) => {
      const btn = e.target.closest(".num-btn");
      if (!btn) return;
      onNumberPadTap(Number(btn.dataset.num));
    });
    $("#btn-undo").addEventListener("click", undo);
    $("#btn-erase").addEventListener("click", eraseCell);
    $("#btn-quick-notes").addEventListener("click", quickNotes);
    $("#btn-pencil").addEventListener("click", togglePencilMode);
    $("#btn-quick-fill").addEventListener("click", toggleQuickFillMode);
    $("#btn-hint").addEventListener("click", useHint);
    $("#btn-pause").addEventListener("click", pauseGame);
    $("#btn-resume").addEventListener("click", resumeGame);
    $("#score-row").addEventListener("click", toggleScoreBreakdown);
    $("#btn-favorite").addEventListener("click", toggleFavorite);
    $("#btn-toggle-theme").addEventListener("click", cycleTheme);
    $("#btn-share-puzzle").addEventListener("click", () => {
      const url = buildChallengeUrl(state.seedId, state.difficulty);
      shareText({
        title: "Desafio de Sudoku",
        text: `Bora resolver esse Sudoku (${DIFFICULTY_LABELS[state.difficulty]}) comigo?`,
        url,
      });
    });

    // Vitória / game over
    $("#btn-win-play-again").addEventListener("click", () => beginNormalGame(state.difficulty));
    $("#btn-win-menu").addEventListener("click", goToMenu);
    $("#btn-gameover-retry").addEventListener("click", () => beginNormalGame(state.difficulty));
    $("#btn-gameover-menu").addEventListener("click", goToMenu);

    // Resultado do desafio
    $("#btn-share-result").addEventListener("click", shareMyResult);
    $("#btn-compare-result").addEventListener("click", () => {
      const code = $("#compare-code-input").value.trim();
      if (code) runCompare(code);
    });
    $("#btn-challenge-result-menu").addEventListener("click", goToMenu);

    // Configurações
    $("#btn-open-settings").addEventListener("click", () => openModal("modal-settings"));
    $("#btn-open-settings-game").addEventListener("click", () => openModal("modal-settings"));
    $("#btn-close-settings").addEventListener("click", () => closeModal("modal-settings"));
    $all("#theme-segmented .segmented-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        settings.theme = btn.dataset.themeChoice;
        saveSettings();
        applyTheme();
      });
    });
    $("#setting-highlight-same").addEventListener("change", (e) => {
      settings.highlightSame = e.target.checked;
      saveSettings();
      if ($("#screen-game").classList.contains("active")) updateAllCells();
    });
    $("#setting-mistake-limit").addEventListener("change", (e) => {
      settings.mistakeLimitEnabled = e.target.checked;
      saveSettings();
    });
    $("#btn-reset-records").addEventListener("click", () => {
      if (!confirm("Isso vai apagar todos os recordes e favoritos salvos. Continuar?")) return;
      localStorage.removeItem(RECORDS_KEY);
      localStorage.removeItem(FAVORITES_KEY);
      localStorage.removeItem(SEQUENCE_KEY);
      renderRecords();
      renderFavoritesList();
      showToast("Recordes e favoritos apagados");
    });

    // Favoritos
    $("#btn-open-favorites").addEventListener("click", () => {
      renderFavoritesList();
      openModal("modal-favorites");
    });
    $("#btn-close-favorites").addEventListener("click", () => closeModal("modal-favorites"));

    document.addEventListener("keydown", (e) => {
      if (!$("#screen-game").classList.contains("active")) return;
      if (e.key >= "1" && e.key <= "9") onNumberPadTap(Number(e.key));
      if (e.key === "Backspace" || e.key === "Delete") eraseCell();
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        moveSelection(e.key);
        e.preventDefault();
      }
    });
  }

  function moveSelection(key) {
    if (!state.selected) {
      state.selected = { row: 0, col: 0 };
      updateAllCells();
      return;
    }
    let { row, col } = state.selected;
    if (key === "ArrowUp") row = Math.max(0, row - 1);
    if (key === "ArrowDown") row = Math.min(8, row + 1);
    if (key === "ArrowLeft") col = Math.max(0, col - 1);
    if (key === "ArrowRight") col = Math.min(8, col + 1);
    selectCell(row, col);
  }

  // ------------------------------------------------------------------
  // Boot
  // ------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", () => {
    attachEvents();
    applyTheme();
    $("#setting-highlight-same").checked = settings.highlightSame;
    $("#setting-mistake-limit").checked = settings.mistakeLimitEnabled;
    renderRecords();

    const handledByRoute = parseUrlRoute();
    if (!handledByRoute) showTab("home");
  });
})();
