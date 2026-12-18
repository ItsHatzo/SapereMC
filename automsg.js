const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    PermissionsBitField,
    ChannelType,
    EmbedBuilder,
    MessageFlags
} = require('discord.js');
const {
    setAutoMessage,
    getAutoMessage,
    listAutoMessages,
    removeChannelCompletely,
    getActiveTimer
} = require('../database/database');
const { montarMensagem, formatarDuracao, lerDuracao } = require('../utils/autoMessage');

const TIPOS_DE_CANAL = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const POR_PAGINA = 10;

// ---------- Funções de apoio ----------

// Valida o JSON do embed e devolve o texto normalizado (ou lança erro)
function lerEmbed(texto) {
    const obj = JSON.parse(texto);
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
        throw new Error('Formato inválido');
    }
    return JSON.stringify(obj);
}

// Aceita menção (<@123>) ou ID e confirma que é mesmo um bot
async function lerBotOrigem(interaction, texto) {
    const id = texto.match(/\d{17,20}/)?.[0];
    if (!id) {
        throw new Error('Não encontrei um ID ou menção de bot em `bot_origem`.');
    }

    let usuario;
    try {
        usuario = await interaction.client.users.fetch(id);
    } catch {
        throw new Error('Não encontrei nenhum usuário com esse ID.');
    }

    if (!usuario.bot) {
        throw new Error(`**${usuario.username}** não é um bot.`);
    }
    return id;
}

// Aceita 2h, 30m, 90s, 1d ou segundos puros (7200)
function lerTimer(texto) {
    const segundos = lerDuracao(texto);
    if (!segundos) {
        throw new Error('Tempo inválido em `timer`. Use algo como `2h`, `30m`, `90s` ou `7200` (segundos).');
    }
    return segundos;
}

function tipoDoTrigger(item) {
    if (item.content && item.embed_json) return 'Mensagem + Embed';
    if (item.embed_json) return 'Embed';
    return 'Mensagem';
}

// O SQLite guarda a data em UTC; converte para timestamp do Discord (cada um vê no seu fuso)
function dataDeRegistro(item) {
    const ms = Date.parse(`${item.updated_at.replace(' ', 'T')}Z`);
    return `<t:${Math.floor(ms / 1000)}:f>`;
}

function statusDoCanal(guild, item) {
    const canal = guild.channels.cache.get(item.channel_id);
    if (!canal) return '⚠️ Canal não encontrado';

    const permissoes = canal.permissionsFor(guild.members.me);
    const precisa = [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages];
    if (!permissoes || !permissoes.has(precisa)) return '⚠️ Bot sem permissão para enviar';

    return '✅ Ativo';
}

// Mostra a prévia (só para quem usou o comando). Se o Discord recusar, não salva.
async function salvarComPrevia(interaction, config, canal, cabecalho) {
    try {
        const previa = montarMensagem(config, {
            user: interaction.user,
            channel: canal,
            guild: interaction.guild
        });
        await interaction.reply({
            ...previa,
            content: previa.content ? `${cabecalho}\n\n${previa.content}` : cabecalho,
            flags: MessageFlags.Ephemeral
        });
    } catch (error) {
        console.error(error);
        return interaction.reply({
            content: 'O Discord recusou esse conteúdo. Confira o JSON do embed e o tamanho dos textos.',
            flags: MessageFlags.Ephemeral
        });
    }

    setAutoMessage(config);
}

// ---------- Comando ----------

