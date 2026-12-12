# 3x0 · Contra Squad — PPG

Jogo de draft 5x5 inspirado no 7a0, feito para a história da **PPG**.
Role os dados: o sorteio é **vaga por vaga** — cada uma das **5 vagas revela a própria era** e você escolhe um player dela.
O gauntlet também é sorteado (era + player em cada vaga): são **7 confrontos**, cada um contra um squad diferente e em **melhor de 7 rounds**.
Vencer os 7 confrontos é **perfect (7–0)** e deixa os stickers dourados no álbum.
Também dá para criar uma **sala por código** com três formatos: **duelo 1v1**, **corrida no mesmo gauntlet** e **torneio mata-mata**. Cada jogador recebe um roll aleatório próprio e drafta o próprio 5x5. O jogo solo e o desafio por link continuam funcionando sem servidor.

O arquivo já vem com as cinco eras da PPG: **REAL PPG**, **PPG CLEAN**, **PPG PRIME**,
**PPG É OQ TA TENDO...** e **PPG FUDEU** — 52 players no total.

Site estático: HTML + CSS + JavaScript puro. As salas PvP usam um projeto **Supabase** gratuito (opcional). Sem build e sem login.

**Jogue online:** https://bielmoraes7.github.io/5x5-ppg/

---

## Como rodar no VS Code

### Opção 1 — abrir direto (mais simples)

1. Abra a pasta `contra-squad` no VS Code.
2. Dê duplo clique em `index.html` (ou no `abrir-jogo.bat`).
3. Pronto. O progresso fica no `localStorage` do navegador.

### Opção 2 — Live Server

1. Instale a extensão **Live Server** no VS Code.
2. Clique com o botão direito em `index.html` → **Open with Live Server**.
3. O jogo abre em `http://127.0.0.1:5500`.

### Opção 3 — servidor manual

```powershell
cd contra-squad
python -m http.server 5500
```

Depois abra `http://localhost:5500`.

---

## Como personalizar (o importante)

Tudo que é da comunidade fica em **`js/data.js`**. Só esse arquivo precisa ser editado.

### 1. Nome da comunidade

```js
const COMMUNITY = {
  name: "PPG",
  handle: "@ppg",
  since: null // coloque o ano de fundação, ex: 2019
};
```

### 2. Players

Cada linha de `PLAYERS` é um player:

```js
{
  id: "jose-gigantesco",     // único, sem espaços
  nick: "José Gigantesco",
  role: "Flex",              // Entry | AWP | IGL | Suporte | Flex
  ovr: 99,                   // 50 a 99
  eras: ["prime"],
  lore: "O overall mais alto do arquivo.",
  quote: "Não é 3x0. É 3x0 comigo.",
  traits: ["99 de problema", "modo carreira"]
}
```

Regras práticas:

- Use **no mínimo 5 players por era**, com funções variadas. A era `tendo` tem 4 (é a lista original); o sorteio nunca dá mais de **metade** dos players de uma era ao seu plano de vagas, para sobrar elenco para o desafio PvP.
- `ovr` é o overall. A química e o cenário mexem no poder final.
- `eras` usa os ids de `ERAS` (`real`, `clean`, `prime`, `tendo`, `fudeu`).
- `lore` e `quote` aparecem no card e no modal do álbum.
- Nomes repetidos de `id` quebram o álbum. Mantenha únicos.
- O overall mais alto do jogo é **99**. A era `fudeu` fica toda em **75 ou menos** — a exceção é Virgulino, com **76**.

### 3. Eras

```js
{
  id: "prime",
  name: "PPG PRIME",
  years: "o auge",
  color: "#D8FF3E",
  tagline: "Os melhores overalls do arquivo inteiro.",
  lore: "O auge absoluto da comunidade."
}
```

Pode adicionar ou remover eras. Se adicionar, crie players com esse `id` em `eras`.

### 4. Cenários

`SCENARIOS` define mapas/modos e os bônus por função:

```js
{
  id: "beco",
  name: "Beco do Late Game",
  mode: "5v5 · close range",
  color: "#FF8A3D",
  blurb: "Distância curta. Quem entra primeiro manda.",
  boost: { Entry: 4, Flex: 2, Suporte: 1, AWP: -4, IGL: 0 },
  weapons: ["SMG", "shotgun", "pistola", "rifle"]
}
```

