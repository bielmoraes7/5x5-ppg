/* ============================================================
   3x0 · CONTRA SQUAD — DADOS DA COMUNIDADE PPG
   ------------------------------------------------------------
   É AQUI que você personaliza o jogo. Nada mais precisa mudar.

   COMO TROCAR OS PLAYERS:
   - Cada player é um objeto dentro de PLAYERS.
   - id:        único, sem espaços (ex: "jose-gigantesco")
   - nick:      nome que aparece no card
   - role:      "Entry" | "AWP" | "IGL" | "Suporte" | "Flex"
   - ovr:       overall de 50 a 99
   - eras:      eras em que ele jogou (ids de ERAS)
   - lore:      uma frase de história da comunidade
   - quote:     frase de efeito (opcional)
   - traits:    etiquetas curtas (opcional)

   DICA: use no mínimo 5 players por era, com funções variadas.
   (A era "tendo" tem 4 porque é a lista original da comunidade.)
   ============================================================ */

const COMMUNITY = {
  name: "PPG",
  handle: "@ppg",
  since: null, // coloque o ano de fundação, ex: 2019
  motto: "5 jogadores. 7 confrontos. 0 desculpas."
};

// Quantidade de vagas em cada squad (draft e contra-squad).
const SQUAD_SIZE = 5;

// Quantos squads adversários você encara em cada partida (gauntlet).
const CONFRONTATIONS = 7;

// Cada confronto é uma melhor de 7 rounds (vence quem chegar a 4).
const ROUNDS_PER_CONFRONTATION = 7;
const ROUNDS_TO_WIN = Math.floor(ROUNDS_PER_CONFRONTATION / 2) + 1;

const ROLES = {
  Entry:   { label: "Entry",   color: "#FF8A3D", desc: "Abre o round. Vive e morre primeiro." },
  AWP:     { label: "AWP",     color: "#3DA9FF", desc: "Segura o ângulo. Uma bala, um round." },
  IGL:     { label: "IGL",     color: "#D8FF3E", desc: "Chama o round. Ganha no grito e no mapa." },
  Suporte: { label: "Suporte", color: "#8B5CF6", desc: "Fecha o trade. O trabalho invisível." },
  Flex:    { label: "Flex",    color: "#FF3E7F", desc: "Joga de tudo. Tapa qualquer buraco." }
};

const ERAS = [
  {
    id: "real",
    name: "REAL PPG",
    years: "a origem",
    color: "#F0A202",
    tagline: "A base de tudo. Sem filtro, sem personagem.",
    lore: "Antes de era clean, antes de prime, era só a REAL. Quem estava lá assentou o concreto que todo mundo pisou depois."
  },
  {
    id: "clean",
    name: "PPG CLEAN",
    years: "a ascensão",
    color: "#3DA9FF",
    tagline: "Menos caos, mais call. A comunidade aprendeu a jogar.",
    lore: "A fase em que o grupo virou elenco. Entrada limpa, trade limpo, voice limpo. O PPG deixou de ser só resenha."
  },
  {
    id: "prime",
    name: "PPG PRIME",
    years: "o auge",
    color: "#D8FF3E",
    tagline: "Os melhores overalls do arquivo inteiro.",
    lore: "O auge absoluto. Sete nomes, nenhuma dúvida. Se o server perguntasse quem era o PPG, a resposta era essa lineup."
  },
  {
    id: "tendo",
    name: "PPG É OQ TA TENDO...",
    years: "o presente",
    color: "#8B5CF6",
    tagline: "O server segue vivo. O que tá tendo é isso aqui.",
    lore: "Nem todo dia é prime. Mas ainda tem gente logando, chamando round e segurando o nome da comunidade."
  },
  {
    id: "fudeu",
    name: "PPG FUDEU",
    years: "o fim",
    color: "#FF3E7F",
    tagline: "O fim da linha. Ainda assim, alguém joga.",
    lore: "O arquivo fecha com o que sobrou. Overall baixo, caos alto e a teimosia de entrar no server mais uma vez."
  }
];

