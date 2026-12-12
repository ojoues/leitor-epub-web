# Leitor de Ebooks Web

Aplicação web completa para leitura de ebooks (EPUB, MOBI, AZW, AZW3, TXT, HTML, FB2 e CBZ) diretamente no navegador, com foco em personalização visual da leitura, persistência de preferências e funcionamento local (sem backend).

## Recursos

### Leitura
- Abertura de arquivos `.epub`, `.mobi`, `.azw`, `.azw3`, `.txt`, `.html`, `.htm`, `.fb2` e `.cbz` por seletor de arquivo ou arrastar e soltar. MOBI/AZW/AZW3 (KF8), TXT, HTML, FB2 e CBZ são convertidos para EPUB no próprio navegador antes da leitura.
- No celular, as zonas invisíveis laterais não bloqueiam mais a seleção de texto perto das bordas: toque longo seleciona normalmente e tocar nas laterais vira a página.
- Renderização do conteúdo do livro no navegador (capítulos, imagens e estilos internos do EPUB).
- Sumário (TOC) com navegação por capítulos/seções.
- Navegação por página anterior/próxima e por capítulo anterior/próximo.
- Barra de progresso com percentual e indicador de localização (oculta por padrão; no desktop aparece apenas ao passar o mouse na área inferior, no mobile aparece ao tocar na área de leitura e fica acima da barra do navegador fora da tela cheia).
- Salvamento automático da posição de leitura por livro (retoma ao reabrir o mesmo livro).
- Enquanto um livro está aberto, a tela não bloqueia automaticamente (Screen Wake Lock), sendo liberado ao voltar à tela inicial; em navegadores sem essa API, esse comportamento simplesmente não se aplica.
- Ao seguir uma nota de rodapé/fim (ou outro link interno) para outra página, um botão "Voltar para onde estava" aparece na parte inferior da leitura e retorna à página exata anterior ao clique; clicar no link de retorno da própria nota dispensa o botão.
- Consulta à Wikipédia sempre na versão em português pt-BR (`pt.wikipedia.org`); o inglês só é usado se não houver resumo em pt-BR.
- Exibição de título, autor e capa (quando disponíveis nos metadados).

### Personalização de aparência (em tempo real)
- Temas: claro, sépia, creme, cinza, escuro, AMOLED (preto puro `#000000` para telas OLED/AMOLED, mantendo a textura de papel), floresta, noite e personalizado.
- Cores personalizadas de texto e fundo.
- Seleção de fonte (fontes do app/sistema + fontes importadas).
- Tamanho da fonte (slider e campo numérico).
- Altura da linha.
- Espaçamento entre letras.
- Espaçamento entre parágrafos.
- Margens laterais.
- Largura máxima da coluna de leitura.
- Alinhamento: esquerda, justificado ou centralizado.
- Hifenização (ativar/desativar).
- Peso da fonte e estilo itálico.
- Brilho da área de leitura.
- Modo de alto contraste.
- Layout com 1 ou 2 colunas em telas largas.
- Botão para restaurar configurações padrão.
- Persistência automática das preferências.

### Gerenciamento de fontes
- Importação de fontes `.ttf`, `.otf`, `.woff` e `.woff2`.
- Registro das fontes com a API `FontFace` do navegador.
- Prévia da fonte importada e opção de remoção.
- Persistência das fontes importadas no navegador via IndexedDB.
- Aplicação imediata da fonte ao livro sem recarregar a página.
- Validação básica de arquivo e mensagens de erro claras.

### Experiência
- Interface responsiva (desktop, tablet e celular).
- Painéis de sumário e aparência.
- Modo tela cheia.
- Atalhos de teclado.
- Mensagens de erro/sucesso (toasts).
- Lista de livros recentes na tela inicial (reabertura rápida), com a porcentagem lida de cada livro logo abaixo do autor; no desktop o campo Recentes é mais largo para mostrar o nome completo dos livros nos cards.
- Opções ao selecionar texto em botão hambúrguer (Dicionário, Traduzir, Destacar, Nota, Wikipédia, Compartilhar), uma abaixo da outra, exibidas ao lado das opções de cores de marcação, com largura ajustada ao maior nome da lista. O Compartilhar envia o texto no formato “trecho selecionado” em aspas, linha em branco e “— Autor, Nome do livro” (sem URL do site): nos navegadores com a Web Share API, chama diretamente a folha de compartilhamento nativa do sistema/navegador (`navigator.share`), oferecendo todos os apps instalados que aceitam esse tipo de conteúdo; no Firefox desktop, que não expõe essa API por padrão, abre opções de compartilhamento geradas pelo próprio site (e-mail/mensagens do sistema, WhatsApp ou copiar o texto).
- Destaque no estilo Kindle: ao selecionar o texto, aparecem 6 bolinhas de cores para escolher a marcação.
- Textura sutil de papel de livro ao fundo de todos os temas (incluindo dentro do livro).
- Favicon profissional (SVG/ICO/PNG + manifest) e ícone de livro aberto nos botões de abrir EPUB.
- Notas e destaques salvos localmente por livro (também aplicados na renderização do livro).
- Construtor de vocabulário (palavras consultadas, com modo flashcards).
- Painel de ferramentas (Consulta / Notas / Vocabulário / X-Ray) acessível pelos botões de busca e ferramentas na barra superior.
- Funciona localmente sem backend.

