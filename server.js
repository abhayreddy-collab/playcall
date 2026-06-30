const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const multer = require('multer');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e8 });

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

// Multer config for video uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const uniqueName = Date.now() + '-' + file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, uniqueName);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB max
  fileFilter: (req, file, cb) => {
    const allowed = /\.(mp4|webm|mkv|avi|mov|ogg|m4v)$/i;
    if (allowed.test(path.extname(file.originalname))) cb(null, true);
    else cb(new Error('Only video files are allowed.'));
  }
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

// ─── Video Upload Endpoint ──────────────────────────────────────────
app.post('/api/upload-video', upload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No video file uploaded.' });
  res.json({
    success: true,
    filename: req.file.filename,
    originalName: req.file.originalname,
    url: `/uploads/${req.file.filename}`,
    size: req.file.size
  });
});

// ─── List uploaded videos ───────────────────────────────────────────
app.get('/api/videos', (req, res) => {
  fs.readdir(uploadsDir, (err, files) => {
    if (err) return res.json({ videos: [] });
    const videos = files
      .filter(f => /\.(mp4|webm|mkv|avi|mov|ogg|m4v)$/i.test(f))
      .map(f => ({
        filename: f,
        url: `/uploads/${f}`,
        name: f.replace(/^\d+-/, '').replace(/_/g, ' ')
      }));
    res.json({ videos });
  });
});

// ─── Room & Game State ───────────────────────────────────────────────
const rooms = {};
const GAMES = [
  'tic-tac-toe', 'connect-four', 'rock-paper-scissors',
  'memory-match', 'dots-and-boxes', 'checkers',
  'othello', 'battleship', 'hangman', 'minesweeper-duel'
];

function generateRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

// ─── Game Initializers ──────────────────────────────────────────────
function initGame(type) {
  switch (type) {
    case 'tic-tac-toe': return initTicTacToe();
    case 'connect-four': return initConnectFour();
    case 'rock-paper-scissors': return initRPS();
    case 'memory-match': return initMemoryMatch();
    case 'dots-and-boxes': return initDotsAndBoxes();
    case 'checkers': return initCheckers();
    case 'othello': return initOthello();
    case 'battleship': return initBattleship();
    case 'hangman': return initHangman();
    case 'minesweeper-duel': return initMinesweeper();
    default: return {};
  }
}

// ─── Tic-Tac-Toe ────────────────────────────────────────────────────
function initTicTacToe() {
  return { board: Array(9).fill(null), turn: 0, winner: null, draw: false };
}

function handleTicTacToe(room, data, playerIndex) {
  const g = room.gameState;
  if (g.winner !== null || g.draw) return null;
  if (g.turn !== playerIndex) return null;
  const { cell } = data;
  if (cell < 0 || cell > 8 || g.board[cell] !== null) return null;
  g.board[cell] = playerIndex;
  const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  for (const [a,b,c] of wins) {
    if (g.board[a] !== null && g.board[a] === g.board[b] && g.board[b] === g.board[c]) {
      g.winner = g.board[a];
      return g;
    }
  }
  if (g.board.every(c => c !== null)) { g.draw = true; return g; }
  g.turn = 1 - g.turn;
  return g;
}

// ─── Connect Four ───────────────────────────────────────────────────
function initConnectFour() {
  const board = [];
  for (let r = 0; r < 6; r++) board.push(Array(7).fill(null));
  return { board, turn: 0, winner: null, draw: false };
}

function handleConnectFour(room, data, playerIndex) {
  const g = room.gameState;
  if (g.winner !== null || g.draw) return null;
  if (g.turn !== playerIndex) return null;
  const { col } = data;
  if (col < 0 || col > 6) return null;
  let row = -1;
  for (let r = 5; r >= 0; r--) { if (g.board[r][col] === null) { row = r; break; } }
  if (row === -1) return null;
  g.board[row][col] = playerIndex;
  // check win
  const dirs = [[0,1],[1,0],[1,1],[1,-1]];
  for (const [dr,dc] of dirs) {
    let count = 1;
    for (let i = 1; i <= 3; i++) { const nr=row+dr*i, nc=col+dc*i; if (nr>=0&&nr<6&&nc>=0&&nc<7&&g.board[nr][nc]===playerIndex) count++; else break; }
    for (let i = 1; i <= 3; i++) { const nr=row-dr*i, nc=col-dc*i; if (nr>=0&&nr<6&&nc>=0&&nc<7&&g.board[nr][nc]===playerIndex) count++; else break; }
    if (count >= 4) { g.winner = playerIndex; return g; }
  }
  if (g.board[0].every(c => c !== null)) { g.draw = true; return g; }
  g.turn = 1 - g.turn;
  return g;
}

