# Sistema de Painéis de Controle — DiscordBot

Este sistema permite criar mensagens interativas em um canal de operadores. Cada botão executa uma ação configurada por você em um canal de destino. Ele foi adicionado como um módulo separado: o sistema atual de `automsg`, os timers e os triggers continuam existindo e não precisam ser substituídos.

## 1. Como o sistema funciona

O fluxo tem três partes:

1. **Painel de operador:** uma mensagem do bot com botões. Ela fica em um canal privado, por exemplo `#operadores`.
2. **Ação do botão:** cada botão possui um rótulo, estilo, emoji, permissão, modo de execução e conteúdo próprio.
3. **Destino:** o bot executa a ação em um canal escolhido, por exemplo `#status`, `#avisos`, `#eventos` ou qualquer outro canal de texto/anúncios.

Ao clicar, o bot consulta a configuração salva no SQLite e executa a ação. Não é necessário editar o código para trocar textos, embeds, cores, canais ou botões. A mensagem fixa é criada pelo próprio bot deste projeto, pois o Discord não permite que um bot edite mensagens enviadas por outra conta ou por outro bot.

### Os dois modos de ação

**Editar mensagem fixa (`editar`)**

O bot mantém uma mensagem como referência. Cada botão substitui o conteúdo e os embeds dessa mensagem. Assim, o canal pode ter uma única mensagem de status que muda de acordo com o botão usado.

- Os botões que usam o destino padrão compartilham a mesma mensagem fixa.
- Se essa mensagem for apagada, a próxima ação no modo `editar` cria outra e passa a acompanhar a nova mensagem.
- Um botão pode ter um canal exclusivo. Nesse caso, ele mantém sua própria mensagem fixa nesse canal, separada da mensagem principal.

**Publicar uma nova mensagem (`publicar`)**

Cada clique envia uma mensagem nova ao canal de destino. A mensagem anterior não é editada nem substituída. É o modo adequado para histórico de alterações, comunicados, registros de eventos, avisos de manutenção e atualizações que precisam continuar visíveis.

O modo é definido individualmente por botão. O `modo_padrao` do painel só é usado como valor inicial quando você cria novos botões.

## 2. Instalação no projeto atual

O pacote contém os arquivos do projeto atualizados, mas não inclui seu `.env`, banco SQLite ou `node_modules`.

1. Faça uma cópia de segurança da pasta atual `DiscordBot`.
2. Extraia os arquivos deste pacote por cima da pasta atual, mantendo seu `.env` e a pasta `data`.
3. Não apague `data/bot.sqlite`: o sistema cria as tabelas novas automaticamente e preserva as tabelas antigas.
4. Abra o terminal na raiz de `DiscordBot` e execute `npm install` caso precise restaurar as dependências.
5. Confira se o `.env` continua contendo `DISCORD_TOKEN`, `CLIENT_ID` e `GUILD_ID`.
6. Registre os comandos slash com `npm run deploy`.
7. Inicie o bot com `npm start`.

O comando `/painel` aparecerá depois que os comandos forem registrados. O deploy atual é por servidor, usando o `GUILD_ID` que já existe no projeto.

### Permissões do bot

Nos canais de operador e de destino, o bot precisa de:

- Ver canal;
- Enviar mensagens;
- Ler o histórico de mensagens;
- Inserir links, quando a mensagem ou painel usar embeds.

Não é necessário dar ao bot a permissão de Administrador.

## 3. Criando seu primeiro painel

Exemplo: um painel privado para controlar o status de um servidor.

Use `/painel criar` e configure:

| Campo | Exemplo | Para que serve |
|---|---|---|
| `nome` | `Status do servidor` | Nome interno usado nos comandos administrativos. |
| `canal_operador` | `#operadores` | Onde o painel interativo será publicado. |
| `canal_destino` | `#status` | Destino padrão das ações dos botões. |
| `modo_padrao` | `Editar uma mensagem fixa` | Modo sugerido para os próximos botões. |
| `mensagem_inicial` | `Aguardando atualização.` | Conteúdo inicial da mensagem fixa. |
| `embed_inicial_json` | JSON de embed | Embed que aparece no estado inicial/restaurado. |
| `texto_painel` | `Central de controle` | Texto de apresentação acima dos botões. |
| `embed_painel_json` | JSON de embed | Embed opcional de apresentação do painel. |
| `cargo_operador` | `@Operadores` | Cargo que pode usar os botões. |

Quando o modo padrão for `editar`, o comando cria a mensagem fixa inicial no canal de destino. Quando for `publicar`, a mensagem de destino será criada pelo primeiro botão que usar o modo `editar`.

A criação ainda não publica o painel de botões. Isso permite configurar todas as ações antes de disponibilizá-lo aos operadores.

## 4. Adicionando botões

