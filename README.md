# Sudoku

Um jogo de Sudoku completo, feito com HTML, CSS e JavaScript puro (sem frameworks e sem dependências). Navegação por 3 abas fixas — **Início**, **Batalha** e **Pessoal** — com Modo Normal (1 jogador) e um modo **Desafio** assíncrono via link, onde cada pessoa joga o mesmo tabuleiro no seu próprio aparelho, no seu próprio tempo.

## Navegação (barra inferior)

- **Início**: melhor tempo em destaque, card para continuar um jogo salvo (com selo de sequência de dias jogados 🔥), botão "Novo Jogo" e "Como Jogar"
- **Batalha**: resumo de vitórias/derrotas em desafios e botão "Novo Desafio" (leva à seleção de dificuldade e depois à geração do link)
- **Pessoal**: filtros por dificuldade (Fácil/Médio/Difícil/Radical/Todos os Modos) com estatísticas — jogos completados, vitórias sem erros, melhor sequência de vitórias, melhor tempo e histórico de desafios — além de favoritos e configurações

## Funcionalidades

- **Seleção de dificuldade**: Fácil, Médio, Difícil e Radical
- **Gerador de Sudoku** em JavaScript (backtracking, com PRNG **seedado**) que cria um tabuleiro novo a cada partida, sempre com **solução única**
- **Continuar jogo**: a partida em andamento no Modo Normal é salva automaticamente a cada jogada e pode ser retomada de onde parou, a partir da aba Início
- **Barra superior** durante o jogo: voltar, favoritar (⭐) o puzzle atual, compartilhar/exportar, alternar tema (claro/escuro/automático) e configurações
- **Barra de status**: pontuação (com detalhamento expansível), contador de erros (0/3), dificuldade e cronômetro com botão de pausa
- **Tabuleiro** 9x9 com quadrantes 3x3 destacados; números fixos em negrito, preenchidos pelo jogador em azul; destaque de linha/coluna/quadrante e de todas as células com o mesmo número da célula selecionada
- **Detecção de erros**: números que conflitam com a regra do Sudoku (repetidos na linha/coluna/quadrante) aparecem em vermelho e contam no limite de erros
- **Ferramentas**: Desfazer, Apagar, Lápis rápido (preenche automaticamente todas as anotações possíveis), Lápis (modo de anotação manual, liga/desliga), Dica inteligente (revela uma célula, com usos limitados e escolhendo a célula com menos possibilidades quando nenhuma está selecionada) e Número Fixo (toggle: trava um número no painel e preenche automaticamente cada célula vazia tocada no tabuleiro com ele, sem precisar tocar no painel a cada célula)
- **Painel de números** com a contagem de quantos ainda faltam de cada dígito no tabuleiro; números esgotados ficam desabilitados
- **Modo Normal**: tela de vitória com tempo, pontuação e erros; recorde de melhor tempo por dificuldade salvo no `localStorage`
- **Modo Desafio** (assíncrono, via link — veja detalhes abaixo)
- **Estatísticas pessoais** por dificuldade e histórico de desafios, calculadas e salvas automaticamente conforme você joga
- **Favoritos**: salve puzzles específicos para jogar de novo depois
- Visual limpo, responsivo e mobile-first, pensado para uso no iPhone

## Como funciona a aba "Batalha" (desafio por link)

Este projeto é **100% estático** (sem servidor/backend), hospedado no GitHub Pages. Por isso o desafio funciona de forma assíncrona, usando o próprio link como meio de sincronizar o puzzle:

1. Na aba **Batalha**, você toca em "Novo Desafio" e escolhe uma dificuldade → o app gera um puzzle com um **ID único (seed)**.
2. Aparece uma tela com um botão **"Compartilhar desafio"**, que monta um link do tipo `.../index.html?challenge=<seed>&diff=<dificuldade>` e abre o menu de compartilhamento do navegador (ou copia o link, se o compartilhamento nativo não estiver disponível).
3. Você pode jogar na hora ("Jogar agora") ou só compartilhar e jogar depois.
4. Seu amigo abre o link recebido — o app usa o mesmo ID como **seed determinística** do gerador, recriando **exatamente o mesmo tabuleiro**, no aparelho dele, sem precisar de internet além de abrir a página.
5. Cada um joga no seu próprio tempo, com seu próprio cronômetro e contador de erros.
6. Ao terminar (ou ao atingir o limite de erros), aparece a tela **Resultado do desafio**, com um botão **"Compartilhar meu resultado"** — ele gera um novo link com um código compacto do seu resultado embutido (`&r=<código>`).
7. Quando a outra pessoa abre esse link de resultado e termina o próprio desafio, o app já compara automaticamente os dois resultados e mostra quem venceu. Também dá pra colar manualmente o código de resultado de alguém na caixa "Comparar com resultado do amigo".

**Critério de vitória**: quem completar o tabuleiro corretamente primeiro (menor tempo) vence. Se ninguém completar, vence quem preencheu mais números corretos até o momento em que parou.

Como não há servidor, cada resultado fica salvo só no `localStorage` do próprio aparelho — a "sincronização" acontece através do link que vocês trocam (WhatsApp, mensagem, etc.), não em tempo real.

## Estrutura do projeto

