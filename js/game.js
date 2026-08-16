/**
 * game.js
 * Controla toda a interface e o estado do jogo: navegação entre telas,
 * renderização do tabuleiro, interação do jogador, modo normal (1 jogador)
 * e modo "jogar contra um amigo" (2 jogadores no mesmo dispositivo).
 */

(() => {
  const MISTAKE_LIMIT = 3;
  const HINT_LIMIT = 3;
  const CORRECT_POINTS = 10;
  const WRONG_POINTS = 5;

  const DIFFICULTY_LABELS = {
    facil: "Fácil",
    medio: "Médio",
    dificil: "Difícil",
    especialista: "Especialista",
  };

  // ------------------------------------------------------------------
  // Estado global do jogo
  // ------------------------------------------------------------------
  const state = {
    mode: "normal", // 'normal' | 'friend'
    difficulty: "medio",
    puzzle: null,
    solution: null,
    current: null,
    given: null,
    owner: null, // usado no modo 2 jogadores
    selected: null,
    mistakes: 0,
    hintsLeft: HINT_LIMIT,
    undoStack: [],
    timerId: null,
    startTime: 0,
    elapsedSeconds: 0,
    currentPlayer: 1,
    scores: { 1: 0, 2: 0 },
    gameOver: false,
  };

  // ------------------------------------------------------------------
  // Helpers de DOM
  // ------------------------------------------------------------------
  const $ = (sel) => document.querySelector(sel);
  const $all = (sel) => Array.from(document.querySelectorAll(sel));

  function showScreen(id) {
    $all(".screen").forEach((el) => el.classList.remove("active"));
    $(`#${id}`).classList.add("active");
  }

  function formatTime(totalSeconds) {
    const m = Math.floor(totalSeconds / 60)
      .toString()
      .padStart(2, "0");
    const s = Math.floor(totalSeconds % 60)
      .toString()
      .padStart(2, "0");
    return `${m}:${s}`;
  }

  // ------------------------------------------------------------------
  // Recordes (localStorage)
  // ------------------------------------------------------------------
  const RECORDS_KEY = "sudoku-best-times";

  function loadRecords() {
    try {
      return JSON.parse(localStorage.getItem(RECORDS_KEY)) || {};
    } catch {
      return {};
    }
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

    const summary = Object.keys(DIFFICULTY_LABELS)
      .filter((d) => records[d])
      .map((d) => `${DIFFICULTY_LABELS[d]} ${formatTime(records[d])}`)
      .join("  ·  ");

    $("#menu-records").textContent = summary
      ? `Melhores tempos — ${summary}`
      : "";
  }

  // ------------------------------------------------------------------
  // Cronômetro
  // ------------------------------------------------------------------
  function startTimer() {
    stopTimer();
    state.startTime = Date.now();
    state.elapsedSeconds = 0;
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

  // ------------------------------------------------------------------
  // Navegação: menu → dificuldade → jogo
  // ------------------------------------------------------------------
  let pendingMode = "normal";

  function goToMenu() {
    stopTimer();
    renderRecords();
    showScreen("screen-menu");
  }

  function goToDifficultySelection(mode) {
    pendingMode = mode;
    renderRecords();
    showScreen("screen-difficulty");
  }

  function confirmLeaveGame() {
    if (state.gameOver) return true;
    return confirm("Deseja mesmo sair? O progresso desta partida será perdido.");
  }

  // ------------------------------------------------------------------
  // Início de partida
  // ------------------------------------------------------------------
  function beginGame(mode, difficulty) {
    state.mode = mode;
    state.difficulty = difficulty;

    showScreen("screen-game");
    const boardEl = $("#board");
    boardEl.innerHTML = '<div class="loading">Gerando puzzle…</div>';

    // pequeno delay para permitir repaint da tela de carregamento antes
    // do backtracking (mais perceptível em dificuldades altas)
    setTimeout(() => {
      const { puzzle, solution } = SudokuEngine.generatePuzzle(difficulty);
      setupGameState(puzzle, solution);
      renderBoard();
      updateAllCells();
      renderNumberPad();
      startTimer();
    }, 30);
  }

  function setupGameState(puzzle, solution) {
    state.puzzle = puzzle;
    state.solution = solution;
    state.current = SudokuEngine.cloneBoard(puzzle);
    state.given = puzzle.map((row) => row.map((v) => v !== 0));
    state.owner = Array.from({ length: 9 }, () => Array(9).fill(null));
    state.selected = null;
    state.mistakes = 0;
    state.hintsLeft = HINT_LIMIT;
    state.undoStack = [];
    state.currentPlayer = 1;
    state.scores = { 1: 0, 2: 0 };
    state.gameOver = false;

    $("#stat-difficulty").textContent = DIFFICULTY_LABELS[state.difficulty];
    $("#stat-timer").textContent = "00:00";
    $("#stat-mistakes").textContent = `0/${MISTAKE_LIMIT}`;
    $("#stat-mistakes-wrap").classList.remove("limit-close");
    $("#hint-count").textContent = `(${state.hintsLeft})`;
    $("#btn-hint").disabled = false;
    $("#btn-undo").disabled = true;

    const isFriendMode = mode2p();
    $("#turn-banner").classList.toggle("visible", isFriendMode);
    $("#stat-mistakes-wrap").style.display = isFriendMode ? "none" : "flex";
    $("#btn-hint").style.display = isFriendMode ? "none" : "flex";
    $("#btn-erase").style.display = isFriendMode ? "none" : "flex";
    $("#game-title").textContent = isFriendMode
      ? "Contra um amigo"
      : "Modo Normal";

    $("#score-1").textContent = "0 pts";
    $("#score-2").textContent = "0 pts";
    updateTurnBanner();
  }

  function mode2p() {
    return state.mode === "friend";
  }

  // ------------------------------------------------------------------
  // Renderização do tabuleiro
  // ------------------------------------------------------------------
  function renderBoard() {
    const boardEl = $("#board");
    boardEl.innerHTML = "";
    const frag = document.createDocumentFragment();

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const cell = document.createElement("div");
        cell.className = "cell";
        cell.dataset.row = r;
        cell.dataset.col = c;
        cell.setAttribute("role", "gridcell");
        frag.appendChild(cell);
      }
    }
    boardEl.appendChild(frag);
    boardEl.addEventListener("click", onBoardClick);
  }

  function onBoardClick(e) {
    const cell = e.target.closest(".cell");
    if (!cell || state.gameOver) return;
    const row = Number(cell.dataset.row);
    const col = Number(cell.dataset.col);
    selectCell(row, col);
  }

  function selectCell(row, col) {
    state.selected = { row, col };
    updateAllCells();
  }

  function updateAllCells() {
    const selected = state.selected;
    const selectedValue = selected ? state.current[selected.row][selected.col] : 0;

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const cell = $(`.cell[data-row="${r}"][data-col="${c}"]`);
        if (!cell) continue;
        const value = state.current[r][c];
        const isGiven = state.given[r][c];

        cell.textContent = value === 0 ? "" : value;
        cell.classList.toggle("given", isGiven);
        cell.classList.remove(
          "selected",
          "related",
          "same-number",
          "error",
          "owner-1",
          "owner-2"
        );

        if (mode2p() && state.owner[r][c]) {
          cell.classList.add(`owner-${state.owner[r][c]}`);
        }

        if (value !== 0 && SudokuEngine.hasConflict(state.current, r, c, value)) {
          cell.classList.add("error");
        }

        if (selected) {
          const sameBox =
            Math.floor(r / 3) === Math.floor(selected.row / 3) &&
            Math.floor(c / 3) === Math.floor(selected.col / 3);
          const related =
            r === selected.row || c === selected.col || sameBox;

          if (related) cell.classList.add("related");
          if (
            selectedValue !== 0 &&
            value === selectedValue &&
            !(r === selected.row && c === selected.col)
          ) {
            cell.classList.add("same-number");
          }
          if (r === selected.row && c === selected.col) {
            cell.classList.add("selected");
          }
        }
      }
    }

    updateNumberPadCounts();
  }

  // ------------------------------------------------------------------
  // Painel de números
  // ------------------------------------------------------------------
  function renderNumberPad() {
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
    $all(".num-btn").forEach((btn) => {
      const num = Number(btn.dataset.num);
      btn.classList.toggle("disabled", counts[num] >= 9);
    });
  }

  // ------------------------------------------------------------------
  // Jogadas
  // ------------------------------------------------------------------
  function isCellEditable(row, col) {
    if (state.given[row][col]) return false;
    if (mode2p() && state.current[row][col] !== 0) return false; // já correta e travada
    return true;
  }

  function placeNumber(num) {
    if (state.gameOver || !state.selected) return;
    const { row, col } = state.selected;
    if (!isCellEditable(row, col)) return;

    if (mode2p()) {
      placeNumber2P(row, col, num);
    } else {
      placeNumberNormal(row, col, num);
    }
  }

  function placeNumberNormal(row, col, num) {
    const prevValue = state.current[row][col];
    const wasConflict =
      prevValue !== 0 && SudokuEngine.hasConflict(state.current, row, col, prevValue);

    state.current[row][col] = num;
    const isConflict = SudokuEngine.hasConflict(state.current, row, col, num);

    let mistakeDelta = 0;
    if (isConflict) {
      state.mistakes++;
      mistakeDelta = 1;
    }

    state.undoStack.push({
      row,
      col,
      prevValue,
      mistakeDelta,
      type: "normal",
    });
    $("#btn-undo").disabled = false;

    updateMistakesUI();
    flashCell(row, col);
    updateAllCells();

    if (state.mistakes >= MISTAKE_LIMIT) {
      endGameOver();
      return;
    }

    checkNormalWin();
  }

  function placeNumber2P(row, col, num) {
    const correct = num === state.solution[row][col];
    const player = state.currentPlayer;

    if (correct) {
      state.current[row][col] = num;
      state.owner[row][col] = player;
      state.scores[player] += CORRECT_POINTS;

      state.undoStack.push({
        row,
        col,
        prevValue: 0,
        prevOwner: null,
        scoreDelta: CORRECT_POINTS,
        player,
        type: "2p",
      });
      $("#btn-undo").disabled = false;

      updateScoresUI();
      updateAllCells();
      flashCell(row, col);

      if (SudokuEngine.isBoardComplete(state.current)) {
        end2PGame();
        return;
      }

      switchTurn();
    } else {
      // não persiste o valor errado no tabuleiro, só penaliza e mostra o
      // erro brevemente — updateAllCells() não roda aqui de propósito,
      // senão apagaria a classe .error antes do jogador conseguir vê-la
      state.scores[player] = Math.max(0, state.scores[player] - WRONG_POINTS);
      updateScoresUI();
      flashWrongCell(row, col);
      switchTurn();
    }
  }

  function flashCell(row, col) {
    const cell = $(`.cell[data-row="${row}"][data-col="${col}"]`);
    if (!cell) return;
    cell.classList.add("pop");
    setTimeout(() => cell.classList.remove("pop"), 200);
  }

  function flashWrongCell(row, col) {
    const cell = $(`.cell[data-row="${row}"][data-col="${col}"]`);
    if (!cell) return;
    cell.classList.add("error", "pop");
    setTimeout(() => {
      cell.classList.remove("error", "pop");
    }, 450);
  }

  function eraseCell() {
    if (state.gameOver || !state.selected || mode2p()) return;
    const { row, col } = state.selected;
    if (!isCellEditable(row, col)) return;
    if (state.current[row][col] === 0) return;

    const prevValue = state.current[row][col];
    state.current[row][col] = 0;

    state.undoStack.push({ row, col, prevValue, mistakeDelta: 0, type: "normal" });
    $("#btn-undo").disabled = false;

    updateAllCells();
  }

  function undo() {
    if (state.undoStack.length === 0 || state.gameOver) return;
    const move = state.undoStack.pop();

    if (move.type === "normal") {
      state.current[move.row][move.col] = move.prevValue;
      state.mistakes = Math.max(0, state.mistakes - move.mistakeDelta);
      updateMistakesUI();
    } else if (move.type === "2p") {
      state.current[move.row][move.col] = move.prevValue;
      state.owner[move.row][move.col] = move.prevOwner;
      state.scores[move.player] = Math.max(
        0,
        state.scores[move.player] - move.scoreDelta
      );
      state.currentPlayer = move.player;
      updateScoresUI();
      updateTurnBanner();
    }

    state.selected = { row: move.row, col: move.col };
    $("#btn-undo").disabled = state.undoStack.length === 0;
    updateAllCells();
  }

  function useHint() {
    if (state.gameOver || mode2p() || state.hintsLeft <= 0) return;
    if (!state.selected) return;
    const { row, col } = state.selected;
    if (state.given[row][col]) return;
    if (state.current[row][col] === state.solution[row][col]) return;

    const prevValue = state.current[row][col];
    const correctValue = state.solution[row][col];
    state.current[row][col] = correctValue;
    state.hintsLeft--;

    state.undoStack.push({
      row,
      col,
      prevValue,
      mistakeDelta: 0,
      type: "normal",
    });
    $("#btn-undo").disabled = false;

    $("#hint-count").textContent = `(${state.hintsLeft})`;
    if (state.hintsLeft <= 0) $("#btn-hint").disabled = true;

    const cell = $(`.cell[data-row="${row}"][data-col="${col}"]`);
    if (cell) {
      cell.classList.add("hinted");
      setTimeout(() => cell.classList.remove("hinted"), 400);
    }

    updateAllCells();
    checkNormalWin();
  }

  // ------------------------------------------------------------------
  // Turnos (modo 2 jogadores)
  // ------------------------------------------------------------------
  function switchTurn() {
    state.currentPlayer = state.currentPlayer === 1 ? 2 : 1;
    updateTurnBanner();
  }

  function updateTurnBanner() {
    $("#turn-pill-1").classList.toggle("active", state.currentPlayer === 1);
    $("#turn-pill-2").classList.toggle("active", state.currentPlayer === 2);
  }

  function updateScoresUI() {
    $("#score-1").textContent = `${state.scores[1]} pts`;
    $("#score-2").textContent = `${state.scores[2]} pts`;
  }

  function updateMistakesUI() {
    $("#stat-mistakes").textContent = `${state.mistakes}/${MISTAKE_LIMIT}`;
    $("#stat-mistakes-wrap").classList.toggle(
      "limit-close",
      state.mistakes >= MISTAKE_LIMIT - 1
    );
  }

  // ------------------------------------------------------------------
  // Fim de jogo
  // ------------------------------------------------------------------
  function checkNormalWin() {
    if (!SudokuEngine.isBoardComplete(state.current)) return;
    const hasErrors = boardHasAnyConflict();
    if (hasErrors) return;
    endWin();
  }

  function boardHasAnyConflict() {
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const v = state.current[r][c];
        if (v !== 0 && SudokuEngine.hasConflict(state.current, r, c, v)) {
          return true;
        }
      }
    }
    return false;
  }

  function endWin() {
    state.gameOver = true;
    stopTimer();

    $("#win-time").textContent = formatTime(state.elapsedSeconds);
    $("#win-mistakes").textContent = String(state.mistakes);
    $("#win-difficulty").textContent = DIFFICULTY_LABELS[state.difficulty];

    const isNewRecord = saveRecord(state.difficulty, state.elapsedSeconds);
    $("#win-record").textContent = isNewRecord ? "🏆 Novo recorde!" : "";

    showScreen("screen-win");
  }

  function endGameOver() {
    state.gameOver = true;
    stopTimer();
    showScreen("screen-gameover");
  }

  function end2PGame() {
    state.gameOver = true;
    stopTimer();

    const s1 = state.scores[1];
    const s2 = state.scores[2];

    $("#final-score-1").textContent = s1;
    $("#final-score-2").textContent = s2;

    const card1 = $("#score-card-1");
    const card2 = $("#score-card-2");
    card1.classList.remove("winner");
    card2.classList.remove("winner");

    const title = $("#result-2p-title");
    const emoji = $("#result-2p-emoji");

    if (s1 === s2) {
      title.textContent = "Empate!";
      emoji.textContent = "🤝";
    } else if (s1 > s2) {
      card1.classList.add("winner");
      title.textContent = "Jogador 1 venceu!";
      emoji.textContent = "🏆";
    } else {
      card2.classList.add("winner");
      title.textContent = "Jogador 2 venceu!";
      emoji.textContent = "🏆";
    }

    showScreen("screen-2p-result");
  }

  // ------------------------------------------------------------------
  // Event listeners
  // ------------------------------------------------------------------
  function attachEvents() {
    $("#btn-normal-mode").addEventListener("click", () =>
      goToDifficultySelection("normal")
    );
    $("#btn-friend-mode").addEventListener("click", () =>
      goToDifficultySelection("friend")
    );

    $("#btn-back-from-difficulty").addEventListener("click", goToMenu);

    $all(".difficulty-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        beginGame(pendingMode, btn.dataset.difficulty);
      });
    });

    $("#btn-back-from-game").addEventListener("click", () => {
      if (confirmLeaveGame()) goToMenu();
    });

    $("#number-pad").addEventListener("click", (e) => {
      const btn = e.target.closest(".num-btn");
      if (!btn) return;
      placeNumber(Number(btn.dataset.num));
    });

    $("#btn-undo").addEventListener("click", undo);
    $("#btn-erase").addEventListener("click", eraseCell);
    $("#btn-hint").addEventListener("click", useHint);

    $("#btn-win-play-again").addEventListener("click", () =>
      beginGame(state.mode, state.difficulty)
    );
    $("#btn-win-menu").addEventListener("click", goToMenu);

    $("#btn-gameover-retry").addEventListener("click", () =>
      beginGame(state.mode, state.difficulty)
    );
    $("#btn-gameover-menu").addEventListener("click", goToMenu);

    $("#btn-2p-play-again").addEventListener("click", () =>
      beginGame(state.mode, state.difficulty)
    );
    $("#btn-2p-menu").addEventListener("click", goToMenu);

    document.addEventListener("keydown", (e) => {
      if (!$("#screen-game").classList.contains("active")) return;
      if (e.key >= "1" && e.key <= "9") placeNumber(Number(e.key));
      if (e.key === "Backspace" || e.key === "Delete") eraseCell();
      if (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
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
    renderRecords();
  });
})();