Use `/painel botao-adicionar`.

| Campo | O que controla |
|---|---|
| `painel` | Nome ou ID do painel. |
| `chave` | Identificador único do botão dentro do painel. Use letras sem acento, números, `-` ou `_`. Ex.: `online`, `manutencao`, `evento_1`. |
| `rotulo` | Texto que aparece no botão. |
| `mensagem` | Conteúdo de texto da ação. |
| `embed_json` | Um embed JSON ou uma lista de embeds JSON. |
| `modo` | `editar` ou `publicar`. Se omitido, usa o modo padrão do painel. |
| `estilo` | Primário (azul), secundário (cinza), sucesso (verde) ou perigo (vermelho). |
| `emoji` | Emoji Unicode ou emoji personalizado do servidor. |
| `canal_destino` | Canal exclusivo deste botão. Se omitido, usa o destino padrão. |
| `cargo` | Cargo adicional autorizado a usar este botão. |
| `ordem` | Posição visual do botão, de 1 a 25. |

Cada botão precisa ter pelo menos `mensagem` ou `embed_json`. Você pode usar os dois ao mesmo tempo. O sistema permite até 25 botões em uma publicação, distribuídos automaticamente em linhas de até cinco.

### Exemplo de três ações de status

**Botão `online`**

- Rótulo: `Servidor online`
- Estilo: `success`
- Emoji: `🟢`
- Modo: `editar`
- Embed:

```json
{
  "title": "🟢 Servidor online",
  "description": "O servidor está disponível e funcionando normalmente.",
  "color": "#57F287",
  "fields": [
    {
      "name": "Última atualização",
      "value": "{data} às {hora}",
      "inline": true
    },
    {
      "name": "Atualizado por",
      "value": "{operador}",
      "inline": true
    }
  ],
  "footer": {
    "text": "Central de status • {servidor}"
  }
}
```

**Botão `manutencao`**

- Rótulo: `Em manutenção`
- Estilo: `danger`
- Emoji: `🔧`
- Modo: `editar`
- Embed:

```json
{
  "title": "🔧 Manutenção em andamento",
  "description": "O serviço está temporariamente indisponível para manutenção.",
  "color": "#ED4245",
  "fields": [
    {
      "name": "Iniciada por",
      "value": "{operador}",
      "inline": true
    },
    {
      "name": "Horário",
      "value": "{hora}",
      "inline": true
    }
  ]
}
```

**Botão `aviso`**

- Rótulo: `Publicar aviso`
- Estilo: `primary`
- Emoji: `📢`
- Modo: `publicar`
- Mensagem: `Uma nova atualização foi registrada por {operador} em {data}, às {hora}.`
- Embed opcional com o conteúdo completo do comunicado.

Os dois primeiros botões substituem a mesma mensagem fixa em `#status`. O terceiro cria uma mensagem adicional a cada clique. Esse terceiro botão não apaga nem modifica o estado atual.

## 5. Personalização com variáveis

As variáveis funcionam no texto normal e em qualquer campo de texto do embed, inclusive título, descrição, campos, autor e rodapé.

| Variável | Resultado |
|---|---|
| `{data}` | Data atual no formato brasileiro, usando o fuso `America/Sao_Paulo`. |
| `{hora}` | Hora atual no fuso `America/Sao_Paulo`. |
| `{usuario}` | Menção ao usuário que clicou no botão. |
| `{operador}` | Também é a menção ao usuário que clicou. |
| `{usuario_nome}` | Nome de exibição do operador. |
| `{canal}` | Menção ao canal de destino daquela ação. |
| `{servidor}` | Nome do servidor do Discord. |
| `{painel}` | Nome interno do painel. |
| `{botao}` | Rótulo do botão pressionado. |
| `{botao_id}` | Chave interna do botão. |

As menções são exibidas como texto sem gerar notificações automáticas: o sistema usa `allowedMentions` restrito para evitar marcações acidentais.

### JSON de embed

O campo `embed_json` aceita um único objeto de embed ou uma lista de objetos. Cores podem ser escritas como `"#57F287"` ou como número hexadecimal aceito pelo Discord. O sistema valida o JSON antes de salvar. O Discord ainda aplica seus próprios limites de tamanho aos embeds.

Exemplo com dois embeds na mesma mensagem:

```json
[
  {
    "title": "Atualização do serviço",
    "description": "O serviço principal foi reiniciado.",
    "color": "#5865F2"
  },
  {
    "title": "Detalhes",
    "description": "Operador: {usuario_nome}\nHorário: {hora}",
    "color": "#A99BFF"
  }
]
```

## 6. Editando e removendo ações

**`/painel botao-editar`** altera qualquer parte do botão sem precisar removê-lo e criá-lo novamente. Você pode trocar rótulo, texto, JSON, modo, estilo, emoji, canal, cargo, posição ou estado ativo.

