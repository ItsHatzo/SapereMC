const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ChannelType,
    EmbedBuilder,
    MessageFlags
} = require('discord.js');
const { randomBytes } = require('crypto');
const {
    createControlPanel,
    getControlPanel,
    getControlPanelById,
    listControlPanels,
    updateControlPanel,
    deleteControlPanel,
    addControlPanelButton,
    getControlPanelButton,
    listControlPanelButtons,
    updateControlPanelButton,
    deleteControlPanelButton
} = require('../database/database');
const {
    validarEmbedJson,
    ehCanalDeTexto,
    buscarCanal,
    buscarMensagem,
    montarPayloadMensagem,
    publicarPainel,
    atualizarPainelPublicado,
    removerMensagensDoPainel
} = require('../utils/controlPanel');

const CANAIS_TEXTO = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const MODOS = [
    { name: 'Editar uma mensagem fixa', value: 'edit' },
    { name: 'Publicar uma nova mensagem', value: 'publish' }
];
const ESTILOS = [
    { name: 'Azul / Primário', value: 'primary' },
    { name: 'Cinza / Secundário', value: 'secondary' },
    { name: 'Verde / Sucesso', value: 'success' },
    { name: 'Vermelho / Perigo', value: 'danger' }
];

function resposta(interaction, content, extras = {}) {
    return interaction.reply({ content, flags: MessageFlags.Ephemeral, ...extras });
}

function encontrarPainel(interaction, identificador) {
    const panel = getControlPanel(interaction.guildId, identificador.trim());
    if (!panel) throw new Error(`Não encontrei um painel chamado ou identificado por **${identificador}** neste servidor. Use \/painel listar para conferir os nomes e IDs.`);
    return panel;
}

function criarIdPainel() {
    return randomBytes(6).toString('hex');
}

function criarEmbedPainel(title, description, color = 0x5865F2) {
    return new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(description);
}

function payloadInicial(panel, channel, actor, guild) {
    const contexto = { user: actor, channel, guild, panel };
    const content = panel.initial_content || (!panel.initial_embed_json ? 'Status aguardando atualização.' : null);
    return montarPayloadMensagem(content, panel.initial_embed_json, contexto);
}

async function canalValido(guild, channel) {
    if (!channel || !ehCanalDeTexto(channel)) {
        throw new Error('O canal selecionado precisa ser um canal de texto ou anúncios do servidor.');
    }
    const me = guild.members.me;
    const permissions = me ? channel.permissionsFor(me) : null;
    if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory])) {
        throw new Error(`Não tenho permissão para acessar e enviar mensagens em <#${channel.id}>.`);
    }
    return channel;
}

async function sincronizarPainelSePublicado(guild, panel, actor) {
    if (!panel.control_message_id) return ' O painel ainda não foi publicado; use `/painel publicar` quando terminar de configurar os botões.';
    try {
        await atualizarPainelPublicado(guild, panel, actor);
        return ' A publicação do painel também foi atualizada.';
    } catch (error) {
        console.error('[painel] Não foi possível sincronizar a publicação:', error);
        return ` O botão foi salvo, mas não consegui atualizar a publicação: ${error.message}`;
    }
}

