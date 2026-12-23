const grid = document.querySelector("#game-grid");
const dialog = document.querySelector("#game-dialog");
const dialogContent = document.querySelector("#dialog-content");
const controls = {
  search: document.querySelector("#search"),
  players: document.querySelector("#players"),
  difficulty: document.querySelector("#difficulty"),
  genre: document.querySelector("#genre"),
  mechanic: document.querySelector("#mechanic"),
  sort: document.querySelector("#sort")
};
let games = [];
let visibleGames = [];

function element(tag, className, textValue) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textValue !== undefined && textValue !== null) node.textContent = String(textValue);
  return node;
}

function coverFor(game, extraClass) {
  const cover = element("div", "cover variant-" + (hash(game.id) % 6) + (extraClass ? " " + extraClass : ""));
  const art = element("img", "cover-art");
  art.src = "./images/cover-default.svg";
  art.alt = "";
  cover.append(art);
  if (game.availability === "preordered") cover.append(element("span", "preorder-badge", "예구 · 도착 전"));
  if (game.cover) {
    const backdrop = element("img", "cover-backdrop");
    backdrop.alt = "";
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.src = game.cover;
    cover.append(backdrop);
    const img = element("img", "cover-image");
    img.alt = "";
    img.loading = "lazy";
    img.addEventListener("load", () => cover.classList.add("has-image"));
    img.addEventListener("error", () => { backdrop.remove(); img.remove(); });
    img.src = game.cover;
    cover.append(img);
  }
  return cover;
}

function hash(value) {
  let number = 0;
  for (const character of value) number = (number * 31 + character.codePointAt(0)) >>> 0;
  return number;
}

function playerLabel(game, detailed = false) {
  const supported = game.players?.supported;
  if (Array.isArray(supported) && supported.length) {
    const contiguous = supported.every((count, index) => index === 0 || count === supported[index - 1] + 1);
    if (!contiguous) return detailed ? supported.map(count => count + "명").join(" 또는 ") : supported.join("·") + "명";
  }
  const min = game.players?.min;
  const max = game.players?.max;
  if (!min || !max) return "인원 정보 없음";
  return min === max ? min + "명" : min + "–" + max + "명";
}

function supportsPlayerCount(game, people) {
  if (!people) return true;
  const supported = game.players?.supported;
  if (Array.isArray(supported) && supported.length) return supported.includes(people);
  return game.players?.min <= people && people <= game.players?.max;
}

function ratingFor(game, className) {
  if (game.ratings?.bgg == null) return null;
  const rating = element("span", className);
  rating.setAttribute("role", "img");
  rating.setAttribute("aria-label", "BGG 평점 " + game.ratings.bgg.toFixed(1) + "점, 10점 만점");
  const star = element("span", "rating-star", "★");
  star.setAttribute("aria-hidden", "true");
  rating.append(star, element("strong", "", game.ratings.bgg.toFixed(1)));
  return rating;
}

function topRank(game) {
  const rank = game.ratings?.bggRank;
  return Number.isInteger(rank) && rank >= 1 && rank <= 200 ? rank : null;
}

function expansionCount(game) {
  return (game.expansions || []).reduce((total, expansion) => total + (expansion.quantity || 1), 0);
}

function rankChip(game, detail = false) {
  const chip = element("span", detail ? "detail-rank-chip" : "card-rank-chip", "#" + topRank(game));
  chip.setAttribute("aria-label", "BGG 전체 순위 " + topRank(game) + "위");
  chip.title = "BGG 전체 순위 " + topRank(game) + "위 · " + (game.ratings?.bggUpdatedAt || "갱신일 미상") + " 기준";
  return chip;
}

function cardSpec(label, value) {
  const spec = element("span", "card-spec");
  spec.append(element("small", "", label), element("strong", "", value));
  return spec;
}

function cardFor(game) {
  const card = element("article", "game-card");
  const button = element("button", "card-button");
  button.type = "button";
  button.setAttribute("aria-label", game.title + " 상세 보기");
  button.append(coverFor(game));
  const body = element("div", "card-body");
  const topline = element("div", "card-topline");
  topline.append(element("span", "card-year", game.year || "연도 미상"));
  if (topRank(game)) topline.append(rankChip(game));
  const rating = ratingFor(game, "card-rating");
  if (rating) topline.append(rating);
  body.append(topline);
  body.append(element("h3", "card-title", game.title));
  const labels = element("div", "card-labels");
  if (game.genre) labels.append(element("span", "card-genre", game.genre));
  if (expansionCount(game)) labels.append(element("span", "card-expansion-indicator", "확장 " + expansionCount(game)));
  body.append(labels);
  const specs = element("div", "card-specs");
  specs.append(cardSpec("인원", playerLabel(game)));
  if (game.weight != null) specs.append(cardSpec("난이도", game.weight.toFixed(2)));
  body.append(specs);
  button.append(body);
  button.addEventListener("click", () => openDetails(game));
  card.append(button);
  return card;
}