const SCENARIOS = [
  {
    id: "beco",
    name: "Beco do Late Game",
    mode: "5v5 · close range",
    color: "#FF8A3D",
    blurb: "Distância curta, utility pouca. Quem entra primeiro manda.",
    boost: { Entry: 4, Flex: 2, Suporte: 1, AWP: -4, IGL: 0 },
    weapons: ["SMG", "shotgun", "pistola", "rifle", "faca"]
  },
  {
    id: "doca",
    name: "Doca 03",
    mode: "5v5 · retake eterno",
    color: "#8B5CF6",
    blurb: "Retake atrás de retake. A utility decide quem fica de pé.",
    boost: { Suporte: 3, IGL: 3, AWP: 1, Entry: 0, Flex: 1 },
    weapons: ["rifle", "SMG", "granada", "pistola"]
  },
  {
    id: "arena",
    name: "Arena do Contra-Squad",
    mode: "5v5 · aim map",
    color: "#3DA9FF",
    blurb: "Sem desculpa, sem cobertura. Só mira e reflexo.",
    boost: { AWP: 4, Entry: 2, Flex: 2, IGL: -2, Suporte: -1 },
    weapons: ["rifle", "AWP", "pistola", "deagle"]
  },
  {
    id: "telhado",
    name: "Telhado do Banco",
    mode: "5v5 · high ground",
    color: "#D8FF3E",
    blurb: "Quem domina o telhado domina o round. E o voice.",
    boost: { AWP: 4, IGL: 2, Suporte: 0, Entry: -1, Flex: 1 },
    weapons: ["AWP", "rifle", "granada", "pistola"]
  },
  {
    id: "rua",
    name: "Rua do Sexto",
    mode: "5v5 · caos total",
    color: "#FF3E7F",
    blurb: "Sem call, sem regra, sem round planejado. Só o instinto.",
    boost: { Entry: 4, Flex: 4, IGL: -2, Suporte: -2, AWP: -1 },
    weapons: ["rifle", "SMG", "shotgun", "faca", "pistola"]
  }
];

/* ------------------------------------------------------------
   ELENCO DA COMUNIDADE
   Cada lista virou uma era. Cada nome aparece só na era dele.
   Overall mais alto do jogo: 99 (José Gigantesco).
   ------------------------------------------------------------ */