```
Meu-sudoku/
├── index.html        # Todas as telas: menu, dificuldade, jogo, desafio, resultados
├── css/
│   └── style.css     # Todo o visual do jogo (inclui tema claro/escuro)
├── js/
│   ├── sudoku.js      # Gerador/solucionador de Sudoku com seed determinística
│   └── game.js        # Lógica do jogo, telas, desafio, notas, pontuação etc.
└── README.md
```

## Como jogar localmente

Como o jogo é só HTML/CSS/JS estático, não precisa instalar nada. Duas formas de abrir:

### Opção 1 — Abrir direto no navegador
Dê duplo clique no arquivo `index.html` (ou arraste para o navegador).

### Opção 2 — Servidor local (recomendado)
Algumas funcionalidades (como compartilhar link e copiar para a área de transferência) funcionam melhor — ou só funcionam — servidas por `http://` ou `https://`, não direto do disco (`file://`). Rodar um servidor local evita esse tipo de problema:

```bash
# Com Python 3
python3 -m http.server 8000

# Ou com Node.js
npx http-server -p 8000
```

Depois acesse **http://localhost:8000** no navegador.

Para testar no celular (ex: iPhone) durante o desenvolvimento, acesse pelo mesmo Wi-Fi usando o IP da sua máquina, por exemplo `http://192.168.0.10:8000`. Para testar o modo de desafio de verdade entre dois aparelhos, é preciso publicar no GitHub Pages (passo a seguir) — links `http://localhost` só funcionam no próprio computador.

## Como publicar no GitHub Pages

1. Garanta que o projeto está num repositório do GitHub (com o `index.html` na raiz, como já está aqui).
2. No GitHub, acesse **Settings → Pages** do repositório.
3. Em **Source**, selecione a branch (ex: `main`) e a pasta `/ (root)`.
4. Clique em **Save**.
5. Após alguns instantes, o GitHub mostra o link publicado, algo como:

   ```
   https://<seu-usuario>.github.io/<nome-do-repositorio>/
   ```

6. Pronto — o jogo fica acessível para qualquer pessoa por esse link, inclusive pelo navegador do iPhone, e os links de desafio gerados pelo app vão apontar para esse endereço.

Sempre que você fizer `git push` de novas alterações para a branch configurada em Pages, o site é atualizado automaticamente em alguns minutos.

## Detalhes técnicos

- **Geração do tabuleiro**: um gerador pseudoaleatório seedado (`mulberry32`) preenche um Sudoku 9x9 completo e válido via backtracking; depois remove números célula a célula, verificando a cada remoção — com um contador de soluções que para assim que encontra 2 — se o puzzle continua tendo **exatamente uma solução**. Se a remoção quebrar a unicidade, o número volta para o lugar. Por depender só da seed, `gerar(dificuldade, seed)` sempre produz o **mesmo puzzle** — é isso que faz o link de desafio funcionar sem servidor.
- **Dificuldade**: controla quantos números permanecem visíveis no puzzle final (aproximadamente 40 para Fácil, 32 para Médio, 26 para Difícil e entre 22–26 para Radical, já que a checagem de unicidade pode impedir remover ainda mais em alguns casos).
- **Detecção de erros**: um número é marcado em vermelho quando entra em conflito com a regra do Sudoku (repetido na mesma linha, coluna ou quadrante 3x3).
- **Notas/lápis**: cada célula guarda suas próprias anotações (1-9); ao preencher um valor de verdade, as anotações da própria célula são limpas e o número preenchido é removido das anotações das células relacionadas (linha, coluna e quadrante).
- **Desfazer**: guarda um snapshot completo do tabuleiro, anotações, erros, pontuação e dicas restantes antes de cada jogada — desfazer restaura esse snapshot.
- **Pontuação**: +10 por acerto, −5 por erro, −5 por dica usada, mais um bônus de conclusão (maior quanto mais rápido e mais difícil o puzzle), com o total nunca ficando negativo.
- **Resultado do desafio**: cada resultado (tempo, erros, pontuação, se terminou, quantas células corretas) é codificado em Base64 para ser compartilhável como texto/link e comparado localmente, sem precisar de servidor.
- **Recordes**: salvos em `localStorage` sob a chave `sudoku-best-times`, um valor (em segundos) por dificuldade, atualizado apenas no Modo Normal. Favoritos, sequência de puzzles jogados e configurações também usam `localStorage` (`sudoku-favorites`, `sudoku-sequence`, `sudoku-settings`).
- **Continuar jogo**: o progresso do Modo Normal (tabuleiro, anotações, erros, dicas e tempo) é salvo em `sudoku-in-progress` a cada jogada, e apagado ao vencer ou perder — é o que alimenta o card "Continuar" na aba Início.
- **Streak de dias jogados**: guardado em `sudoku-streak` como `{ count, lastPlayedDate }`; incrementa quando você joga em dias consecutivos e reinicia se pular um dia.
- **Estatísticas pessoais**: por dificuldade, em `sudoku-stats` (`{ completed, winsNoMistakes, currentStreak, bestStreak }`), atualizadas toda vez que uma partida termina — tanto no Modo Normal quanto no Desafio. O histórico de desafios vencidos/perdidos fica em `sudoku-challenge-stats`, atualizado quando uma comparação de resultado é feita. A aba Pessoal lê esses dados direto do `localStorage` sempre que é aberta.
