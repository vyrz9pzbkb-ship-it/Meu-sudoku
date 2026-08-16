# Sudoku

Um jogo de Sudoku completo, feito com HTML, CSS e JavaScript puro (sem frameworks e sem dependências). Inclui modo de 1 jogador e modo "jogar contra um amigo" (2 jogadores no mesmo dispositivo).

## Funcionalidades

- **Tela inicial** com escolha entre Modo Normal e Jogar contra um amigo
- **Seleção de dificuldade**: Fácil, Médio, Difícil e Especialista
- **Gerador de Sudoku** em JavaScript (backtracking) que cria um tabuleiro novo a cada partida, sempre com **solução única**
- **Modo Normal**: cronômetro, contador de erros (limite de 3), desfazer, dicas (limite de 3) e destaque de linha/coluna/quadrante da célula selecionada
- **Modo 2 jogadores**: turnos alternados, pontuação por acerto/erro e tela de resultado final com o vencedor
- **Recordes** de melhor tempo por dificuldade salvos no `localStorage` do navegador
- Visual limpo e responsivo, pensado para uso no celular (mobile-first)

## Estrutura do projeto

```
Meu-sudoku/
├── index.html        # Estrutura das telas (menu, dificuldade, jogo, resultados)
├── css/
│   └── style.css     # Todo o visual do jogo
├── js/
│   ├── sudoku.js      # Gerador/solucionador de Sudoku (backtracking)
│   └── game.js        # Lógica do jogo e interação com a interface
└── README.md
```

## Como jogar localmente

Como o jogo é só HTML/CSS/JS estático, não precisa instalar nada. Duas formas de abrir:

### Opção 1 — Abrir direto no navegador
Dê duplo clique no arquivo `index.html` (ou arraste para o navegador).

### Opção 2 — Servidor local (recomendado)
Alguns navegadores restringem certas funcionalidades ao abrir arquivos direto do disco. Rodar um servidor local evita qualquer problema:

```bash
# Com Python 3
python3 -m http.server 8000

# Ou com Node.js
npx http-server -p 8000
```

Depois acesse **http://localhost:8000** no navegador.

Para testar no celular (ex: iPhone) durante o desenvolvimento, acesse pelo mesmo Wi-Fi usando o IP da sua máquina, por exemplo `http://192.168.0.10:8000`.

## Como publicar no GitHub Pages

O mesmo processo usado para o Tetris e o 2048:

1. Garanta que o projeto está num repositório do GitHub (com o `index.html` na raiz, como já está aqui).
2. No GitHub, acesse **Settings → Pages** do repositório.
3. Em **Source**, selecione a branch (ex: `main`) e a pasta `/ (root)`.
4. Clique em **Save**.
5. Após alguns instantes, o GitHub mostra o link publicado, algo como:

   ```
   https://<seu-usuario>.github.io/<nome-do-repositorio>/
   ```

6. Pronto — o jogo fica acessível para qualquer pessoa por esse link, inclusive pelo navegador do iPhone.

Sempre que você fizer `git push` de novas alterações para a branch configurada em Pages, o site é atualizado automaticamente em alguns minutos.

## Detalhes técnicos

- **Geração do tabuleiro**: primeiro gera um Sudoku 9x9 completo e válido com backtracking aleatorizado; depois remove números célula a célula (também em ordem aleatória), verificando a cada remoção — com um contador de soluções que para assim que encontra 2 — se o puzzle continua tendo **exatamente uma solução**. Se a remoção quebrar a unicidade, o número volta para o lugar.
- **Dificuldade**: controla quantos números permanecem visíveis no puzzle final (aproximadamente 40 para Fácil, 32 para Médio, 26 para Difícil e entre 22–26 para Especialista, já que a checagem de unicidade pode impedir remover ainda mais em alguns casos).
- **Detecção de erros**: um número é marcado em vermelho quando entra em conflito com a regra do Sudoku (repetido na mesma linha, coluna ou quadrante 3x3).
- **Modo 2 jogadores**: cada jogada é validada contra a solução do puzzle. Acertos somam pontos e ficam marcados no tabuleiro com a cor do jogador que acertou; erros descontam pontos e não ocupam a célula. Depois de cada jogada (certa ou errada), a vez passa automaticamente para o outro jogador.
- **Recordes**: salvos em `localStorage` sob a chave `sudoku-best-times`, um valor (em segundos) por dificuldade, atualizado apenas no Modo Normal.
