const fileInput = document.querySelector("#bgg-file");
const gamesInput = document.querySelector("#games-file");
const statusNode = document.querySelector("#upload-status");
const unmatchedNode = document.querySelector("#unmatched-list");
const summaryNode = document.querySelector("#match-summary");
let collection = null;
let sourceRows = [];
let byId = new Map();
let byName = new Map();
let matched = new Map();

const normalize = value => String(value || "")
  .normalize("NFKC").toLocaleLowerCase("en")
  .replace(/&/g, "and").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function status(message, kind) {
  statusNode.textContent = message;
  statusNode.className = "status" + (kind ? " " + kind : "");
}

function* csvRows(text) {
  let row = [], value = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === "," && !quoted) {
      row.push(value); value = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(value); value = "";
      if (row.some(cell => cell.trim())) yield row;
      row = [];
    } else value += ch;
  }
  if (quoted) throw new Error("CSV의 인용부호가 닫히지 않았습니다.");
  row.push(value);
  if (row.some(cell => cell.trim())) yield row;
}

function parseRanks(text) {
  const iterator = csvRows(text.replace(/^\uFEFF/, ""));
  const first = iterator.next();
  if (first.done) throw new Error("CSV가 비어 있습니다.");
  const headers = first.value.map(value => normalize(value).replace(/ /g, ""));
  const column = names => names.map(name => headers.indexOf(name)).find(index => index !== -1) ?? -1;
  const idAt = column(["id", "gameid", "objectid"]);
  const nameAt = column(["name", "title"]);
  const averageAt = column(["average", "avgrating", "averagerating"]);
  const rankAt = column(["rank"]);
  const yearAt = column(["yearpublished", "year"]);
  if (idAt < 0 || nameAt < 0 || averageAt < 0 || rankAt < 0) throw new Error("BGG CSV에서 id, name, average, rank 열을 찾지 못했습니다. 파일을 확인해 주세요.");
  const result = [];
  for (const values of iterator) {
    const id = Number(values[idAt]);
    const average = Number(values[averageAt]);
    const parsedRank = Number(values[rankAt]);
    if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(average) || average <= 0) continue;
    result.push({
      id,
      name: values[nameAt]?.trim() || "",
      year: yearAt >= 0 ? Number(values[yearAt]) || null : null,
      average,
      rank: Number.isInteger(parsedRank) && parsedRank > 0 ? parsedRank : null
    });
  }
  if (!result.length) throw new Error("읽을 수 있는 게임 평점이 없습니다.");
  return result;
}

