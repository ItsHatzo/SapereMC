const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    PermissionFlagsBits,
    PermissionsBitField,
    ChannelType
} = require('discord.js');
const {
    getControlPanelById,
    getControlPanelButton,
    listControlPanelButtons,
    updateControlPanel,
    updateControlPanelButton
} = require('../database/database');

const PREFIXO_BOTAO = 'controlpanel';
const FILA_POR_CHAVE = new Map();

const ESTILOS = {
    primary: ButtonStyle.Primary,
    secondary: ButtonStyle.Secondary,
    success: ButtonStyle.Success,
    danger: ButtonStyle.Danger
};

function converterCor(embed) {
    if (!embed || typeof embed !== 'object' || Array.isArray(embed)) return embed;
    if (typeof embed.color === 'string') {
        const cor = embed.color.trim().replace(/^#/, '');
        if (!/^[\da-f]{6}$/i.test(cor)) {
            throw new Error(`Cor inválida no embed: "${embed.color}". Use #5865F2 ou um número hexadecimal válido.`);
        }
        embed.color = Number.parseInt(cor, 16);
    }
    return embed;
}

/**
 * Valida um objeto Embed do Discord ou uma lista de até 10 embeds.
 * Devolve JSON normalizado para armazenamento no SQLite.
 */
function validarEmbedJson(texto, nomeCampo = 'embed_json') {
    if (texto === undefined || texto === null || String(texto).trim() === '') return null;

    let recebido;
    try {
        recebido = JSON.parse(texto);
    } catch (error) {
        throw new Error(`${nomeCampo}: JSON inválido. Confira vírgulas, aspas e chaves. ${error.message}`);
    }

    const lista = Array.isArray(recebido) ? recebido : [recebido];
    if (lista.length === 0 || lista.length > 10) {
        throw new Error(`${nomeCampo}: informe de 1 a 10 embeds.`);
    }

    const normalizados = lista.map((item, indice) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            throw new Error(`${nomeCampo}: o item ${indice + 1} precisa ser um objeto JSON de embed.`);
        }

        const embed = converterCor({ ...item });
        try {
            return new EmbedBuilder(embed).toJSON();
        } catch (error) {
            throw new Error(`${nomeCampo}: o embed ${indice + 1} não é válido. ${error.message}`);
        }
    });

    const caracteres = normalizados.reduce((total, embed) => {
        total += embed.title?.length ?? 0;
        total += embed.description?.length ?? 0;
        total += embed.author?.name?.length ?? 0;
        total += embed.footer?.text?.length ?? 0;
        for (const campo of embed.fields ?? []) {
            total += (campo.name?.length ?? 0) + (campo.value?.length ?? 0);
        }
        return total;
    }, 0);

    if (caracteres > 6000) {
        throw new Error(`${nomeCampo}: a soma dos textos dos embeds ultrapassa o limite de 6.000 caracteres do Discord.`);
    }

    return JSON.stringify(normalizados);
}

function dataHora() {
    const agora = new Date();
    return {
        data: agora.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
        hora: agora.toLocaleTimeString('pt-BR', {
            timeZone: 'America/Sao_Paulo',
            hour: '2-digit',
            minute: '2-digit'
        })
    };
}

function formatarTexto(texto, contexto = {}) {
    if (typeof texto !== 'string') return texto;
    const horario = dataHora();
    const usuario = contexto.user;
    const canal = contexto.channel;
    const guild = contexto.guild;
    const painel = contexto.panel;
    const botao = contexto.button;

    const variaveis = {
        data: horario.data,
        hora: horario.hora,
        usuario: usuario ? `<@${usuario.id}>` : '',
        operador: usuario ? `<@${usuario.id}>` : '',
        usuario_nome: usuario?.globalName || usuario?.username || 'Operador',
        canal: canal ? `<#${canal.id}>` : '',
        servidor: guild?.name ?? '',
        painel: painel?.name ?? '',
        botao: botao?.label ?? '',
        botao_id: botao?.button_key ?? ''
    };

    return texto.replace(/\{([a-z_]+)\}/gi, (original, chave) => {
        const valor = variaveis[chave.toLowerCase()];
        return valor === undefined ? original : String(valor);
    });
}

