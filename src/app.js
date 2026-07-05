const QUESTIONS = window.QUESTIONS;
const STORAGE_KEY = "ziyin-zixing-progress-v1";
const PAGE_SIZE = 80;
const app = document.querySelector("#app");
const deleteDialog = document.querySelector("#delete-dialog");
const deleteInput = document.querySelector("#delete-confirm");
const deleteSubmit = document.querySelector("#delete-submit");

let view = "home";
let progress = loadProgress();
let quiz = null;
let listPage = 0;
let listFilters = { search: "", mode: "all", year: "all", level: "all" };

function emptyProgress() {
  return { answers: {}, sessions: [] };
}

function loadProgress() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return parsed?.answers && Array.isArray(parsed?.sessions)
      ? parsed
      : emptyProgress();
  } catch {
    return emptyProgress();
  }
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  updateHeader();
}

function escapeHTML(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function shuffle(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function stats() {
  const records = Object.values(progress.answers);
  const learned = records.filter((record) => record.attempts > 0).length;
  const wrong = records.filter((record) => record.wrong > 0).length;
  const correctCount = records.reduce(
    (total, record) => total + record.correct,
    0,
  );
  const totalCount = records.reduce(
    (total, record) => total + record.correct + record.wrong,
    0,
  );
  const today = new Date().toISOString().slice(0, 10);
  const todayCount = records.filter((record) =>
    record.last?.startsWith(today),
  ).length;
  return {
    learned,
    wrong,
    today: todayCount,
    accuracy: totalCount ? Math.round((correctCount / totalCount) * 100) : 0,
  };
}

function updateHeader() {
  const current = stats();
  const percentage = Math.round((current.learned / QUESTIONS.length) * 100);
  document.querySelector("#header-learned").textContent =
    current.learned.toLocaleString();
  document.querySelector("#header-ring").textContent = `${percentage}%`;
}

function setView(nextView) {
  view = nextView;
  quiz = nextView === "quiz" ? quiz : null;
  listPage = 0;
  document.querySelectorAll("[data-view-target]").forEach((button) => {
    button.classList.toggle(
      "is-active",
      button.dataset.viewTarget === nextView,
    );
  });
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
  app.focus({ preventScroll: true });
}

function levelName(level) {
  return level === "elementary" ? "國小組" : "國中組";
}

function modeName(mode) {
  return mode === "sound" ? "字音" : "字形";
}

function renderHighlighted(question, formPrompt = false) {
  return Array.from(question.q)
    .map((char, index) => {
      if (index !== question.i) return escapeHTML(char);
      if (formPrompt) {
        return `<span class="quiz-bopomofo">${escapeHTML(question.z)}</span>`;
      }
      return `<span class="quiz-target">${escapeHTML(char)}</span>`;
    })
    .join("");
}

function renderHome() {
  const current = stats();
  const years = [...new Set(QUESTIONS.map((question) => question.y))];
  app.innerHTML = `
    <section class="hero">
      <div>
        <p class="eyebrow">每天十分鐘，字字都有根</p>
        <h1>讀準一個音，<br />寫對一個<em>字</em>。</h1>
        <p class="hero-copy">
          從全國語文競賽題庫練習字音與字形。答過的、寫錯的，
          都會留在你的學習簿裡。
        </p>
      </div>
      <aside class="quote-card">
        <strong>今日小箋</strong>
        <p>不必一次記住全部。把錯過的字再遇見幾次，它就會慢慢成為你的。</p>
      </aside>
    </section>

    <section class="practice-layout" aria-label="開始練習">
      <div class="mode-grid">
        <button class="mode-card sound" data-start-mode="sound">
          <span class="mode-icon">音</span>
          <h2>考我字音</h2>
          <p>看詞語，輸入目標字的注音或漢語拼音。四種寫法都能判讀。</p>
          <span class="mode-start">開始練習 <b>→</b></span>
          <span class="mode-number">ㄅ</span>
        </button>
        <button class="mode-card form" data-start-mode="form">
          <span class="mode-icon">形</span>
          <h2>考我字形</h2>
          <p>看詞語和注音，把缺少的那個正確國字寫回來。</p>
          <span class="mode-start">開始練習 <b>→</b></span>
          <span class="mode-number">字</span>
        </button>
      </div>

      <aside class="setup-card">
        <h3>這回想怎麼練？</h3>
        <p>先選範圍，再按左邊的練習卡。</p>
        <div class="field">
          <label for="setup-year">題庫年度</label>
          <select id="setup-year">
            <option value="all">全部年度</option>
            ${years.map((year) => `<option value="${year}">民國 ${year} 年</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="setup-level">組別</label>
          <select id="setup-level">
            <option value="all">國小＋國中</option>
            <option value="elementary">國小學生組</option>
            <option value="junior">國中學生組</option>
          </select>
        </div>
        <div class="field">
          <label for="setup-count">題數</label>
          <select id="setup-count">
            <option value="10">10 題・輕鬆暖身</option>
            <option value="20" selected>20 題・標準練習</option>
            <option value="50">50 題・完整挑戰</option>
            <option value="100">100 題・競賽模擬</option>
          </select>
        </div>
        <div class="home-stats">
          <div><b>${current.today}</b><span>今日練習</span></div>
          <div><b>${current.accuracy}%</b><span>累積正確率</span></div>
          <div><b>${current.wrong}</b><span>錯題待複習</span></div>
        </div>
      </aside>
    </section>
  `;

  app.querySelectorAll("[data-start-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      const filters = {
        mode: button.dataset.startMode,
        year: document.querySelector("#setup-year").value,
        level: document.querySelector("#setup-level").value,
        count: Number(document.querySelector("#setup-count").value),
      };
      startQuiz(filters);
    });
  });
}

function startQuiz({ mode, year = "all", level = "all", count = 20, ids }) {
  let pool = QUESTIONS.filter((question) => question.m === mode);
  if (ids) {
    const allowed = new Set(ids);
    pool = pool.filter((question) => allowed.has(question.id));
  }
  if (year !== "all") {
    pool = pool.filter((question) => question.y === Number(year));
  }
  if (level !== "all") {
    pool = pool.filter((question) => question.l === level);
  }
  const selected = shuffle(pool).slice(0, Math.min(count, pool.length));
  if (!selected.length) return;
  quiz = {
    items: selected,
    index: 0,
    correct: 0,
    wrong: 0,
    results: Array(selected.length).fill(null),
    startedAt: new Date().toISOString(),
    mode,
  };
  view = "quiz";
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

const accentMap = {
  ā: ["a", 1],
  á: ["a", 2],
  ǎ: ["a", 3],
  à: ["a", 4],
  ē: ["e", 1],
  é: ["e", 2],
  ě: ["e", 3],
  è: ["e", 4],
  ī: ["i", 1],
  í: ["i", 2],
  ǐ: ["i", 3],
  ì: ["i", 4],
  ō: ["o", 1],
  ó: ["o", 2],
  ǒ: ["o", 3],
  ò: ["o", 4],
  ū: ["u", 1],
  ú: ["u", 2],
  ǔ: ["u", 3],
  ù: ["u", 4],
  ǖ: ["v", 1],
  ǘ: ["v", 2],
  ǚ: ["v", 3],
  ǜ: ["v", 4],
  ü: ["v", null],
};

function normalizePinyin(value) {
  let tone = null;
  let output = "";
  for (const char of value.toLowerCase()) {
    if (accentMap[char]) {
      output += accentMap[char][0];
      tone = accentMap[char][1] ?? tone;
    } else {
      output += char;
    }
  }
  const numeric = output.match(/([0-5])$/);
  if (numeric) {
    tone = Number(numeric[1]) === 5 ? 0 : Number(numeric[1]);
    output = output.slice(0, -1);
  }
  output = output.replaceAll("u:", "v").replaceAll("ü", "v");
  if (tone === null) tone = 1;
  return `${output}${tone}`;
}

function normalizeBopomofo(value) {
  const toneMarks = { "ˊ": 2, "ˇ": 3, "ˋ": 4, "˙": 0 };
  let tone = null;
  let output = "";
  for (const char of value) {
    if (toneMarks[char] !== undefined) {
      tone = toneMarks[char];
    } else if (/[0-5]/.test(char)) {
      tone = Number(char) === 5 ? 0 : Number(char);
    } else {
      output += char;
    }
  }
  if (tone === null) tone = 1;
  return `${output}${tone}`;
}

function isCorrectSound(input, question) {
  const cleaned = input.trim().replace(/\s+/g, "");
  if (!cleaned) return false;
  if (/[\u3105-\u3129]/.test(cleaned)) {
    return normalizeBopomofo(cleaned) === normalizeBopomofo(question.z);
  }
  return normalizePinyin(cleaned) === normalizePinyin(question.p);
}

function recordAnswer(question, correct) {
  const record = progress.answers[question.id] || {
    attempts: 0,
    correct: 0,
    wrong: 0,
    firstLearned: null,
    last: null,
  };
  record.attempts += 1;
  record.correct += correct ? 1 : 0;
  record.wrong += correct ? 0 : 1;
  record.firstLearned ||= new Date().toISOString();
  record.last = new Date().toISOString();
  progress.answers[question.id] = record;
  saveProgress();
}

function renderQuiz() {
  if (!quiz) return setView("home");
  if (quiz.index >= quiz.items.length) return renderResult();
  const question = quiz.items[quiz.index];
  const isSound = question.m === "sound";
  const result = quiz.results[quiz.index];
  const answered = Boolean(result);
  const percent = Math.round((quiz.index / quiz.items.length) * 100);
  app.innerHTML = `
    <section class="quiz-shell">
      <div class="quiz-top">
        <button class="quiz-close" id="quit-quiz" aria-label="離開測驗">×</button>
        <div class="progress-track" aria-label="測驗進度">
          <div class="progress-fill" style="width:${percent}%"></div>
        </div>
        <span class="quiz-count">${quiz.index + 1} / ${quiz.items.length}</span>
      </div>
      <article class="quiz-card">
        <div class="source-label">
          <span>${question.y} 年・${levelName(question.l)}・${modeName(question.m)}</span>
          <span>原題第 ${question.n} 題</span>
        </div>
        <p class="quiz-instruction">
          ${
            isSound
              ? `請輸入「${escapeHTML(question.t)}」的讀音`
              : "請依照注音，寫出正確國字"
          }
        </p>
        <h1 class="quiz-phrase">${renderHighlighted(question, !isSound)}</h1>
        <form id="answer-form">
          <div class="answer-row">
            <input
              class="answer-input"
              id="answer-input"
              aria-label="你的答案"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              placeholder="${isSound ? "例如：tong2、ㄊㄨㄥˊ 或 tóng" : "輸入一個國字"}"
              maxlength="${isSound ? 16 : 4}"
              value="${escapeHTML(result?.response || "")}"
              ${answered ? "disabled" : ""}
            />
            <button class="button primary" type="submit" ${answered ? "disabled" : ""}>確認答案</button>
          </div>
          <p class="answer-hint">
            ${isSound ? "可用拼音數字、注音數字、注音聲調或拼音聲調。" : "請輸入正體字。"}
            <span class="swipe-hint">右滑上一題・左滑下一題</span>
          </p>
        </form>
        <div id="feedback-area">
          ${answered ? feedbackHTML(question, result) : ""}
        </div>
        <div class="quiz-actions">
          <div class="quiz-action-group">
            ${
              quiz.index > 0
                ? '<button class="text-button" id="previous-question">← 上一題</button>'
                : ""
            }
            <button class="text-button" id="dont-know" ${answered ? "disabled" : ""}>我不會，顯示答案</button>
          </div>
          ${
            answered
              ? `<button class="button primary" id="next-question">${quiz.index + 1 === quiz.items.length ? "看結果" : "下一題"} →</button>`
              : "<span></span>"
          }
        </div>
      </article>
    </section>
  `;

  document.querySelector("#quit-quiz").addEventListener("click", () => {
    if (confirm("要先離開這次練習嗎？目前進度仍會保留。")) setView("home");
  });
  document.querySelector("#answer-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (answered) return;
    const input = document.querySelector("#answer-input").value;
    if (!input.trim()) {
      document.querySelector("#answer-input").focus();
      return;
    }
    const correct = isSound
      ? isCorrectSound(input, question)
      : input.trim() === question.t;
    gradeQuestion(correct, input.trim());
  });
  document.querySelector("#dont-know").addEventListener("click", () => {
    if (!answered) gradeQuestion(false, "");
  });
  document
    .querySelector("#previous-question")
    ?.addEventListener("click", previousQuestion);
  document
    .querySelector("#next-question")
    ?.addEventListener("click", () => nextQuestion());
  attachQuizSwipe(document.querySelector(".quiz-card"));
  const touchFirst = window.matchMedia?.("(pointer: coarse)").matches;
  if (!answered && !touchFirst) document.querySelector("#answer-input").focus();
}

function gradeQuestion(correct, response, { shouldRender = true } = {}) {
  if (quiz.results[quiz.index]) return;
  const question = quiz.items[quiz.index];
  quiz.results[quiz.index] = { correct, response };
  quiz.correct += correct ? 1 : 0;
  quiz.wrong += correct ? 0 : 1;
  recordAnswer(question, correct);
  if (shouldRender) renderQuiz();
}

function feedbackHTML(question, result) {
  if (result.correct) {
    return `
      <div class="feedback correct">
        <span class="feedback-mark"><span>✓</span></span>
        <div><strong>答對了！</strong><small>${question.t}・${question.z}・${question.p}</small></div>
      </div>
    `;
  }
  const answer =
    question.m === "sound"
      ? `${question.z}（${question.p}）`
      : `${question.t}（${question.z}）`;
  return `
    <div class="feedback wrong">
      <span class="feedback-mark"><span>×</span></span>
      <div><strong>這題先收進錯題本</strong><small>正確答案：${escapeHTML(answer)}</small></div>
    </div>
  `;
}

function nextQuestion({ skipUnanswered = false } = {}) {
  if (!quiz.results[quiz.index]) {
    if (!skipUnanswered) return;
    gradeQuestion(false, "", { shouldRender: false });
  }
  if (quiz.index + 1 >= quiz.items.length) {
    renderResult();
    return;
  }
  quiz.index += 1;
  renderQuiz();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function previousQuestion() {
  if (!quiz || quiz.index === 0) return;
  quiz.index -= 1;
  renderQuiz();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function attachQuizSwipe(card) {
  if (!card) return;
  let start = null;
  card.addEventListener(
    "touchstart",
    (event) => {
      if (
        event.touches.length !== 1 ||
        event.target.closest("input, button, select, textarea")
      ) {
        start = null;
        return;
      }
      const touch = event.touches[0];
      start = {
        x: touch.clientX,
        y: touch.clientY,
        time: Date.now(),
      };
    },
    { passive: true },
  );
  card.addEventListener(
    "touchend",
    (event) => {
      if (!start || event.changedTouches.length !== 1) return;
      const touch = event.changedTouches[0];
      const deltaX = touch.clientX - start.x;
      const deltaY = touch.clientY - start.y;
      const elapsed = Date.now() - start.time;
      start = null;
      if (
        elapsed > 900 ||
        Math.abs(deltaX) < 55 ||
        Math.abs(deltaX) < Math.abs(deltaY) * 1.25
      ) {
        return;
      }
      if (deltaX < 0) {
        nextQuestion({ skipUnanswered: true });
      } else {
        previousQuestion();
      }
    },
    { passive: true },
  );
  card.addEventListener(
    "touchcancel",
    () => {
      start = null;
    },
    { passive: true },
  );
}

function renderResult() {
  const percentage = Math.round((quiz.correct / quiz.items.length) * 100);
  if (!quiz.saved) {
    progress.sessions.unshift({
      date: new Date().toISOString(),
      mode: quiz.mode,
      total: quiz.items.length,
      correct: quiz.correct,
      wrong: quiz.wrong,
    });
    progress.sessions = progress.sessions.slice(0, 100);
    quiz.saved = true;
    saveProgress();
  }
  app.innerHTML = `
    <section class="quiz-shell">
      <div class="result-card">
        <div class="result-score">${percentage}%</div>
        <p class="eyebrow">本次練習完成</p>
        <h1>${percentage >= 90 ? "字字清楚，漂亮！" : percentage >= 70 ? "很穩，再走一小段。" : "錯過的字，正好值得再見。"}</h1>
        <p>答對 ${quiz.correct} 題，答錯 ${quiz.wrong} 題。紀錄已存入你的學習簿。</p>
        <div class="result-actions">
          <button class="button ghost" id="result-home">回到首頁</button>
          <button class="button primary" id="retry-quiz">再練一次</button>
        </div>
      </div>
    </section>
  `;
  document.querySelector("#result-home").addEventListener("click", () => setView("home"));
  document.querySelector("#retry-quiz").addEventListener("click", () => {
    startQuiz({ mode: quiz.mode, count: quiz.items.length });
  });
}

function filteredQuestions() {
  const search = listFilters.search.trim().toLowerCase();
  return QUESTIONS.filter((question) => {
    if (listFilters.mode !== "all" && question.m !== listFilters.mode) return false;
    if (listFilters.year !== "all" && question.y !== Number(listFilters.year)) return false;
    if (listFilters.level !== "all" && question.l !== listFilters.level) return false;
    if (
      search &&
      !`${question.q}${question.t}${question.z}${question.p}`.toLowerCase().includes(search)
    ) {
      return false;
    }
    return true;
  });
}

function renderLearn() {
  const filtered = filteredQuestions();
  const visible = filtered.slice(0, (listPage + 1) * PAGE_SIZE);
  const years = [...new Set(QUESTIONS.map((question) => question.y))];
  app.innerHTML = `
    <section>
      <header class="section-title">
        <div>
          <p class="eyebrow">把遇見過的字放在一起</p>
          <h1>學習簿</h1>
          <p>搜尋詞語、注音或拼音。綠底表示你已經在測驗裡遇過它。</p>
        </div>
      </header>
      <div class="toolbar">
        <div class="search-wrap">
          <input class="search-input" id="learn-search" placeholder="搜尋：古剎、ㄔㄚˋ、cha4…" value="${escapeHTML(listFilters.search)}" />
        </div>
        <select class="chip-select" id="learn-mode">
          <option value="all">字音＋字形</option>
          <option value="sound" ${listFilters.mode === "sound" ? "selected" : ""}>字音題</option>
          <option value="form" ${listFilters.mode === "form" ? "selected" : ""}>字形題</option>
        </select>
        <select class="chip-select" id="learn-level">
          <option value="all">全部組別</option>
          <option value="elementary" ${listFilters.level === "elementary" ? "selected" : ""}>國小組</option>
          <option value="junior" ${listFilters.level === "junior" ? "selected" : ""}>國中組</option>
        </select>
        <select class="chip-select" id="learn-year">
          <option value="all">全部年度</option>
          ${years.map((year) => `<option value="${year}" ${String(year) === listFilters.year ? "selected" : ""}>${year} 年</option>`).join("")}
        </select>
      </div>
      ${
        visible.length
          ? `<div class="word-grid">${visible.map(wordCardHTML).join("")}</div>
             ${visible.length < filtered.length ? `<div style="text-align:center;margin-top:24px"><button class="button ghost" id="load-more">再看 ${Math.min(PAGE_SIZE, filtered.length - visible.length)} 個</button></div>` : ""}`
          : emptyStateHTML("找不到這個字詞", "換一個關鍵字或篩選條件試試看。")
      }
    </section>
  `;
  const refresh = () => {
    listFilters = {
      search: document.querySelector("#learn-search").value,
      mode: document.querySelector("#learn-mode").value,
      level: document.querySelector("#learn-level").value,
      year: document.querySelector("#learn-year").value,
    };
    listPage = 0;
    renderLearn();
  };
  document.querySelector("#learn-search").addEventListener("input", refresh);
  ["#learn-mode", "#learn-level", "#learn-year"].forEach((selector) => {
    document.querySelector(selector).addEventListener("change", refresh);
  });
  document.querySelector("#load-more")?.addEventListener("click", () => {
    listPage += 1;
    renderLearn();
  });
}

function wordCardHTML(question) {
  const learned = progress.answers[question.id]?.attempts > 0;
  return `
    <article class="word-card ${learned ? "is-learned" : ""}">
      <span class="tag">${question.y}・${modeName(question.m)}</span>
      <h3>${renderHighlighted(question)}</h3>
      <div class="reading">${question.z} ・ ${question.p}</div>
      <span class="meta">${learned ? "✓ 已學習" : levelName(question.l)}</span>
    </article>
  `;
}

function emptyStateHTML(title, copy) {
  return `
    <div class="empty-state">
      <span class="empty-mark">字</span>
      <h2>${title}</h2>
      <p>${copy}</p>
      <button class="button primary" data-view-target="home">開始練習</button>
    </div>
  `;
}

function renderWrong() {
  const rows = QUESTIONS.map((question) => ({
    question,
    record: progress.answers[question.id],
  }))
    .filter(({ record }) => record?.wrong > 0)
    .sort((a, b) => b.record.wrong - a.record.wrong || b.record.last.localeCompare(a.record.last));

  app.innerHTML = `
    <section>
      <header class="section-title">
        <div>
          <p class="eyebrow">錯誤不是污點，是路標</p>
          <h1>錯題本</h1>
          <p>每次答錯都會自動留下來；重練時會優先從這裡抽題。</p>
        </div>
        ${rows.length ? '<button class="button secondary" id="practice-wrong">練習錯題</button>' : ""}
      </header>
      ${
        rows.length
          ? `<div class="wrong-list">${rows.map(wrongRowHTML).join("")}</div>`
          : emptyStateHTML("錯題本還是空的", "先做幾題，這裡會替你記住容易弄混的字。")
      }
    </section>
  `;
  document.querySelector("#practice-wrong")?.addEventListener("click", () => {
    const modeCounts = rows.reduce(
      (counts, row) => {
        counts[row.question.m] += 1;
        return counts;
      },
      { sound: 0, form: 0 },
    );
    const mode = modeCounts.sound >= modeCounts.form ? "sound" : "form";
    const ids = rows
      .filter((row) => row.question.m === mode)
      .map((row) => row.question.id);
    startQuiz({ mode, ids, count: Math.min(20, ids.length) });
  });
}

function wrongRowHTML({ question, record }) {
  const date = new Intl.DateTimeFormat("zh-TW", {
    month: "short",
    day: "numeric",
  }).format(new Date(record.last));
  return `
    <article class="wrong-row">
      <div class="wrong-word">
        <strong>${renderHighlighted(question)}</strong>
        <span>${question.z}・${question.p}・${levelName(question.l)}</span>
      </div>
      <span class="wrong-time">最近：${date}</span>
      <span class="wrong-count">×${record.wrong}</span>
    </article>
  `;
}

function renderHistory() {
  const current = stats();
  app.innerHTML = `
    <section>
      <header class="section-title">
        <div>
          <p class="eyebrow">每一小步，都算數</p>
          <h1>學習紀錄</h1>
          <p>已學 ${current.learned} 個字詞，累積正確率 ${current.accuracy}%。</p>
        </div>
      </header>
      <div class="history-layout">
        <div class="panel history-panel">
          <h2>最近練習</h2>
          ${
            progress.sessions.length
              ? `<div class="history-list">${progress.sessions.map(historyRowHTML).join("")}</div>`
              : `<p style="color:var(--ink-soft)">完成一次測驗後，紀錄會出現在這裡。</p>`
          }
        </div>
        <aside class="panel data-card">
          <h2>資料管理</h2>
          <p>所有紀錄只存在這台裝置的瀏覽器中，不會上傳。清除後無法復原。</p>
          <button class="button ghost" id="open-delete">清除所有紀錄</button>
        </aside>
      </div>
    </section>
  `;
  document.querySelector("#open-delete").addEventListener("click", () => {
    deleteInput.value = "";
    deleteSubmit.disabled = true;
    deleteDialog.showModal();
    setTimeout(() => deleteInput.focus(), 50);
  });
}

function historyRowHTML(session) {
  const date = new Intl.DateTimeFormat("zh-TW", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(session.date));
  const score = Math.round((session.correct / session.total) * 100);
  return `
    <article class="history-row">
      <span class="history-date">${date}</span>
      <div>${modeName(session.mode)}練習<small>${session.total} 題・答對 ${session.correct} 題</small></div>
      <span class="history-score">${score}%</span>
    </article>
  `;
}

function render() {
  updateHeader();
  if (view === "home") renderHome();
  if (view === "quiz") renderQuiz();
  if (view === "learn") renderLearn();
  if (view === "wrong") renderWrong();
  if (view === "history") renderHistory();
  app.querySelectorAll("[data-view-target]").forEach((button) => {
    button.addEventListener("click", () => setView(button.dataset.viewTarget));
  });
}

document.querySelectorAll("[data-view-target]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.viewTarget));
});

deleteInput.addEventListener("input", () => {
  deleteSubmit.disabled = deleteInput.value.trim() !== "刪除";
});

document.querySelector("#delete-form").addEventListener("submit", (event) => {
  if (event.submitter?.value !== "confirm") return;
  event.preventDefault();
  if (deleteInput.value.trim() !== "刪除") return;
  localStorage.removeItem(STORAGE_KEY);
  progress = emptyProgress();
  deleteDialog.close();
  setView("home");
});

window.addEventListener("keydown", (event) => {
  if (
    view === "quiz" &&
    quiz?.results?.[quiz.index] &&
    event.key === "Enter"
  ) {
    event.preventDefault();
    nextQuestion();
  }
});

render();
