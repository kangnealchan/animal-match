// ============================================================
//  사천성 (같은 동물 연결하기) — game.js  v4
//  14×10 보드 | 30종 동물 | 9레벨 중력 시스템 | 진행바 타이머
// ============================================================
'use strict';

// ── Constants ────────────────────────────────────────────────
const ROWS = 10, COLS = 14;
const INNER_ROWS = ROWS + 2, INNER_COLS = COLS + 2; // BFS 패딩 포함 12×16
const ANIMALS = 30;
const TOTAL_TILES = ROWS * COLS; // 140  →  70쌍
const DR = [-1, 0, 1, 0];
const DC = [ 0, 1, 0,-1];

// ── Level Config ─────────────────────────────────────────────
const LEVEL_CONFIG = [
  { level:1, gravity:'none',   timer:180 },
  { level:2, gravity:'none',   timer:160 },
  { level:3, gravity:'splitV', timer:150 },
  { level:4, gravity:'splitV', timer:140 },
  { level:5, gravity:'up',     timer:130 },
  { level:6, gravity:'down',   timer:120 },
  { level:7, gravity:'left',   timer:110 },
  { level:8, gravity:'right',  timer:100 },
  { level:9, gravity:'center', timer: 90 },
];

const GRAVITY_NAME = {
  none:'—', splitV:'↑ 상하 분리 ↓',
  up:'↑ 위로', down:'↓ 아래로',
  left:'← 왼쪽', right:'→ 오른쪽', center:'✦ 중앙',
};

// ── State ────────────────────────────────────────────────────
let board = [];
let cfg   = LEVEL_CONFIG[0];
let currentLevelIdx = 0;
let selected  = null;
let score     = 0;
let pairsLeft = 0;
let timeLeft  = 0;
let totalTime = 0;
let timerId   = null;
let gameActive = false;
let paused     = false;

// ── Audio (optional — 파일 없으면 조용히 무시) ───────────────
function mkAudio(src){const a=new Audio(src);a.preload='auto';return a;}
const SFX={
  click:mkAudio('./sounds/click.mp3'),   match:mkAudio('./sounds/match.mp3'),
  error:mkAudio('./sounds/error.mp3'),   shuffle:mkAudio('./sounds/shuffle.mp3'),
  clear:mkAudio('./sounds/clear.mp3'),   gameover:mkAudio('./sounds/gameover.mp3'),
};
function playSound(k){try{const s=SFX[k];s.currentTime=0;s.play().catch(()=>{});}catch(_){}}

// ── DOM refs ─────────────────────────────────────────────────
const startScreen   = document.getElementById('start-screen');
const gameScreen    = document.getElementById('game-screen');
const startBtn      = document.getElementById('start-btn');
const boardEl       = document.getElementById('board');
const levelEl       = document.getElementById('level-el');
const gravityEl     = document.getElementById('gravity-el');
const pairsEl       = document.getElementById('pairs-el');
const scoreEl       = document.getElementById('score-el');
const timerBar      = document.getElementById('timer-bar');
const pauseBtn      = document.getElementById('pause-btn');
const pauseOverlay  = document.getElementById('pause-overlay');
const resumeBtn     = document.getElementById('resume-btn');
const quitBtn       = document.getElementById('quit-btn');
const msgOverlay    = document.getElementById('msg-overlay');
const msgTitle      = document.getElementById('msg-title');
const msgBody       = document.getElementById('msg-body');
const msgScore      = document.getElementById('msg-score');
const msgBtn        = document.getElementById('msg-btn');
const shuffleNotice = document.getElementById('shuffle-notice');