### 5. Duplas (química)

```js
{ ids: ["jose-gigantesco", "mafia-kombi"], value: 3, label: "A dupla do prime" }
{ ids: ["virgulino", "arthur"], value: -2, label: "Treta do fim" }
```

Valores positivos dão bônus; negativos criam tensão. Aparecem no painel de química.

### 6. Gauntlet de 7 squads

Cada partida monta **7 squads adversários** sorteados do elenco inteiro, todas as eras.
Cada squad tem 5 vagas (era + player) e não repete ninguém do seu squad nem dos outros times.
`RIVAL_SQUADS` e `ENEMY_TAUNTS` são só os nomes e as provocações do outro lado — pode trocar por piadas internas.

`SQUAD_SIZE`, `CONFRONTATIONS` e `ROUNDS_PER_CONFRONTATION` no topo de `data.js` controlam quantas vagas,
quantos confrontos e quantos rounds por confronto o jogo tem (5, 7 e 7 por padrão). A melhor de 7
vence ao chegar a 4 rounds (`ROUNDS_TO_WIN`).

---

## Como funciona o jogo

1. **Sorteio** — uma era por vaga, revelada uma de cada vez, + um cenário (`Engine.createRoll` / `Engine.rollEra`).
2. **Draft por vaga** — cada vaga só aceita players da era sorteada pra ela.
3. **Química** — funções diferentes, IGL, AWP, suporte, duplas e história juntos.
4. **Gauntlet** — 7 squads sorteados (era + player em cada vaga), sem repetir o seu squad nem entre eles.
5. **7 confrontos, melhor de 7** — cada confronto é uma série de até 7 rounds contra um squad diferente.
   O primeiro a chegar a 4 rounds leva o confronto; o primeiro a chegar a 4 confrontos leva o gauntlet.
6. **7–0** — vencer os 7 confrontos. É o perfect run, sticker dourado no álbum.

O **desafio diário** usa uma seed baseada na data: todo mundo recebe o mesmo sorteio de eras por vaga, cenário e os mesmos 7 squads naquele dia. O mesmo squad contra o mesmo roll sempre dá o mesmo resultado — é jogo de draft, não de reroll.

### Salas PvP por código (Supabase)

As salas têm **três formatos** e são criadas **antes do draft**. Em todos eles cada jogador recebe o próprio roll de eras por vaga, drafta o próprio 5x5 e o cenário é único da sala:

1. **Duelo 1v1** — dois jogadores, squad vs squad em melhor de 7 rounds. Pode repetir players entre os squads.
2. **Corrida no gauntlet** — até 8 jogadores. Todos enfrentam exatamente os mesmos 7 squads da sala. O ranking soma confrontos vencidos; perfect (7–0) e rounds desempatam. Cada um pode editar o squad e tentar outra campanha — só a melhor fica gravada.
3. **Torneio mata-mata** — de 2 a 8 jogadores. O host gera uma chave eliminatória quando pelo menos 2 squads estão prontos; byes são distribuídos automaticamente quando o número não é potência de 2. Cada partida é um duelo em melhor de 7 rounds, e o chaveamento avança até o campeão. Quem não draftou antes da largada fica de fora.

Como entrar:

1. Clique em **Criar sala**, escolha o formato, o apelido e o máximo de jogadores. O jogo gera um código de 6 caracteres.
2. Mande o código. Cada amigo entra em **Entrar com código**, coloca o apelido e recebe o próprio roll.
3. Draftem no mesmo cenário. No duelo, quando os dois 5x5 fecham, qualquer um inicia. Na corrida, cada um joga a própria campanha. No torneio, o host gera a chave e cada partida aparece para os dois lados.

Sem o Supabase configurado, os botões de sala mostram o passo a passo. O **desafio por link** antigo continua disponível para partidas assíncronas:

1. Monte seu 5x5 normalmente.
2. Na tela de vs (ou no resultado), clique em **🔗 Desafiar amigo**.
3. O jogo gera um link `?d=...` com o roll, o cenário e o seu squad.
4. Quem recebe abre o link, cai no mesmo draft (mesmas eras por vaga) e monta o squad dela sem poder repetir os seus players.
5. Ao iniciar, o duelo é simulado no navegador de quem recebeu. Quem chegar a 4 rounds vence.
6. No fim, dá para copiar o resultado ou gerar um link de **revanche** para mandar de volta.