// ─── Rock Paper Scissors ────────────────────────────────────────────
function initRPS() {
  return { choices: [null, null], scores: [0, 0], round: 1, maxRounds: 5, roundResult: null, winner: null, revealed: false };
}

function handleRPS(room, data, playerIndex) {
  const g = room.gameState;
  if (g.winner !== null) return null;
  const { choice } = data;
  if (!['rock','paper','scissors'].includes(choice)) return null;
  if (g.choices[playerIndex] !== null) return null;
  g.choices[playerIndex] = choice;
  if (g.choices[0] !== null && g.choices[1] !== null) {
    g.revealed = true;
    const c0 = g.choices[0], c1 = g.choices[1];
    if (c0 === c1) { g.roundResult = 'draw'; }
    else if ((c0==='rock'&&c1==='scissors')||(c0==='paper'&&c1==='rock')||(c0==='scissors'&&c1==='paper')) {
      g.roundResult = 0; g.scores[0]++;
    } else {
      g.roundResult = 1; g.scores[1]++;
    }
    if (g.round >= g.maxRounds) {
      if (g.scores[0] > g.scores[1]) g.winner = 0;
      else if (g.scores[1] > g.scores[0]) g.winner = 1;
      else g.winner = 'draw';
    }
  }
  return g;
}

function advanceRPS(room) {
  const g = room.gameState;
  if (g.winner !== null) return null;
  g.choices = [null, null];
  g.roundResult = null;
  g.revealed = false;
  g.round++;
  return g;
}

// ─── Memory Match ───────────────────────────────────────────────────
function initMemoryMatch() {
  const emojis = ['🚀','⭐','🎮','💎','🔥','🌙','⚡','🎯'];
  let cards = [...emojis, ...emojis];
  for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(Math.random()*(i+1)); [cards[i],cards[j]]=[cards[j],cards[i]]; }
  return { cards, revealed: Array(16).fill(false), flipped: [], turn: 0, scores: [0,0], winner: null, matched: 0 };
}

function handleMemoryMatch(room, data, playerIndex) {
  const g = room.gameState;
  if (g.winner !== null) return null;
  if (g.turn !== playerIndex) return null;
  const { index } = data;
  if (index < 0 || index >= 16 || g.revealed[index] || g.flipped.includes(index)) return null;
  g.flipped.push(index);
  if (g.flipped.length === 2) {
    const [a, b] = g.flipped;
    if (g.cards[a] === g.cards[b]) {
      g.revealed[a] = true; g.revealed[b] = true;
      g.scores[playerIndex]++;
      g.matched += 2;
      g.flipped = [];
      if (g.matched >= 16) {
        if (g.scores[0] > g.scores[1]) g.winner = 0;
        else if (g.scores[1] > g.scores[0]) g.winner = 1;
        else g.winner = 'draw';
      }
      // same player goes again
    } else {
      // will be cleared by a delayed event
      g.pendingClear = true;
    }
  }
  return g;
}

function clearMemoryFlip(room) {
  const g = room.gameState;
  g.flipped = [];
  g.pendingClear = false;
  g.turn = 1 - g.turn;
  return g;
}

// ─── Dots and Boxes ─────────────────────────────────────────────────
function initDotsAndBoxes() {
  // 4x4 grid of dots = 3x3 boxes
  const rows = 4, cols = 4;
  const hLines = []; // horizontal lines [row][col] — rows rows, cols-1 cols
  const vLines = []; // vertical lines [row][col] — rows-1 rows, cols cols
  for (let r = 0; r < rows; r++) hLines.push(Array(cols - 1).fill(null));
  for (let r = 0; r < rows - 1; r++) vLines.push(Array(cols).fill(null));
  const boxes = [];
  for (let r = 0; r < rows - 1; r++) boxes.push(Array(cols - 1).fill(null));
  return { hLines, vLines, boxes, rows, cols, turn: 0, scores: [0,0], winner: null, totalBoxes: 9, claimed: 0 };
}