const PLAYERS = [
  /* ---------------- PPG PRIME — os melhores overalls ---------------- */
  { id: "jose-gigantesco", nick: "José Gigantesco", role: "Flex", ovr: 99, eras: ["prime"],
    lore: "O overall mais alto do arquivo. Quando entra no server, o mapa fica menor.",
    quote: "Não é 3x0. É 3x0 comigo.", traits: ["99 de problema", "modo carreira"] },
  { id: "mafia-kombi", nick: "Mafia da Kombi", role: "Entry", ovr: 98, eras: ["prime"],
    lore: "Chegava de comboio, entrava primeiro e deixava o resto do round no retrovisor.",
    quote: "Sobe na kombi que eu abro.", traits: ["entrada", "comboio"] },
  { id: "khayo-lina", nick: "Khayo da Lina", role: "AWP", ovr: 97, eras: ["prime"],
    lore: "A AWP mais respeitada do prime. Segurava ângulo que nem existia.",
    quote: "Um peek. Só um.", traits: ["sniper", "frieza"] },
  { id: "mecanico-robinho", nick: "Mecanico Robinho", role: "Suporte", ovr: 93, eras: ["prime"],
    lore: "Consertava o round no trade. Se a lineup quebrava, ele ia lá e arrumava.",
    quote: "Confia, eu já arrumei isso.", traits: ["suporte", "mecânica"] },
  { id: "bibi-prime", nick: "Bibi", role: "IGL", ovr: 95, eras: ["prime"],
    lore: "A call calma do prime. Falava baixo e o time inteiro obedecia.",
    quote: "Silêncio. Eu chamo.", traits: ["IGL", "voz de paz"] },
  { id: "king-desmanche", nick: "King Desmanche", role: "Entry", ovr: 97, eras: ["prime"],
    lore: "Desmontava a defesa adversária peça por peça. Sem pressa e sem piedade.",
    quote: "Deixa comigo. Eu desmancho.", traits: ["entry", "demolidor"] },
  { id: "juca-menu", nick: "Juca com Menu", role: "Flex", ovr: 97, eras: ["prime"],
    lore: "O cara que tinha todas as opções. Jogava de tudo e ainda escolhia o mapa.",
    quote: "Abre o menu que eu resolvo.", traits: ["flex", "coringa"] },
  { id: "oliveirawp", nick: "Oliveirawp", role: "AWP", ovr: 96, eras: ["prime"],
    lore: "AWP de prime que transformava qualquer ângulo em armadilha. Um tiro, um round.",
    quote: "Nem viu. Nem vai ver.", traits: ["AWP", "armadilha"] },

  /* ---------------- PPG CLEAN ---------------- */
  { id: "khayo-clean", nick: "Khayo", role: "AWP", ovr: 94, eras: ["clean"],
    lore: "O sniper que ajudou a limpar a era. Uma bala, uma call, zero drama.",
    quote: "Deixa ele peekar.", traits: ["AWP", "clean"] },
  { id: "jose-mdc", nick: "José Mdc", role: "IGL", ovr: 95, eras: ["clean"],
    lore: "Call objetiva e paciência de quem já viu o server cair três vezes.",
    quote: "Sem gritaria. Executa.", traits: ["IGL", "frio"] },
  { id: "mafia-1533", nick: "Mafia 1533", role: "Entry", ovr: 94, eras: ["clean"],
    lore: "Entrada limpa, sem sujeira. O primeiro contato era sempre dele.",
    quote: "Eu abro. Vocês entram.", traits: ["entry", "primeiro contato"] },
  { id: "king-clean", nick: "King", role: "Flex", ovr: 86, eras: ["clean"],
    lore: "Reinava no flex. Se faltava função, ele vestia a camisa.",
    quote: "Falta o quê? Eu jogo.", traits: ["flex", "rei"] },
  { id: "gabriel-lambao", nick: "Gabriel Lambão", role: "Suporte", ovr: 89, eras: ["clean"],
    lore: "Fechava o trade com a calma de quem tá de boa no voice.",
    quote: "Tô no trade. Pode entrar.", traits: ["suporte", "calma"] },
  { id: "dacruz", nick: "Dacruz", role: "Entry", ovr: 90, eras: ["clean"],
    lore: "Cruzava o mapa antes do inimigo entender a rotação.",
    quote: "Já tô do outro lado.", traits: ["entry", "rotação"] },
  { id: "vt", nick: "VT", role: "AWP", ovr: 84, eras: ["clean"],
    lore: "AWP de posição. Não precisava correr, o round vinha até ele.",
    quote: "Eu espero. Sempre espero.", traits: ["AWP", "hold"] },
  { id: "erick", nick: "Erick", role: "IGL", ovr: 83, eras: ["clean"],
    lore: "Organizava a bagunça sem levantar a voz. O clean passava por ele.",
    quote: "Um passo de cada vez.", traits: ["IGL", "organização"] },
  { id: "fafa", nick: "Fafa", role: "Suporte", ovr: 82, eras: ["clean"],
    lore: "O suporte que ninguém via, mas todo mundo sentia falta.",
    quote: "Pode avançar, eu tô atrás.", traits: ["suporte", "invisível"] },
  { id: "kamikaze", nick: "Kamikaze", role: "Entry", ovr: 85, eras: ["clean"],
    lore: "Entrava sem pensar duas vezes. Às vezes funcionava. Às vezes virava clip.",
    quote: "Se der ruim, eu vou primeiro.", traits: ["entry", "caos"] },
  { id: "luks", nick: "Luks", role: "Flex", ovr: 85, eras: ["clean"],
    lore: "Coringa da clean. Adaptava a lineup no meio do round.",
    quote: "Muda o plano. Eu me acho.", traits: ["flex", "adaptável"] },
  { id: "latusa", nick: "Latusa", role: "AWP", ovr: 90, eras: ["clean"],
    lore: "AWP de paciência infinita. O round acabava e ele ainda tava no mesmo ângulo.",
    quote: "Mais um peek. Eu sei que vem.", traits: ["AWP", "paciência"] },
  { id: "detona-rsl", nick: "Detona Rsl", role: "Entry", ovr: 89, eras: ["clean"],
    lore: "Detonava a entrada e abria espaço pra todo mundo.",
    quote: "Entra atrás de mim. Rápido.", traits: ["entry", "explosivo"] },
  { id: "px-rsl", nick: "Px Rsl", role: "Suporte", ovr: 89, eras: ["clean"],
    lore: "Utility na medida. Fechava o mapa sem desperdiçar granada.",
    quote: "Smoke na frente. Sobe.", traits: ["suporte", "utility"] },
  { id: "mael-rsl", nick: "Mael Rsl", role: "IGL", ovr: 89, eras: ["clean"],
    lore: "A call da RSL. Lia o econ antes do inimigo decidir.",
    quote: "Eles vão force. Confia.", traits: ["IGL", "leitura"] },
  { id: "cebolinha", nick: "Cebolinha", role: "Flex", ovr: 72, eras: ["clean"],
    lore: "Pequeno no nome, gigante no flex. Aparecia onde ninguém esperava.",
    quote: "Tô aqui. Sempre tô.", traits: ["flex", "surpresa"] },
  { id: "jhon", nick: "Jhon", role: "AWP", ovr: 90, eras: ["clean"],
    lore: "Sniper de fim de era. Chegou quieto e ficou no arquivo.",
    quote: "Só mais uma bala.", traits: ["AWP", "silencioso"] },

  /* ---------------- REAL PPG ---------------- */
  { id: "gordao-modesto", nick: "Gordão Modesto", role: "IGL", ovr: 87, eras: ["real"],
    lore: "A voz da REAL PPG. Chamava o round como quem chama a família pra mesa.",
    quote: "Aqui é PPG de verdade.", traits: ["IGL", "fundador"] },
  { id: "gn-modesto", nick: "Gn Modesto", role: "Entry", ovr: 86, eras: ["real"],
    lore: "Entrada da família Modesto. Abria o round e o caminho.",
    quote: "Vem comigo que eu abro.", traits: ["entry", "família"] },
  { id: "lobato", nick: "Lobato", role: "AWP", ovr: 84, eras: ["real"],
    lore: "AWP raiz. Mira simples, resultado real.",
    quote: "Não invento. Só acerto.", traits: ["AWP", "raiz"] },
  { id: "celin", nick: "Celin", role: "Suporte", ovr: 87, eras: ["real"],
    lore: "Suporte de confiança. O trade chegava na hora certa.",
    quote: "Tô no seu trade. Sempre.", traits: ["suporte", "confiança"] },
  { id: "dn", nick: "Dn", role: "Flex", ovr: 83, eras: ["real"],
    lore: "Flex da REAL. Jogava onde precisava, ganhava onde dava.",
    quote: "Me bota em qualquer lugar.", traits: ["flex", "resolve"] },
  { id: "machado", nick: "Machado", role: "Entry", ovr: 82, eras: ["real"],
    lore: "Entrada pesada. Quando ele passava, a defesa abria.",
    quote: "Se tá fechado, eu abro.", traits: ["entry", "pesado"] },
  { id: "lh3", nick: "Lh3", role: "AWP", ovr: 80, eras: ["real"],
    lore: "Segundo AWP da casa. Dois snipers, duas dores de cabeça pro inimigo.",
    quote: "A outra AWP é minha.", traits: ["AWP", "dupla"] },
  { id: "lino", nick: "Lino", role: "IGL", ovr: 79, eras: ["real"],
    lore: "Call de base. Sabia o mapa de cabeça e o inimigo pelo som.",
    quote: "Pelo som, ele tá no site.", traits: ["IGL", "ouvido"] },
  { id: "souza", nick: "Souza", role: "Suporte", ovr: 80, eras: ["real"],
    lore: "Fechava o round com utility e paciência.",
    quote: "Calma. O mapa é nosso.", traits: ["suporte", "controle"] },
  { id: "matheus", nick: "Matheus", role: "Flex", ovr: 83, eras: ["real"],
    lore: "Flex que fazia o trabalho sujo sem aparecer no placar.",
    quote: "O placar não conta tudo.", traits: ["flex", "trabalho sujo"] },
  { id: "gaspar", nick: "Gaspar", role: "Entry", ovr: 80, eras: ["real"],
    lore: "Entrada de origem. Agressivo na medida e sempre no primeiro contato.",
    quote: "Quem chega primeiro, manda.", traits: ["entry", "origem"] },
  { id: "parabellum", nick: "Parabellum", role: "AWP", ovr: 72, eras: ["real"],
    lore: "AWP de nome comprido e bala curta. Uma decisão por round.",
    quote: "Prepara. Vou dar um tiro.", traits: ["AWP", "fatal"] },
  { id: "lina", nick: "Lina", role: "Suporte", ovr: 70, eras: ["real"],
    lore: "Suporte e alma da REAL. Segurava o time fora do servidor também.",
    quote: "Aqui ninguém joga sozinho.", traits: ["suporte", "alma"] },
  { id: "juca-tatuagem", nick: "Juca Tatuagem PPG", role: "Flex", ovr: 86, eras: ["real"],
    lore: "Marcado pela comunidade. Literalmente e no nome.",
    quote: "Isso aqui tá na pele.", traits: ["flex", "raiz"] },

  /* ---------------- PPG É OQ TA TENDO... ---------------- */
  { id: "ney", nick: "Ney", role: "IGL", ovr: 82, eras: ["tendo"],
    lore: "O nome que carrega o que tá tendo agora. Call e flex no mesmo pacote.",
    quote: "O que tá tendo é eu.", traits: ["IGL", "presente"] },
  { id: "morena-marrenta", nick: "Morena Marrenta", role: "Entry", ovr: 73, eras: ["tendo"],
    lore: "Entrada marrenta. Não pede espaço, toma.",
    quote: "Sai da frente.", traits: ["entry", "marrenta"] },
  { id: "mika", nick: "Mika", role: "AWP", ovr: 76, eras: ["tendo"],
    lore: "AWP do presente. Calma no ângulo e certeira na decisão.",
    quote: "Eu só preciso de um.", traits: ["AWP", "calma"] },
  { id: "alle", nick: "Alle", role: "Suporte", ovr: 70, eras: ["tendo"],
    lore: "Suporte do que tá tendo. Chega junto e fecha o trade.",
    quote: "Tô contigo. Vai.", traits: ["suporte", "parceria"] },

  /* ---------------- PPG FUDEU — 75 ou menos, com Virgulino a 76 ---------------- */
  { id: "pato", nick: "Pato", role: "Flex", ovr: 75, eras: ["fudeu"],
    lore: "O melhor do fim. Ainda dá pra salvar alguma coisa.",
    quote: "Ainda dá. Eu acho.", traits: ["flex", "esperança"] },
  { id: "aika", nick: "Aika", role: "Entry", ovr: 73, eras: ["fudeu"],
    lore: "Entrada do caos. Às vezes abre o round, às vezes abre o chat.",
    quote: "Vai que dá.", traits: ["entry", "caos"] },
  { id: "luna-fudeu", nick: "Luna", role: "AWP", ovr: 71, eras: ["fudeu"],
    lore: "AWP de fim de era. Uma bala, muitas dúvidas.",
    quote: "A mira tá aqui. A fé também.", traits: ["AWP", "fim"] },
  { id: "ayla", nick: "Ayla", role: "Suporte", ovr: 69, eras: ["fudeu"],
    lore: "Suporte que tentou segurar o barco até o fim.",
    quote: "Ainda tem trade. Ainda.", traits: ["suporte", "resistência"] },
  { id: "virgulino", nick: "Virgulino", role: "IGL", ovr: 76, eras: ["fudeu"],
    lore: "A call do fim. Chamava o round e o servidor inteiro ignorava.",
    quote: "Gente, ó, presta atenção...", traits: ["IGL", "caos"] },
  { id: "arthur", nick: "Arthur", role: "Entry", ovr: 65, eras: ["fudeu"],
    lore: "Entrada que virou lenda do chat. O round não perdoa.",
    quote: "Eu entro. Vocês decidem.", traits: ["entry", "meme"] },
  { id: "lobinho", nick: "Lobinho", role: "Flex", ovr: 62, eras: ["fudeu"],
    lore: "Flex que aparecia de vez em quando e sumia.",
    quote: "Tô on. Não, pera.", traits: ["flex", "fantasma"] },
  { id: "ana-wii", nick: "Ana Wii", role: "Suporte", ovr: 69, eras: ["fudeu"],
    lore: "Suporte do fim. Fechava o trade quando dava.",
    quote: "Se der, eu fecho.", traits: ["suporte", "fim"] },
  { id: "serena", nick: "Serena", role: "AWP", ovr: 55, eras: ["fudeu"],
    lore: "AWP de despedida. O último tiro do arquivo.",
    quote: "Deixa eu tentar mais uma.", traits: ["AWP", "adeus"] }
];