function criarComando() {
    return new SlashCommandBuilder()
        .setName('painel')
        .setDescription('Cria e administra painéis de ações com botões configuráveis.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)

        .addSubcommand(sub => sub
            .setName('criar')
            .setDescription('Cria a estrutura de um painel e configura seu destino padrão.')
            .addStringOption(opt => opt.setName('nome').setDescription('Nome interno usado para administrar o painel.').setRequired(true).setMinLength(2).setMaxLength(60))
            .addChannelOption(opt => opt.setName('canal_operador').setDescription('Canal privado onde ficará o painel de botões.').addChannelTypes(...CANAIS_TEXTO).setRequired(true))
            .addChannelOption(opt => opt.setName('canal_destino').setDescription('Canal que receberá as atualizações.').addChannelTypes(...CANAIS_TEXTO).setRequired(true))
            .addStringOption(opt => opt.setName('modo_padrao').setDescription('Comportamento padrão dos botões novos.').addChoices(...MODOS).setRequired(true))
            .addStringOption(opt => opt.setName('mensagem_inicial').setDescription('Conteúdo inicial da mensagem fixa (modo editar).').setMaxLength(2000))
            .addStringOption(opt => opt.setName('embed_inicial_json').setDescription('Embed inicial em JSON; aceita um objeto ou uma lista.').setMaxLength(6000))
            .addStringOption(opt => opt.setName('texto_painel').setDescription('Texto acima dos botões no canal de operador.').setMaxLength(2000))
            .addStringOption(opt => opt.setName('embed_painel_json').setDescription('Embed de apresentação do painel em JSON.').setMaxLength(6000))
            .addRoleOption(opt => opt.setName('cargo_operador').setDescription('Cargo autorizado a usar os botões; Gerenciar servidor sempre pode.'))
        )

        .addSubcommand(sub => sub
            .setName('publicar')
            .setDescription('Publica o painel interativo no canal de operador configurado.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
            .addChannelOption(opt => opt.setName('canal').setDescription('Canal alternativo para esta publicação.').addChannelTypes(...CANAIS_TEXTO))
        )

        .addSubcommand(sub => sub
            .setName('configurar')
            .setDescription('Altera as configurações gerais de um painel existente.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
            .addStringOption(opt => opt.setName('nome').setDescription('Novo nome interno do painel.').setMaxLength(60))
            .addChannelOption(opt => opt.setName('canal_destino').setDescription('Novo destino padrão das ações.').addChannelTypes(...CANAIS_TEXTO))
            .addStringOption(opt => opt.setName('modo_padrao').setDescription('Modo usado pelos próximos botões adicionados.').addChoices(...MODOS))
            .addStringOption(opt => opt.setName('mensagem_inicial').setDescription('Novo texto usado ao restaurar a mensagem fixa.').setMaxLength(2000))
            .addStringOption(opt => opt.setName('embed_inicial_json').setDescription('Novo embed inicial em JSON.').setMaxLength(6000))
            .addStringOption(opt => opt.setName('texto_painel').setDescription('Novo texto acima dos botões.').setMaxLength(2000))
            .addStringOption(opt => opt.setName('embed_painel_json').setDescription('Novo embed de apresentação em JSON.').setMaxLength(6000))
            .addRoleOption(opt => opt.setName('cargo_operador').setDescription('Novo cargo autorizado a usar o painel.'))
            .addBooleanOption(opt => opt.setName('remover_cargo_operador').setDescription('Remove o cargo autorizado do painel.'))
            .addBooleanOption(opt => opt.setName('limpar_mensagem_inicial').setDescription('Limpa o texto inicial salvo.'))
            .addBooleanOption(opt => opt.setName('limpar_embed_inicial').setDescription('Limpa o embed inicial salvo.'))
            .addBooleanOption(opt => opt.setName('limpar_texto_painel').setDescription('Volta ao texto padrão do painel.'))
            .addBooleanOption(opt => opt.setName('limpar_embed_painel').setDescription('Remove o embed de apresentação.'))
        )

        .addSubcommand(sub => sub
            .setName('atualizar')
            .setDescription('Atualiza os botões e o texto da publicação do painel.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
        )

        .addSubcommand(sub => sub
            .setName('listar')
            .setDescription('Lista os painéis cadastrados neste servidor.')
        )

        .addSubcommand(sub => sub
            .setName('pausar')
            .setDescription('Desativa todos os botões de um painel sem apagá-lo.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
        )

        .addSubcommand(sub => sub
            .setName('retomar')
            .setDescription('Reativa os botões de um painel pausado.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
        )

        .addSubcommand(sub => sub
            .setName('restaurar')
            .setDescription('Restaura a mensagem fixa de destino usando o modelo inicial.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
        )

        .addSubcommand(sub => sub
            .setName('remover')
            .setDescription('Remove a configuração e a publicação do painel.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
            .addBooleanOption(opt => opt.setName('apagar_destinos').setDescription('Também apaga as mensagens de status rastreadas.'))
        )

        .addSubcommand(sub => sub
            .setName('botao-adicionar')
            .setDescription('Adiciona uma ação ao painel.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
            .addStringOption(opt => opt.setName('chave').setDescription('ID curto e único, por exemplo online ou manutencao.').setRequired(true).setMinLength(1).setMaxLength(24))
            .addStringOption(opt => opt.setName('rotulo').setDescription('Texto mostrado no botão.').setRequired(true).setMinLength(1).setMaxLength(80))
            .addStringOption(opt => opt.setName('mensagem').setDescription('Texto enviado ou aplicado ao clicar.').setMaxLength(2000))
            .addStringOption(opt => opt.setName('embed_json').setDescription('Embed JSON do estado/aviso; aceita uma lista.').setMaxLength(6000))
            .addStringOption(opt => opt.setName('modo').setDescription('Editar a mensagem fixa ou publicar uma nova.').addChoices(...MODOS))
            .addStringOption(opt => opt.setName('estilo').setDescription('Cor do botão.').addChoices(...ESTILOS))
            .addStringOption(opt => opt.setName('emoji').setDescription('Emoji Unicode ou emoji personalizado do servidor.').setMaxLength(100))
            .addChannelOption(opt => opt.setName('canal_destino').setDescription('Destino exclusivo desta ação (opcional).').addChannelTypes(...CANAIS_TEXTO))
            .addRoleOption(opt => opt.setName('cargo').setDescription('Cargo adicional autorizado a usar este botão.'))
            .addIntegerOption(opt => opt.setName('ordem').setDescription('Posição visual; de 1 a 25.').setMinValue(1).setMaxValue(25))
        )

        .addSubcommand(sub => sub
            .setName('botao-editar')
            .setDescription('Edita o rótulo, visual, permissão ou ação de um botão.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
            .addStringOption(opt => opt.setName('chave').setDescription('Chave do botão que será alterado.').setRequired(true).setMaxLength(24))
            .addStringOption(opt => opt.setName('rotulo').setDescription('Novo texto do botão.').setMaxLength(80))
            .addStringOption(opt => opt.setName('mensagem').setDescription('Novo conteúdo da ação.').setMaxLength(2000))
            .addStringOption(opt => opt.setName('embed_json').setDescription('Novo embed JSON da ação.').setMaxLength(6000))
            .addStringOption(opt => opt.setName('modo').setDescription('Novo comportamento da ação.').addChoices(...MODOS))
            .addStringOption(opt => opt.setName('estilo').setDescription('Novo estilo visual.').addChoices(...ESTILOS))
            .addStringOption(opt => opt.setName('emoji').setDescription('Novo emoji.').setMaxLength(100))
            .addChannelOption(opt => opt.setName('canal_destino').setDescription('Novo destino exclusivo.').addChannelTypes(...CANAIS_TEXTO))
            .addRoleOption(opt => opt.setName('cargo').setDescription('Cargo autorizado adicional.'))
            .addIntegerOption(opt => opt.setName('ordem').setDescription('Nova posição visual; de 1 a 25.').setMinValue(1).setMaxValue(25))
            .addBooleanOption(opt => opt.setName('ativo').setDescription('Define se o botão aparece ativo.'))
            .addBooleanOption(opt => opt.setName('limpar_conteudo').setDescription('Remove o conteúdo de texto atual.'))
            .addBooleanOption(opt => opt.setName('limpar_embed').setDescription('Remove o embed atual.'))
            .addBooleanOption(opt => opt.setName('limpar_emoji').setDescription('Remove o emoji atual.'))
            .addBooleanOption(opt => opt.setName('remover_cargo').setDescription('Remove o cargo adicional do botão.'))
            .addBooleanOption(opt => opt.setName('usar_canal_padrao').setDescription('Volta a usar o canal de destino do painel.'))
        )

        .addSubcommand(sub => sub
            .setName('botao-remover')
            .setDescription('Remove um botão do painel.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
            .addStringOption(opt => opt.setName('chave').setDescription('Chave do botão.').setRequired(true).setMaxLength(24))
        )

        .addSubcommand(sub => sub
            .setName('botao-listar')
            .setDescription('Mostra todas as ações cadastradas em um painel.')
            .addStringOption(opt => opt.setName('painel').setDescription('Nome ou ID do painel.').setRequired(true).setMaxLength(60))
        );
}

module.exports = {
    data: criarComando(),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        try {
            // ─────────────────── CRIAR ───────────────────
            if (sub === 'criar') {
                const nome = interaction.options.getString('nome').trim();
                if (nome.length < 2 || nome.length > 60) throw new Error('O nome do painel precisa ter entre 2 e 60 caracteres.');
                if (getControlPanel(interaction.guildId, nome)) throw new Error(`Já existe um painel chamado **${nome}** neste servidor.`);
                const canalOperador = await canalValido(interaction.guild, interaction.options.getChannel('canal_operador'));
                const canalDestino = await canalValido(interaction.guild, interaction.options.getChannel('canal_destino'));
                const modo = interaction.options.getString('modo_padrao');
                const mensagemInicial = interaction.options.getString('mensagem_inicial');
                const embedInicial = validarEmbedJson(interaction.options.getString('embed_inicial_json'), 'embed_inicial_json');
                const textoPainel = interaction.options.getString('texto_painel');
                const embedPainel = validarEmbedJson(interaction.options.getString('embed_painel_json'), 'embed_painel_json');
                const cargoOperador = interaction.options.getRole('cargo_operador');

                if (!mensagemInicial && !embedInicial && modo === 'edit') {
                    // Um estado inicial simples evita que o canal de status comece vazio.
                }

                const panel = {
                    id: criarIdPainel(),
                    guild_id: interaction.guildId,
                    name: nome,
                    control_channel_id: canalOperador.id,
                    target_channel_id: canalDestino.id,
                    default_mode: modo,
                    initial_content: mensagemInicial || null,
                    initial_embed_json: embedInicial,
                    panel_content: textoPainel || null,
                    panel_embed_json: embedPainel,
                    operator_role_id: cargoOperador?.id ?? null,
                    created_by: interaction.user.id
                };

                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                try {
                    createControlPanel(panel);
                } catch (error) {
                    if (String(error.code).startsWith('SQLITE_CONSTRAINT')) {
                        throw new Error(`Já existe um painel chamado **${nome}** neste servidor. Escolha outro nome.`);
                    }
                    throw error;
                }

                let mensagemDestino = null;
                if (modo === 'edit') {
                    try {
                        const payload = payloadInicial(panel, canalDestino, interaction.user, interaction.guild);
                        mensagemDestino = await canalDestino.send(payload);
                        updateControlPanel(panel.id, { target_message_id: mensagemDestino.id });
                    } catch (error) {
                        deleteControlPanel(panel.id);
                        throw new Error(`Não consegui criar a mensagem fixa em <#${canalDestino.id}>. A configuração foi cancelada. ${error.message}`);
                    }
                }

                const linhas = [
                    `Painel **${nome}** criado com sucesso.`,
                    `**ID:** \`${panel.id}\``,
                    `**Canal de operador:** <#${canalOperador.id}>`,
                    `**Destino padrão:** <#${canalDestino.id}>`,
                    `**Modo padrão:** ${modo === 'edit' ? 'Editar mensagem fixa' : 'Publicar nova mensagem'}`,
                    cargoOperador ? `**Cargo operador:** <@&${cargoOperador.id}>` : '**Autorização:** Gerenciar servidor (ou cargo definido em cada botão).',
                    mensagemDestino ? `**Mensagem fixa inicial:** [abrir](https://discord.com/channels/${interaction.guildId}/${canalDestino.id}/${mensagemDestino.id})` : '**Mensagem fixa:** será criada quando um botão no modo editar for usado.'
                ];
                linhas.push('', 'Agora adicione as ações com `/painel botao-adicionar` e publique o painel com `/painel publicar`.');
                return interaction.editReply({ content: linhas.join('\n') });
            }

            // ─────────────────── PUBLICAR ───────────────────
            if (sub === 'publicar') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const canalInformado = interaction.options.getChannel('canal');
                const channel = canalInformado
                    ? await canalValido(interaction.guild, canalInformado)
                    : await canalValido(interaction.guild, await buscarCanal(interaction.guild, panel.control_channel_id));
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                const message = await publicarPainel(interaction.guild, panel, channel, interaction.user);
                return interaction.editReply({
                    content: `Painel **${panel.name}** publicado em <#${channel.id}>.\n[Ir para o painel](https://discord.com/channels/${interaction.guildId}/${channel.id}/${message.id})`
                });
            }

            // ─────────────────── CONFIGURAR PAINEL ───────────────────
            if (sub === 'configurar') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const changes = {};
                const newName = interaction.options.getString('nome');
                const targetChannel = interaction.options.getChannel('canal_destino');
                const defaultMode = interaction.options.getString('modo_padrao');
                const initialContent = interaction.options.getString('mensagem_inicial');
                const initialEmbedText = interaction.options.getString('embed_inicial_json');
                const panelContent = interaction.options.getString('texto_painel');
                const panelEmbedText = interaction.options.getString('embed_painel_json');
                const role = interaction.options.getRole('cargo_operador');
                const removeRole = interaction.options.getBoolean('remover_cargo_operador') ?? false;
                const clearInitialContent = interaction.options.getBoolean('limpar_mensagem_inicial') ?? false;
                const clearInitialEmbed = interaction.options.getBoolean('limpar_embed_inicial') ?? false;
                const clearPanelContent = interaction.options.getBoolean('limpar_texto_painel') ?? false;
                const clearPanelEmbed = interaction.options.getBoolean('limpar_embed_painel') ?? false;

                if (role && removeRole) throw new Error('Não use `cargo_operador` e `remover_cargo_operador` ao mesmo tempo.');
                if (initialContent !== null && clearInitialContent) throw new Error('Não use `mensagem_inicial` e `limpar_mensagem_inicial` ao mesmo tempo.');
                if (initialEmbedText !== null && clearInitialEmbed) throw new Error('Não use `embed_inicial_json` e `limpar_embed_inicial` ao mesmo tempo.');
                if (panelContent !== null && clearPanelContent) throw new Error('Não use `texto_painel` e `limpar_texto_painel` ao mesmo tempo.');
                if (panelEmbedText !== null && clearPanelEmbed) throw new Error('Não use `embed_painel_json` e `limpar_embed_painel` ao mesmo tempo.');

                if (newName !== null) {
                    const nome = newName.trim();
                    if (nome.length < 2) throw new Error('O nome precisa ter pelo menos 2 caracteres.');
                    const outro = getControlPanel(interaction.guildId, nome);
                    if (outro && outro.id !== panel.id) throw new Error(`Já existe outro painel chamado **${nome}**.`);
                    changes.name = nome;
                }
                if (defaultMode !== null) changes.default_mode = defaultMode;
                if (initialContent !== null) changes.initial_content = initialContent;
                if (initialEmbedText !== null) changes.initial_embed_json = validarEmbedJson(initialEmbedText, 'embed_inicial_json');
                if (panelContent !== null) changes.panel_content = panelContent;
                if (panelEmbedText !== null) changes.panel_embed_json = validarEmbedJson(panelEmbedText, 'embed_painel_json');
                if (clearInitialContent) changes.initial_content = null;
                if (clearInitialEmbed) changes.initial_embed_json = null;
                if (clearPanelContent) changes.panel_content = null;
                if (clearPanelEmbed) changes.panel_embed_json = null;
                if (role) changes.operator_role_id = role.id;
                if (removeRole) changes.operator_role_id = null;

                let channelNovo = null;
                if (targetChannel && targetChannel.id !== panel.target_channel_id) {
                    channelNovo = await canalValido(interaction.guild, targetChannel);
                    changes.target_channel_id = channelNovo.id;
                    changes.target_message_id = null;
                }

                if (Object.keys(changes).length === 0) throw new Error('Nenhuma alteração foi informada. Escolha pelo menos uma configuração.');

                const painelPreparado = { ...panel, ...changes };
                const precisaCriarMensagemFixa = painelPreparado.default_mode === 'edit' &&
                    (!panel.target_message_id || Boolean(channelNovo));

                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                if (precisaCriarMensagemFixa) {
                    const canalDestino = channelNovo || await buscarCanal(interaction.guild, panel.target_channel_id);
                    await canalValido(interaction.guild, canalDestino);
                    const payload = payloadInicial(painelPreparado, canalDestino, interaction.user, interaction.guild);
                    const mensagem = await canalDestino.send(payload);
                    changes.target_message_id = mensagem.id;
                }

                try {
                    updateControlPanel(panel.id, changes);
                } catch (error) {
                    if (String(error.code).startsWith('SQLITE_CONSTRAINT')) {
                        throw new Error('Não foi possível salvar: o nome escolhido já está em uso.');
                    }
                    throw error;
                }

                const atualizado = getControlPanelById(panel.id);
                const aviso = await sincronizarPainelSePublicado(interaction.guild, atualizado, interaction.user);
                return interaction.editReply({
                    content: `Configurações do painel **${atualizado.name}** salvas.${channelNovo ? ` O destino padrão agora é <#${channelNovo.id}>; a mensagem antiga foi preservada no canal anterior.` : ''}${aviso}`
                });
            }

            // ─────────────────── ATUALIZAR ───────────────────
            if (sub === 'atualizar') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                const resultado = await atualizarPainelPublicado(interaction.guild, panel, interaction.user);
                return interaction.editReply({
                    content: `Publicação do painel **${panel.name}** atualizada em <#${resultado.channel.id}>.${resultado.recreated ? ' A mensagem de controle anterior não existia; criei uma nova publicação.' : ''}`
                });
            }

            // ─────────────────── LISTAR PAINÉIS ───────────────────
            if (sub === 'listar') {
                const lista = listControlPanels(interaction.guildId);
                if (lista.length === 0) {
                    return interaction.reply({
                        embeds: [criarEmbedPainel('Painéis registrados', 'Nenhum painel foi criado neste servidor.', 0xFEE75C)],
                        flags: MessageFlags.Ephemeral
                    });
                }

                const paginas = [];
                for (let inicio = 0; inicio < lista.length; inicio += 10) {
                    const pagina = lista.slice(inicio, inicio + 10);
                    const embed = criarEmbedPainel(`Painéis registrados (${lista.length})`, 'Use o nome ou ID para administrar cada painel.');
                    embed.addFields(pagina.map(item => ({
                        name: item.name,
                        value: [
                            `**ID:** \`${item.id}\``,
                            `**Operador:** <#${item.control_channel_id}>`,
                            `**Destino:** <#${item.target_channel_id}>`,
                            `**Modo padrão:** ${item.default_mode === 'edit' ? 'Editar mensagem' : 'Publicar nova'}`,
                            `**Botões:** ${item.button_count}/25`,
                            `**Estado:** ${item.active ? 'Ativo' : 'Pausado'}`,
                            `**Publicação:** ${item.control_message_id ? 'Configurada' : 'Ainda não publicada'}`
                        ].join('\n')
                    })));
                    embed.setFooter({ text: `Página ${Math.floor(inicio / 10) + 1} de ${Math.ceil(lista.length / 10)}` });
                    paginas.push(embed);
                }

                await interaction.reply({ embeds: [paginas[0]], flags: MessageFlags.Ephemeral });
                for (const extra of paginas.slice(1)) await interaction.followUp({ embeds: [extra], flags: MessageFlags.Ephemeral });
                return;
            }

            // ─────────────────── PAUSAR / RETOMAR ───────────────────
            if (sub === 'pausar' || sub === 'retomar') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const ativo = sub === 'retomar' ? 1 : 0;
                updateControlPanel(panel.id, { active: ativo });
                const atualizado = getControlPanelById(panel.id);
                const aviso = await sincronizarPainelSePublicado(interaction.guild, atualizado, interaction.user);
                return resposta(interaction,
                    sub === 'pausar'
                        ? `Painel **${panel.name}** pausado. Os botões ficam desativados, mas nenhuma configuração é apagada.${aviso}`
                        : `Painel **${panel.name}** reativado.${aviso}`
                );
            }

            // ─────────────────── RESTAURAR DESTINO ───────────────────
            if (sub === 'restaurar') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const channel = await canalValido(interaction.guild, await buscarCanal(interaction.guild, panel.target_channel_id));
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                const payload = payloadInicial(panel, channel, interaction.user, interaction.guild);
                let message = await buscarMensagem(channel, panel.target_message_id);
                if (message) {
                    await message.edit(payload);
                } else {
                    message = await channel.send(payload);
                    updateControlPanel(panel.id, { target_message_id: message.id });
                }
                return interaction.editReply({
                    content: `Mensagem fixa de **${panel.name}** restaurada em <#${channel.id}>. [Abrir mensagem](https://discord.com/channels/${interaction.guildId}/${channel.id}/${message.id})`
                });
            }

            // ─────────────────── REMOVER PAINEL ───────────────────
            if (sub === 'remover') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const apagarDestinos = interaction.options.getBoolean('apagar_destinos') ?? false;
                const buttons = listControlPanelButtons(panel.id);
                await interaction.deferReply({ flags: MessageFlags.Ephemeral });
                await removerMensagensDoPainel(interaction.guild, panel, buttons, apagarDestinos);
                deleteControlPanel(panel.id);
                return interaction.editReply({
                    content: `Painel **${panel.name}** removido. A publicação de operador foi apagada.${apagarDestinos ? ' As mensagens de destino rastreadas também foram apagadas.' : ' As mensagens de status foram preservadas.'}`
                });
            }

            // ─────────────────── ADICIONAR BOTÃO ───────────────────
            if (sub === 'botao-adicionar') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const buttonKey = interaction.options.getString('chave').trim().toLowerCase();
                if (!/^[a-z0-9_-]{1,24}$/.test(buttonKey)) {
                    throw new Error('A chave aceita apenas letras sem acento, números, hífen e sublinhado (1 a 24 caracteres).');
                }
                const existentes = listControlPanelButtons(panel.id);
                if (existentes.length >= 25) throw new Error('O Discord permite no máximo 25 botões em uma mensagem. Remova um botão antes de adicionar outro.');
                if (getControlPanelButton(panel.id, buttonKey)) throw new Error(`Já existe um botão com a chave \`${buttonKey}\` neste painel.`);

                const content = interaction.options.getString('mensagem');
                const rotulo = interaction.options.getString('rotulo').trim();
                if (!rotulo || rotulo.length > 80) throw new Error('O rótulo do botão precisa ter entre 1 e 80 caracteres.');
                const embedJson = validarEmbedJson(interaction.options.getString('embed_json'));
                if (!content && !embedJson) throw new Error('Configure `mensagem`, `embed_json` ou ambos. O botão precisa produzir uma mensagem.');
                const channelOverride = interaction.options.getChannel('canal_destino');
                if (channelOverride) await canalValido(interaction.guild, channelOverride);

                const modo = interaction.options.getString('modo') || panel.default_mode;
                const estilo = interaction.options.getString('estilo') || 'primary';
                const ordemInformada = interaction.options.getInteger('ordem');
                const position = ordemInformada ? ordemInformada - 1 : (existentes.reduce((maior, item) => Math.max(maior, item.position), -1) + 1);

                addControlPanelButton({
                    panel_id: panel.id,
                    button_key: buttonKey,
                    label: rotulo,
                    style: estilo,
                    emoji: interaction.options.getString('emoji'),
                    action_mode: modo,
                    content,
                    embed_json: embedJson,
                    target_channel_id: channelOverride?.id ?? null,
                    required_role_id: interaction.options.getRole('cargo')?.id ?? null,
                    position,
                    enabled: true
                });

                const aviso = await sincronizarPainelSePublicado(interaction.guild, getControlPanelById(panel.id), interaction.user);
                return resposta(interaction,
                    `Botão **${interaction.options.getString('rotulo')}** (\`${buttonKey}\`) adicionado ao painel **${panel.name}**. ` +
                    `Modo: ${modo === 'edit' ? 'editar mensagem fixa' : 'publicar nova mensagem'}. ` +
                    `Destino: ${channelOverride ? `<#${channelOverride.id}>` : `<#${panel.target_channel_id}>`}.${aviso}`
                );
            }

            // ─────────────────── EDITAR BOTÃO ───────────────────
            if (sub === 'botao-editar') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const buttonKey = interaction.options.getString('chave').trim().toLowerCase();
                const button = getControlPanelButton(panel.id, buttonKey);
                if (!button) throw new Error(`Não existe o botão \`${buttonKey}\` neste painel.`);

                const changes = {};
                const label = interaction.options.getString('rotulo');
                const content = interaction.options.getString('mensagem');
                const embedText = interaction.options.getString('embed_json');
                const mode = interaction.options.getString('modo');
                const style = interaction.options.getString('estilo');
                const emoji = interaction.options.getString('emoji');
                const channel = interaction.options.getChannel('canal_destino');
                const role = interaction.options.getRole('cargo');
                const order = interaction.options.getInteger('ordem');
                const active = interaction.options.getBoolean('ativo');
                const clearContent = interaction.options.getBoolean('limpar_conteudo') ?? false;
                const clearEmbed = interaction.options.getBoolean('limpar_embed') ?? false;
                const clearEmoji = interaction.options.getBoolean('limpar_emoji') ?? false;
                const removeRole = interaction.options.getBoolean('remover_cargo') ?? false;
                const useDefaultChannel = interaction.options.getBoolean('usar_canal_padrao') ?? false;

                if (clearContent && content !== null) throw new Error('Não use `mensagem` e `limpar_conteudo` ao mesmo tempo.');
                if (clearEmbed && embedText !== null) throw new Error('Não use `embed_json` e `limpar_embed` ao mesmo tempo.');
                if (clearEmoji && emoji !== null) throw new Error('Não use `emoji` e `limpar_emoji` ao mesmo tempo.');
                if (removeRole && role) throw new Error('Não use `cargo` e `remover_cargo` ao mesmo tempo.');
                if (useDefaultChannel && channel) throw new Error('Não use `canal_destino` e `usar_canal_padrao` ao mesmo tempo.');

                if (label !== null) {
                    const rotulo = label.trim();
                    if (!rotulo || rotulo.length > 80) throw new Error('O rótulo do botão precisa ter entre 1 e 80 caracteres.');
                    changes.label = rotulo;
                }
                if (content !== null) changes.content = content;
                if (embedText !== null) changes.embed_json = validarEmbedJson(embedText);
                if (mode !== null) changes.action_mode = mode;
                if (style !== null) changes.style = style;
                if (emoji !== null) changes.emoji = emoji;
                if (clearContent) changes.content = null;
                if (clearEmbed) changes.embed_json = null;
                if (clearEmoji) changes.emoji = null;
                if (role) changes.required_role_id = role.id;
                if (removeRole) changes.required_role_id = null;
                if (order !== null) changes.position = order - 1;
                if (active !== null) changes.enabled = active ? 1 : 0;
                if (channel) {
                    await canalValido(interaction.guild, channel);
                    changes.target_channel_id = channel.id;
                }
                if (useDefaultChannel) changes.target_channel_id = null;

                if (mode !== null || channel || useDefaultChannel) changes.target_message_id = null;

                const novoConteudo = Object.prototype.hasOwnProperty.call(changes, 'content') ? changes.content : button.content;
                const novoEmbed = Object.prototype.hasOwnProperty.call(changes, 'embed_json') ? changes.embed_json : button.embed_json;
                if (!novoConteudo && !novoEmbed) throw new Error('O botão não pode ficar sem conteúdo e sem embed. Configure pelo menos um dos dois.');
                if (Object.keys(changes).length === 0) throw new Error('Nenhuma alteração foi informada. Escolha pelo menos uma opção para editar.');

                updateControlPanelButton(panel.id, buttonKey, changes);
                const aviso = await sincronizarPainelSePublicado(interaction.guild, getControlPanelById(panel.id), interaction.user);
                return resposta(interaction, `Botão \`${buttonKey}\` atualizado no painel **${panel.name}**.${aviso}`);
            }

            // ─────────────────── REMOVER BOTÃO ───────────────────
            if (sub === 'botao-remover') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const buttonKey = interaction.options.getString('chave').trim().toLowerCase();
                const removidos = deleteControlPanelButton(panel.id, buttonKey);
                if (!removidos) throw new Error(`Não existe o botão \`${buttonKey}\` neste painel.`);
                const aviso = await sincronizarPainelSePublicado(interaction.guild, getControlPanelById(panel.id), interaction.user);
                return resposta(interaction, `Botão \`${buttonKey}\` removido do painel **${panel.name}**. A mensagem que ele já publicou no canal de destino não foi apagada.${aviso}`);
            }

            // ─────────────────── LISTAR BOTÕES ───────────────────
            if (sub === 'botao-listar') {
                const panel = encontrarPainel(interaction, interaction.options.getString('painel'));
                const buttons = listControlPanelButtons(panel.id);
                if (buttons.length === 0) {
                    return interaction.reply({
                        embeds: [criarEmbedPainel(`Botões de ${panel.name}`, 'Este painel ainda não possui botões.')],
                        flags: MessageFlags.Ephemeral
                    });
                }

                const embed = criarEmbedPainel(`Botões de ${panel.name} (${buttons.length}/25)`, 'Chave é o identificador usado nos comandos de edição e remoção.');
                embed.addFields(buttons.map(button => ({
                    name: `${button.position + 1}. ${button.emoji ? `${button.emoji} ` : ''}${button.label}`.slice(0, 256),
                    value: [
                        `**Chave:** \`${button.button_key}\``,
                        `**Ação:** ${button.action_mode === 'edit' ? 'Editar mensagem fixa' : 'Publicar nova mensagem'}`,
                        `**Destino:** ${button.target_channel_id ? `<#${button.target_channel_id}>` : `<#${panel.target_channel_id}> (padrão)`}`,
                        `**Cargo exigido:** ${button.required_role_id ? `<@&${button.required_role_id}>` : (panel.operator_role_id ? `<@&${panel.operator_role_id}>` : 'Gerenciar servidor')}`,
                        `**Ativo:** ${button.enabled ? 'Sim' : 'Não'}`
                    ].join('\n')
                })));
                return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
            }
        } catch (error) {
            console.error(`[painel/${sub}]`, error);
            const content = `Não foi possível concluir a operação: ${error.message}`;
            if (interaction.deferred || interaction.replied) return interaction.editReply({ content }).catch(() => interaction.followUp({ content, flags: MessageFlags.Ephemeral }));
            return resposta(interaction, content);
        }
    }
};