module.exports = {
    data: new SlashCommandBuilder()
        .setName('automsg')
        .setDescription('Configura mensagens automáticas por canal.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)

        // configurar
        .addSubcommand(sub => sub
            .setName('configurar')
            .setDescription('Define a mensagem automática de um canal.')
            .addChannelOption(opt => opt
                .setName('canal')
                .setDescription('Canal que o bot vai monitorar.')
                .addChannelTypes(...TIPOS_DE_CANAL)
                .setRequired(true))
            .addStringOption(opt => opt
                .setName('gatilho')
                .setDescription('Palavra que ativa a resposta (vazio = qualquer mensagem).'))
            .addStringOption(opt => opt
                .setName('mensagem')
                .setDescription('Texto. Variáveis: {data} {hora} {usuario} {canal} {servidor} {timer}'))
            .addStringOption(opt => opt
                .setName('embed')
                .setDescription('Embed em JSON (opcional).'))
            .addStringOption(opt => opt
                .setName('bot_origem')
                .setDescription('Opcional: menção ou ID de um bot. Responde só depois das mensagens dele.'))
            .addStringOption(opt => opt
                .setName('timer')
                .setDescription('Opcional: tempo usado em {timer}. Ex.: 2h, 30m, 90s, 7200.'))
            .addBooleanOption(opt => opt
                .setName('aceitar_bots')
                .setDescription('Responder também a mensagens de qualquer bot. Padrão: não.')))

        // editar
        .addSubcommand(sub => sub
            .setName('editar')
            .setDescription('Altera só o que você informar em um canal já configurado.')
            .addChannelOption(opt => opt
                .setName('canal')
                .setDescription('Canal já configurado.')
                .addChannelTypes(...TIPOS_DE_CANAL)
                .setRequired(true))
            .addStringOption(opt => opt
                .setName('gatilho')
                .setDescription('Novo gatilho.'))
            .addStringOption(opt => opt
                .setName('mensagem')
                .setDescription('Novo texto da mensagem.'))
            .addStringOption(opt => opt
                .setName('embed')
                .setDescription('Novo embed em JSON.'))
            .addStringOption(opt => opt
                .setName('bot_origem')
                .setDescription('Novo bot de origem (menção ou ID).'))
            .addStringOption(opt => opt
                .setName('timer')
                .setDescription('Novo tempo para {timer}. Ex.: 2h, 30m, 90s, 7200.'))
            .addBooleanOption(opt => opt
                .setName('aceitar_bots')
                .setDescription('Aceitar (ou não) mensagens de qualquer bot.'))
            .addStringOption(opt => opt
                .setName('limpar')
                .setDescription('Apaga um campo da configuração.')
                .addChoices(
                    { name: 'Gatilho (passa a responder qualquer mensagem)', value: 'gatilho' },
                    { name: 'Mensagem de texto', value: 'mensagem' },
                    { name: 'Embed', value: 'embed' },
                    { name: 'Bot de origem', value: 'bot_origem' },
                    { name: 'Timer', value: 'timer' }
                )))

        // remover
        .addSubcommand(sub => sub
            .setName('remover')
            .setDescription('Remove o trigger de um canal (escolha o canal OU informe o ID).')
            .addChannelOption(opt => opt
                .setName('canal')
                .setDescription('Canal que será limpo.')
                .addChannelTypes(...TIPOS_DE_CANAL))
            .addStringOption(opt => opt
                .setName('id_canal')
                .setDescription('ID do canal (útil se o canal já foi apagado).')))

        // listar
        .addSubcommand(sub => sub
            .setName('listar')
            .setDescription('Mostra os canais configurados neste servidor.')),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        // ---------- CONFIGURAR ----------
        if (sub === 'configurar') {
            const canal = interaction.options.getChannel('canal');
            const gatilho = interaction.options.getString('gatilho');
            const mensagem = interaction.options.getString('mensagem');
            const embedTexto = interaction.options.getString('embed');
            const botTexto = interaction.options.getString('bot_origem');
            const timerTexto = interaction.options.getString('timer');
            const aceitarBots = interaction.options.getBoolean('aceitar_bots');

            if (!mensagem && !embedTexto) {
                return interaction.reply({
                    content: 'Informe pelo menos uma **mensagem** ou um **embed**.',
                    flags: MessageFlags.Ephemeral
                });
            }

            let embedJson = null;
            let botOrigem = null;
            let timerSeconds = null;

            try {
                if (embedTexto) {
                    try {
                        embedJson = lerEmbed(embedTexto);
                    } catch {
                        throw new Error('O embed não é um JSON válido. Confira as aspas, vírgulas e chaves `{ }`.');
                    }
                }
                if (botTexto) botOrigem = await lerBotOrigem(interaction, botTexto);
                if (timerTexto) timerSeconds = lerTimer(timerTexto);
            } catch (erro) {
                return interaction.reply({ content: erro.message, flags: MessageFlags.Ephemeral });
            }

            const config = {
                channel_id: canal.id,
                guild_id: interaction.guildId,
                trigger_text: gatilho && gatilho.trim() ? gatilho.trim() : null,
                content: mensagem,
                embed_json: embedJson,
                accept_bots: aceitarBots ? 1 : 0,
                source_bot_id: botOrigem,
                timer_seconds: timerSeconds
            };

            return salvarComPrevia(interaction, config, canal, `✅ Configuração salva para ${canal}. Prévia:`);
        }

        // ---------- EDITAR ----------
        if (sub === 'editar') {
            const canal = interaction.options.getChannel('canal');
            const atual = getAutoMessage(canal.id);

            if (!atual || atual.guild_id !== interaction.guildId) {
                return interaction.reply({
                    content: `${canal} ainda não está configurado. Use \`/automsg configurar\` primeiro.`,
                    flags: MessageFlags.Ephemeral
                });
            }

            const informado = {
                gatilho: interaction.options.getString('gatilho'),
                mensagem: interaction.options.getString('mensagem'),
                embed: interaction.options.getString('embed'),
                bot_origem: interaction.options.getString('bot_origem'),
                timer: interaction.options.getString('timer')
            };
            const aceitarBots = interaction.options.getBoolean('aceitar_bots');
            const limpar = interaction.options.getString('limpar');

            const nadaInformado = Object.values(informado).every(v => v === null)
                && aceitarBots === null && !limpar;
            if (nadaInformado) {
                return interaction.reply({
                    content: 'Informe pelo menos uma coisa para alterar.',
                    flags: MessageFlags.Ephemeral
                });
            }

            if (limpar && informado[limpar] !== null) {
                return interaction.reply({
                    content: 'Você informou um valor novo e pediu para limpar o mesmo campo. Escolha só um.',
                    flags: MessageFlags.Ephemeral
                });
            }

            // Parte da configuração atual e muda só o que foi informado
            const config = { ...atual };

            try {
                if (informado.gatilho !== null) config.trigger_text = informado.gatilho.trim() || null;
                if (informado.mensagem !== null) config.content = informado.mensagem;
                if (aceitarBots !== null) config.accept_bots = aceitarBots ? 1 : 0;

                if (informado.embed !== null) {
                    try {
                        config.embed_json = lerEmbed(informado.embed);
                    } catch {
                        throw new Error('O embed não é um JSON válido. Confira as aspas, vírgulas e chaves `{ }`.');
                    }
                }
                if (informado.bot_origem !== null) config.source_bot_id = await lerBotOrigem(interaction, informado.bot_origem);
                if (informado.timer !== null) config.timer_seconds = lerTimer(informado.timer);
            } catch (erro) {
                return interaction.reply({ content: erro.message, flags: MessageFlags.Ephemeral });
            }

            const colunas = {
                gatilho: 'trigger_text',
                mensagem: 'content',
                embed: 'embed_json',
                bot_origem: 'source_bot_id',
                timer: 'timer_seconds'
            };
            if (limpar) config[colunas[limpar]] = null;

            if (!config.content && !config.embed_json) {
                return interaction.reply({
                    content: 'A configuração precisa ter pelo menos uma mensagem ou um embed.',
                    flags: MessageFlags.Ephemeral
                });
            }

            return salvarComPrevia(interaction, config, canal, `✅ Configuração de ${canal} atualizada. Prévia:`);
        }

        // ---------- REMOVER ----------
        if (sub === 'remover') {
            const canal = interaction.options.getChannel('canal');
            const idTexto = interaction.options.getString('id_canal');
            const idCanal = canal ? canal.id : (idTexto ? idTexto.trim() : null);

            if (!idCanal) {
                return interaction.reply({
                    content: 'Escolha um **canal** ou informe o **id_canal**.',
                    flags: MessageFlags.Ephemeral
                });
            }

            if (!/^\d{17,20}$/.test(idCanal)) {
                return interaction.reply({
                    content: 'Esse não parece um ID de canal válido. Ele tem só números (17 a 20 dígitos).',
                    flags: MessageFlags.Ephemeral
                });
            }

            const config = getAutoMessage(idCanal);

            // Só mexe em configurações deste servidor
            if (!config || config.guild_id !== interaction.guildId) {
                return interaction.reply({
                    content: `Nenhum trigger registrado para o canal \`${idCanal}\` neste servidor.`,
                    flags: MessageFlags.Ephemeral
                });
            }

            removeChannelCompletely(idCanal);

            return interaction.reply({
                content: `🗑️ Canal <#${idCanal}> (\`${idCanal}\`) desvinculado e sem triggers ativos. ` +
                    'Mensagens antigas e outros canais não foram afetados.',
                flags: MessageFlags.Ephemeral
            });
        }

        // ---------- LISTAR ----------
        if (sub === 'listar') {
            const lista = listAutoMessages(interaction.guildId);

            if (lista.length === 0) {
                const vazio = new EmbedBuilder()
                    .setColor(0xFEE75C)
                    .setTitle('📋 Triggers registrados')
                    .setDescription('Nenhum canal possui triggers registrados neste servidor.');
                return interaction.reply({ embeds: [vazio], flags: MessageFlags.Ephemeral });
            }

            const campos = lista.map(item => {
                const canal = interaction.guild.channels.cache.get(item.channel_id);
                const nome = canal ? `#${canal.name}` : '#canal-removido';

                const linhas = [
                    `**ID:** \`${item.channel_id}\``,
                    `**Tipo:** ${tipoDoTrigger(item)}`,
                    `**Gatilho:** ${item.trigger_text ? `\`${item.trigger_text}\`` : 'qualquer mensagem'}`
                ];

                if (item.source_bot_id) {
                    linhas.push(`**Bot de origem:** <@${item.source_bot_id}>`);
                } else {
                    linhas.push(`**Aceita bots:** ${item.accept_bots ? 'Sim' : 'Não'}`);
                }
                if (item.timer_seconds) {
                    linhas.push(`**Timer:** ${formatarDuracao(item.timer_seconds)}`);
                }

                linhas.push(`**Registrado:** ${dataDeRegistro(item)}`);
                linhas.push(`**Status:** ${statusDoCanal(interaction.guild, item)}`);

                const timer = getActiveTimer(item.channel_id);
                if (timer) {
                    linhas.push(`**⏱️ Timer ativo:** termina <t:${timer.ends_at}:R>`);
                }

                return { name: nome, value: linhas.join('\n') };
            });

            // Divide em páginas de 10 canais por embed
            const embeds = [];
            for (let i = 0; i < campos.length; i += POR_PAGINA) {
                const pagina = Math.floor(i / POR_PAGINA) + 1;
                const total = Math.ceil(campos.length / POR_PAGINA);

                embeds.push(
                    new EmbedBuilder()
                        .setColor(0x5865F2)
                        .setTitle(`📋 Triggers registrados (${lista.length})`)
                        .addFields(campos.slice(i, i + POR_PAGINA))
                        .setFooter({ text: `Página ${pagina} de ${total}` })
                );
            }

            await interaction.reply({ embeds: [embeds[0]], flags: MessageFlags.Ephemeral });
            for (const extra of embeds.slice(1)) {
                await interaction.followUp({ embeds: [extra], flags: MessageFlags.Ephemeral });
            }
        }
    }
};