function appendFact(list, term, description) {
  const wrapper = element("div");
  wrapper.append(element("dt", "", term), element("dd", "", description));
  list.append(wrapper);
}

function appendSection(parent, title, content, pending) {
  const section = element("section", "detail-section");
  section.append(element("h3", "", title), element("p", pending ? "pending-note" : "", content));
  parent.append(section);
}

function appendExpansions(parent, game) {
  if (!game.expansions?.length) return;
  const section = element("section", "detail-expansions");
  const heading = element("h3", "", "보유 확장");
  heading.append(element("span", "expansion-count", expansionCount(game) + "종"));
  const list = element("ul", "expansion-list");
  game.expansions.forEach(expansion => {
    const item = element("li", "expansion-item");
    item.append(element("span", "expansion-name", expansion.name));
    if (expansion.availability === "preordered") item.append(element("span", "expansion-status", "예구 · 도착 전"));
    list.append(item);
  });
  section.append(heading, list);
  parent.append(section);
}

function openDetails(game) {
  dialogContent.replaceChildren();
  const media = element("div", "detail-media");
  media.append(coverFor(game, "detail-cover"));
  dialogContent.append(media);
  const content = element("div", "detail-content");
  const headingMeta = element("div", "detail-heading-meta");
  headingMeta.append(element("span", "detail-kicker", game.year || "연도 미상"));
  if (topRank(game)) headingMeta.append(rankChip(game, true));
  content.append(headingMeta);
  const title = element("h2", "", game.title);
  title.id = "dialog-title";
  content.append(title);
  if (game.bggName && game.bggName !== game.title) content.append(element("p", "detail-english", game.bggName));
  if (game.summary) content.append(element("p", "detail-summary", game.summary));
  const facts = element("dl", "detail-facts");
  appendFact(facts, "플레이 인원", playerLabel(game, true));
  appendFact(facts, "난이도 · 웨이트", game.weight == null ? "정보 없음" : game.weight.toFixed(2));
  if (game.playtime) appendFact(facts, "플레이 시간", (game.playtimeSource === "approximate" ? "약 " : "") + game.playtime + "분");
  content.append(facts);
  if (game.players?.note) appendSection(content, "인원별 플레이 방식", game.players.note);
  appendExpansions(content, game);
  if (game.ratings?.bgg != null || Number.isInteger(game.bggId)) {
    const sourceRow = element("div", "detail-source-row");
    const rating = ratingFor(game, "detail-rating");
    if (rating) sourceRow.append(rating);
    if (Number.isInteger(game.bggId)) {
      const source = element("a", "detail-source", "BGG에서 게임 정보 보기 ↗");
      source.href = "https://boardgamegeek.com/boardgame/" + game.bggId;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      sourceRow.append(source);
    }
    content.append(sourceRow);
  }
  if (game.genre || game.mechanics?.length) {
    const taxonomy = element("div", "detail-taxonomy");
    if (game.genre) taxonomy.append(element("span", "genre-tag", game.genre));
    (game.mechanics || []).forEach(mechanic => taxonomy.append(element("span", "mechanic-tag", mechanic)));
    content.append(taxonomy);
  }
  if (game.availability === "preordered") appendSection(content, "보유 상태", "구매 완료 · 실물 도착 전");
  if (game.players?.recommended?.length) appendSection(content, "추천 인원", game.players.recommended.join("명 · ") + "명");
  if (game.tags?.length) appendSection(content, "추가 키워드", game.tags.join(" · "));
  if (game.comment) appendSection(content, "플레이 코멘트", game.comment);
  dialogContent.append(content);
  dialog.showModal();
}

function difficultyMatches(weight, selection) {
  if (!selection) return true;
  if (weight == null) return false;
  if (selection === "light") return weight < 2;
  if (selection === "medium") return weight >= 2 && weight < 3;
  if (selection === "heavy") return weight >= 3 && weight < 4;
  return weight >= 4;
}

