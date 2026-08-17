/**
 * Sudoku.js
 * Gerador e solucionador de tabuleiros de Sudoku 9x9.
 * Usa backtracking com preenchimento aleatório (a partir de um gerador de
 * números pseudoaleatório SEEDADO) para gerar um tabuleiro completo válido,
 * e um contador de soluções (com corte antecipado em 2) para garantir que
 * cada puzzle gerado tenha solução única.
 *
 * Por depender só da seed, o mesmo par (dificuldade, seed) sempre produz
 * exatamente o mesmo puzzle — é isso que permite o modo de desafio por
 * link: os dois jogadores geram o tabuleiro de forma independente, cada
 * um no seu aparelho, e chegam ao mesmo resultado.
 */

const SudokuEngine = (() => {
  const SIZE = 9;
  const BOX = 3;

  // -------------------------------------------------------------
  // Gerador pseudoaleatório determinístico (mulberry32)
  // -------------------------------------------------------------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Converte qualquer string em um inteiro de 32 bits para usar como seed. */
  function hashStringToSeed(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  }

  /** Gera um ID curto e aleatório, usado como seed de novas partidas. */
  function generateRandomSeedId() {
    const time = Date.now().toString(36);
    const rand = Math.floor(Math.random() * 1e12).toString(36);
    return `${time}${rand}`.toUpperCase();
  }

  function createRng(seedValue) {
    const seed =
      typeof seedValue === "number" ? seedValue : hashStringToSeed(String(seedValue));
    return mulberry32(seed);
  }

  // -------------------------------------------------------------
  // Utilidades de tabuleiro
  // -------------------------------------------------------------
  function emptyBoard() {
    return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
  }

  function cloneBoard(board) {
    return board.map((row) => row.slice());
  }

  function shuffle(array, rng) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }

  function isSafe(board, row, col, num) {
    for (let i = 0; i < SIZE; i++) {
      if (board[row][i] === num || board[i][col] === num) return false;
    }
    const boxRow = row - (row % BOX);
    const boxCol = col - (col % BOX);
    for (let r = 0; r < BOX; r++) {
      for (let c = 0; c < BOX; c++) {
        if (board[boxRow + r][boxCol + c] === num) return false;
      }
    }
    return true;
  }

  function findEmptyCell(board) {
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (board[r][c] === 0) return [r, c];
      }
    }
    return null;
  }

  /** Gera um tabuleiro 9x9 totalmente preenchido e válido, a partir da rng dada. */
  function generateFullBoard(rng) {
    const board = emptyBoard();

    function fill(pos) {
      if (pos === SIZE * SIZE) return true;
      const row = Math.floor(pos / SIZE);
      const col = pos % SIZE;
      const nums = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], rng);
      for (const num of nums) {
        if (isSafe(board, row, col, num)) {
          board[row][col] = num;
          if (fill(pos + 1)) return true;
          board[row][col] = 0;
        }
      }
      return false;
    }

    fill(0);
    return board;
  }

  /**
   * Conta quantas soluções o tabuleiro possui, parando assim que
   * atingir `limit` (por padrão 2, o suficiente para saber se é único).
   * Não usa aleatoriedade — a ordem de tentativa é fixa — então não afeta
   * o determinismo do puzzle gerado.
   */
  function countSolutions(board, limit = 2) {
    const working = cloneBoard(board);
    let count = 0;

    function solve() {
      if (count >= limit) return;
      const empty = findEmptyCell(working);
      if (!empty) {
        count++;
        return;
      }
      const [row, col] = empty;
      for (let num = 1; num <= 9; num++) {
        if (count >= limit) return;
        if (isSafe(working, row, col, num)) {
          working[row][col] = num;
          solve();
          working[row][col] = 0;
        }
      }
    }

    solve();
    return count;
  }

  function solveBoard(board) {
    const working = cloneBoard(board);

    function solve() {
      const empty = findEmptyCell(working);
      if (!empty) return true;
      const [row, col] = empty;
      for (let num = 1; num <= 9; num++) {
        if (isSafe(working, row, col, num)) {
          working[row][col] = num;
          if (solve()) return true;
          working[row][col] = 0;
        }
      }
      return false;
    }

    solve();
    return working;
  }

  // Número aproximado de células que ficam PREENCHIDAS (dicas) no puzzle
  // final, por dificuldade. Quanto menor, mais difícil.
  const DIFFICULTY_CLUES = {
    facil: 40,
    medio: 32,
    dificil: 26,
    radical: 22,
  };

  const DIFFICULTY_ORDER = ["facil", "medio", "dificil", "radical"];

  /** Confere, com o solver de backtracking, se o puzzle tem exatamente uma solução. */
  function hasUniqueSolution(puzzle) {
    return countSolutions(puzzle, 2) === 1;
  }

  /**
   * Gera um puzzle removendo células de um tabuleiro completo, garantindo
   * que a solução permaneça única a cada remoção (o solver de backtracking
   * roda depois de cada remoção candidata). Determinístico: a mesma
   * dificuldade + seed sempre produz o mesmo puzzle.
   */
  function generatePuzzleOnce(difficulty, seed) {
    const rng = createRng(seed);
    const solution = generateFullBoard(rng);
    const puzzle = cloneBoard(solution);
    const targetClues = DIFFICULTY_CLUES[difficulty] ?? 32;
    const cellsToRemove = SIZE * SIZE - targetClues;

    const positions = shuffle(
      Array.from({ length: SIZE * SIZE }, (_, i) => i),
      rng
    );

    let removed = 0;
    for (const pos of positions) {
      if (removed >= cellsToRemove) break;
      const row = Math.floor(pos / SIZE);
      const col = pos % SIZE;
      if (puzzle[row][col] === 0) continue;

      const backup = puzzle[row][col];
      puzzle[row][col] = 0;

      if (hasUniqueSolution(puzzle)) {
        removed++;
      } else {
        puzzle[row][col] = backup;
      }
    }

    return { puzzle, solution };
  }

  /**
   * Gera um puzzle (ver generatePuzzleOnce) e faz uma auditoria final com o
   * solver antes de devolver: confirma que o puzzle gerado tem exatamente
   * uma solução E que essa solução bate com o tabuleiro completo original.
   * Isso não deveria falhar nunca, dado que cada remoção já é validada —
   * mas serve de rede de segurança contra qualquer regressão futura no
   * algoritmo de remoção: se a auditoria falhar, gera de novo com uma seed
   * derivada em vez de entregar um puzzle não garantidamente único.
   */
  function generatePuzzle(difficulty, seed) {
    const baseSeed = seed ?? generateRandomSeedId();

    for (let attempt = 0; attempt < 5; attempt++) {
      const attemptSeed = attempt === 0 ? baseSeed : `${baseSeed}#retry${attempt}`;
      const { puzzle, solution } = generatePuzzleOnce(difficulty, attemptSeed);

      const solved = solveBoard(puzzle);
      const matchesSolution = JSON.stringify(solved) === JSON.stringify(solution);

      if (hasUniqueSolution(puzzle) && matchesSolution) {
        return { puzzle, solution };
      }
      // Não deveria acontecer — mas se acontecer, tenta de novo em vez de
      // devolver um puzzle sem garantia de solução única.
    }

    throw new Error("Não foi possível gerar um puzzle com solução única.");
  }

  function hasConflict(board, row, col, num) {
    if (num === 0) return false;
    for (let i = 0; i < SIZE; i++) {
      if (i !== col && board[row][i] === num) return true;
      if (i !== row && board[i][col] === num) return true;
    }
    const boxRow = row - (row % BOX);
    const boxCol = col - (col % BOX);
    for (let r = 0; r < BOX; r++) {
      for (let c = 0; c < BOX; c++) {
        const rr = boxRow + r;
        const cc = boxCol + c;
        if ((rr !== row || cc !== col) && board[rr][cc] === num) return true;
      }
    }
    return false;
  }

  /** Retorna o conjunto de números (1-9) que ainda podem entrar na célula sem violar as regras. */
  function candidatesFor(board, row, col) {
    const candidates = [];
    for (let num = 1; num <= 9; num++) {
      if (!hasConflict(board, row, col, num)) candidates.push(num);
    }
    return candidates;
  }

  function isBoardComplete(board) {
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (board[r][c] === 0) return false;
      }
    }
    return true;
  }

  return {
    SIZE,
    BOX,
    DIFFICULTY_CLUES,
    DIFFICULTY_ORDER,
    generateFullBoard,
    generatePuzzle,
    solveBoard,
    hasConflict,
    hasUniqueSolution,
    candidatesFor,
    isBoardComplete,
    cloneBoard,
    createRng,
    hashStringToSeed,
    generateRandomSeedId,
  };
})();
