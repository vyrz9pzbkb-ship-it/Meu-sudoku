/**
 * Sudoku.js
 * Gerador e solucionador de tabuleiros de Sudoku 9x9.
 * Usa backtracking com preenchimento aleatório para gerar um tabuleiro
 * completo válido, e um contador de soluções (com corte antecipado em 2)
 * para garantir que cada puzzle gerado tenha solução única.
 */

const SudokuEngine = (() => {
  const SIZE = 9;
  const BOX = 3;

  function emptyBoard() {
    return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
  }

  function cloneBoard(board) {
    return board.map((row) => row.slice());
  }

  function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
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

  /** Gera um tabuleiro 9x9 totalmente preenchido e válido. */
  function generateFullBoard() {
    const board = emptyBoard();

    function fill(pos) {
      if (pos === SIZE * SIZE) return true;
      const row = Math.floor(pos / SIZE);
      const col = pos % SIZE;
      const nums = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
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
    especialista: 22,
  };

  /**
   * Gera um puzzle removendo células de um tabuleiro completo, garantindo
   * que a solução permaneça única a cada remoção.
   */
  function generatePuzzle(difficulty) {
    const solution = generateFullBoard();
    const puzzle = cloneBoard(solution);
    const targetClues = DIFFICULTY_CLUES[difficulty] ?? 32;
    const cellsToRemove = SIZE * SIZE - targetClues;

    const positions = shuffle(
      Array.from({ length: SIZE * SIZE }, (_, i) => i)
    );

    let removed = 0;
    for (const pos of positions) {
      if (removed >= cellsToRemove) break;
      const row = Math.floor(pos / SIZE);
      const col = pos % SIZE;
      if (puzzle[row][col] === 0) continue;

      const backup = puzzle[row][col];
      puzzle[row][col] = 0;

      const solutions = countSolutions(puzzle, 2);
      if (solutions === 1) {
        removed++;
      } else {
        puzzle[row][col] = backup;
      }
    }

    return { puzzle, solution };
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
    generateFullBoard,
    generatePuzzle,
    solveBoard,
    hasConflict,
    isBoardComplete,
    cloneBoard,
  };
})();
