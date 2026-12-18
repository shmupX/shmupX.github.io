// The flipbook's few words, per language. Pictures carry the meaning; these
// are titles and one short line per page. The launcher's and editor's own
// labels (Games, eShop, PLACE, SAVE …) stay as the screens show them, so a
// new player matches the page to what they see.

export const LANGS = [
  ["en", "EN"],
  ["ja", "日本語"],
  ["es", "ES"],
  ["pt", "PT"],
  ["fr", "FR"],
  ["de", "DE"],
  ["ko", "한국어"],
  ["zh", "中文"],
];

const T = {
  en: {
    play: "Play",
    make: "Make",
    share: "Share",
    swipe: "Swipe",
    home: "Start here",
    playLine: "Move · Shoot · Survive",
    makeLine: "Pick · Tap · Save",
    draw: "Draw",
    music: "Music",
    shareLine: "Your game, your address",
    newGame: "new game",
    best: "Top score",
    together: "Play together",
    everywhere: "Everywhere",
    everyLine: "One game, every screen",
    more: "More",
    go: "Go!",
    next: "Next page",
    back: "Previous page",
  },
  ja: {
    play: "あそぶ",
    make: "つくる",
    share: "シェア",
    swipe: "スワイプ",
    home: "ここからスタート",
    playLine: "うごく・うつ・いきのこる",
    makeLine: "えらぶ・タップ・セーブ",
    draw: "えをかく",
    music: "おんがく",
    shareLine: "ゲームに自分のアドレス",
    newGame: "新しいゲーム",
    best: "ハイスコア",
    together: "いっしょにあそぶ",
    everywhere: "どこでも",
    everyLine: "ひとつのゲームを、すべての画面へ",
    more: "もっと",
    go: "GO!",
    next: "次のページ",
    back: "前のページ",
  },
  es: {
    play: "Jugar",
    make: "Crear",
    share: "Compartir",
    swipe: "Desliza",
    home: "Empieza aquí",
    playLine: "Muévete · Dispara · Sobrevive",
    makeLine: "Elige · Toca · Guarda",
    draw: "Dibujar",
    music: "Música",
    shareLine: "Tu juego, tu dirección",
    newGame: "juego nuevo",
    best: "Récord",
    together: "Jugar juntos",
    everywhere: "En todas partes",
    everyLine: "Un juego, todas las pantallas",
    more: "Más",
    go: "¡Vamos!",
    next: "Página siguiente",
    back: "Página anterior",
  },
  pt: {
    play: "Jogar",
    make: "Criar",
    share: "Compartilhar",
    swipe: "Deslize",
    home: "Comece aqui",
    playLine: "Mova · Atire · Sobreviva",
    makeLine: "Escolha · Toque · Salve",
    draw: "Desenhar",
    music: "Música",
    shareLine: "Seu jogo, seu endereço",
    newGame: "jogo novo",
    best: "Recorde",
    together: "Jogar juntos",
    everywhere: "Em todo lugar",
    everyLine: "Um jogo, todas as telas",
    more: "Mais",
    go: "Vai!",
    next: "Próxima página",
    back: "Página anterior",
  },
  fr: {
    play: "Jouer",
    make: "Créer",
    share: "Partager",
    swipe: "Glisse",
    home: "Commence ici",
    playLine: "Bouge · Tire · Survis",
    makeLine: "Choisis · Touche · Sauve",
    draw: "Dessiner",
    music: "Musique",
    shareLine: "Ton jeu, ton adresse",
    newGame: "nouveau jeu",
    best: "Record",
    together: "Jouer ensemble",
    everywhere: "Partout",
    everyLine: "Un jeu, tous les écrans",
    more: "Plus",
    go: "C'est parti !",
    next: "Page suivante",
    back: "Page précédente",
  },
  de: {
    play: "Spielen",
    make: "Bauen",
    share: "Teilen",
    swipe: "Wischen",
    home: "Hier starten",
    playLine: "Bewegen · Schießen · Überleben",
    makeLine: "Wählen · Tippen · Speichern",
    draw: "Zeichnen",
    music: "Musik",
    shareLine: "Dein Spiel, deine Adresse",
    newGame: "neues Spiel",
    best: "Highscore",
    together: "Zusammen spielen",
    everywhere: "Überall",
    everyLine: "Ein Spiel, jeder Bildschirm",
    more: "Mehr",
    go: "Los!",
    next: "Nächste Seite",
    back: "Vorige Seite",
  },
  ko: {
    play: "플레이",
    make: "만들기",
    share: "공유",
    swipe: "스와이프",
    home: "여기서 시작",
    playLine: "이동 · 발사 · 생존",
    makeLine: "선택 · 탭 · 저장",
    draw: "그리기",
    music: "음악",
    shareLine: "내 게임, 내 주소",
    newGame: "새 게임",
    best: "최고 점수",
    together: "함께 플레이",
    everywhere: "어디서나",
    everyLine: "하나의 게임, 모든 화면",
    more: "더 보기",
    go: "출발!",
    next: "다음 페이지",
    back: "이전 페이지",
  },
  zh: {
    play: "游玩",
    make: "创作",
    share: "分享",
    swipe: "滑动",
    home: "从这里开始",
    playLine: "移动 · 射击 · 生存",
    makeLine: "选择 · 点击 · 保存",
    draw: "画画",
    music: "音乐",
    shareLine: "你的游戏，你的网址",
    newGame: "新游戏",
    best: "最高分",
    together: "一起玩",
    everywhere: "处处可玩",
    everyLine: "一款游戏，所有屏幕",
    more: "更多",
    go: "出发！",
    next: "下一页",
    back: "上一页",
  },
};

/** The language to open in: ?lang=, then the last pick, then the browser's. */
export function startLang() {
  const ok = (l) => l && T[l] ? l : null;
  const q = new URLSearchParams(location.search).get("lang");
  let saved = null;
  try {
    saved = localStorage.getItem("start-lang");
  } catch { /* private mode */ }
  const nav = (navigator.languages || [navigator.language || "en"])
    .map((l) => String(l).slice(0, 2).toLowerCase())
    .find((l) => T[l]);
  return ok(q) || ok(saved) || ok(nav) || "en";
}

export function saveLang(l) {
  try {
    localStorage.setItem("start-lang", l);
  } catch { /* private mode */ }
}

export function words(l) {
  return T[l] || T.en;
}