O link funciona em qualquer hospedagem estática (GitHub Pages, Netlify etc.). Abrindo o `index.html` direto do disco, o link só vale naquela máquina — o próprio modal avisa. O resultado fica no `localStorage` de cada navegador; não existe ranking online nesta versão.

### Configurar as salas (Supabase)

As salas precisam de um projeto Supabase gratuito. O site continua estático: ele fala com o Supabase direto pelo navegador.

1. Crie um projeto em **supabase.com**.
2. Abra o **SQL Editor** e rode o arquivo **`supabase/schema.sql`**. Ele cria `contra_rooms`, `contra_room_picks` e `contra_room_members` com RLS para a chave anon.
3. Em **Project Settings → API**, copie a **Project URL** e a chave **anon public**.
4. Cole as duas em **`js/config.js`**:

```js
window.CONTRA_CONFIG = {
  SUPABASE_URL: "https://SEU-PROJETO.supabase.co",
  SUPABASE_ANON_KEY: "SUA-CHAVE-ANON"
};
```

5. Recarregue o site. O código da sala é a chave: quem tem o código entra, e o navegador guarda um token local para reconhecer o jogador em cada formato.

O `js/config.js` deste projeto já está preenchido com o projeto Supabase **3x0-contra-squad** (região `us-east-2`). As tabelas e políticas foram criadas pelo `supabase/schema.sql`. Para um amigo entrar de outro computador, o site precisa estar publicado em uma hospedagem estática (GitHub Pages, Netlify, Vercel etc.) — `localhost` só funciona na mesma máquina.

A chave anon é pública por design. As políticas do schema liberam apenas as tabelas do jogo e não devem ser usadas para dados sensíveis. A sincronização da sala é feita por polling curto (a cada ~1,5s), então não precisa habilitar Realtime no Supabase. O jogo solo e o desafio por link não dependem de nada disso.

### Contas

- Poder do time = média dos overalls (com bônus do cenário) + química.
- Química: IGL +3, AWP +2, Suporte +2, abertura +1, 4+ funções diferentes +3, 3 funções +2, tudo igual −3, duplas históricas variam.
- Cada round tem probabilidade baseada na diferença de poder, com variância. Times equilibrados sofrem para fechar 7–0.
- Todos os squads (o seu e os 7 adversários) usam a mesma conta de poder.

---

## Estrutura

```
contra-squad/
├─ index.html
├─ abrir-jogo.bat
├─ css/
│  └─ style.css
├─ js/
│  ├─ config.js    ← URL + chave anon do Supabase (opcional, salas PvP)
│  ├─ data.js      ← personalização (comunidade, players, eras, duplas)
│  ├─ engine.js    ← sorteio, química, simulação
│  ├─ bracket.js   ← chaveamento determinístico do torneio
│  ├─ rooms.js     ← salas por código (Supabase REST)
│  └─ app.js       ← telas, álbum, sons, localStorage
├─ supabase/
│  └─ schema.sql   ← tabelas e políticas das salas
├─ assets/
│  └─ favicon.svg
└─ README.md
```

---

## Publicar

Como é estático, dá pra subir em qualquer lugar:

- **Netlify Drop**: arraste a pasta `contra-squad` em https://app.netlify.com/drop.
- **GitHub Pages**: suba o repositório e ative Pages na branch principal.
- **Vercel**: importe o repositório, framework “Other”, sem build.
- **Cloudflare Pages**: upload direto da pasta.

Não precisa de build nem de servidor próprio. Para as salas PvP, configure o Supabase em `js/config.js` antes de publicar (o restante do jogo funciona sem isso).

---

## Observações

- O progresso (álbum, perfects, histórico, som) fica no navegador. Limpar cache = reset.
- Os sons são gerados via Web Audio; existe botão de desligar nos ajustes.
- Fontes vêm do Google Fonts (Anton, Inter, JetBrains Mono). Sem internet, o site usa fontes de sistema.
- Para trocar as cores da marca, edite as variáveis no topo de `css/style.css` (`--lime`, `--pink`, `--violet` etc.).

Bom late game. 🎲