function aplicarVariaveis(valor, contexto) {
    if (typeof valor === 'string') return formatarTexto(valor, contexto);
    if (Array.isArray(valor)) return valor.map(item => aplicarVariaveis(item, contexto));
    if (valor && typeof valor === 'object') {
        const resultado = {};
        for (const [chave, item] of Object.entries(valor)) {
            resultado[chave] = aplicarVariaveis(item, contexto);
        }
        return resultado;
    }
    return valor;
}

function montarPayloadMensagem(content, embedJson, contexto = {}) {
    const mensagem = content ? formatarTexto(content, contexto) : null;
    let embeds = [];

    if (embedJson) {
        let dados;
        try {
            dados = JSON.parse(embedJson);
        } catch {
            throw new Error('O JSON de embed salvo está corrompido. Edite o botão ou painel e corrija o JSON.');
        }
        const lista = Array.isArray(dados) ? dados : [dados];
        embeds = lista.map(item => {
            const tratado = converterCor(aplicarVariaveis(item, contexto));
            return new EmbedBuilder(tratado).toJSON();
        });
    }

    if (!mensagem && embeds.length === 0) {
        throw new Error('Esta ação não possui mensagem nem embed configurado. Edite o botão antes de usá-lo.');
    }

    return {
        content: mensagem,
        embeds,
        allowedMentions: { parse: [], repliedUser: false }
    };
}

function montarPayloadPainel(panel, buttons, actor, guild, controlChannel = null) {
    const contexto = {
        user: actor,
        guild,
        panel,
        channel: controlChannel || guild.channels.cache.get(panel.control_channel_id)
    };
    const content = panel.panel_content || `**Painel de controle: ${panel.name}**\nUse os botões abaixo para executar uma ação.`;
    const payload = montarPayloadMensagem(content, panel.panel_embed_json, contexto);
    payload.components = montarLinhasDeBotoes(panel, buttons);
    return payload;
}

function montarLinhasDeBotoes(panel, buttons, forcarDesativados = false) {
    const ativos = buttons;
    const linhas = [];

    for (let inicio = 0; inicio < ativos.length; inicio += 5) {
        const linha = new ActionRowBuilder();
        const grupo = ativos.slice(inicio, inicio + 5);

        for (const item of grupo) {
            const estilo = ESTILOS[item.style] ?? ButtonStyle.Primary;
            const botao = new ButtonBuilder()
                .setCustomId(`${PREFIXO_BOTAO}:${panel.id}:${item.button_key}`)
                .setLabel(item.label.slice(0, 80))
                .setStyle(estilo)
                .setDisabled(forcarDesativados || !panel.active || !item.enabled);

            if (item.emoji) {
                try {
                    botao.setEmoji(item.emoji);
                } catch (error) {
                    console.warn(`[painel] Emoji ignorado no botão ${item.button_key}: ${error.message}`);
                }
            }

            linha.addComponents(botao);
        }

        if (grupo.length > 0) linhas.push(linha);
    }

    return linhas;
}

function ehCanalDeTexto(channel) {
    return Boolean(channel && [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type));
}

async function buscarCanal(guild, channelId) {
    if (!channelId) return null;
    return guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
}

function verificarPermissaoDoBot(channel, precisaDeEmbed = false) {
    const me = channel.guild?.members?.me;
    const permissoes = me ? channel.permissionsFor(me) : null;
    const obrigatorias = [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory
    ];
    if (precisaDeEmbed) obrigatorias.push(PermissionsBitField.Flags.EmbedLinks);
    return Boolean(permissoes && permissoes.has(obrigatorias));
}

async function buscarMensagem(channel, messageId) {
    if (!messageId || !channel?.messages) return null;
    try {
        return await channel.messages.fetch(messageId);
    } catch (error) {
        if (error.code === 10008 || error.status === 404) return null;
        throw error;
    }
}

function filaSerializada(chave, tarefa) {
    const anterior = FILA_POR_CHAVE.get(chave) || Promise.resolve();
    const atual = anterior.catch(() => undefined).then(tarefa);
    FILA_POR_CHAVE.set(chave, atual);
    return atual.finally(() => {
        if (FILA_POR_CHAVE.get(chave) === atual) FILA_POR_CHAVE.delete(chave);
    });
}