// ── Events ───────────────────────────────────────────────────
startBtn.addEventListener('click', () => {
  startScreen.classList.add('hidden');
  gameScreen.classList.remove('hidden');
  currentLevelIdx = 0; score = 0;
  startLevel();
});
pauseBtn.addEventListener('click',  togglePause);
resumeBtn.addEventListener('click', togglePause);
quitBtn.addEventListener('click', () => {
  pauseOverlay.classList.add('hidden');
  currentLevelIdx = 0; score = 0;
  startLevel();
});
msgBtn.addEventListener('click', () => {
  msgOverlay.classList.add('hidden');
  if (msgBtn.dataset.action === 'next') { currentLevelIdx++; startLevel(); }
  else { currentLevelIdx = 0; score = 0; startLevel(); }
});
window.addEventListener('resize', updateTileSize);
document.addEventListener('keydown', e => {
  if (e.code === 'Escape' && gameActive) togglePause();
});

// ── Tile Size (CSS variable) ──────────────────────────────────
function updateTileSize() {
  const maxW = Math.floor(window.innerWidth / COLS);
  const maxH = Math.floor((window.innerHeight - 74) / ROWS); // 수정: 10px bar + 34px header + 30px bottom padding
  const size  = Math.min(maxW, maxH);
  document.documentElement.style.setProperty('--tile-size', size + 'px');
}

// ╔══════════════════════════════════════════════════════════╗
//   LEVEL START
// ╚══════════════════════════════════════════════════════════╝
function startLevel() {
  stopTimer();
  cfg       = LEVEL_CONFIG[currentLevelIdx];
  selected  = null;
  paused    = false;
  gameActive = true;
  timeLeft  = cfg.timer;
  totalTime = cfg.timer;
  pairsLeft = TOTAL_TILES / 2;

  pauseOverlay.classList.add('hidden');
  msgOverlay.classList.add('hidden');
  shuffleNotice.classList.add('hidden');
  boardEl.classList.remove('locked');

  updateTileSize();
  board = createBoard();
  renderBoard();
  updateInfoUI();
  setTimerBar(1);
  startTimer();
  playSound('clear');
}

// ╔══════════════════════════════════════════════════════════╗
//   BOARD GENERATION
// ╚══════════════════════════════════════════════════════════╝
function createBoard() {
  const b = Array.from({length:INNER_ROWS}, () => Array(INNER_COLS).fill(0));
  const tiles = generateTiles();
  shuffleArr(tiles);
  let idx = 0;
  for (let r=1; r<=ROWS; r++)
    for (let c=1; c<=COLS; c++)
      b[r][c] = tiles[idx++];
  return b;
}

/**
 * 타일 분배 규칙
 * ① 30종 × 2 = 60장 (각 종 최소 1쌍 보장)
 * ② 나머지 80장 = 40쌍을 30종 중 무작위로 추가 (항상 짝수 유지)
 * ③ 합계: 140장 (70쌍)
 */
function generateTiles() {
  const counts = new Array(ANIMALS).fill(2);     // ① 기본 60장
  for (let i = 0; i < 40; i++) {                 // ② 무작위 40쌍 추가
    counts[Math.floor(Math.random() * ANIMALS)] += 2;
  }
  const tiles = [];
  counts.forEach((c, t) => { for (let k=0; k<c; k++) tiles.push(t+1); });
  return tiles; // 정확히 140장
}

function shuffleArr(arr) {
  for (let i=arr.length-1; i>0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [arr[i],arr[j]] = [arr[j],arr[i]];
  }
}

// ╔══════════════════════════════════════════════════════════╗
//   RENDERING
// ╚══════════════════════════════════════════════════════════╝
function renderBoard() {
  boardEl.innerHTML = '';
  for (let r=1; r<=ROWS; r++) {
    for (let c=1; c<=COLS; c++) {
      const val  = board[r][c];
      const tile = document.createElement('div');
      tile.classList.add('tile');
      tile.dataset.r = r;
      tile.dataset.c = c;
      if (val > 0) {
        const img = document.createElement('img');
        img.src = `./images/animal${val}.png`;
        img.alt = String(val);
        tile.appendChild(img);
        tile.addEventListener('click', onTileClick);
      } else {
        tile.classList.add('empty');
      }
      boardEl.appendChild(tile);
    }
  }
}

function getTileEl(r, c) {
  return boardEl.querySelector(`.tile[data-r="${r}"][data-c="${c}"]`);
}