async function unzipCSV(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("ZIP 중앙 디렉터리를 찾지 못했습니다.");
  let offset = view.getUint32(end + 16, true);
  const entries = view.getUint16(end + 10, true);
  for (let i = 0; i < entries; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error("ZIP 형식을 읽을 수 없습니다.");
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const expandedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(bytes.slice(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;
    if (!name.toLowerCase().endsWith(".csv")) continue;
    if (expandedSize > 250_000_000 || compressedSize > 150_000_000) throw new Error("CSV 파일이 너무 큽니다.");
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("ZIP 내부 파일을 찾지 못했습니다.");
    const dataOffset = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
    const data = bytes.slice(dataOffset, dataOffset + compressedSize);
    if (data.length !== compressedSize) throw new Error("ZIP 내용이 완전하지 않습니다.");
    if (method === 0) return new TextDecoder("utf-8").decode(data);
    if (method !== 8 || typeof DecompressionStream === "undefined") throw new Error("이 브라우저는 ZIP 압축 해제를 지원하지 않습니다. ZIP에서 CSV를 꺼내 선택해 주세요.");
    try {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return await new Response(stream).text();
    } catch {
      throw new Error("ZIP 압축을 풀지 못했습니다. ZIP에서 CSV를 꺼내 선택해 주세요.");
    }
  }
  throw new Error("ZIP 안에 CSV 파일이 없습니다.");
}

function exactMatch(game) {
  if (game.bggId && byId.has(Number(game.bggId))) return byId.get(Number(game.bggId));
  const key = normalize(game.bggName || game.title);
  const found = byName.get(key) || [];
  const sameYear = found.filter(row => row.year === game.year);
  if (sameYear.length === 1) return sameYear[0];
  if (found.length === 1 && (!game.year || !found[0].year || Math.abs(found[0].year - game.year) <= 1)) return found[0];
  return null;
}

function candidateText(row) {
  return row.name + " (" + (row.year || "연도 없음") + ") · BGG " + row.average.toFixed(1) + " · ID " + row.id;
}

function candidates(query, game) {
  const id = Number(query);
  if (Number.isInteger(id) && byId.has(id)) return [byId.get(id)];
  const key = normalize(query);
  if (key.length < 2) return [];
  return sourceRows.filter(row => normalize(row.name).includes(key))
    .sort((a, b) => {
      const aPrefix = normalize(a.name).startsWith(key) ? 0 : 1;
      const bPrefix = normalize(b.name).startsWith(key) ? 0 : 1;
      const aYear = Math.abs((a.year || 0) - (game.year || 0));
      const bYear = Math.abs((b.year || 0) - (game.year || 0));
      return aPrefix - bPrefix || aYear - bYear || a.name.localeCompare(b.name);
    }).slice(0, 8);
}

function refreshSummary() {
  const total = collection.games.filter(game => game.status === "owned").length;
  summaryNode.textContent = total + "개 보유 게임 중 " + matched.size + "개 연결 · " + (total - matched.size) + "개 확인 필요";
}

function renderUnmatched() {
  unmatchedNode.replaceChildren();
  for (const game of collection.games.filter(game => game.status === "owned" && !matched.has(game.id))) {
    const row = document.createElement("div");
    row.className = "unmatched-row";
    const label = document.createElement("div");
    const name = document.createElement("div");
    name.className = "unmatched-name";
    name.textContent = game.title;
    const hint = document.createElement("div");
    hint.className = "unmatched-hint";
    hint.textContent = (game.year || "연도 미상") + " · 기존 BGG " + (game.ratings?.bgg ?? "—");
    label.append(name, hint);
    const picker = document.createElement("div");
    const input = document.createElement("input");
    input.type = "search";
    input.className = "candidate-search";
    input.placeholder = "영문 이름 또는 BGG ID";
    input.setAttribute("aria-label", game.title + " BGG 게임 찾기");
    const results = document.createElement("div");
    results.className = "candidate-results";
    let debounce;
    input.addEventListener("input", () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        results.replaceChildren();
        for (const candidate of candidates(input.value, game)) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "candidate-button";
          button.textContent = candidateText(candidate);
          button.addEventListener("click", () => {
            matched.set(game.id, candidate);
            refreshSummary();
            const chosen = document.createElement("div");
            chosen.className = "chosen-candidate";
            chosen.textContent = "연결됨 · " + candidateText(candidate);
            const undo = document.createElement("button");
            undo.type = "button";
            undo.textContent = "변경";
            undo.addEventListener("click", () => {
              matched.delete(game.id);
              refreshSummary();
              picker.replaceChildren(input, results);
              input.focus();
            });
            chosen.append(undo);
            picker.replaceChildren(chosen);
          });
          results.append(button);
        }
        if (!results.childElementCount && input.value.trim()) {
          const empty = document.createElement("span");
          empty.className = "unmatched-hint";
          empty.textContent = "검색 결과가 없습니다. 영문 이름이나 숫자 ID를 확인해 주세요.";
          results.append(empty);
        }
      }, 140);
    });
    picker.append(input, results);
    row.append(label, picker);
    unmatchedNode.append(row);
  }
  if (!unmatchedNode.childElementCount) {
    const note = document.createElement("p");
    note.textContent = "모든 게임이 연결됐어요. 바로 다운로드할 수 있습니다.";
    unmatchedNode.append(note);
  }
  refreshSummary();
}

async function processFiles() {
  if (!fileInput.files?.[0]) return;
  status("파일을 읽고 게임을 연결하는 중…");
  try {
    if (!collection) {
      try {
        const response = await fetch("./data/games.json");
        if (response.ok) collection = await response.json();
      } catch { /* file://에서는 사용자가 JSON을 선택합니다. */ }
    }
    if (!collection && gamesInput.files?.[0]) collection = JSON.parse(await gamesInput.files[0].text());
    if (!Array.isArray(collection?.games)) {
      status("게임 데이터가 필요합니다. 아래 ‘로컬 파일로 열었다면’을 펼쳐 data/games.json을 선택해 주세요.", "error");
      return;
    }
    const file = fileInput.files[0];
    const csv = file.name.toLowerCase().endsWith(".zip") ? await unzipCSV(file) : await file.text();
    sourceRows = parseRanks(csv);
    byId = new Map(sourceRows.map(row => [row.id, row]));
    byName = new Map();
    sourceRows.forEach(row => {
      const key = normalize(row.name);
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(row);
    });
    matched = new Map();
    for (const game of collection.games.filter(game => game.status === "owned")) {
      const row = exactMatch(game);
      if (row) matched.set(game.id, row);
    }
    renderUnmatched();
    document.querySelector("#review-panel").hidden = false;
    document.querySelector("#download-panel").hidden = false;
    status("BGG 평점 " + sourceRows.length.toLocaleString("ko-KR") + "개를 읽었습니다.", "success");
  } catch (error) {
    console.error(error);
    status(error.message || "파일을 읽지 못했습니다.", "error");
  }
}

document.querySelector("#download-button").addEventListener("click", () => {
  const copy = JSON.parse(JSON.stringify(collection));
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  copy.updated = today;
  for (const game of copy.games) {
    const row = matched.get(game.id);
    if (!row) continue;
    game.bggId = row.id;
    game.ratings ||= {};
    game.ratings.bgg = row.average;
    game.ratings.bggRank = row.rank;
    game.ratings.bggUpdatedAt = today;
  }
  const blob = new Blob([JSON.stringify(copy, null, 2) + "\n"], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "games.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

fileInput.addEventListener("change", processFiles);
gamesInput.addEventListener("change", () => {
  collection = null;
  processFiles();
});