async function atualizarPainelPublicado(guild, panel, actor) {
    const channel = await buscarCanal(guild, panel.control_channel_id);
    if (!ehCanalDeTexto(channel)) {
        throw new Error('O canal do painel não existe mais ou não é um canal de texto/anúncios. Publique o painel em outro canal.');
    }
    if (!verificarPermissaoDoBot(channel, Boolean(panel.panel_embed_json))) {
        throw new Error(`Não tenho permissão para publicar/editar o painel em <#${channel.id}>. Preciso de Ver canal e Enviar mensagens${panel.panel_embed_json ? ', além de Inserir links' : ''}.`);
    }

    const buttons = listControlPanelButtons(panel.id);
    const payload = montarPayloadPainel(panel, buttons, actor, guild);
    let message = await buscarMensagem(channel, panel.control_message_id);

    if (message) {
        await message.edit(payload);
    } else {
        message = await channel.send(payload);
        updateControlPanel(panel.id, { control_message_id: message.id });
    }

    return { channel, message, recreated: !panel.control_message_id || message.id !== panel.control_message_id };
}

async function publicarPainel(guild, panel, channel, actor) {
    if (!ehCanalDeTexto(channel)) {
        throw new Error('Escolha um canal de texto ou anúncios para publicar o painel.');
    }
    const buttons = listControlPanelButtons(panel.id);
    const payload = montarPayloadPainel(panel, buttons, actor, guild, channel);
    if (!verificarPermissaoDoBot(channel, Boolean(panel.panel_embed_json))) {
        throw new Error(`Não tenho permissão para publicar o painel em <#${channel.id}>. Confira Ver canal, Enviar mensagens e Inserir links.`);
    }

    const oldChannel = await buscarCanal(guild, panel.control_channel_id);
    if (oldChannel && panel.control_message_id) {
        const oldMessage = await buscarMensagem(oldChannel, panel.control_message_id);
        if (oldMessage && oldChannel.id !== channel.id) {
            await oldMessage.edit({ components: montarLinhasDeBotoes(panel, buttons, true) }).catch(error => {
                console.warn('[painel] Não foi possível desativar a publicação antiga:', error.message);
            });
        } else if (oldMessage && oldChannel.id === channel.id) {
            await oldMessage.edit(payload);
            updateControlPanel(panel.id, {
                control_channel_id: channel.id,
                control_message_id: oldMessage.id
            });
            return oldMessage;
        }
    }

    const message = await channel.send(payload);
    updateControlPanel(panel.id, {
        control_channel_id: channel.id,
        control_message_id: message.id
    });
    return message;
}

function usuarioPodeOperar(interaction, panel, button) {
    const permissoes = interaction.memberPermissions;
    if (permissoes?.has(PermissionFlagsBits.ManageGuild)) return true;

    const cargos = [panel.operator_role_id, button.required_role_id].filter(Boolean);
    if (cargos.length === 0) return false;

    const memberRoles = interaction.member?.roles;
    return cargos.some(roleId => {
        if (memberRoles?.cache?.has) return memberRoles.cache.has(roleId);
        if (Array.isArray(memberRoles)) return memberRoles.includes(roleId);
        return false;
    });
}