// ── Info UI ───────────────────────────────────────────────────
function updateInfoUI() {
  levelEl.textContent   = `LEVEL ${cfg.level} / 9`;
  gravityEl.textContent = `GRAVITY: ${GRAVITY_NAME[cfg.gravity]}`;
  pairsEl.textContent   = `PAIRS: ${pairsLeft}`;
  scoreEl.textContent   = `SCORE: ${score}`;
}

// ╔══════════════════════════════════════════════════════════╗
//   TIMER (Progress Bar)
// ╚══════════════════════════════════════════════════════════╝
function setTimerBar(ratio) {
  timerBar.style.width = (ratio * 100) + '%';
  if      (ratio > 0.5)  timerBar.style.background = 'linear-gradient(90deg,#00e5ff,#7c4dff)';
  else if (ratio > 0.25) timerBar.style.background = 'linear-gradient(90deg,#ffb300,#ff6f00)';
  else                   timerBar.style.background = 'linear-gradient(90deg,#ef5350,#b71c1c)';
}

function startTimer() {
  timerId = setInterval(() => {
    if (!gameActive || paused) return;
    timeLeft = Math.max(0, timeLeft - 1);
    setTimerBar(timeLeft / totalTime);
    if (timeLeft === 0) { stopTimer(); triggerGameOver(); }
  }, 1000);
}
function stopTimer() { clearInterval(timerId); timerId = null; }

// ╔══════════════════════════════════════════════════════════╗
//   PAUSE
// ╚══════════════════════════════════════════════════════════╝
function togglePause() {
  if (!gameActive) return;
  paused = !paused;
  if (paused) {
    pauseOverlay.classList.remove('hidden');
    boardEl.classList.add('locked');
  } else {
    pauseOverlay.classList.add('hidden');
    boardEl.classList.remove('locked');
  }
}

// ╔══════════════════════════════════════════════════════════╗
//   TILE CLICK & MATCH
// ╚══════════════════════════════════════════════════════════╝
function onTileClick(e) {
  if (!gameActive || paused) return;
  const el = e.currentTarget;
  const r = +el.dataset.r, c = +el.dataset.c;
  if (board[r][c] <= 0) return;

  playSound('click');

  // 같은 타일 재클릭 → 선택 해제
  if (selected && selected.r === r && selected.c === c) {
    el.classList.remove('active'); selected = null; return;
  }

  if (!selected) {
    selected = { r, c, el };
    el.classList.add('active');
  } else {
    const a = selected, b = { r, c, el };
    selected = null;
    a.el.classList.remove('active');
    attemptMatch(a, b);
  }
}

function attemptMatch(a, b) {
  // 다른 종류 → 오답
  if (board[a.r][a.c] !== board[b.r][b.c]) {
    playSound('error'); playWrong(a.el); playWrong(b.el); return;
  }
  // 경로 탐색
  const path = findPath(a.r, a.c, b.r, b.c);
  if (!path) {
    playSound('error'); playWrong(a.el); playWrong(b.el); return;
  }

  // ── 매칭 성공 ──
  playSound('match');
  score += 100;
  pairsLeft--;
  
  // 수정: 매칭 성공 시 타이머 3초 보너스 부여
  timeLeft = Math.min(totalTime, timeLeft + 3);
  setTimerBar(timeLeft / totalTime);

  updateInfoUI();

  board[a.r][a.c] = 0;
  board[b.r][b.c] = 0;

  boardEl.classList.add('locked');
  a.el.classList.add('matched');
  b.el.classList.add('matched');

  drawConnectionLine(path, () => {
    // 레벨 클리어
    if (pairsLeft === 0) {
      a.el.classList.remove('matched'); a.el.classList.add('empty'); a.el.innerHTML = '';
      b.el.classList.remove('matched'); b.el.classList.add('empty'); b.el.innerHTML = '';
      boardEl.classList.remove('locked');
      stopTimer(); gameActive = false;
      onLevelClear(); return;
    }

    // 중력 적용
    if (cfg.gravity !== 'none') {
      applyGravity(cfg.gravity);
      renderBoard();
      // 중력 플래시 효과
      boardEl.querySelectorAll('.tile:not(.empty)').forEach(el => {
        el.classList.add('grav-flash');
        el.addEventListener('animationend', () => el.classList.remove('grav-flash'), {once:true});
      });
    } else {
      // 중력 없음 → 직접 DOM 업데이트
      a.el.classList.remove('matched'); a.el.classList.add('empty'); a.el.innerHTML = '';
      a.el.removeEventListener('click', onTileClick);
      b.el.classList.remove('matched'); b.el.classList.add('empty'); b.el.innerHTML = '';
      b.el.removeEventListener('click', onTileClick);
    }

    boardEl.classList.remove('locked');
    checkDeadlock();
  });
}