Para limpar partes específicas, use:

- `limpar_conteudo`: remove o texto da ação;
- `limpar_embed`: remove os embeds da ação;
- `limpar_emoji`: remove o emoji;
- `remover_cargo`: remove o cargo exclusivo do botão;
- `usar_canal_padrao`: faz o botão voltar ao destino padrão do painel.

O botão não pode ficar sem texto e sem embed. Para mudar uma ação, informe pelo menos um novo conteúdo ou embed antes de limpar o outro.

**`/painel botao-remover`** remove a ação e atualiza a publicação do painel. A mensagem que o botão já publicou no canal de destino é preservada.

**`/painel botao-listar`** mostra as chaves, posições, modos, destinos, cargos e estados dos botões.

## 7. Administração do painel

| Comando | Função |
|---|---|
| `/painel listar` | Mostra todos os painéis, IDs, canais, quantidade de botões e estado. |
| `/painel configurar` | Altera nome, destino padrão, modo padrão, textos, embeds iniciais e cargo de operador. |
| `/painel publicar` | Publica o painel no canal configurado ou em um canal alternativo. |
| `/painel atualizar` | Atualiza a publicação existente; se ela tiver sido apagada, cria outra. |
| `/painel pausar` | Desativa os botões sem apagar configurações ou mensagens de destino. |
| `/painel retomar` | Reativa os botões. |
| `/painel restaurar` | Reaplica a mensagem inicial salva no destino padrão. |
| `/painel remover` | Apaga a configuração e a mensagem de operador. |

Ao usar `/painel publicar` em outro canal, a publicação anterior fica com seus botões desativados e a nova publicação passa a ser a oficial. Isso evita que duas cópias antigas continuem controlando o mesmo painel.

Em `/painel remover`, `apagar_destinos` é opcional e vem desativado. Sem essa opção, as mensagens de status são preservadas. Quando ativada, o bot também apaga as mensagens fixas que ainda estão rastreadas. Mensagens criadas pelo modo `publicar` não são rastreadas individualmente e, portanto, não são apagadas em lote.

## 8. Permissões de operadores

Os comandos administrativos `/painel ...` exigem a permissão **Gerenciar servidor**.

Para clicar nos botões, o usuário precisa ter pelo menos uma destas permissões/cargos:

- **Gerenciar servidor**; ou
- o cargo `cargo_operador` definido no painel; ou
- o cargo `cargo` definido naquele botão.

Os cargos do painel e do botão funcionam como permissões alternativas. Se nenhum cargo foi configurado, somente quem tem Gerenciar servidor pode executar a ação. O canal privado de operador continua sendo uma camada adicional de organização e visibilidade, não substitui a verificação de permissão feita pelo bot.

## 9. Persistência e estrutura técnica

As configurações são guardadas no banco `data/bot.sqlite` em duas tabelas novas:

- `control_panels`: canais, nome, modo padrão, mensagens iniciais, mensagem de operador, cargo e estado do painel;
- `control_panel_buttons`: cada botão, sua chave, rótulo, estilo, emoji, conteúdo, embed, modo, destino e permissões.

As tabelas são criadas automaticamente ao iniciar o bot. A inicialização não remove as tabelas de `automsg`, `timer_registers` ou outras tabelas já existentes. Os IDs das mensagens e dos canais são persistidos, por isso os painéis continuam funcionando depois que o bot reinicia.

Arquivos adicionados ou alterados:

```text
src/
├── commands/
│   └── painel.js                 # Comandos para administrar painéis e botões
├── database/
│   └── database.js               # Migração e operações SQLite do sistema
├── utils/
│   └── controlPanel.js           # Renderização, permissões e execução dos botões
└── index.js                      # Roteamento das interações de botão

README-PAINEIS.md                # Esta documentação
```

## 10. Limites e observações importantes

- O Discord permite até 25 botões em uma mensagem, com até cinco botões por linha.
- A chave do botão deve ser única dentro do painel e usar letras sem acento, números, hífen ou sublinhado.
- O rótulo pode ter até 80 caracteres.
- Texto de mensagem respeita o limite de 2.000 caracteres do Discord.
- Um campo de JSON pode conter até 6.000 caracteres no comando; embeds também seguem os limites da API do Discord.
- O sistema aceita canais de texto e canais de anúncios. Canais de voz, fórum e categorias não são destinos válidos.
- Se uma mensagem fixa for removida manualmente, o próximo clique no modo `editar` cria uma nova mensagem e atualiza a referência no banco.
- O modo `publicar` sempre cria uma nova mensagem. Isso é intencional e não deve ser usado quando você quer manter apenas um estado visível.
- `automsg` continua sendo outro sistema. Os triggers e temporizadores que já existem não são convertidos em painéis.