function handleDotsAndBoxes(room, data, playerIndex) {
  const g = room.gameState;
  if (g.winner !== null) return null;
  if (g.turn !== playerIndex) return null;
  const { type, row, col } = data; // type: 'h' or 'v'
  if (type === 'h') {
    if (row < 0 || row >= g.rows || col < 0 || col >= g.cols - 1) return null;
    if (g.hLines[row][col] !== null) return null;
    g.hLines[row][col] = playerIndex;
  } else if (type === 'v') {
    if (row < 0 || row >= g.rows - 1 || col < 0 || col >= g.cols) return null;
    if (g.vLines[row][col] !== null) return null;
    g.vLines[row][col] = playerIndex;
  } else return null;

  let scored = false;
  for (let r = 0; r < g.rows - 1; r++) {
    for (let c = 0; c < g.cols - 1; c++) {
      if (g.boxes[r][c] === null &&
          g.hLines[r][c] !== null && g.hLines[r+1][c] !== null &&
          g.vLines[r][c] !== null && g.vLines[r][c+1] !== null) {
        g.boxes[r][c] = playerIndex;
        g.scores[playerIndex]++;
        g.claimed++;
        scored = true;
      }
    }
  }
  if (g.claimed >= g.totalBoxes) {
    if (g.scores[0] > g.scores[1]) g.winner = 0;
    else if (g.scores[1] > g.scores[0]) g.winner = 1;
    else g.winner = 'draw';
  }
  if (!scored) g.turn = 1 - g.turn;
  return g;
}

// ─── Checkers ───────────────────────────────────────────────────────
function initCheckers() {
  const board = [];
  for (let r = 0; r < 8; r++) {
    board.push(Array(8).fill(null));
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 1) {
        if (r < 3) board[r][c] = { player: 1, king: false };
        else if (r > 4) board[r][c] = { player: 0, king: false };
      }
    }
  }
  return { board, turn: 0, winner: null, selected: null };
}

function handleCheckers(room, data, playerIndex) {
  const g = room.gameState;
  if (g.winner !== null) return null;
  if (g.turn !== playerIndex) return null;
  const { fromRow, fromCol, toRow, toCol } = data;
  if (fromRow<0||fromRow>7||fromCol<0||fromCol>7||toRow<0||toRow>7||toCol<0||toCol>7) return null;
  const piece = g.board[fromRow][fromCol];
  if (!piece || piece.player !== playerIndex) return null;
  if (g.board[toRow][toCol] !== null) return null;

  const dr = toRow - fromRow, dc = toCol - fromCol;
  const forwardDir = playerIndex === 0 ? -1 : 1;

  // normal move
  if (Math.abs(dr) === 1 && Math.abs(dc) === 1) {
    if (!piece.king && dr !== forwardDir) return null;
    g.board[toRow][toCol] = piece;
    g.board[fromRow][fromCol] = null;
  }
  // capture
  else if (Math.abs(dr) === 2 && Math.abs(dc) === 2) {
    const midR = fromRow + dr/2, midC = fromCol + dc/2;
    const midPiece = g.board[midR][midC];
    if (!midPiece || midPiece.player === playerIndex) return null;
    if (!piece.king && dr/2 !== forwardDir && Math.abs(dr) === 2) {
      // allow backward capture even for non-kings in standard checkers? 
      // We'll be lenient: allow backward captures for non-kings
    }
    g.board[toRow][toCol] = piece;
    g.board[fromRow][fromCol] = null;
    g.board[midR][midC] = null;
  } else {
    return null;
  }

  // King promotion
  if (playerIndex === 0 && toRow === 0) g.board[toRow][toCol].king = true;
  if (playerIndex === 1 && toRow === 7) g.board[toRow][toCol].king = true;

  // Check winner
  let p0 = 0, p1 = 0;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    if (g.board[r][c]) { if (g.board[r][c].player === 0) p0++; else p1++; }
  }
  if (p0 === 0) g.winner = 1;
  else if (p1 === 0) g.winner = 0;
  else g.turn = 1 - g.turn;

  return g;
}