## Atalhos de teclado

- `←` / `PageUp`: página anterior
- `→` / `PageDown`: próxima página
- `T`: abrir/fechar sumário
- `A`: abrir/fechar painel de aparência
- `O`: abrir seletor de arquivo EPUB
- `F`: alternar tela cheia
- `Esc`: fechar painéis (ou sair da tela cheia, conforme o navegador)

> Os atalhos são ignorados enquanto você digita em campos de entrada.

## Como executar localmente

Os scripts são clássicos (sem módulos ES), então o `index.html` também pode ser aberto direto do disco (`file://`); ainda assim, para persistência completa do armazenamento local em todos os navegadores, prefira um servidor local ou o GitHub Pages.

### Opção 1: Python (recomendado)
No diretório do projeto:

```bash
python -m http.server 8000
```

Depois abra no navegador:

```text
http://localhost:8000
```

### Opção 2: Node.js (npx)
```bash
npx serve .
```

Ou:

```bash
npx http-server . -p 8000
```

### Opção 3: VS Code
Use a extensão "Live Server" e abra o `index.html`.

## Estrutura do projeto

```text
.
├── index.html          # Estrutura da interface
├── css/
│   └── styles.css      # Estilos da aplicação (UI responsiva)
├── js/
│   ├── app.js          # Lógica principal da UI e integração com o leitor
│   ├── storage.js      # Persistência (localStorage + IndexedDB)
│   └── fonts.js        # Importação/registro/persistência de fontes
├── vendor/
│   ├── epub.min.js     # Biblioteca epub.js (renderização EPUB)
│   └── jszip.min.js    # Dependência usada pelo epub.js
└── README.md
```

## Tecnologias usadas

- HTML5, CSS3, JavaScript (scripts clássicos em namespaces `window.Ebook*`, sem ES modules — funciona também via `file://`)
- [epub.js](https://github.com/futurepress/epub.js/) para leitura/renderização de EPUB no navegador
- [JSZip](https://stuk.github.io/jszip/) (dependência do epub.js e dos conversores de formato)
- Parser MOBI/KF8 do [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT, ver `vendor/foliate-js-LICENSE.txt`) para ler `.mobi`/`.azw`/`.azw3`
- `localStorage` para preferências e posições de leitura
- IndexedDB para armazenamento de fontes importadas
- FontFace API para registro de fontes personalizadas

## Observações e limitações

- A posição de leitura é salva por livro neste navegador. Para continuar exatamente de onde parou, abra o mesmo arquivo EPUB novamente.
- Os livros abertos recentemente (incluindo o arquivo EPUB) são salvos localmente no navegador (IndexedDB) para aparecerem na tela inicial como "Recentes". Nenhum arquivo é enviado para a internet.
- O app não envia arquivos para servidores; a leitura acontece localmente no navegador.
- KFX (formato atual da Amazon) e arquivos MOBI/AZW com DRM/criptografia não são suportados no navegador; converta para AZW3/EPUB no Calibre. PDF também não é suportado (formato fixo, sem vantagens para este leitor).
- A renderização depende do suporte do navegador e da qualidade/estrutura do EPUB.
- Alguns EPUBs com scripts ou recursos incomuns podem ter limitações de exibição.
- As bibliotecas `epub.js` e `jszip` estão incluídas localmente na pasta `vendor/` para execução offline.
- As fontes "Inter", "Literata" e "Merriweather" são carregadas via Google Fonts quando há internet (com fallback para fontes do sistema quando offline).

## Compatibilidade

Recomendado usar versões recentes de:
- Google Chrome / Microsoft Edge
- Firefox

Para melhor experiência com importação e persistência de fontes, use um navegador com suporte a IndexedDB e FontFace API.
