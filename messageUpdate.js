const { Events } = require('discord.js');
const { processar } = require('./messageCreate');

// Alguns bots mandam "pensando..." e depois editam a mensagem com o resultado.
// Este evento garante que a resposta final também seja vista.
module.exports = {
    name: Events.MessageUpdate,
    once: false,

    async execute(antiga, nova) {
        try {
            if (nova.partial) nova = await nova.fetch();
        } catch {
            return;
        }

        // Só mensagens editadas de bots (pessoas editando mensagens não disparam nada)
        if (!nova.author?.bot) return;

        await processar(nova);
    }
};