// ─── Othello ────────────────────────────────────────────────────────
function initOthello() {
  const board = [];
  for (let r = 0; r < 8; r++) board.push(Array(8).fill(null));
  board[3][3] = 1; board[3][4] = 0;
  board[4][3] = 0; board[4][4] = 1;
  return { board, turn: 0, winner: null, scores: [2,2], passed: 0 };
}

function getOthelloFlips(board, row, col, player) {
  const dirs = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
  const allFlips = [];
  for (const [dr,dc] of dirs) {
    const flips = [];
    let r = row+dr, c = col+dc;
    while (r>=0&&r<8&&c>=0&&c<8&&board[r][c]!==null&&board[r][c]!==player) {
      flips.push([r,c]); r+=dr; c+=dc;
    }
    if (flips.length > 0 && r>=0&&r<8&&c>=0&&c<8&&board[r][c]===player) allFlips.push(...flips);
  }
  return allFlips;
}

function handleOthello(room, data, playerIndex) {
  const g = room.gameState;
  if (g.winner !== null) return null;
  if (g.turn !== playerIndex) return null;

  if (data.pass) {
    g.passed++;
    if (g.passed >= 2) { endOthello(g); return g; }
    g.turn = 1 - g.turn;
    return g;
  }
  const { row, col } = data;
  if (row<0||row>7||col<0||col>7||g.board[row][col]!==null) return null;
  const flips = getOthelloFlips(g.board, row, col, playerIndex);
  if (flips.length === 0) return null;
  g.board[row][col] = playerIndex;
  for (const [fr,fc] of flips) g.board[fr][fc] = playerIndex;
  g.passed = 0;
  g.scores = [0,0];
  for (let r=0;r<8;r++) for (let c=0;c<8;c++) { if (g.board[r][c]===0) g.scores[0]++; if (g.board[r][c]===1) g.scores[1]++; }
  if (g.scores[0]+g.scores[1]===64) { endOthello(g); return g; }
  g.turn = 1 - g.turn;
  // check if next player has valid moves
  let hasMove = false;
  for (let r=0;r<8&&!hasMove;r++) for (let c=0;c<8&&!hasMove;c++) {
    if (g.board[r][c]===null && getOthelloFlips(g.board,r,c,g.turn).length>0) hasMove=true;
  }
  if (!hasMove) {
    g.turn = 1 - g.turn; // skip back
    g.passed++;
    if (g.passed >= 2) endOthello(g);
  }
  return g;
}

function endOthello(g) {
  if (g.scores[0]>g.scores[1]) g.winner=0;
  else if (g.scores[1]>g.scores[0]) g.winner=1;
  else g.winner='draw';
}

// ─── Battleship ─────────────────────────────────────────────────────
function initBattleship() {
  return {
    phase: 'placing', // 'placing', 'playing', 'done'
    boards: [createEmptyBSBoard(), createEmptyBSBoard()],
    attacks: [createEmptyBSBoard(), createEmptyBSBoard()],
    ships: [[], []], // array of ship cell arrays
    shipsPlaced: [false, false],
    turn: 0,
    winner: null,
    shipSizes: [5, 4, 3, 3, 2]
  };
}

function createEmptyBSBoard() {
  const b = [];
  for (let r = 0; r < 10; r++) b.push(Array(10).fill(null));
  return b;
}

function handleBattleshipPlace(room, data, playerIndex) {
  const g = room.gameState;
  if (g.phase !== 'placing') return null;
  if (g.shipsPlaced[playerIndex]) return null;
  const { ships } = data; // array of arrays of {r,c}
  if (!ships || ships.length !== 5) return null;
  const board = createEmptyBSBoard();
  for (let i = 0; i < ships.length; i++) {
    if (ships[i].length !== g.shipSizes[i]) return null;
    for (const {r,c} of ships[i]) {
      if (r<0||r>9||c<0||c>9||board[r][c]!==null) return null;
      board[r][c] = 'ship';
    }
  }
  g.boards[playerIndex] = board;
  g.ships[playerIndex] = ships;
  g.shipsPlaced[playerIndex] = true;
  if (g.shipsPlaced[0] && g.shipsPlaced[1]) g.phase = 'playing';
  return g;
}