function ordered(list, sort) {
  const result = [...list];
  const titleOrder = (a, b) => a.title.localeCompare(b.title, "ko");
  if (sort === "name-desc") result.sort((a, b) => titleOrder(b, a));
  else if (sort === "weight-desc") result.sort((a, b) => (b.weight ?? -1) - (a.weight ?? -1) || titleOrder(a, b));
  else if (sort === "weight-asc") result.sort((a, b) => (a.weight ?? 99) - (b.weight ?? 99) || titleOrder(a, b));
  else if (sort === "bgg-desc") result.sort((a, b) => (b.ratings?.bgg ?? -1) - (a.ratings?.bgg ?? -1) || titleOrder(a, b));
  else if (sort === "year-desc") result.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || titleOrder(a, b));
  else if (sort === "year-asc") result.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || titleOrder(a, b));
  else result.sort(titleOrder);
  return result;
}

function render() {
  const query = controls.search.value.trim().normalize("NFC").toLocaleLowerCase("ko");
  const people = Number(controls.players.value);
  visibleGames = ordered(games.filter(game => {
    if (game.status !== "owned") return false;
    if (query && ![game.title, game.bggName].some(name => (name || "").normalize("NFC").toLocaleLowerCase("ko").includes(query))) return false;
    if (controls.genre.value && game.genre !== controls.genre.value) return false;
    if (controls.mechanic.value && !game.mechanics?.includes(controls.mechanic.value)) return false;
    if (!supportsPlayerCount(game, people)) return false;
    return difficultyMatches(game.weight, controls.difficulty.value);
  }), controls.sort.value);
  const fragment = document.createDocumentFragment();
  visibleGames.forEach(game => fragment.append(cardFor(game)));
  grid.replaceChildren(fragment);
  document.querySelector("#result-count").replaceChildren(
    document.createTextNode("조건에 맞는 게임 "),
    element("strong", "", visibleGames.length),
    document.createTextNode("개")
  );
  document.querySelector("#empty-state").hidden = visibleGames.length !== 0;
  document.querySelector("#random-button").disabled = visibleGames.length === 0;
  document.querySelector("#reset-button").hidden = !(query || people || controls.difficulty.value || controls.genre.value || controls.mechanic.value);
  document.querySelectorAll(".quick-option").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.players === controls.players.value)));
}

function reset() {
  controls.search.value = "";
  controls.players.value = "";
  controls.difficulty.value = "";
  controls.genre.value = "";
  controls.mechanic.value = "";
  render();
}

Object.values(controls).forEach(control => control.addEventListener(control === controls.search ? "input" : "change", render));
document.querySelectorAll(".view-button").forEach(button => button.addEventListener("click", () => {
  grid.classList.toggle("view-list", button.dataset.view === "list");
  document.querySelectorAll(".view-button").forEach(option => option.setAttribute("aria-pressed", String(option === button)));
}));
document.querySelectorAll(".quick-option").forEach(button => button.addEventListener("click", () => {
  controls.players.value = controls.players.value === button.dataset.players ? "" : button.dataset.players;
  render();
}));
document.querySelector("#reset-button").addEventListener("click", reset);
document.querySelector("#empty-reset").addEventListener("click", reset);
document.querySelector("#random-button").addEventListener("click", () => {
  if (visibleGames.length) openDetails(visibleGames[Math.floor(Math.random() * visibleGames.length)]);
});
document.querySelector("#dialog-close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", event => {
  if (event.target === dialog) dialog.close();
});

fetch("./data/games.json")
  .then(response => {
    if (!response.ok) throw new Error("게임 목록을 읽을 수 없습니다: " + response.status);
    return response.json();
  })
  .then(data => {
    if (!Array.isArray(data.games)) throw new Error("게임 목록의 형식이 올바르지 않습니다.");
    games = data.games;
    const genres = [...new Set(games.map(game => game.genre).filter(Boolean))].sort((a,b) => a.localeCompare(b,"ko"));
    const mechanics = [...new Set(games.flatMap(game => game.mechanics || []))].sort((a,b) => a.localeCompare(b,"ko"));
    for (const [control, values] of [[controls.genre, genres], [controls.mechanic, mechanics]]) {
      values.forEach(value => { const option = element("option", "", value); option.value = value; control.append(option); });
    }
    document.querySelector("#total-count").textContent = games.filter(game => game.status === "owned").length + "개 게임";
    render();
  })
  .catch(error => {
    console.error(error);
    document.querySelector("#result-count").textContent = "목록을 불러오지 못했어";
    document.querySelector("#random-button").disabled = true;
    document.querySelector("#load-error").hidden = false;
  });
