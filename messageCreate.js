const { Events } = require('discord.js');
const { getAutoMessage, addTimer } = require('../database/database');
const { montarMensagem, extrairTimers } = require('../utils/autoMessage');

// Trava anti-loop para mensagens vindas de bots (por canal)
const cooldownBots = new Map();
const COOLDOWN_BOTS_MS = 5000;

// Mensagens que já receberam resposta (evita responder duas vezes à mesma mensagem)
const respondidas = new Set();

// Junta o texto da mensagem com o texto dos embeds (bots costumam escrever nos embeds)
function textoPesquisavel(message) {
    const partes = [message.content];
    for (const embed of message.embeds) {
        partes.push(embed.title, embed.description, embed.footer?.text);
        for (const campo of embed.fields ?? []) {
            partes.push(campo.name, campo.value);
        }
    }
    return partes.filter(Boolean).join('\n');
}

// Lógica principal. Usada tanto para mensagens novas quanto para mensagens editadas.
async function processar(message) {
    if (!message.guild) return;
    if (message.author.id === message.client.user.id) return;
    if (respondidas.has(message.id)) return;

    const config = getAutoMessage(message.channel.id);
    if (!config) return;

    // Modo "depois de um bot": só reage às mensagens do bot escolhido
    if (config.source_bot_id && message.author.id !== config.source_bot_id) return;

    // Gatilho (opcional): a mensagem precisa conter a palavra
    if (config.trigger_text) {
        const texto = textoPesquisavel(message);
        if (!texto.toLowerCase().includes(config.trigger_text.toLowerCase())) {
            if (config.source_bot_id) {
                console.log(`[automsg] Mensagem do bot de origem em #${message.channel.name} sem o gatilho "${config.trigger_text}". Texto lido: "${texto.slice(0, 120)}"`);
            }
            return;
        }
    }

    // Bots só são aceitos com bot_origem ou com aceitar_bots
    if (message.author.bot) {
        if (!config.source_bot_id && !config.accept_bots) {
            console.log(`[automsg] Mensagem de bot ignorada em #${message.channel.name}. Use bot_origem ou aceitar_bots no /automsg.`);
            return;
        }

        const ultimo = cooldownBots.get(message.channel.id) ?? 0;
        if (Date.now() - ultimo < COOLDOWN_BOTS_MS) return;
        cooldownBots.set(message.channel.id, Date.now());
    }

    // Marca como respondida (guarda só as últimas 500)
    respondidas.add(message.id);
    if (respondidas.size > 500) {
        respondidas.delete(respondidas.values().next().value);
    }

    try {
        // Horário real em que a mensagem original foi enviada (vem do Discord)
        const baseTimestamp = message.createdTimestamp;
        const inicio = Math.floor(baseTimestamp / 1000);

        // Timers escritos no texto (TimerRegister) + timer configurado (opção "timer")
        const intervalos = new Set(extrairTimers(config));
        if (config.timer_seconds) intervalos.add(config.timer_seconds);

        for (const intervalo of intervalos) {
            addTimer({
                channel_id: message.channel.id,
                guild_id: message.guild.id,
                message_id: message.id,
                interval_seconds: intervalo,
                started_at: inicio
            });
            console.log(`[automsg] Timer registrado em #${message.channel.name}: ${intervalo}s (termina em ${new Date((inicio + intervalo) * 1000).toISOString()}).`);
        }

        const payload = montarMensagem(config, {
            user: message.author,
            channel: message.channel,
            guild: message.guild,
            baseTimestamp
        });
        await message.channel.send(payload);
        console.log(`[automsg] Resposta enviada em #${message.channel.name}.`);
    } catch (error) {
        console.error('Erro ao enviar mensagem automática:', error);
    }
}

module.exports = {
    name: Events.MessageCreate,
    once: false,
    execute: processar,
    processar
};