function handleBattleshipAttack(room, data, playerIndex) {
  const g = room.gameState;
  if (g.phase !== 'playing' || g.winner !== null) return null;
  if (g.turn !== playerIndex) return null;
  const { row, col } = data;
  const target = 1 - playerIndex;
  if (row<0||row>9||col<0||col>9) return null;
  if (g.attacks[playerIndex][row][col] !== null) return null;
  if (g.boards[target][row][col] === 'ship') {
    g.attacks[playerIndex][row][col] = 'hit';
    g.boards[target][row][col] = 'hit';
    // check if all ships sunk
    let allSunk = true;
    for (let r=0;r<10&&allSunk;r++) for (let c=0;c<10&&allSunk;c++) {
      if (g.boards[target][r][c] === 'ship') allSunk = false;
    }
    if (allSunk) g.winner = playerIndex;
  } else {
    g.attacks[playerIndex][row][col] = 'miss';
    g.turn = 1 - g.turn;
  }
  return g;
}

// ─── Hangman ────────────────────────────────────────────────────────
function initHangman() {
  return {
    phase: 'setting', // 'setting', 'guessing', 'done'
    word: null,
    setter: 0,
    guesser: 1,
    guessed: [],
    wrongGuesses: 0,
    maxWrong: 6,
    revealed: [],
    winner: null
  };
}

function handleHangmanSet(room, data, playerIndex) {
  const g = room.gameState;
  if (g.phase !== 'setting') return null;
  if (playerIndex !== g.setter) return null;
  const { word } = data;
  if (!word || word.length < 2 || word.length > 15) return null;
  const cleaned = word.toUpperCase().replace(/[^A-Z]/g, '');
  if (cleaned.length < 2) return null;
  g.word = cleaned;
  g.revealed = Array(cleaned.length).fill(false);
  g.phase = 'guessing';
  return g;
}

function handleHangmanGuess(room, data, playerIndex) {
  const g = room.gameState;
  if (g.phase !== 'guessing' || g.winner !== null) return null;
  if (playerIndex !== g.guesser) return null;
  const { letter } = data;
  const l = letter.toUpperCase();
  if (g.guessed.includes(l)) return null;
  g.guessed.push(l);
  let found = false;
  for (let i = 0; i < g.word.length; i++) {
    if (g.word[i] === l) { g.revealed[i] = true; found = true; }
  }
  if (!found) g.wrongGuesses++;
  if (g.wrongGuesses >= g.maxWrong) { g.winner = g.setter; g.phase = 'done'; }
  else if (g.revealed.every(r => r)) { g.winner = g.guesser; g.phase = 'done'; }
  return g;
}

// ─── Minesweeper Duel ───────────────────────────────────────────────
function initMinesweeper() {
  const size = 8, mineCount = 10;
  const mines = Array(size * size).fill(false);
  let placed = 0;
  while (placed < mineCount) {
    const idx = Math.floor(Math.random() * size * size);
    if (!mines[idx]) { mines[idx] = true; placed++; }
  }
  const numbers = Array(size * size).fill(0);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (mines[r * size + c]) { numbers[r * size + c] = -1; continue; }
      let count = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r+dr, nc = c+dc;
        if (nr>=0&&nr<size&&nc>=0&&nc<size&&mines[nr*size+nc]) count++;
      }
      numbers[r * size + c] = count;
    }
  }
  return {
    size, mineCount, mines, numbers,
    revealed: Array(size * size).fill(false),
    turn: 0, scores: [0, 0], winner: null,
    gameOver: false
  };
}

function handleMinesweeper(room, data, playerIndex) {
  const g = room.gameState;
  if (g.gameOver || g.winner !== null) return null;
  if (g.turn !== playerIndex) return null;
  const { index } = data;
  if (index < 0 || index >= g.size * g.size || g.revealed[index]) return null;
  g.revealed[index] = true;
  if (g.mines[index]) {
    g.scores[playerIndex] -= 2;
    g.turn = 1 - g.turn;
  } else {
    g.scores[playerIndex]++;
    // auto-reveal zeroes (flood fill)
    if (g.numbers[index] === 0) {
      const stack = [index];
      while (stack.length > 0) {
        const cur = stack.pop();
        const cr = Math.floor(cur / g.size), cc = cur % g.size;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = cr+dr, nc = cc+dc;
          if (nr>=0 && nr<g.size && nc>=0 && nc<g.size) {
            const ni = nr * g.size + nc;
            if (!g.revealed[ni] && !g.mines[ni]) {
              g.revealed[ni] = true;
              g.scores[playerIndex]++;
              if (g.numbers[ni] === 0) stack.push(ni);
            }
          }
        }
      }
    }
    // keep turn (reward for safe click)
    // but swap turn after each safe click for fairness
    g.turn = 1 - g.turn;
  }
  // check if all safe cells revealed
  const totalSafe = g.size * g.size - g.mineCount;
  const revealedSafe = g.revealed.filter((r, i) => r && !g.mines[i]).length;
  if (revealedSafe >= totalSafe) {
    g.gameOver = true;
    if (g.scores[0] > g.scores[1]) g.winner = 0;
    else if (g.scores[1] > g.scores[0]) g.winner = 1;
    else g.winner = 'draw';
  }
  return g;
}