// 오답 흔들기
function playWrong(el) {
  el.classList.remove('wrong'); void el.offsetWidth;
  el.classList.add('wrong');
  el.addEventListener('animationend', () => el.classList.remove('wrong'), {once:true});
}

// ╔══════════════════════════════════════════════════════════╗
//   CONNECTION LINE  (SVG)
// ╚══════════════════════════════════════════════════════════╝
function drawConnectionLine(path, onDone) {
  const old = document.getElementById('line-svg');
  if (old) old.remove();

  const bRect = boardEl.getBoundingClientRect();
  const wRect = document.getElementById('board-wrapper').getBoundingClientRect();
  const tileW = bRect.width  / COLS;
  const tileH = bRect.height / ROWS;
  const offX  = bRect.left - wRect.left;
  const offY  = bRect.top  - wRect.top;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'line-svg';
  svg.style.left   = offX + 'px';
  svg.style.top    = offY + 'px';
  svg.style.width  = bRect.width + 'px';
  svg.style.height = bRect.height + 'px';

  // 내부 좌표 [r,c] → SVG 픽셀 (overflow:visible 으로 패딩 외곽도 표시)
  const pts = path.map(([r,c]) => {
    const x = (c-1)*tileW + tileW/2;
    const y = (r-1)*tileH + tileH/2;
    return `${x},${y}`;
  }).join(' ');

  const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  pl.setAttribute('points', pts);
  pl.setAttribute('fill',   'none');
  pl.setAttribute('stroke', '#e91e8c');
  pl.setAttribute('stroke-width', '3');
  pl.setAttribute('stroke-linecap',  'round');
  pl.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(pl);
  document.getElementById('board-wrapper').appendChild(svg);

  setTimeout(() => { svg.remove(); if (onDone) onDone(); }, 390);
}

// ╔══════════════════════════════════════════════════════════╗
//   BFS 경로 탐색  (꺾임 최대 2회 | 외곽 우회 허용)
//
//   board 값:
//    0  = 빈 칸 (통과 가능)
//   >0  = 타일 (목적지만 통과)
// ╚══════════════════════════════════════════════════════════╝
function findPath(r1, c1, r2, c2) {
  const INF = 999;
  const vis = Array.from({length:INNER_ROWS}, () =>
    Array.from({length:INNER_COLS}, () => new Array(5).fill(INF))
  );
  const q = [{r:r1, c:c1, dir:4, turns:0, path:[[r1,c1]]}];
  vis[r1][c1][4] = 0;
  let head = 0;

  while (head < q.length) {
    const {r, c, dir, turns, path} = q[head++];
    for (let d=0; d<4; d++) {
      const nr = r+DR[d], nc = c+DC[d];
      if (nr<0||nr>=INNER_ROWS||nc<0||nc>=INNER_COLS) continue;
      const nt = (dir===4||d===dir) ? turns : turns+1;
      if (nt > 2) continue;
      const isTarget = (nr===r2 && nc===c2);
      if (!isTarget && board[nr][nc] !== 0) continue;
      if (isTarget) return [...path, [nr,nc]];
      if (nt < vis[nr][nc][d]) {
        vis[nr][nc][d] = nt;
        q.push({r:nr, c:nc, dir:d, turns:nt, path:[...path,[nr,nc]]});
      }
    }
  }
  return null;
}