/* Duplas históricas: bônus/penalidade de química */
const DUOS = [
  /* PRIME */
  { ids: ["jose-gigantesco", "mafia-kombi"], value: 3, label: "A dupla do prime" },
  { ids: ["khayo-lina", "bibi-prime"], value: 2, label: "Sniper & call" },
  { ids: ["mecanico-robinho", "king-desmanche"], value: 2, label: "Conserta & desmancha" },
  /* CLEAN */
  { ids: ["khayo-clean", "jose-mdc"], value: 2, label: "A dupla clean" },
  { ids: ["mafia-1533", "king-clean"], value: 2, label: "Os que ficaram" },
  { ids: ["gabriel-lambao", "fafa"], value: 2, label: "Suporte raiz" },
  /* REAL */
  { ids: ["gordao-modesto", "gn-modesto"], value: 3, label: "Irmandade Modesto" },
  { ids: ["lobato", "lh3"], value: 2, label: "Dois AWPs, uma call" },
  { ids: ["juca-tatuagem", "lina"], value: 2, label: "Tatuagem & Lina" },
  /* TÁ TENDO */
  { ids: ["ney", "morena-marrenta"], value: 2, label: "O que tá tendo" },
  { ids: ["mika", "alle"], value: 2, label: "Dupla do presente" },
  /* FUDEU */
  { ids: ["pato", "aika"], value: 2, label: "A dupla que sobrou" },
  { ids: ["luna-fudeu", "ayla"], value: 2, label: "Luna & Ayla" },
  { ids: ["virgulino", "arthur"], value: -2, label: "Treta do fim" }
];

/* Nomes e provocações do contra-squad. Os players são sorteados da PPG. */
const RIVAL_SQUADS = [
  "Squad do Beco", "Os Sem Voice", "Contra-Squad Oficial", "Sindicato do Late Game",
  "Os Convidados", "Patota do Sexto", "Esquadrão 03", "Facção do Telhado"
];

const ENEMY_TAUNTS = [
  "Vocês chamaram reforço? Fofo.",
  "A gente já jogou contra vocês. Ganhamos.",
  "Late game é nosso. Vão dormir.",
  "Trouxe squad da história? A gente fez a história.",
  "Três nomes bonitos. Zero call.",
  "O server tá cheio. E vocês vão sair.",
  "Contra-squad não pede licença.",
  "Vi o clip de vocês. Não assustou."
];