// ─── Socket.io Connection ───────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[+] Connected: ${socket.id}`);

  socket.on('create-room', (data, cb) => {
    const code = generateRoomCode();
    const playerName = data.name || 'Player';
    rooms[code] = {
      code,
      players: [{ id: socket.id, name: playerName }],
      spectators: [],
      currentGame: 'tic-tac-toe',
      gameState: initGame('tic-tac-toe'),
      chat: []
    };
    socket.join(code);
    socket.roomCode = code;
    socket.playerIndex = 0;
    cb({ success: true, code, playerIndex: 0, room: sanitizeRoom(rooms[code], 0) });
  });

  socket.on('join-room', (data, cb) => {
    const { code, name } = data;
    const room = rooms[code];
    if (!room) return cb({ success: false, error: 'Room not found.' });
    const playerName = name || 'Player';
    if (room.players.length < 2) {
      room.players.push({ id: socket.id, name: playerName });
      socket.join(code);
      socket.roomCode = code;
      socket.playerIndex = room.players.length - 1;
      cb({ success: true, code, playerIndex: socket.playerIndex, room: sanitizeRoom(room, socket.playerIndex) });
      socket.to(code).emit('player-joined', { name: playerName, playerIndex: socket.playerIndex, room: sanitizeRoom(room, 0) });
    } else {
      room.spectators.push({ id: socket.id, name: playerName });
      socket.join(code);
      socket.roomCode = code;
      socket.playerIndex = -1;
      cb({ success: true, code, playerIndex: -1, room: sanitizeRoom(room, -1) });
      socket.to(code).emit('spectator-joined', { name: playerName });
    }
  });

  // Game Actions
  socket.on('game-move', (data) => {
    const room = rooms[socket.roomCode];
    if (!room || socket.playerIndex < 0) return;
    let result = null;
    switch (room.currentGame) {
      case 'tic-tac-toe': result = handleTicTacToe(room, data, socket.playerIndex); break;
      case 'connect-four': result = handleConnectFour(room, data, socket.playerIndex); break;
      case 'rock-paper-scissors': result = handleRPS(room, data, socket.playerIndex); break;
      case 'memory-match': result = handleMemoryMatch(room, data, socket.playerIndex); break;
      case 'dots-and-boxes': result = handleDotsAndBoxes(room, data, socket.playerIndex); break;
      case 'checkers': result = handleCheckers(room, data, socket.playerIndex); break;
      case 'othello': result = handleOthello(room, data, socket.playerIndex); break;
      case 'minesweeper-duel': result = handleMinesweeper(room, data, socket.playerIndex); break;
    }
    if (result) {
      if (room.currentGame === 'rock-paper-scissors' && result.revealed) {
        io.to(room.code).emit('game-update', { game: room.currentGame, state: result });
      } else if (room.currentGame === 'memory-match' && result.pendingClear) {
        io.to(room.code).emit('game-update', { game: room.currentGame, state: result });
        setTimeout(() => {
          const cleared = clearMemoryFlip(room);
          if (cleared) io.to(room.code).emit('game-update', { game: room.currentGame, state: cleared });
        }, 1000);
      } else {
        io.to(room.code).emit('game-update', { game: room.currentGame, state: result });
      }
    }
  });

  socket.on('rps-next-round', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.currentGame !== 'rock-paper-scissors') return;
    const result = advanceRPS(room);
    if (result) io.to(room.code).emit('game-update', { game: room.currentGame, state: result });
  });

  // Battleship special handlers
  socket.on('battleship-place', (data) => {
    const room = rooms[socket.roomCode];
    if (!room || room.currentGame !== 'battleship' || socket.playerIndex < 0) return;
    const result = handleBattleshipPlace(room, data, socket.playerIndex);
    if (result) {
      // Send private placement confirmation to the placer, and phase update to all
      socket.emit('game-update', { game: 'battleship', state: sanitizeBattleship(result, socket.playerIndex) });
      socket.to(room.code).emit('game-update', { game: 'battleship', state: sanitizeBattleship(result, 1 - socket.playerIndex) });
    }
  });

  socket.on('battleship-attack', (data) => {
    const room = rooms[socket.roomCode];
    if (!room || room.currentGame !== 'battleship' || socket.playerIndex < 0) return;
    const result = handleBattleshipAttack(room, data, socket.playerIndex);
    if (result) {
      for (const p of room.players) {
        const pIdx = room.players.indexOf(p);
        io.to(p.id).emit('game-update', { game: 'battleship', state: sanitizeBattleship(result, pIdx) });
      }
      for (const s of room.spectators) {
        io.to(s.id).emit('game-update', { game: 'battleship', state: result });
      }
    }
  });

  // Hangman special handlers
  socket.on('hangman-set', (data) => {
    const room = rooms[socket.roomCode];
    if (!room || room.currentGame !== 'hangman' || socket.playerIndex < 0) return;
    const result = handleHangmanSet(room, data, socket.playerIndex);
    if (result) {
      io.to(room.code).emit('game-update', { game: 'hangman', state: sanitizeHangman(result) });
    }
  });

  socket.on('hangman-guess', (data) => {
    const room = rooms[socket.roomCode];
    if (!room || room.currentGame !== 'hangman' || socket.playerIndex < 0) return;
    const result = handleHangmanGuess(room, data, socket.playerIndex);
    if (result) {
      io.to(room.code).emit('game-update', { game: 'hangman', state: sanitizeHangman(result) });
    }
  });

  // Switch Game
  socket.on('switch-game', (data) => {
    const room = rooms[socket.roomCode];
    if (!room || socket.playerIndex < 0) return;
    const { game } = data;
    if (!GAMES.includes(game)) return;
    room.currentGame = game;
    room.gameState = initGame(game);
    if (game === 'battleship') {
      for (const p of room.players) {
        const pIdx = room.players.indexOf(p);
        io.to(p.id).emit('game-switched', { game, state: sanitizeBattleship(room.gameState, pIdx) });
      }
      for (const s of room.spectators) {
        io.to(s.id).emit('game-switched', { game, state: room.gameState });
      }
    } else if (game === 'hangman') {
      io.to(room.code).emit('game-switched', { game, state: sanitizeHangman(room.gameState) });
    } else {
      io.to(room.code).emit('game-switched', { game, state: room.gameState });
    }
  });

  // Rematch
  socket.on('rematch', () => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    room.gameState = initGame(room.currentGame);
    if (room.currentGame === 'battleship') {
      for (const p of room.players) {
        const pIdx = room.players.indexOf(p);
        io.to(p.id).emit('game-update', { game: room.currentGame, state: sanitizeBattleship(room.gameState, pIdx) });
      }
      for (const s of room.spectators) {
        io.to(s.id).emit('game-update', { game: room.currentGame, state: room.gameState });
      }
    } else if (room.currentGame === 'hangman') {
      // swap setter/guesser
      room.gameState.setter = 1 - room.gameState.setter;
      room.gameState.guesser = 1 - room.gameState.guesser;
      io.to(room.code).emit('game-update', { game: room.currentGame, state: sanitizeHangman(room.gameState) });
    } else {
      io.to(room.code).emit('game-update', { game: room.currentGame, state: room.gameState });
    }
  });

  // Chat
  socket.on('chat-message', (data) => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    const name = getPlayerName(room, socket);
    const msg = { name, text: data.text, time: Date.now() };
    room.chat.push(msg);
    io.to(room.code).emit('chat-message', msg);
  });

  // ─── Watch Party Sync ──────────────────────────────────────────────
  socket.on('watch-load-video', (data) => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    room.watchState = { url: data.url, name: data.name, isScreenShare: data.isScreenShare, playing: false, currentTime: 0 };
    io.to(room.code).emit('watch-load-video', { url: data.url, name: data.name, isScreenShare: data.isScreenShare });
    addSystemChat(room, data.isScreenShare ? `🖥️ ${data.name} started` : `🎬 Now watching: ${data.name}`);
  });
  
  socket.on('watch-stop-screen-share', () => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    if (room.watchState && room.watchState.isScreenShare) {
      room.watchState = null;
    }
    socket.to(socket.roomCode).emit('watch-stop-screen-share');
    addSystemChat(room, `🖥️ Screen share ended`);
  });

  socket.on('watch-play', (data) => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    if (room.watchState) { room.watchState.playing = true; room.watchState.currentTime = data.currentTime; }
    socket.to(socket.roomCode).emit('watch-play', { currentTime: data.currentTime });
  });

  socket.on('watch-pause', (data) => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    if (room.watchState) { room.watchState.playing = false; room.watchState.currentTime = data.currentTime; }
    socket.to(socket.roomCode).emit('watch-pause', { currentTime: data.currentTime });
  });

  socket.on('watch-seek', (data) => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    if (room.watchState) room.watchState.currentTime = data.currentTime;
    socket.to(socket.roomCode).emit('watch-seek', { currentTime: data.currentTime });
  });

  socket.on('watch-sync-request', () => {
    const room = rooms[socket.roomCode];
    if (!room || !room.watchState) return;
    socket.emit('watch-sync', room.watchState);
  });

  // WebRTC Signaling
  socket.on('webrtc-offer', (data) => { socket.to(socket.roomCode).emit('webrtc-offer', { ...data, from: socket.id }); });
  socket.on('webrtc-answer', (data) => { socket.to(socket.roomCode).emit('webrtc-answer', { ...data, from: socket.id }); });
  socket.on('webrtc-ice', (data) => { socket.to(socket.roomCode).emit('webrtc-ice', { ...data, from: socket.id }); });

  // Disconnect
  socket.on('disconnect', () => {
    console.log(`[-] Disconnected: ${socket.id}`);
    const code = socket.roomCode;
    if (!code || !rooms[code]) return;
    const room = rooms[code];
    const pIdx = room.players.findIndex(p => p.id === socket.id);
    if (pIdx !== -1) {
      const name = room.players[pIdx].name;
      room.players.splice(pIdx, 1);
      io.to(code).emit('player-left', { name, playerIndex: pIdx });
      if (room.players.length === 0 && room.spectators.length === 0) delete rooms[code];
    } else {
      const sIdx = room.spectators.findIndex(s => s.id === socket.id);
      if (sIdx !== -1) {
        room.spectators.splice(sIdx, 1);
        io.to(code).emit('spectator-left', { name: room.spectators[sIdx]?.name });
      }
    }
  });
});