// ╔══════════════════════════════════════════════════════════╗
//   GRAVITY SYSTEM
//
//   none    — 이동 없음
//   up      — 전체 위로
//   down    — 전체 아래로
//   left    — 전체 왼쪽
//   right   — 전체 오른쪽
//   splitV  — 상반부→위로 / 하반부→아래로 (Y축 중앙 기준)
//   center  — 상반부→아래로 / 하반부→위로 후
//             좌반부→오른쪽 / 우반부→왼쪽 (2-Pass 중앙 집중)
// ╚══════════════════════════════════════════════════════════╝
function applyGravity(type) {
  switch (type) {
    case 'up':     gUp();     break;
    case 'down':   gDown();   break;
    case 'left':   gLeft();   break;
    case 'right':  gRight();  break;
    case 'splitV': gSplitV(); break;
    case 'center': gCenter(); break;
  }
}

/* ── 헬퍼: 열 c, 행 r1..r2 를 위쪽으로 압축 ── */
function pColUp(c, r1, r2) {
  const v = [];
  for (let r=r1; r<=r2; r++) if (board[r][c]>0) v.push(board[r][c]);
  for (let r=r1; r<=r2; r++) board[r][c] = (r-r1 < v.length) ? v[r-r1] : 0;
}
/* ── 헬퍼: 열 c, 행 r1..r2 를 아래쪽으로 압축 ── */
function pColDown(c, r1, r2) {
  const v = [];
  for (let r=r1; r<=r2; r++) if (board[r][c]>0) v.push(board[r][c]);
  const len = r2-r1+1;
  for (let i=0; i<len; i++) { const r=r1+i; const vi=v.length-len+i; board[r][c]=vi>=0?v[vi]:0; }
}
/* ── 헬퍼: 행 r, 열 c1..c2 를 왼쪽으로 압축 ── */
function pRowLeft(r, c1, c2) {
  const v = [];
  for (let c=c1; c<=c2; c++) if (board[r][c]>0) v.push(board[r][c]);
  for (let c=c1; c<=c2; c++) board[r][c] = (c-c1 < v.length) ? v[c-c1] : 0;
}
/* ── 헬퍼: 행 r, 열 c1..c2 를 오른쪽으로 압축 ── */
function pRowRight(r, c1, c2) {
  const v = [];
  for (let c=c1; c<=c2; c++) if (board[r][c]>0) v.push(board[r][c]);
  const len = c2-c1+1;
  for (let i=0; i<len; i++) { const c=c1+i; const vi=v.length-len+i; board[r][c]=vi>=0?v[vi]:0; }
}

function gUp()    { for (let c=1;c<=COLS;c++) pColUp(c,   1, ROWS); }
function gDown()  { for (let c=1;c<=COLS;c++) pColDown(c, 1, ROWS); }
function gLeft()  { for (let r=1;r<=ROWS;r++) pRowLeft(r, 1, COLS); }
function gRight() { for (let r=1;r<=ROWS;r++) pRowRight(r,1, COLS); }

function gSplitV() {
  const mid = Math.floor(ROWS / 2); // 5 (행 1-5 상반부 / 6-10 하반부)
  for (let c=1; c<=COLS; c++) {
    pColUp(c,   1,   mid);      // 상반부 → 위로
    pColDown(c, mid+1, ROWS);   // 하반부 → 아래로
  }
}

function gCenter() {
  const midR = Math.floor(ROWS / 2); // 5
  const midC = Math.floor(COLS / 2); // 7
  // Pass 1: 수직 중앙 집중 (상반부→아래, 하반부→위)
  for (let c=1; c<=COLS; c++) {
    pColDown(c, 1,      midR);    // 상반부 → 아래로 (중앙을 향해)
    pColUp(c,   midR+1, ROWS);    // 하반부 → 위로   (중앙을 향해)
  }
  // Pass 2: 수평 중앙 집중 (좌반부→오른쪽, 우반부→왼쪽)
  for (let r=1; r<=ROWS; r++) {
    pRowRight(r, 1,      midC);   // 좌반부 → 오른쪽 (중앙을 향해)
    pRowLeft(r,  midC+1, COLS);   // 우반부 → 왼쪽   (중앙을 향해)
  }
}