async function executarBotao(interaction) {
    const customId = interaction.customId || '';
    const partes = customId.split(':');
    if (partes.length !== 3 || partes[0] !== PREFIXO_BOTAO) return false;

    const [, panelId, buttonKey] = partes;
    if (!interaction.guild) {
        await interaction.reply({ content: 'Este painel só funciona dentro do servidor em que foi criado.', flags: MessageFlags.Ephemeral });
        return true;
    }

    const panel = getControlPanelById(panelId);
    if (!panel || panel.guild_id !== interaction.guildId) {
        await interaction.reply({ content: 'Este painel não está mais registrado. Ele pode ter sido removido.', flags: MessageFlags.Ephemeral });
        return true;
    }

    const button = getControlPanelButton(panelId, buttonKey);
    if (!button) {
        await interaction.reply({ content: 'Este botão não existe mais. Atualize o painel.', flags: MessageFlags.Ephemeral });
        return true;
    }

    if (panel.control_message_id && interaction.message.id !== panel.control_message_id) {
        await interaction.reply({ content: 'Esta é uma publicação antiga do painel. Use a publicação mais recente.', flags: MessageFlags.Ephemeral });
        return true;
    }
    if (!panel.active || !button.enabled) {
        await interaction.reply({ content: 'Este painel ou botão está pausado no momento.', flags: MessageFlags.Ephemeral });
        return true;
    }
    if (!usuarioPodeOperar(interaction, panel, button)) {
        await interaction.reply({
            content: 'Você não tem autorização para usar este botão. É necessário ter Gerenciar servidor ou um dos cargos autorizados no painel/botão.',
            flags: MessageFlags.Ephemeral
        });
        return true;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
        const canalId = button.target_channel_id || panel.target_channel_id;
        const channel = await buscarCanal(interaction.guild, canalId);
        if (!ehCanalDeTexto(channel)) {
            throw new Error('O canal de destino não existe mais ou não é um canal de texto/anúncios. Edite o botão ou o painel.');
        }
        if (!verificarPermissaoDoBot(channel, Boolean(button.embed_json))) {
            throw new Error(`Não tenho permissão para enviar ou editar mensagens em <#${channel.id}>. Confira Ver canal, Enviar mensagens e Inserir links.`);
        }

        const contexto = {
            user: interaction.user,
            channel,
            guild: interaction.guild,
            panel,
            button,
            baseTimestamp: Date.now()
        };
        const payload = montarPayloadMensagem(button.content, button.embed_json, contexto);

        if (button.action_mode === 'publish') {
            const mensagem = await channel.send(payload);
            const link = `https://discord.com/channels/${interaction.guildId}/${channel.id}/${mensagem.id}`;
            await interaction.editReply({ content: `Nova mensagem publicada em <#${channel.id}>. [Abrir mensagem](${link})` });
            return true;
        }

        const usaMensagemPrincipal = !button.target_channel_id || button.target_channel_id === panel.target_channel_id;
        const chaveFila = usaMensagemPrincipal ? `${panel.id}:main-target` : `${panel.id}:${button.button_key}:target`;

        const resultado = await filaSerializada(chaveFila, async () => {
            const messageId = usaMensagemPrincipal ? panel.target_message_id : button.target_message_id;
            let targetMessage = await buscarMensagem(channel, messageId);
            let recriada = false;

            if (targetMessage) {
                try {
                    await targetMessage.edit(payload);
                } catch (error) {
                    if (error.code !== 10008 && error.status !== 404) throw error;
                    targetMessage = null;
                }
            }

            if (!targetMessage) {
                targetMessage = await channel.send(payload);
                recriada = true;
                if (usaMensagemPrincipal) {
                    updateControlPanel(panel.id, { target_message_id: targetMessage.id });
                } else {
                    updateControlPanelButton(panel.id, button.button_key, { target_message_id: targetMessage.id });
                }
            }

            return { targetMessage, recriada };
        });

        const verbo = resultado.recriada ? 'Mensagem criada' : 'Mensagem atualizada';
        const link = `https://discord.com/channels/${interaction.guildId}/${channel.id}/${resultado.targetMessage.id}`;
        await interaction.editReply({ content: `${verbo} em <#${channel.id}>. [Abrir mensagem](${link})` });
        return true;
    } catch (error) {
        console.error(`[painel] Falha ao executar ${panel.name}/${button.button_key}:`, error);
        await interaction.editReply({ content: `Não foi possível executar esta ação: ${error.message}` });
        return true;
    }
}

async function removerMensagensDoPainel(guild, panel, buttons, apagarDestinos = false) {
    const controle = await buscarCanal(guild, panel.control_channel_id);
    const mensagemControle = await buscarMensagem(controle, panel.control_message_id);
    if (mensagemControle) await mensagemControle.delete().catch(() => undefined);

    if (!apagarDestinos) return;

    const destinos = new Map();
    if (panel.target_message_id) destinos.set(`${panel.target_channel_id}:${panel.target_message_id}`, {
        channelId: panel.target_channel_id,
        messageId: panel.target_message_id
    });
    for (const button of buttons) {
        if (!button.target_message_id) continue;
        const channelId = button.target_channel_id || panel.target_channel_id;
        destinos.set(`${channelId}:${button.target_message_id}`, { channelId, messageId: button.target_message_id });
    }

    for (const destino of destinos.values()) {
        const channel = await buscarCanal(guild, destino.channelId);
        const message = await buscarMensagem(channel, destino.messageId);
        if (message) await message.delete().catch(() => undefined);
    }
}

module.exports = {
    validarEmbedJson,
    ehCanalDeTexto,
    buscarCanal,
    buscarMensagem,
    montarPayloadMensagem,
    montarLinhasDeBotoes,
    publicarPainel,
    atualizarPainelPublicado,
    executarBotao,
    removerMensagensDoPainel
};