// ─── Helpers ────────────────────────────────────────────────────────
function getPlayerName(room, socket) {
  const p = room.players.find(p => p.id === socket.id);
  if (p) return p.name;
  const s = room.spectators.find(s => s.id === socket.id);
  return s ? s.name : 'Unknown';
}

function sanitizeRoom(room, playerIndex) {
  const r = { ...room };
  if (room.currentGame === 'battleship') {
    r.gameState = sanitizeBattleship(room.gameState, playerIndex);
  } else if (room.currentGame === 'hangman') {
    r.gameState = sanitizeHangman(room.gameState);
  }
  return r;
}

function sanitizeBattleship(state, playerIndex) {
  if (playerIndex < 0) return state; // spectators see all
  const s = JSON.parse(JSON.stringify(state));
  const opponent = 1 - playerIndex;
  // hide opponent's ships
  if (s.phase !== 'done') {
    for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) {
      if (s.boards[opponent][r][c] === 'ship') s.boards[opponent][r][c] = null;
    }
  }
  return s;
}

function sanitizeHangman(state) {
  const s = { ...state };
  if (s.phase !== 'done') s.word = undefined; // hide word from guesser, reveal via 'revealed' array
  return s;
}

function addSystemChat(room, text) {
  const msg = { name: 'System', text, time: Date.now() };
  room.chat.push(msg);
  io.to(room.code).emit('chat-message', msg);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🎮 Server running on http://localhost:${PORT}`));