// ╔══════════════════════════════════════════════════════════╗
//   DEADLOCK DETECTION & AUTO-SHUFFLE
// ╚══════════════════════════════════════════════════════════╝
function checkDeadlock() {
  if (hasAnyMatch()) return;
  autoShuffle();
}

/** 같은 종류 타일 쌍 중 BFS 경로가 하나라도 있으면 true */
function hasAnyMatch() {
  const byType = {};
  for (let r=1; r<=ROWS; r++) for (let c=1; c<=COLS; c++) {
    const v = board[r][c];
    if (v > 0) (byType[v] = byType[v] || []).push([r,c]);
  }
  for (const t in byType) {
    const ps = byType[t];
    for (let i=0; i<ps.length; i++)
      for (let j=i+1; j<ps.length; j++)
        if (findPath(ps[i][0],ps[i][1],ps[j][0],ps[j][1])) return true;
  }
  return false;
}

function autoShuffle(retry=0) {
  if (retry > 12) { triggerGameOver(); return; }
  playSound('shuffle');
  boardEl.classList.add('locked');

  // 남은 타일 수집
  const pos=[], vals=[];
  for (let r=1;r<=ROWS;r++) for (let c=1;c<=COLS;c++)
    if (board[r][c]>0) { pos.push([r,c]); vals.push(board[r][c]); board[r][c]=0; }

  shuffleArr(vals);
  pos.forEach(([r,c],i) => { board[r][c] = vals[i]; });

  renderBoard();

  // 섞기 알림
  shuffleNotice.classList.remove('hidden');
  setTimeout(() => shuffleNotice.classList.add('hidden'), 1800);

  setTimeout(() => {
    boardEl.classList.remove('locked');
    if (!hasAnyMatch()) autoShuffle(retry+1);
  }, 420);
}

// ╔══════════════════════════════════════════════════════════╗
//   LEVEL CLEAR & GAME OVER
// ╚══════════════════════════════════════════════════════════╝
function onLevelClear() {
  const isLast = currentLevelIdx === LEVEL_CONFIG.length - 1;
  playSound('clear');

  if (isLast) {
    msgTitle.style.color = '#ffea00';
    msgTitle.textContent = '🏆 VICTORY!';
    msgBody.textContent  = '9개 레벨을 모두 클리어했습니다!';
    msgScore.textContent = `FINAL SCORE: ${score}`;
    msgBtn.className     = 'clr-green';
    msgBtn.textContent   = '처음부터 다시';
    msgBtn.dataset.action = 'restart';
  } else {
    const next = LEVEL_CONFIG[currentLevelIdx + 1];
    msgTitle.style.color = '#e91e8c';
    msgTitle.textContent = `✅ LEVEL ${cfg.level} CLEAR!`;
    msgBody.textContent  = `다음: Level ${next.level} — 중력 ${GRAVITY_NAME[next.gravity]}`;
    msgScore.textContent = `SCORE: ${score}`;
    msgBtn.className     = 'clr-yellow';
    msgBtn.textContent   = '다음 레벨 ▶';
    msgBtn.dataset.action = 'next';
  }
  msgOverlay.classList.remove('hidden');
}

function triggerGameOver() {
  gameActive = false;
  boardEl.classList.add('locked');
  playSound('gameover');
  msgTitle.style.color = '#ef5350';
  msgTitle.textContent = '⏰ TIME OVER';
  msgBody.textContent  = `Level ${cfg.level} 실패`;
  msgScore.textContent = `SCORE: ${score}`;
  msgBtn.className     = '';
  msgBtn.textContent   = '처음부터 다시';
  msgBtn.dataset.action = 'restart';
  msgOverlay.classList.remove('hidden');
}